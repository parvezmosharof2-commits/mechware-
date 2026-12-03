using Microsoft.EntityFrameworkCore;
using Mechware.Infrastructure;
using Mechware.Infrastructure.Persistence;
using Mechware.Infrastructure.Persistence.Outbox;
using Mechware.Infrastructure.Search;
using Mechware.Infrastructure.Seed;
using StackExchange.Redis;

// Background worker host: stock-reservation expiry sweep + transactional-outbox relay (Phase 4).
// `dotnet run --project src/Mechware.Worker -- seed-catalog [--seed N] [--media-root DIR] [--report FILE] [--no-media]`
// applies migrations and loads the deterministic demo catalogue, then exits. `-- migrate` only applies migrations.
if (args.Length > 0 && args[0] == "seed-catalog")
{
    return await RunSeedAsync(args);
}

var builder = Host.CreateApplicationBuilder(args);

// `-- migrate` is the deploy step: applies pending migrations, then encrypts second-factor secrets still in clear (the new
// API refuses those), and exits 0, or prints the error and exits 1. Run it once per release before the new API/Worker start
// (the API never migrates). Concurrent runs are safe (see MechwareDatabase.MigrateAsync; the encryption skips rows changed
// meanwhile). It needs Encryption__FieldKey (and PreviousFieldKeys during a rotation), like the API.
// `-- encrypt-two-factor-secrets` runs only the second step, e.g. after a key rotation.
if (args.Length > 0 && args[0] is "migrate" or "encrypt-two-factor-secrets")
{
    string connectionString = MechwareDatabase.ConnectionString(builder.Configuration);
    if (args[0] == "migrate" && await MechwareDatabase.MigrateAsync(connectionString, Console.Out, Console.Error) != 0) return 1;
    return await EncryptTwoFactorSecretsAsync(builder.Configuration, builder.Environment, connectionString);
}

// `-- rebuild-search` asks the running indexer for a full rebuild (fresh index + swap) and exits.
if (args.Length > 0 && args[0] == "rebuild-search")
{
    using var redis = await ConnectionMultiplexer.ConnectAsync(RedisConnection(builder.Configuration));
    await redis.GetDatabase().StringSetAsync(SearchIndexer.RebuildRequestKey, DateTime.UtcNow.ToString("O"));
    Console.WriteLine("Search rebuild requested; the running Worker performs it on its next tick.");
    return 0;
}

builder.Services.AddSingleton<IConnectionMultiplexer>(_ =>
{
    var options = ConfigurationOptions.Parse(RedisConnection(builder.Configuration));
    options.AbortOnConnectFail = false;
    return ConnectionMultiplexer.Connect(options);
});

// The shared service setup registers staff-facing services that audit "who did it"; in this host nobody is signed in.
builder.Services.AddScoped<Mechware.Application.Identity.ICurrentUserService, Mechware.Worker.SystemCurrentUserService>();
// The approval sweep confirms credit orders here too, so it reads the same Delivery:* legal periods as the API (E8.3):
// otherwise those confirmations would silently use the built-in defaults whatever the configuration says.
builder.Services.AddSingleton(Mechware.Infrastructure.Orders.DeliveryOptions.From(builder.Configuration));
// The approval sweep confirms credit orders here, so it reads the same Credit:* settings as the API (ADR-0010 §13).
builder.Services.AddSingleton(Mechware.Application.Credit.CreditOptions.Validated(
    builder.Configuration.GetSection(Mechware.Application.Credit.CreditOptions.SectionName).Get<Mechware.Application.Credit.CreditOptions>()));
// The E7.3 stock sweep reads StockReconciliation:* (interval, grace period, batch size); bad values stop the host at start-up.
builder.Services.AddSingleton(Mechware.Infrastructure.Orders.StockReconciliationOptions.From(builder.Configuration));
// Invoicing (ADR-0012 §3): the same Invoicing:* rules as the API, so a bad deploy config stops both hosts (the PDF renderer, E6.4b, runs here).
builder.Services.AddSingleton((builder.Configuration.GetSection(Mechware.Domain.Invoicing.InvoicingOptions.Section).Get<Mechware.Domain.Invoicing.InvoicingOptions>() ?? new Mechware.Domain.Invoicing.InvoicingOptions()).Validated(builder.Environment.IsProduction()));
builder.Services.AddCatalogServices();
builder.Services.AddDbContext<MechwareDbContext>((sp, options) =>
{
    options.UseNpgsql(MechwareDatabase.ConnectionString(builder.Configuration)).AddInterceptors(sp.GetRequiredService<DomainEventOutboxInterceptor>());
});
builder.Services.AddCatalogWorkers();

// Search index (C6). Outside Development and Testing the engine key must be configured (Search__ApiKey).
var search = builder.Configuration.GetSection(SearchOptions.SectionName).Get<SearchOptions>() ?? new SearchOptions();
builder.Services.AddSearch(search, requireRealSetup: !(builder.Environment.IsDevelopment() || builder.Environment.IsEnvironment("Testing")));
builder.Services.AddSearchIndexing();

// Email (F3a). Outside Development and Testing Email__Host and Email__FromAddress must be configured.
builder.Services.AddNotifications(
    builder.Configuration.GetSection(Mechware.Infrastructure.Notifications.EmailOptions.SectionName).Get<Mechware.Infrastructure.Notifications.EmailOptions>() ?? new(),
    requireRealSetup: !(builder.Environment.IsDevelopment() || builder.Environment.IsEnvironment("Testing")),
    storefrontBaseUrl: builder.Configuration["Storefront:BaseUrl"],
    salesInboxEmail: builder.Configuration["Quotes:SalesInboxEmail"]);

// Invoice PDFs (E6.4b): the outbox handler renders both languages after COMMIT, so this host needs the renderer and the SAME object store as the API
// (Documents__LocalPath on the shared volume).
builder.Services.AddPdfRendering();
builder.Services.AddProductDocuments(
    builder.Configuration.GetSection(Mechware.Infrastructure.Documents.DocumentOptions.SectionName).Get<Mechware.Infrastructure.Documents.DocumentOptions>() ?? new(),
    builder.Configuration.GetSection(Mechware.Infrastructure.Documents.AntivirusOptions.SectionName).Get<Mechware.Infrastructure.Documents.AntivirusOptions>() ?? new(),
    requireRealSetup: !(builder.Environment.IsDevelopment() || builder.Environment.IsEnvironment("Testing")));
// C10.4c: picture URLs of catalogue imports are downloaded here (SSRF-safe fetcher, same scanner and store as uploads).
// CatalogImport:ImageHosts (optional) limits them to listed hosts; a bad entry stops the host at start-up.
builder.Services.AddCatalogImageDownloads(Mechware.Infrastructure.Security.OutboundImageFetchOptions.From(builder.Configuration));

await builder.Build().RunAsync();
return 0;

static async Task<int> EncryptTwoFactorSecretsAsync(IConfiguration configuration, IHostEnvironment environment, string connectionString)
{
    try
    {
        // Same rule as the API: outside Development a real key from the secret store, never the published one.
        Mechware.Infrastructure.Security.FieldEncryption.ConfigureFrom(configuration["Encryption:FieldKey"], configuration["Encryption:PreviousFieldKeys"],
            requireRealKey: !(environment.IsDevelopment() || environment.IsEnvironment("Testing")));
        await using var db = new MechwareDbContext(new DbContextOptionsBuilder<MechwareDbContext>().UseNpgsql(connectionString).Options);
        var result = await Mechware.Infrastructure.Identity.TwoFactorSecrets.EncryptStoredAsync(db, CancellationToken.None);
        Console.WriteLine($"Second-factor secrets: {result.Rewritten} user(s) encrypted under the current key.");
        if (result.Unreadable > 0)
        {
            // Not a deploy blocker: those users cannot sign in with the value anyway (a previous key retired too early, or
            // the row was changed by hand). They need a new authenticator; the API logs each one at sign-in.
            await Console.Error.WriteLineAsync($"WARNING: {result.Unreadable} user(s) have second-factor values that do not decrypt with the configured keys.");
        }
        return 0;
    }
    catch (Exception ex)
    {
        await Console.Error.WriteLineAsync($"Encrypting second-factor secrets FAILED: {ex.GetType().Name}: {ex.Message}");
        return 1;
    }
}

static string RedisConnection(IConfiguration configuration) =>
    configuration.GetConnectionString("Redis") ?? configuration["Redis:ConnectionString"] ?? "localhost:6379";

static async Task<int> RunSeedAsync(string[] args)
{
    var configuration = new ConfigurationBuilder().AddEnvironmentVariables().AddJsonFile("appsettings.json", optional: true).Build();
    var options = new SeedOptions();
    string? reportPath = null;
    for (var i = 1; i < args.Length; i++)
    {
        switch (args[i])
        {
            case "--seed": options.RandomSeed = int.Parse(args[++i]); break;
            case "--media-root": options.MediaRoot = args[++i]; break;
            case "--media-url": options.MediaBaseUrl = args[++i]; break;
            case "--report": reportPath = args[++i]; break;
            case "--no-media": options.WriteMediaFiles = false; break;
            default: Console.Error.WriteLine($"Unknown option {args[i]}"); return 2;
        }
    }

    string connectionString = MechwareDatabase.ConnectionString(configuration);
    if (await MechwareDatabase.MigrateAsync(connectionString, Console.Out, Console.Error) != 0) return 1;

    var dbOptions = new DbContextOptionsBuilder<MechwareDbContext>()
        .UseNpgsql(connectionString)
        .AddInterceptors(new DomainEventOutboxInterceptor())
        .Options;
    await using var db = new MechwareDbContext(dbOptions);

    Console.WriteLine($"Seeding catalogue (seed {options.RandomSeed})…");
    var report = await CatalogSeeder.SeedAsync(db, options);
    var markdown = SeedReportWriter.ToMarkdown(report, options);
    Console.WriteLine(markdown);
    if (reportPath is not null)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(reportPath))!);
        await File.WriteAllTextAsync(reportPath, markdown);
        Console.WriteLine($"Report written to {reportPath}");
    }

    return 0;
}
