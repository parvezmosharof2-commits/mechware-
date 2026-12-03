using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net.Security;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Mechware.Domain.Catalog;
using Mechware.Domain.Identity;
using Mechware.Domain.Sellers;
using Mechware.Infrastructure.Documents;
using Mechware.Infrastructure.Identity;
using Mechware.Infrastructure.Persistence;
using Mechware.Infrastructure.Security;
using Mechware.Infrastructure.Workers;
using Mechware.IntegrationTests.Identity;
using Mechware.IntegrationTests.Support;
using SkiaSharp;

namespace Mechware.IntegrationTests.Api;

/// <summary>
/// C10.4c end to end: a catalogue import with <c>image_url</c> queues the URLs and returns at once; the downloader then fetches
/// them from a local HTTPS server (reachable ONLY through the explicit test override: a fake resolver, loopback allowed, the
/// server's port and certificate) and adds or refuses each one with the same checks as an upload. Without the override the same
/// server is never reached. Also: the staff status endpoint and who may read it, the audit row, and a second import of the file.
/// </summary>
public sealed class CatalogImageDownloadTests : IDisposable
{
    private const string AdminEmail = "admin@mechware.com.bd";
    private const string Eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
    private const string StaffPassword = "Staff-Downloads#2026!";
    private const string StaffSecret = "KRUGS4ZANFZSAYJAMNXWIZJAMJQXGZJT";
    private const string Status = "/api/v1/admin/catalog/images/downloads";
    private static readonly TotpService Totp = new();

    private readonly string _storage = Path.Combine(Path.GetTempPath(), "mw-dl-it-" + Guid.NewGuid().ToString("N"));
    private readonly string _run = Guid.NewGuid().ToString("N")[..6];
    private readonly List<DbBackedFactory> _factories = [];

    public void Dispose()
    {
        foreach (var f in _factories) f.Dispose();
        if (Directory.Exists(_storage)) Directory.Delete(_storage, recursive: true);
    }

    private DbBackedFactory Factory()
    {
        var factory = new DbBackedFactory(settings: new Dictionary<string, string> { ["Documents:LocalPath"] = _storage });
        _factories.Add(factory);
        return factory;
    }

    private static MechwareDbContext Db(DbBackedFactory factory) =>
        new(new DbContextOptionsBuilder<MechwareDbContext>().UseNpgsql(factory.ConnectionString).Options);

    // ---- the local picture server -------------------------------------------------------------------------------------------

    /// <summary>HTTPS on 127.0.0.1 with its own certificate for the test names; counts every request it gets.</summary>
    private sealed class PictureServer : IAsyncDisposable
    {
        private readonly WebApplication _app;
        private readonly string _root = Path.Combine(Path.GetTempPath(), "mw-dl-srv-" + Guid.NewGuid().ToString("N"));
        public ConcurrentQueue<string> Hits { get; } = new();
        public ConcurrentQueue<string> UserAgents { get; } = new();
        public X509Certificate2 Certificate { get; }
        public int Port { get; private set; }

        public PictureServer()
        {
            Certificate = MakeCertificate();
            Directory.CreateDirectory(_root);
            var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { ContentRootPath = _root, EnvironmentName = "Production" });
            builder.Logging.ClearProviders();
            builder.WebHost.UseKestrelHttpsConfiguration();
            builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Loopback, 0, l => l.UseHttps(Certificate)));
            _app = builder.Build();
            byte[] jpg = Picture(SKEncodedImageFormat.Jpeg), png = Picture(SKEncodedImageFormat.Png);
            _app.Run(async context =>
            {
                Hits.Enqueue(context.Request.Host.Host + context.Request.Path);
                UserAgents.Enqueue(context.Request.Headers.UserAgent.ToString());
                var response = context.Response;
                switch (context.Request.Path.Value)
                {
                    case "/ok.jpg":
                        await Send(response, "image/jpeg", jpg);
                        break;
                    case "/ok2.png":
                        await Send(response, "image/png", png);
                        break;
                    case "/redirect-ok":
                        response.Redirect("/ok2.png");
                        break;
                    case "/to-private":
                        response.Redirect("https://internal.test/ok.jpg");
                        break;
                    case "/to-literal":
                        response.Redirect("https://127.0.0.1/ok.jpg");
                        break;
                    case "/big.jpg":
                        response.ContentType = "image/jpeg";   // no length: counted while read
                        await response.Body.WriteAsync(jpg.AsMemory(0, 3));
                        for (int i = 0; i < 6 * 16; i++) await response.Body.WriteAsync(new byte[64 * 1024]);
                        break;
                    case "/page.html":
                        await Send(response, "text/html", "<html>not a picture</html>"u8.ToArray());
                        break;
                    case "/fake.jpg":
                        await Send(response, "image/jpeg", "<svg xmlns='http://www.w3.org/2000/svg'/>"u8.ToArray());
                        break;
                    case "/slow.jpg":
                        await Task.Delay(TimeSpan.FromSeconds(15), context.RequestAborted);
                        await Send(response, "image/jpeg", jpg);
                        break;
                    case "/eicar.png":
                        await Send(response, "image/png", [.. png, .. Encoding.ASCII.GetBytes(Eicar)]);
                        break;
                    default:
                        response.StatusCode = StatusCodes.Status404NotFound;
                        break;
                }
            });
        }

        private static async Task Send(HttpResponse response, string type, byte[] body)
        {
            response.ContentType = type;
            response.ContentLength = body.Length;
            await response.Body.WriteAsync(body);
        }

        public async Task StartAsync()
        {
            await _app.StartAsync();
            Port = new Uri(_app.Urls.First()).Port;
        }

        public async ValueTask DisposeAsync()
        {
            await _app.StopAsync();
            await _app.DisposeAsync();
            Certificate.Dispose();
            if (Directory.Exists(_root)) Directory.Delete(_root, recursive: true);
        }

        private static X509Certificate2 MakeCertificate()
        {
            using var rsa = RSA.Create(2048);
            var request = new CertificateRequest("CN=img.test", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
            var names = new SubjectAlternativeNameBuilder();
            foreach (var name in new[] { "img.test", "internal.test", "mixed.test" }) names.AddDnsName(name);
            request.CertificateExtensions.Add(names.Build());
            request.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension([new Oid("1.3.6.1.5.5.7.3.1")], false));
            using var made = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(1));
            return X509CertificateLoader.LoadPkcs12(made.Export(X509ContentType.Pfx), null);
        }
    }

    private static byte[] Picture(SKEncodedImageFormat format)
    {
        using var bitmap = new SKBitmap(320, 240);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(SKColors.Teal);
            using var paint = new SKPaint { Color = format == SKEncodedImageFormat.Png ? SKColors.Orange : SKColors.Navy };
            canvas.DrawRect(0, 0, 100, 80, paint);
        }

        using var data = bitmap.Encode(format, 90);
        return data.ToArray();
    }

    /// <summary>
    /// The explicit test-only override: test names resolve to loopback (or a private address), loopback counts as allowed, the
    /// connection goes to the server's port and its own certificate is accepted (for the original name only: SNI is kept).
    /// </summary>
    private static OutboundFetchHooks TestOverride(PictureServer server, bool allowLoopback = true) => new()
    {
        Resolve = (host, _) => Task.FromResult(host switch
        {
            "img.test" => new[] { IPAddress.Loopback },
            "internal.test" => [IPAddress.Parse("10.0.0.5")],
            "mixed.test" => [IPAddress.Loopback, IPAddress.Parse("10.0.0.5")],
            _ => []
        }),
        IsAllowedAddress = allowLoopback ? ip => IPAddress.IsLoopback(ip) || OutboundUrlPolicy.IsPublic(ip) : null,
        ConnectPort = server.Port,
        ServerCertificate = (_, certificate, _, errors) =>
            certificate is not null && certificate.GetCertHashString() == server.Certificate.GetCertHashString()
            && (errors & ~SslPolicyErrors.RemoteCertificateChainErrors) == SslPolicyErrors.None,
        TotalTimeout = TimeSpan.FromSeconds(2)
    };

    // ---- sign-in and data ---------------------------------------------------------------------------------------------------

    private static async Task<HttpClient> LoginAsync(DbBackedFactory factory, string email, string password, string? secret)
    {
        HttpClient client = factory.CreateClient();
        HttpResponseMessage login = await client.PostAsJsonAsync("/api/v1/auth/login", secret is null
            ? new { identifier = email, password, totpCode = (string?)null }
            : new { identifier = email, password, totpCode = (string?)Totp.ComputeTotpCode(secret, DateTimeOffset.UtcNow) });
        login.StatusCode.Should().Be(HttpStatusCode.OK, await login.Content.ReadAsStringAsync());
        using JsonDocument doc = JsonDocument.Parse(await login.Content.ReadAsStringAsync());
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", doc.RootElement.GetProperty("data").GetProperty("accessToken").GetString()!);
        return client;
    }

    private static Task<HttpClient> AdminAsync(DbBackedFactory factory) => LoginAsync(factory, AdminEmail, "MechAdmin#2026!", "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP");

    private static async Task<HttpClient> SupportAsync(DbBackedFactory factory)
    {
        factory.CreateClient().Dispose();
        var email = $"dl.{Guid.NewGuid():N}"[..20] + "@mechware.com.bd";
        await using (var db = Db(factory))
        {
            var user = User.Create(email, null, IdentityTestKit.Hasher.HashPassword(StaffPassword), "Download support", "en");
            user.VerifyEmail(DateTime.UtcNow);
            user.AssignRole(Guid.NewGuid(), Permissions.Roles.Support);
            user.ConfigureTwoFactorSecret(TwoFactorSecrets.SealSecret(user.Id, StaffSecret), TwoFactorSecrets.SealRecoveryCodes(user.Id, "[]"), DateTime.UtcNow);
            user.EnableTwoFactor(DateTime.UtcNow);
            db.Users.Add(user);
            await db.SaveChangesAsync();
        }

        return await LoginAsync(factory, email, StaffPassword, StaffSecret);
    }

    private string CatSlug => $"dl-cat-{_run}";

    private async Task<Guid> SeedAsync(DbBackedFactory factory)
    {
        factory.CreateClient().Dispose();
        await using var db = Db(factory);
        var owner = User.Create($"dl-{_run}@example.test", null, null, "Download Seller");
        var seller = new Seller(Guid.NewGuid(), owner.Id, $"Download Seller {_run}", $"download-seller-{_run}", null, null, null, 4.5m, 10, 99m, DateTime.UtcNow);
        seller.Approve(DateTime.UtcNow);
        db.Users.Add(owner);
        db.Sellers.Add(seller);
        db.Categories.Add(Category.CreateRoot(Guid.NewGuid(), "Download category", "ডাউনলোড বিভাগ", CatSlug));
        await db.SaveChangesAsync();
        return seller.Id;
    }

    private string Csv(params (string Slug, string Sku, string Url)[] rows)
    {
        var sb = new StringBuilder("product_slug,product_title_en,product_title_bn,category,sku,manufacturer_part_number,price_bdt,image_url\r\n");
        foreach (var (slug, sku, url) in rows)
            sb.Append($"dl-{_run}-{slug},Sensor {slug},সেন্সর {slug},{CatSlug},DL{_run}-{sku},DL{_run}{sku}PN,990,{url}\r\n");
        return sb.ToString();
    }

    private static MultipartFormDataContent Form(string csv, Guid sellerId)
    {
        var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(new UTF8Encoding(false).GetBytes(csv));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        form.Add(file, "file", "import.csv");
        form.Add(new StringContent(sellerId.ToString()), "sellerId");
        return form;
    }

    private static async Task<JsonElement> DataAsync(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
    {
        string body = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(expected, body);
        using var doc = JsonDocument.Parse(body);
        return doc.RootElement.GetProperty("data").Clone();
    }

    private static ProductImageDownloader Downloader(DbBackedFactory factory, OutboundImageFetcher fetcher) =>
        new(factory.Services.GetRequiredService<IServiceScopeFactory>(), fetcher, TimeProvider.System, NullLogger<ProductImageDownloader>.Instance);

    // ---- tests --------------------------------------------------------------------------------------------------------------

    [PostgresFact]
    public async Task An_import_queues_its_picture_urls_and_the_downloader_adds_or_refuses_each_one()
    {
        await using var server = new PictureServer();
        await server.StartAsync();
        var factory = Factory();
        Guid sellerId = await SeedAsync(factory);
        using var admin = await AdminAsync(factory);

        string csv = Csv(
            ("ok", "OKA", "https://img.test/ok.jpg"),
            ("ok", "OKB", "https://img.test/ok.jpg"),            // same product, same URL: queued once
            ("redirect", "RED", "https://img.test/redirect-ok"),
            ("private", "PRV", "https://img.test/to-private"),
            ("literal", "LIT", "https://img.test/to-literal"),
            ("mixed", "MIX", "https://mixed.test/ok.jpg"),
            ("big", "BIG", "https://img.test/big.jpg"),
            ("page", "PAG", "https://img.test/page.html"),
            ("fake", "FAK", "https://img.test/fake.jpg"),
            ("slow", "SLO", "https://img.test/slow.jpg"),
            ("missing", "MIS", "https://img.test/missing.jpg"),
            ("virus", "VIR", "https://img.test/eicar.png"));

        // The commit only writes the queue: it answers before any download, and the API host runs no downloader.
        var committed = await DataAsync(await admin.PostAsync("/api/v1/admin/catalog/import/commit", Form(csv, sellerId)));
        committed.GetProperty("imagesQueued").GetInt32().Should().Be(11);
        Guid importId = committed.GetProperty("importId").GetGuid();
        server.Hits.Should().BeEmpty("the import never waits on the network");
        factory.Services.GetServices<IHostedService>().Should().NotContain(s => s is CatalogImageDownloadWorker);
        await using (var db = Db(factory))
            (await db.CatalogImageDownloads.Where(d => d.ImportId == importId).Select(d => d.Status).Distinct().ToListAsync()).Should().Equal(CatalogImageDownload.Queued);

        var before = await DataAsync(await admin.GetAsync($"{Status}?importId={importId}"));
        before.GetProperty("queued").GetInt32().Should().Be(11);

        using (var fetcher = new OutboundImageFetcher(new OutboundImageFetchOptions([]), TestOverride(server)))
        {
            var downloader = Downloader(factory, fetcher);
            int claimed = 0;
            while (await downloader.ProcessBatchAsync(20) is var n and > 0) claimed += n;
            claimed.Should().Be(11);
        }

        var status = await DataAsync(await admin.GetAsync($"{Status}?importId={importId}&pageSize=50"));
        status.GetProperty("added").GetInt32().Should().Be(2);
        status.GetProperty("refused").GetInt32().Should().Be(9);
        status.GetProperty("queued").GetInt32().Should().Be(0);
        var reasons = status.GetProperty("items").EnumerateArray().ToDictionary(
            i => i.GetProperty("sku").GetString()!, i => i.GetProperty("reasonCode").GetString() ?? i.GetProperty("status").GetString());
        string Sku(string s) => $"DL{_run}-{s}".ToUpperInvariant();
        reasons.Should().BeEquivalentTo(new Dictionary<string, string?>
        {
            [Sku("OKA")] = "added",
            [Sku("RED")] = "added",
            [Sku("PRV")] = "URL_PRIVATE_ADDRESS",   // redirect to a name that resolves to 10.0.0.5
            [Sku("LIT")] = "URL_PRIVATE_ADDRESS",   // redirect to a loopback IP literal: refused even with the override
            [Sku("MIX")] = "URL_PRIVATE_ADDRESS",   // one public (allowed here) and one private answer
            [Sku("BIG")] = "URL_TOO_LARGE",
            [Sku("PAG")] = "URL_NOT_IMAGE",
            [Sku("FAK")] = "NOT_A_PICTURE",         // said image/jpeg; the bytes decide
            [Sku("SLO")] = "URL_TIMEOUT",
            [Sku("MIS")] = "URL_HTTP_404",
            [Sku("VIR")] = "VIRUS_FOUND"
        });
        status.GetProperty("items").EnumerateArray().Where(i => i.GetProperty("status").GetString() == "refused")
            .Should().OnlyContain(i => i.GetProperty("reason").GetString()!.Length > 10, "staff see plain words, not only codes");

        server.Hits.Should().NotContain(h => h.StartsWith("internal.test", StringComparison.Ordinal) || h.StartsWith("mixed.test", StringComparison.Ordinal) || h.StartsWith("127.0.0.1", StringComparison.Ordinal),
            "a refused hop is never requested");
        server.UserAgents.Should().OnlyContain(a => a == OutboundImageFetcher.UserAgent);

        await using (var db = Db(factory))
        {
            Guid adminId = await db.Users.Where(u => u.Email == AdminEmail).Select(u => u.Id).SingleAsync();
            var okProduct = await db.Products.Include(p => p.Media).SingleAsync(p => p.Slug == $"dl-{_run}-ok");
            var picture = okProduct.Media.Single();
            picture.IsUploaded.Should().BeTrue();
            picture.UploadedBy.Should().Be(adminId, "the picture is added for the staff member who imported");
            (await db.Products.Include(p => p.Media).SingleAsync(p => p.Slug == $"dl-{_run}-redirect")).Media.Should().ContainSingle();
            (await db.Products.Include(p => p.Media).Where(p => p.Slug.StartsWith($"dl-{_run}-") && p.Slug != $"dl-{_run}-ok" && p.Slug != $"dl-{_run}-redirect")
                .SelectMany(p => p.Media).CountAsync()).Should().Be(0, "nothing is stored for a refused picture");

            var audits = await db.AuditLogs.AsNoTracking().Where(a => a.Action == ProductImageService.DownloadedAction).ToListAsync();
            audits.Should().HaveCount(2);
            audits.Should().OnlyContain(a => a.ActorId == adminId);
            audits.Single(a => a.EntityId == okProduct.Id.ToString()).NewValuesJson.Should().Contain("img.test").And.NotContain("/ok.jpg");
        }

        // The same file again: added URLs are not queued again, refused ones are.
        var again = await DataAsync(await admin.PostAsync("/api/v1/admin/catalog/import/commit", Form(csv, sellerId)));
        again.GetProperty("imagesQueued").GetInt32().Should().Be(9);
    }

    [Fact]
    public async Task Without_the_test_override_the_loopback_server_is_never_reached()
    {
        await using var server = new PictureServer();
        await server.StartAsync();

        // Production rules: no hooks at all.
        using (var plain = new OutboundImageFetcher(new OutboundImageFetchOptions([]), NullLogger<OutboundImageFetcher>.Instance))
        {
            (await plain.FetchAsync("https://127.0.0.1/ok.jpg")).ReasonCode.Should().Be(OutboundUrlPolicy.PrivateAddress);
            (await plain.FetchAsync("https://localhost/ok.jpg")).ReasonCode.Should().Be(OutboundUrlPolicy.PrivateAddress);
            (await plain.FetchAsync("https://[::1]/ok.jpg")).ReasonCode.Should().Be(OutboundUrlPolicy.PrivateAddress);
            (await plain.FetchAsync("https://2130706433/ok.jpg")).ReasonCode.Should().Be(OutboundUrlPolicy.PrivateAddress);
            (await plain.FetchAsync($"https://127.0.0.1:{server.Port}/ok.jpg")).ReasonCode.Should().Be(OutboundUrlPolicy.BadPort);
        }

        // Everything of the override except "loopback is allowed": the name resolves to 127.0.0.1 and is refused before connecting.
        using (var almost = new OutboundImageFetcher(new OutboundImageFetchOptions([]), TestOverride(server, allowLoopback: false)))
            (await almost.FetchAsync("https://img.test/ok.jpg")).ReasonCode.Should().Be(OutboundUrlPolicy.PrivateAddress);

        server.Hits.Should().BeEmpty();

        // With the full override the same URL works, which shows the refusals above came from the address rule.
        using (var allowed = new OutboundImageFetcher(new OutboundImageFetchOptions([]), TestOverride(server)))
            (await allowed.FetchAsync("https://img.test/ok.jpg")).ReasonCode.Should().BeNull();
        server.Hits.Should().ContainSingle();
    }

    [Fact]
    public async Task The_allow_list_refuses_other_hosts_and_the_certificate_must_match_the_original_name()
    {
        await using var server = new PictureServer();
        await server.StartAsync();

        using (var listed = new OutboundImageFetcher(new OutboundImageFetchOptions(["cdn.example.com"]), TestOverride(server)))
            (await listed.FetchAsync("https://img.test/ok.jpg")).ReasonCode.Should().Be(OutboundUrlPolicy.HostNotAllowed);

        // The server's certificate names img.test; a name it does not carry fails TLS (SNI and the check use the URL's host).
        var hooks = TestOverride(server);
        using (var other = new OutboundImageFetcher(new OutboundImageFetchOptions([]), new OutboundFetchHooks
        {
            Resolve = (_, _) => Task.FromResult(new[] { IPAddress.Loopback }),
            IsAllowedAddress = hooks.IsAllowedAddress,
            ConnectPort = hooks.ConnectPort,
            ServerCertificate = hooks.ServerCertificate,
            TotalTimeout = hooks.TotalTimeout
        }))
            (await other.FetchAsync("https://pictures.example.org/ok.jpg")).ReasonCode.Should().Be(OutboundImageFetcher.TlsFailed);
        server.Hits.Should().BeEmpty();
    }

    [PostgresFact]
    public async Task Only_staff_with_catalog_manage_may_read_the_download_status()
    {
        var factory = Factory();
        Guid sellerId = await SeedAsync(factory);
        using var admin = await AdminAsync(factory);
        var committed = await DataAsync(await admin.PostAsync("/api/v1/admin/catalog/import/commit", Form(Csv(("one", "ONE", "https://img.test/ok.jpg")), sellerId)));
        Guid importId = committed.GetProperty("importId").GetGuid();
        string url = $"{Status}?importId={importId}";

        using var anonymous = factory.CreateClient();
        (await anonymous.GetAsync(url)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        using var buyer = await LoginAsync(factory, "buyer@mechware.com.bd", "BuyerPass#2026!", null);
        (await buyer.GetAsync(url)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        using var support = await SupportAsync(factory);
        (await support.GetAsync(url)).StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var response = await admin.GetAsync(url);
        var data = await DataAsync(response);
        response.Headers.CacheControl!.NoStore.Should().BeTrue();
        data.GetProperty("total").GetInt32().Should().Be(1);
        data.GetProperty("items")[0].GetProperty("status").GetString().Should().Be("queued");
        (await admin.GetAsync(Status)).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.GetAsync($"{Status}?importId={Guid.NewGuid()}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await admin.GetAsync($"{url}&status=bogus")).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await DataAsync(await admin.GetAsync($"{url}&status=added"))).GetProperty("items").GetArrayLength().Should().Be(0);
    }

    [PostgresFact]
    public async Task The_check_already_refuses_picture_urls_that_can_never_be_downloaded()
    {
        var factory = Factory();
        await SeedAsync(factory);
        using var admin = await AdminAsync(factory);
        string csv = Csv(
            ("a", "A", "https://127.0.0.1/a.jpg"),
            ("b", "B", "https://2130706433/a.jpg"),
            ("c", "C", "https://img.example.com:8443/a.jpg"),
            ("d", "D", "https://user:pw@img.example.com/a.jpg"),
            ("e", "E", "http://img.example.com/a.jpg"),
            ("f", "F", "https://localhost/a.jpg"),
            ("g", "G", "https://img.example.com/a.jpg"));
        var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(new UTF8Encoding(false).GetBytes(csv));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        form.Add(file, "file", "import.csv");
        var report = await DataAsync(await admin.PostAsync("/api/v1/admin/catalog/import/dry-run", form));
        report.GetProperty("errors").EnumerateArray().Where(e => e.GetProperty("column").GetString() == "image_url")
            .Select(e => (e.GetProperty("row").GetInt32(), e.GetProperty("code").GetString()))
            .Should().Equal((2, "URL_PRIVATE_ADDRESS"), (3, "URL_PRIVATE_ADDRESS"), (4, "URL_BAD_PORT"), (5, "URL_CREDENTIALS"), (6, "INVALID_URL"), (7, "URL_PRIVATE_ADDRESS"));
    }
}
