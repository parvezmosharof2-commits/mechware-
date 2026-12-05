using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Mechware.Domain.Catalog;
using Mechware.Domain.Identity;
using Mechware.Infrastructure.Identity;
using Mechware.Infrastructure.Persistence;
using Mechware.IntegrationTests.Identity;
using Mechware.IntegrationTests.Support;
using SkiaSharp;

namespace Mechware.IntegrationTests.Api;

/// <summary>
/// C10.4a product pictures through the real API: who may change them, the abuse gate (type by first bytes, names, size, pixels,
/// virus, scanner down), what is stored (our JPEG, no metadata), the gallery operations with their audit rows, and the public read.
/// After every refusal nothing is stored.
/// </summary>
public sealed class ProductImageUploadTests : IDisposable
{
    private const string AdminEmail = "admin@mechware.com.bd";
    private const string AdminPassword = "MechAdmin#2026!";
    private const string AdminSecret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    private const string StaffPassword = "Staff-Images#2026!";
    private const string StaffSecret = "KRUGS4ZANFZSAYJAMNXWIZJAMJQXGZJT";
    private const string Eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
    private static readonly TotpService Totp = new();

    private readonly string _storage = Path.Combine(Path.GetTempPath(), "mw-img-it-" + Guid.NewGuid().ToString("N"));
    private readonly List<DbBackedFactory> _factories = [];

    public void Dispose()
    {
        foreach (var f in _factories) f.Dispose();
        if (Directory.Exists(_storage)) Directory.Delete(_storage, recursive: true);
    }

    private DbBackedFactory Factory(params (string Key, string Value)[] extra)
    {
        var settings = new Dictionary<string, string> { ["Documents:LocalPath"] = _storage };
        foreach (var (key, value) in extra) settings[key] = value;
        var factory = new DbBackedFactory(settings: settings);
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

    /// <summary>A signed-in staff member of <paramref name="role"/> (two-factor on, as staff must have).</summary>
    private static async Task<HttpClient> StaffAsync(DbBackedFactory factory, string role)
    {
        factory.CreateClient().Dispose();
        var email = $"img.{Guid.NewGuid():N}"[..20] + "@mechware.com.bd";
        await using (var db = Db(factory))
        {
            var user = User.Create(email, null, IdentityTestKit.Hasher.HashPassword(StaffPassword), "Images " + role, "en");
            user.VerifyEmail(DateTime.UtcNow);
            user.AssignRole(Guid.NewGuid(), role);
            user.ConfigureTwoFactorSecret(TwoFactorSecrets.SealSecret(user.Id, StaffSecret), TwoFactorSecrets.SealRecoveryCodes(user.Id, "[]"), DateTime.UtcNow);
            user.EnableTwoFactor(DateTime.UtcNow);
            db.Users.Add(user);
            await db.SaveChangesAsync();
        }

        return await LoginAsync(factory, email, StaffPassword, StaffSecret);
    }

    private static async Task<(Guid Id, string Slug)> PublishedProductAsync(DbBackedFactory factory)
    {
        await using var db = Db(factory);
        var seeded = await CatalogTestData.SeedVariantAsync(db, onHand: 5);
        var slug = await db.Products.AsNoTracking().Where(p => p.Id == seeded.ProductId).Select(p => p.Slug).SingleAsync();
        return (seeded.ProductId, slug);
    }

    /// <summary>A real picture: a red square in the top-left corner on blue.</summary>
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

    /// <summary>A JPEG carrying a comment segment with a fake GPS position right after its start marker.</summary>
    private static byte[] JpegWithSecret(int width, int height)
    {
        byte[] jpeg = Picture(SKEncodedImageFormat.Jpeg, width, height);
        byte[] text = Encoding.ASCII.GetBytes("GPS 23.8103N 90.4125E owner-phone-01711");
        return [0xFF, 0xD8, 0xFF, 0xFE, (byte)((text.Length + 2) >> 8), (byte)(text.Length + 2), .. text, .. jpeg[2..]];
    }

    private static MultipartFormDataContent Form(string? fileName, byte[]? bytes, string claimedType = "image/jpeg")
    {
        var form = new MultipartFormDataContent();
        if (bytes is not null)
        {
            var file = new ByteArrayContent(bytes);
            file.Headers.ContentType = MediaTypeHeaderValue.Parse(claimedType);
            form.Add(file, "file", fileName ?? "x.jpg");
        }

        return form;
    }

    private static string Url(Guid product, string tail = "") => $"/api/v1/admin/products/{product}/images{tail}";

    private string[] StoredFiles() =>
        Directory.Exists(_storage) ? Directory.GetFiles(_storage, "*", SearchOption.AllDirectories) : [];

    private static async Task<int> UploadedRowsAsync(DbBackedFactory factory, Guid product)
    {
        await using var db = Db(factory);
        return await db.ProductMedia.CountAsync(m => m.ProductId == product && m.StorageKey != null);
    }

    private static async Task<string> ErrorCodeOf(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return doc.RootElement.GetProperty("error").GetProperty("code").GetString()!;
    }

    private static async Task<Guid> UploadAsync(HttpClient admin, Guid product, byte[] bytes, string name = "photo.jpg")
    {
        var response = await admin.PostAsync(Url(product), Form(name, bytes));
        response.StatusCode.Should().Be(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return doc.RootElement.GetProperty("data").GetProperty("id").GetGuid();
    }

    private static async Task<List<Guid>> OrderAsync(HttpClient admin, Guid product)
    {
        using var doc = JsonDocument.Parse(await admin.GetStringAsync(Url(product)));
        return [.. doc.RootElement.GetProperty("data").EnumerateArray().Select(i => i.GetProperty("id").GetGuid())];
    }

    // ----- who may change pictures -----

    [PostgresFact]
    public async Task Anonymous_Gets401_ABuyerAndSupportStaff_Get403_OnEveryStaffEndpoint()
    {
        var factory = Factory();
        var (product, _) = await PublishedProductAsync(factory);
        var image = Guid.NewGuid();
        (HttpMethod Method, string Path, Func<HttpContent?> Body)[] endpoints =
        [
            (HttpMethod.Get, Url(product), () => null),
            (HttpMethod.Post, Url(product), () => Form("a.png", Picture(SKEncodedImageFormat.Png, 300, 300), "image/png")),
            (HttpMethod.Put, Url(product, "/order"), () => JsonContent.Create(new { order = new[] { image } })),
            (HttpMethod.Post, Url(product, $"/{image}/main"), () => null),
            (HttpMethod.Put, Url(product, $"/{image}/alt"), () => JsonContent.Create(new { altEn = "x" })),
            (HttpMethod.Delete, Url(product, $"/{image}"), () => null),
            (HttpMethod.Get, Url(product, $"/{image}/file"), () => null)
        ];

        using var anonymous = factory.CreateClient();
        foreach (var e in endpoints)
            (await anonymous.SendAsync(new HttpRequestMessage(e.Method, e.Path) { Content = e.Body() })).StatusCode.Should().Be(HttpStatusCode.Unauthorized, e.Path);

        using var buyer = factory.CreateClient();
        var login = await buyer.PostAsJsonAsync("/api/v1/auth/login", new { identifier = "buyer@mechware.com.bd", password = "BuyerPass#2026!" });
        using (var doc = JsonDocument.Parse(await login.Content.ReadAsStringAsync()))
            buyer.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", doc.RootElement.GetProperty("data").GetProperty("accessToken").GetString());
        using var support = await StaffAsync(factory, Permissions.Roles.Support);
        foreach (var client in new[] { buyer, support })
            foreach (var e in endpoints)
                (await client.SendAsync(new HttpRequestMessage(e.Method, e.Path) { Content = e.Body() })).StatusCode.Should().Be(HttpStatusCode.Forbidden, e.Path);

        StoredFiles().Should().BeEmpty();
        (await UploadedRowsAsync(factory, product)).Should().Be(0);
    }

    // ----- the good path -----

    [PostgresAndRedisFact]
    public async Task AValidPicture_IsReencodedWithoutMetadata_Listed_OnTheProductPage_AndServedPubliclyWithLongCache()
    {
        var factory = Factory();
        var (product, slug) = await PublishedProductAsync(factory);
        using var admin = await AdminAsync(factory);
        byte[] upload = JpegWithSecret(2400, 1200);
        Encoding.ASCII.GetString(upload).Should().Contain("23.8103N");

        var response = await admin.PostAsync(Url(product), Form("Front view.JPG", upload));

        response.StatusCode.Should().Be(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
        string body = await response.Content.ReadAsStringAsync();
        body.Should().NotContain("storageKey").And.NotContain(_storage.Replace("\\", "\\\\"), "where it is kept is not told");
        using var created = JsonDocument.Parse(body);
        var data = created.RootElement.GetProperty("data");
        var id = data.GetProperty("id").GetGuid();
        (data.GetProperty("position").GetInt32(), data.GetProperty("isMain").GetBoolean(), data.GetProperty("uploaded").GetBoolean()).Should().Be((1, false, true));
        (data.GetProperty("width").GetInt32(), data.GetProperty("height").GetInt32()).Should().Be((2000, 1000), "the longest edge is cut to 2000 px");
        data.GetProperty("altEn").GetString().Should().Be("Test Product", "the alt text starts as the product title");
        data.GetProperty("altBn").GetString().Should().Be("টেস্ট পণ্য");

        var files = StoredFiles();
        files.Should().HaveCount(2);
        files.Should().Contain(f => f.Replace('\\', '/').EndsWith($"products/{product:N}/images/{id:N}.jpg"));
        files.Should().Contain(f => f.Replace('\\', '/').EndsWith($"products/{product:N}/images/{id:N}-thumb.jpg"));
        foreach (var f in files) Encoding.ASCII.GetString(await File.ReadAllBytesAsync(f)).Should().NotContain("23.8103N").And.NotContain("owner-phone");

        (await OrderAsync(admin, product)).Should().HaveCount(2).And.EndWith(id);

        await using (var db = Db(factory))
            (await db.AuditLogs.AsNoTracking().CountAsync(a => a.Action == "catalog.image.added" && a.EntityId == product.ToString())).Should().Be(1);

        using var anonymous = factory.CreateClient();
        using var page = JsonDocument.Parse(await anonymous.GetStringAsync($"/api/v1/storefront/products/{slug}"));
        var media = page.RootElement.GetProperty("data").GetProperty("media").EnumerateArray().ToList();
        media.Should().HaveCount(2);
        media[1].GetProperty("url").GetString().Should().Be($"/api/v1/storefront/product-images/{id:N}");
        media[1].GetProperty("thumbUrl").GetString().Should().Be($"/api/v1/storefront/product-images/{id:N}/thumb");
        media[1].GetProperty("altBn").GetString().Should().Be("টেস্ট পণ্য");

        var image = await anonymous.GetAsync($"/api/v1/storefront/product-images/{id:N}");
        image.StatusCode.Should().Be(HttpStatusCode.OK);
        image.Content.Headers.ContentType!.MediaType.Should().Be("image/jpeg");
        image.Headers.GetValues("X-Content-Type-Options").Should().Contain("nosniff");
        image.Headers.GetValues("Cross-Origin-Resource-Policy").Should().Equal("cross-origin");
        image.Headers.CacheControl!.Public.Should().BeTrue();
        image.Headers.CacheControl.MaxAge.Should().Be(TimeSpan.FromDays(365));
        byte[] served = await image.Content.ReadAsByteArrayAsync();
        served[..3].Should().Equal(0xFF, 0xD8, 0xFF);

        var thumb = await anonymous.GetAsync($"/api/v1/storefront/product-images/{id:N}/thumb");
        thumb.StatusCode.Should().Be(HttpStatusCode.OK);
        using (var decoded = SKBitmap.Decode(await thumb.Content.ReadAsByteArrayAsync()))
            (decoded.Width, decoded.Height).Should().Be((480, 240));

        (await anonymous.GetAsync($"/api/v1/storefront/product-images/{Guid.NewGuid():N}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [PostgresFact]
    public async Task PngAndWebp_AreAccepted_AndStoredAsJpeg_AndTheSamePictureTwiceIsA409()
    {
        var factory = Factory();
        var (product, _) = await PublishedProductAsync(factory);
        using var admin = await AdminAsync(factory);

        await UploadAsync(admin, product, Picture(SKEncodedImageFormat.Png, 400, 300), "a.png");
        await UploadAsync(admin, product, Picture(SKEncodedImageFormat.Webp, 300, 400), "b.webp");
        byte[] pasted = Picture(SKEncodedImageFormat.Png, 250, 250);
        await UploadAsync(admin, product, pasted, "image");   // no extension: a pasted picture

        var again = await admin.PostAsync(Url(product), Form("again.png", pasted, "image/png"));
        again.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await ErrorCodeOf(again)).Should().Be("IMAGE_EXISTS");

        StoredFiles().Should().HaveCount(6).And.OnlyContain(f => f.EndsWith(".jpg"));
        (await UploadedRowsAsync(factory, product)).Should().Be(3);
    }

    // ----- refusals: nothing is stored -----

    [PostgresFact]
    public async Task AFileThatIsNotAnAcceptedPicture_IsRefusedWith400_AndNothingIsStored()
    {
        var factory = Factory();
        var (product, _) = await PublishedProductAsync(factory);
        using var admin = await AdminAsync(factory);
        byte[] png = Picture(SKEncodedImageFormat.Png, 300, 300);

        foreach (var (name, bytes, claimed, reason) in new (string, byte[], string, string)[]
        {
            ("logo.svg", Encoding.ASCII.GetBytes("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'><rect/></svg>"), "image/svg+xml", "Only JPEG, PNG or WebP"),
            ("logo.jpg", Encoding.ASCII.GetBytes("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'><rect/></svg>"), "image/jpeg", "Only JPEG, PNG or WebP"),
            ("fake.jpg", Encoding.ASCII.GetBytes("this is not a picture at all, only text"), "image/jpeg", "Only JPEG, PNG or WebP"),
            ("setup.png", Encoding.ASCII.GetBytes("MZ\u0090\0\u0003\0\0\0\u0004\0\0\0ÿÿ"), "image/png", "Only JPEG, PNG or WebP"),
            ("anim.gif", Encoding.ASCII.GetBytes("GIF89a\u0001\0\u0001\0\0\0\0;"), "image/gif", "Only JPEG, PNG or WebP"),
            ("page.jpg", Encoding.ASCII.GetBytes("<html><script>alert(document.cookie)</script></html>"), "image/jpeg", "Only JPEG, PNG or WebP"),
            ("junk.png", [.. Encoding.ASCII.GetBytes("<script>x</script>"), .. png], "image/png", "Only JPEG, PNG or WebP"),
            ("wrong.jpg", png, "image/jpeg", "does not match"),
            ("double.png.svg", png, "image/png", "does not match"),
            ("run.png.exe", png, "image/png", "does not match"),
            ("small.png", Picture(SKEncodedImageFormat.Png, 199, 400), "image/png", "too small"),
            ("wide.png", Picture(SKEncodedImageFormat.Png, 6001, 300), "image/png", "too big"),
            ("cut.jpg", [0xFF, 0xD8, 0xFF, 0xE0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0], "image/jpeg", "could not be read"),
            ("empty.jpg", [], "image/jpeg", "empty"),
        })
        {
            var response = await admin.PostAsync(Url(product), Form(name, bytes, claimed));
            response.StatusCode.Should().Be(HttpStatusCode.BadRequest, $"{name}: {await response.Content.ReadAsStringAsync()}");
            (await response.Content.ReadAsStringAsync()).Should().Contain(reason, name);
        }

        (await admin.PostAsync(Url(product), new MultipartFormDataContent())).StatusCode.Should().Be(HttpStatusCode.BadRequest, "no file field");
        StoredFiles().Should().BeEmpty();
        (await UploadedRowsAsync(factory, product)).Should().Be(0);
    }

    [PostgresFact]
    public async Task APictureOver5MB_IsRefusedWith413_AndNothingIsStored()
    {
        var factory = Factory();
        var (product, _) = await PublishedProductAsync(factory);
        using var admin = await AdminAsync(factory);
        byte[] png = Picture(SKEncodedImageFormat.Png, 300, 300);
        byte[] over = [.. png, .. new byte[ProductImageRules.MaxUploadBytes - png.Length + 1]];

        var response = await admin.PostAsync(Url(product), Form("big.png", over, "image/png"));

        response.StatusCode.Should().Be(HttpStatusCode.RequestEntityTooLarge, await response.Content.ReadAsStringAsync());
        StoredFiles().Should().BeEmpty();
        (await UploadedRowsAsync(factory, product)).Should().Be(0);
    }

    [PostgresFact]
    public async Task AVirus_IsRefused_EvenBehindAValidPicture_AndNothingIsStored()
    {
        var factory = Factory();
        var (product, _) = await PublishedProductAsync(factory);
        using var admin = await AdminAsync(factory);

        foreach (var (name, bytes) in new (string, byte[])[]
        {
            ("tail.png", [.. Picture(SKEncodedImageFormat.Png, 300, 300), .. Encoding.ASCII.GetBytes(Eicar)]),
            ("tail.jpg", [.. Picture(SKEncodedImageFormat.Jpeg, 300, 300), .. new byte[70_000], .. Encoding.ASCII.GetBytes(Eicar)])
        })
        {
            var response = await admin.PostAsync(Url(product), Form(name, bytes));
            response.StatusCode.Should().Be(HttpStatusCode.BadRequest, name);
            (await response.Content.ReadAsStringAsync()).Should().Contain("virus");
        }

        StoredFiles().Should().BeEmpty();
        (await UploadedRowsAsync(factory, product)).Should().Be(0);
    }

    [PostgresFact]
    public async Task WhenTheScannerIsDown_NothingIsAccepted_And503IsAnswered()
    {
        int closedPort;
        using (var probe = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0)) { probe.Start(); closedPort = ((IPEndPoint)probe.LocalEndpoint).Port; }
        var factory = Factory(("Antivirus:Host", "127.0.0.1"), ("Antivirus:Port", closedPort.ToString()), ("Antivirus:TimeoutSeconds", "2"));
        var (product, _) = await PublishedProductAsync(factory);
        using var admin = await AdminAsync(factory);

        var response = await admin.PostAsync(Url(product), Form("ok.png", Picture(SKEncodedImageFormat.Png, 300, 300), "image/png"));

        response.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable, await response.Content.ReadAsStringAsync());
        (await ErrorCodeOf(response)).Should().Be("SCAN_UNAVAILABLE");
        StoredFiles().Should().BeEmpty("an unscanned file is never kept");
        (await UploadedRowsAsync(factory, product)).Should().Be(0);
    }

    // ----- the gallery -----

    [PostgresAndRedisFact]
    public async Task Reorder_SetMain_AltText_AndDelete_AreSavedAudited_AndShownOnTheProductPage()
    {
        var factory = Factory();
        var (product, slug) = await PublishedProductAsync(factory);
        using var admin = await AdminAsync(factory);
        var seeded = (await OrderAsync(admin, product)).Single();
        var a = await UploadAsync(admin, product, Picture(SKEncodedImageFormat.Png, 300, 300), "a.png");
        var b = await UploadAsync(admin, product, Picture(SKEncodedImageFormat.Png, 301, 300), "b.png");

        (await admin.PostAsync(Url(product, $"/{b}/main"), null)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await OrderAsync(admin, product)).Should().Equal(b, seeded, a);

        (await admin.PutAsJsonAsync(Url(product, "/order"), new { order = new[] { a, b, seeded } })).StatusCode.Should().Be(HttpStatusCode.OK);
        (await OrderAsync(admin, product)).Should().Equal(a, b, seeded);
        (await admin.PutAsJsonAsync(Url(product, "/order"), new { order = new[] { a, b } })).StatusCode.Should().Be(HttpStatusCode.BadRequest, "every picture once");
        (await admin.PutAsJsonAsync(Url(product, "/order"), new { order = new[] { a, a, b } })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PostAsync(Url(product, $"/{Guid.NewGuid()}/main"), null)).StatusCode.Should().Be(HttpStatusCode.NotFound);

        var alt = await admin.PutAsJsonAsync(Url(product, $"/{a}/alt"), new { altEn = "  Drive, front view ", altBn = "ড্রাইভ, সামনে থেকে" });
        alt.StatusCode.Should().Be(HttpStatusCode.OK, await alt.Content.ReadAsStringAsync());
        (await admin.PutAsJsonAsync(Url(product, $"/{a}/alt"), new { altEn = "   ", altBn = "x" })).StatusCode.Should().Be(HttpStatusCode.BadRequest);

        using var anonymous = factory.CreateClient();
        using (var page = JsonDocument.Parse(await anonymous.GetStringAsync($"/api/v1/storefront/products/{slug}")))
        {
            var first = page.RootElement.GetProperty("data").GetProperty("media").EnumerateArray().First();
            first.GetProperty("url").GetString().Should().Be($"/api/v1/storefront/product-images/{a:N}");
            (first.GetProperty("alt").GetString(), first.GetProperty("altBn").GetString()).Should().Be(("Drive, front view", "ড্রাইভ, সামনে থেকে"));
        }

        (await admin.DeleteAsync(Url(product, $"/{a}"))).StatusCode.Should().Be(HttpStatusCode.NoContent);
        StoredFiles().Should().HaveCount(2).And.NotContain(f => f.Contains($"{a:N}"));
        (await anonymous.GetAsync($"/api/v1/storefront/product-images/{a:N}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await admin.DeleteAsync(Url(product, $"/{seeded}"))).StatusCode.Should().Be(HttpStatusCode.NoContent, "a URL-only picture can be removed too");

        var last = await admin.DeleteAsync(Url(product, $"/{b}"));
        last.StatusCode.Should().Be(HttpStatusCode.Conflict, "a published product keeps one picture");
        (await ErrorCodeOf(last)).Should().Be("LAST_IMAGE");
        (await OrderAsync(admin, product)).Should().Equal(b);

        await using var db = Db(factory);
        var actions = await db.AuditLogs.AsNoTracking().Where(x => x.EntityId == product.ToString() && x.Action.StartsWith("catalog.image."))
            .Select(x => x.Action).ToListAsync();
        actions.Should().BeEquivalentTo(["catalog.image.added", "catalog.image.added", "catalog.image.reordered", "catalog.image.reordered",
            "catalog.image.alt_changed", "catalog.image.removed", "catalog.image.removed"]);
    }

    [PostgresFact]
    public async Task APictureOfAnUnpublishedProduct_IsNotPublic_ButStaffCanSeeIt()
    {
        var factory = Factory();
        var (product, _) = await PublishedProductAsync(factory);
        using var admin = await AdminAsync(factory);
        var id = await UploadAsync(admin, product, Picture(SKEncodedImageFormat.Png, 300, 300), "a.png");
        await using (var db = Db(factory))
            await db.Products.Where(p => p.Id == product).ExecuteUpdateAsync(s => s.SetProperty(p => p.Status, ProductStatus.Draft));

        using var anonymous = factory.CreateClient();
        (await anonymous.GetAsync($"/api/v1/storefront/product-images/{id:N}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await anonymous.GetAsync($"/api/v1/storefront/product-images/{id:N}/thumb")).StatusCode.Should().Be(HttpStatusCode.NotFound);

        var staff = await admin.GetAsync(Url(product, $"/{id}/file?thumb=true"));
        staff.StatusCode.Should().Be(HttpStatusCode.OK);
        staff.Content.Headers.ContentType!.MediaType.Should().Be("image/jpeg");
        staff.Headers.CacheControl!.NoStore.Should().BeTrue();
        (await admin.GetAsync(Url(Guid.NewGuid(), $"/{id}/file"))).StatusCode.Should().Be(HttpStatusCode.NotFound, "the picture belongs to another product");
    }
}
