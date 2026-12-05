using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Mechware.Domain.Identity;
using Mechware.Infrastructure.Identity;
using Mechware.Infrastructure.Persistence;
using Mechware.IntegrationTests.Identity;
using Mechware.IntegrationTests.Support;
using SkiaSharp;

namespace Mechware.IntegrationTests.Api;

/// <summary>
/// C10.4b bulk pictures from a zip through the real API: who may use it, naming and order, the zip guards (path traversal, bombs,
/// too many entries, nested zips), the same refusals as a single upload (fake pictures, virus, duplicates, full products), all or
/// none per product, one audit row per product, and the idempotent commit. After every refusal nothing is stored for that product.
/// </summary>
public sealed class ProductImageZipImportTests : IDisposable
{
    private const string AdminEmail = "admin@mechware.com.bd";
    private const string AdminPassword = "MechAdmin#2026!";
    private const string AdminSecret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    private const string StaffPassword = "Staff-Images#2026!";
    private const string StaffSecret = "KRUGS4ZANFZSAYJAMNXWIZJAMJQXGZJT";
    private const string Eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
    private const string DryRun = "/api/v1/admin/catalog/images/import/dry-run";
    private const string Commit = "/api/v1/admin/catalog/images/import/commit";
    private static readonly TotpService Totp = new();

    private readonly string _storage = Path.Combine(Path.GetTempPath(), "mw-zip-it-" + Guid.NewGuid().ToString("N"));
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

    private static async Task<HttpClient> LoginAsync(DbBackedFactory factory, string email, string password, string secret)
    {
        HttpClient client = factory.CreateClient();
        HttpResponseMessage login = await client.PostAsJsonAsync("/api/v1/auth/login",
            new { identifier = email, password, totpCode = Totp.ComputeTotpCode(secret, DateTimeOffset.UtcNow) });
        login.StatusCode.Should().Be(HttpStatusCode.OK, await login.Content.ReadAsStringAsync());
        using JsonDocument doc = JsonDocument.Parse(await login.Content.ReadAsStringAsync());
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", doc.RootElement.GetProperty("data").GetProperty("accessToken").GetString()!);
        return client;
    }

    private static Task<HttpClient> AdminAsync(DbBackedFactory factory) => LoginAsync(factory, AdminEmail, AdminPassword, AdminSecret);

    private static async Task<HttpClient> SupportAsync(DbBackedFactory factory)
    {
        factory.CreateClient().Dispose();
        var email = $"zip.{Guid.NewGuid():N}"[..20] + "@mechware.com.bd";
        await using (var db = Db(factory))
        {
            var user = User.Create(email, null, IdentityTestKit.Hasher.HashPassword(StaffPassword), "Zip support", "en");
            user.VerifyEmail(DateTime.UtcNow);
            user.AssignRole(Guid.NewGuid(), Permissions.Roles.Support);
            user.ConfigureTwoFactorSecret(TwoFactorSecrets.SealSecret(user.Id, StaffSecret), TwoFactorSecrets.SealRecoveryCodes(user.Id, "[]"), DateTime.UtcNow);
            user.EnableTwoFactor(DateTime.UtcNow);
            db.Users.Add(user);
            await db.SaveChangesAsync();
        }

        return await LoginAsync(factory, email, StaffPassword, StaffSecret);
    }

    /// <summary>A product with one SKU. <paramref name="withSeedPicture"/> false removes the seeded URL picture (a product with none).</summary>
    private static async Task<(Guid Id, string Sku)> ProductAsync(DbBackedFactory factory, bool withSeedPicture = true)
    {
        await using var db = Db(factory);
        var seeded = await CatalogTestData.SeedVariantAsync(db, onHand: 5);
        if (!withSeedPicture) await db.ProductMedia.Where(m => m.ProductId == seeded.ProductId).ExecuteDeleteAsync();
        return (seeded.ProductId, await db.ProductVariants.AsNoTracking().Where(v => v.Id == seeded.VariantId).Select(v => v.Sku).SingleAsync());
    }

    private static byte[] Picture(SKEncodedImageFormat format, int width, int height)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(SKColors.Blue);
            using var red = new SKPaint { Color = SKColors.Red };
            canvas.DrawRect(0, 0, width / 4f, height / 4f, red);
        }

        using var data = bitmap.Encode(format, 90);
        return data.ToArray();
    }

    private static byte[] Jpg(int width = 300, int height = 300) => Picture(SKEncodedImageFormat.Jpeg, width, height);

    private static byte[] Zip(params (string Name, byte[] Data)[] files)
    {
        using var stream = new MemoryStream();
        using (var zip = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, data) in files)
            {
                var entry = zip.CreateEntry(name, CompressionLevel.Optimal);
                using var s = entry.Open();
                s.Write(data);
            }
        }

        return stream.ToArray();
    }

    private static MultipartFormDataContent Form(byte[] zip)
    {
        var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(zip);
        file.Headers.ContentType = MediaTypeHeaderValue.Parse("application/zip");
        form.Add(file, "file", "pictures.zip");
        return form;
    }

    private static Task<HttpResponseMessage> PostDryRun(HttpClient client, byte[] zip) => client.PostAsync(DryRun, Form(zip));

    private static Task<HttpResponseMessage> PostCommit(HttpClient client, byte[] zip, string? key = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, Commit) { Content = Form(zip) };
        request.Headers.Add("Idempotency-Key", key ?? Guid.NewGuid().ToString("N"));
        return client.SendAsync(request);
    }

    private static async Task<JsonElement> DataOf(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
    {
        string body = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(expected, body);
        return JsonDocument.Parse(body).RootElement.GetProperty("data");
    }

    private static async Task<string> ErrorCodeOf(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return doc.RootElement.GetProperty("error").GetProperty("code").GetString()!;
    }

    private static JsonElement Entry(JsonElement report, string file) =>
        report.GetProperty("entries").EnumerateArray().Single(e => e.GetProperty("file").GetString() == file);

    private static string Code(JsonElement report, string file) =>
        Entry(report, file).GetProperty("code").ValueKind == JsonValueKind.Null ? "" : Entry(report, file).GetProperty("code").GetString()!;

    private string[] StoredFiles() =>
        Directory.Exists(_storage) ? Directory.GetFiles(_storage, "*", SearchOption.AllDirectories) : [];

    /// <summary>The widths of a product's uploaded pictures, in gallery order.</summary>
    private static async Task<List<int>> WidthsAsync(DbBackedFactory factory, Guid product)
    {
        await using var db = Db(factory);
        return await db.ProductMedia.AsNoTracking().Where(m => m.ProductId == product && m.StorageKey != null)
            .OrderBy(m => m.Position).Select(m => m.Width).ToListAsync();
    }

    private static async Task<int> RowsAsync(DbBackedFactory factory, Guid product)
    {
        await using var db = Db(factory);
        return await db.ProductMedia.CountAsync(m => m.ProductId == product && m.StorageKey != null);
    }

    // ----- who may use it -----

    [PostgresFact]
    public async Task Anonymous_Gets401_ABuyerAndSupportStaff_Get403_OnBothEndpoints()
    {
        var factory = Factory();
        var (product, sku) = await ProductAsync(factory);
        byte[] zip = Zip(($"{sku}.jpg", Jpg()));

        using var anonymous = factory.CreateClient();
        (await PostDryRun(anonymous, zip)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await PostCommit(anonymous, zip)).StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        using var buyer = factory.CreateClient();
        var login = await buyer.PostAsJsonAsync("/api/v1/auth/login", new { identifier = "buyer@mechware.com.bd", password = "BuyerPass#2026!" });
        using (var doc = JsonDocument.Parse(await login.Content.ReadAsStringAsync()))
            buyer.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", doc.RootElement.GetProperty("data").GetProperty("accessToken").GetString());
        using var support = await SupportAsync(factory);
        foreach (var client in new[] { buyer, support })
        {
            (await PostDryRun(client, zip)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
            (await PostCommit(client, zip)).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        }

        StoredFiles().Should().BeEmpty();
        (await RowsAsync(factory, product)).Should().Be(0);
    }

    // ----- the good path -----

    [PostgresFact]
    public async Task ThreeSkus_AreAdded_InTheOrderOfTheirNumbers_TheFirstIsMainWhereThereWasNoPicture_AndTheDryRunWritesNothing()
    {
        var factory = Factory();
        var (bare, bareSku) = await ProductAsync(factory, withSeedPicture: false);
        var (withPicture, withSku) = await ProductAsync(factory);
        var (mixed, mixedSku) = await ProductAsync(factory, withSeedPicture: false);
        using var admin = await AdminAsync(factory);
        byte[] zip = Zip(
            ($"{bareSku}_3.jpg", Jpg(500, 300)),
            ($"{bareSku}.JPG", Jpg(300, 300)),
            ($"{bareSku}-2.webp", Picture(SKEncodedImageFormat.Webp, 400, 300)),
            ($"photos/{withSku.ToLowerInvariant()}.png", Picture(SKEncodedImageFormat.Png, 320, 320)),
            ($"{mixedSku.ToLowerInvariant()}_2.png", Picture(SKEncodedImageFormat.Png, 330, 330)),
            ("photos/", []),
            ("__MACOSX/._x.jpg", [1, 2, 3]),
            (".DS_Store", [1]));

        var dry = await DataOf(await PostDryRun(admin, zip));
        (dry.GetProperty("committed").GetBoolean(), dry.GetProperty("toAdd").GetInt32(), dry.GetProperty("refused").GetInt32(),
            dry.GetProperty("ignored").GetInt32(), dry.GetProperty("productsChanged").GetInt32()).Should().Be((false, 5, 0, 3, 3));
        Entry(dry, $"{bareSku}.JPG").GetProperty("order").GetInt32().Should().Be(1);
        Entry(dry, $"{bareSku}-2.webp").GetProperty("order").GetInt32().Should().Be(2);
        StoredFiles().Should().BeEmpty("a dry run writes nothing");

        var done = await DataOf(await PostCommit(admin, zip));
        (done.GetProperty("committed").GetBoolean(), done.GetProperty("replayed").GetBoolean(), done.GetProperty("toAdd").GetInt32()).Should().Be((true, false, 5));

        (await WidthsAsync(factory, bare)).Should().Equal(300, 400, 500);
        (await WidthsAsync(factory, withPicture)).Should().Equal(320);
        (await WidthsAsync(factory, mixed)).Should().Equal(330);
        await using var db = Db(factory);
        (await db.ProductMedia.AsNoTracking().Where(m => m.ProductId == bare).OrderBy(m => m.Position).Select(m => m.Position).ToListAsync())
            .Should().Equal(0, 1, 2);
        (await db.ProductMedia.AsNoTracking().Where(m => m.ProductId == withPicture).OrderBy(m => m.Position).Select(m => m.StorageKey != null).ToListAsync())
            .Should().Equal(false, true);
        (await db.AuditLogs.AsNoTracking().CountAsync(a => a.Action == "catalog.images.imported")).Should().Be(3, "one row per product changed");
        (await db.AuditLogs.AsNoTracking().CountAsync(a => a.Action == "catalog.images.import_committed")).Should().Be(1);
        StoredFiles().Should().HaveCount(10, "each picture and its listing copy");
    }

    // ----- zip guards -----

    [PostgresFact]
    public async Task UnsafePaths_Symlink_NestedZip_AndNonPictures_AreRefusedPerEntry_WhileTheGoodPictureIsAdded()
    {
        var factory = Factory();
        var (product, sku) = await ProductAsync(factory, withSeedPicture: false);
        using var admin = await AdminAsync(factory);
        byte[] inner = Zip(("a.jpg", Jpg()));
        byte[] zip = Zip(
            ($"{sku}.jpg", Jpg()),
            ($"../../{sku}_2.jpg", Jpg(310, 310)),
            ($"..\\..\\{sku}_3.jpg", Jpg(320, 320)),
            ($"/etc/{sku}_4.jpg", Jpg(330, 330)),
            ($"C:/temp/{sku}_5.jpg", Jpg(340, 340)),
            ("nested.zip", inner),
            ("notes.txt", Encoding.ASCII.GetBytes("hello")),
            ("UNKNOWN-SKU-9.jpg", Jpg()));

        var report = await DataOf(await PostCommit(admin, zip));

        Code(report, $"../../{sku}_2.jpg").Should().Be("PATH_UNSAFE");
        Code(report, $"..\\..\\{sku}_3.jpg").Should().Be("PATH_UNSAFE");
        Code(report, $"/etc/{sku}_4.jpg").Should().Be("PATH_UNSAFE");
        Code(report, $"C:/temp/{sku}_5.jpg").Should().Be("PATH_UNSAFE");
        Code(report, "nested.zip").Should().Be("NESTED_ARCHIVE");
        Code(report, "notes.txt").Should().Be("NOT_A_PICTURE");
        Code(report, "UNKNOWN-SKU-9.jpg").Should().Be("UNKNOWN_SKU");
        Entry(report, $"{sku}.jpg").GetProperty("result").GetString().Should().Be("add");
        (await WidthsAsync(factory, product)).Should().Equal(300);
        StoredFiles().Should().HaveCount(2);
    }

    [PostgresFact]
    public async Task AHighlyCompressedPictureOver5MB_IsRefusedWhileInflating_AndNothingIsStored()
    {
        var factory = Factory();
        var (product, sku) = await ProductAsync(factory, withSeedPicture: false);
        using var admin = await AdminAsync(factory);
        byte[] png = Picture(SKEncodedImageFormat.Png, 300, 300);
        byte[] bomb = [.. png, .. new byte[8 * 1024 * 1024]];
        byte[] zip = Zip(($"{sku}.png", bomb));
        zip.Length.Should().BeLessThan(1024 * 1024, "the zip itself is small");

        var report = await DataOf(await PostCommit(admin, zip));

        Code(report, $"{sku}.png").Should().Be("FILE_TOO_LARGE");
        StoredFiles().Should().BeEmpty();
        (await RowsAsync(factory, product)).Should().Be(0);
    }

    [PostgresFact]
    public async Task TooMuchInflatedData_StopsTheWholeImportWith413_AndNothingIsAdded()
    {
        var factory = Factory();
        var files = new List<(string, byte[])>();
        var products = new List<Guid>();
        byte[] bomb = [.. Picture(SKEncodedImageFormat.Png, 300, 300), .. new byte[6 * 1024 * 1024]];
        for (int p = 0; p < 6; p++)
        {
            var (id, sku) = await ProductAsync(factory, withSeedPicture: false);
            products.Add(id);
            for (int n = 1; n <= 9; n++) files.Add(($"{sku}_{n}.png", bomb));
        }

        using var admin = await AdminAsync(factory);
        var response = await PostCommit(admin, Zip([.. files]));

        response.StatusCode.Should().Be(HttpStatusCode.RequestEntityTooLarge, await response.Content.ReadAsStringAsync());
        (await ErrorCodeOf(response)).Should().Be("ZIP_TOO_LARGE");
        StoredFiles().Should().BeEmpty();
        foreach (var id in products) (await RowsAsync(factory, id)).Should().Be(0);
    }

    [PostgresFact]
    public async Task MoreThan200Entries_ANonZip_AndAnEmptyFile_AreRefusedWith400()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);

        var many = Zip([.. Enumerable.Range(0, 201).Select(i => ($"f{i}.txt", new byte[] { 1 }))]);
        var response = await PostDryRun(admin, many);
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest, await response.Content.ReadAsStringAsync());
        (await response.Content.ReadAsStringAsync()).Should().Contain("more than 200");

        var ok = Zip([.. Enumerable.Range(0, 200).Select(i => ($"f{i}.txt", new byte[] { 1 }))]);
        var fine = await DataOf(await PostDryRun(admin, ok));
        fine.GetProperty("refused").GetInt32().Should().Be(200, "all are text files, each refused on its own");

        (await PostDryRun(admin, Encoding.ASCII.GetBytes("this is not a zip file, only some text to fill it up"))).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await PostDryRun(admin, [])).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PostAsync(DryRun, new MultipartFormDataContent())).StatusCode.Should().Be(HttpStatusCode.BadRequest, "no file field");
    }

    // ----- the single-upload refusals, now inside a zip -----

    [PostgresFact]
    public async Task ABadPicture_BlocksItsOwnProductOnly_NonPictureAndVirusAreRefused_AndNothingOfThatProductIsStored()
    {
        var factory = Factory();
        var (bad, badSku) = await ProductAsync(factory, withSeedPicture: false);
        var (virus, virusSku) = await ProductAsync(factory, withSeedPicture: false);
        var (good, goodSku) = await ProductAsync(factory, withSeedPicture: false);
        using var admin = await AdminAsync(factory);
        byte[] zip = Zip(
            ($"{badSku}.jpg", Jpg()),
            ($"{badSku}_2.jpg", Encoding.ASCII.GetBytes("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'><rect/></svg>")),
            ($"{virusSku}.png", [.. Picture(SKEncodedImageFormat.Png, 300, 300), .. Encoding.ASCII.GetBytes(Eicar)]),
            ($"{goodSku}.jpg", Jpg(350, 350)));

        var report = await DataOf(await PostCommit(admin, zip));

        Code(report, $"{badSku}_2.jpg").Should().Be("NOT_A_PICTURE");
        Code(report, $"{badSku}.jpg").Should().Be("PRODUCT_SKIPPED");
        Code(report, $"{virusSku}.png").Should().Be("VIRUS_FOUND");
        Entry(report, $"{goodSku}.jpg").GetProperty("result").GetString().Should().Be("add");
        (report.GetProperty("toAdd").GetInt32(), report.GetProperty("refused").GetInt32(), report.GetProperty("productsChanged").GetInt32()).Should().Be((1, 3, 1));
        (await RowsAsync(factory, bad)).Should().Be(0);
        (await RowsAsync(factory, virus)).Should().Be(0);
        (await WidthsAsync(factory, good)).Should().Equal(350);
        StoredFiles().Should().HaveCount(2, "only the good product's picture and its listing copy");
    }

    [PostgresFact]
    public async Task ADuplicatePicture_IsRefused_WhetherItIsAlreadyOnTheProductOrTwiceInTheZip()
    {
        var factory = Factory();
        var (product, sku) = await ProductAsync(factory, withSeedPicture: false);
        var (twice, twiceSku) = await ProductAsync(factory, withSeedPicture: false);
        using var admin = await AdminAsync(factory);
        byte[] same = Jpg(300, 300);
        (await DataOf(await PostCommit(admin, Zip(($"{sku}.jpg", same))))).GetProperty("toAdd").GetInt32().Should().Be(1);

        var report = await DataOf(await PostCommit(admin, Zip(($"{sku}_2.jpg", same), ($"{twiceSku}.jpg", same), ($"{twiceSku}_2.jpg", same))));

        Code(report, $"{sku}_2.jpg").Should().Be("IMAGE_EXISTS");
        Code(report, $"{twiceSku}_2.jpg").Should().Be("IMAGE_EXISTS");
        Code(report, $"{twiceSku}.jpg").Should().Be("PRODUCT_SKIPPED");
        (await RowsAsync(factory, product)).Should().Be(1);
        (await RowsAsync(factory, twice)).Should().Be(0);
    }

    [PostgresFact]
    public async Task AProductAlreadyAt12Pictures_RefusesMore_AndSoDoesAZipThatWouldPassTheLimit()
    {
        var factory = Factory();
        var (full, fullSku) = await ProductAsync(factory, withSeedPicture: false);
        var (nearly, nearlySku) = await ProductAsync(factory, withSeedPicture: false);
        using var admin = await AdminAsync(factory);
        byte[] first = Zip([.. Enumerable.Range(1, 12).Select(n => ($"{fullSku}_{n}.jpg", Jpg(300 + n, 300)))]);
        (await DataOf(await PostCommit(admin, first))).GetProperty("toAdd").GetInt32().Should().Be(12);

        var report = await DataOf(await PostCommit(admin, Zip(($"{fullSku}.jpg", Jpg(500, 500)))));
        Code(report, $"{fullSku}.jpg").Should().Be("PRODUCT_FULL");
        (await RowsAsync(factory, full)).Should().Be(12);

        var thirteen = await DataOf(await PostCommit(admin, Zip([.. Enumerable.Range(1, 13).Select(n => ($"{nearlySku}_{n}.jpg", Jpg(300 + n, 300)))])));
        thirteen.GetProperty("toAdd").GetInt32().Should().Be(0);
        Code(thirteen, $"{nearlySku}_1.jpg").Should().Be("PRODUCT_FULL");
        (await RowsAsync(factory, nearly)).Should().Be(0);
    }

    // ----- idempotency -----

    [PostgresFact]
    public async Task TheSameKeyAndZipAgain_ReplaysTheFirstReport_AnotherZipIs409_AndTheKeyIsRequired()
    {
        var factory = Factory();
        var (product, sku) = await ProductAsync(factory, withSeedPicture: false);
        using var admin = await AdminAsync(factory);
        byte[] zip = Zip(($"{sku}.jpg", Jpg()), ($"{sku}_2.jpg", Jpg(310, 310)));

        var first = await DataOf(await PostCommit(admin, zip, "import-key-0001"));
        first.GetProperty("replayed").GetBoolean().Should().BeFalse();
        var again = await DataOf(await PostCommit(admin, zip, "import-key-0001"));
        (again.GetProperty("replayed").GetBoolean(), again.GetProperty("toAdd").GetInt32(), again.GetProperty("refused").GetInt32()).Should().Be((true, 2, 0));
        (await RowsAsync(factory, product)).Should().Be(2, "nothing is added twice");

        var other = await PostCommit(admin, Zip(($"{sku}_3.jpg", Jpg(320, 320))), "import-key-0001");
        other.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await ErrorCodeOf(other)).Should().Be("IDEMPOTENCY_KEY_REUSED");
        (await RowsAsync(factory, product)).Should().Be(2);

        var request = new HttpRequestMessage(HttpMethod.Post, Commit) { Content = Form(zip) };
        (await admin.SendAsync(request)).StatusCode.Should().Be(HttpStatusCode.BadRequest, "no Idempotency-Key");
    }
}
