using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Mechware.Domain.Catalog;
using Mechware.Domain.Content;
using Mechware.Domain.Identity;
using Mechware.Infrastructure.Identity;
using Mechware.Infrastructure.Persistence;
using Mechware.IntegrationTests.Identity;
using Mechware.IntegrationTests.Support;
using SkiaSharp;

namespace Mechware.IntegrationTests.Api;

/// <summary>
/// The company profile's photo ribbon through the real API: who may change it (<c>content.manage</c>), the product-picture gate
/// (type by first bytes, names, size, pixels, virus, scanner down) plus the English description, the 60-photo limit, what is stored
/// (our JPEG, no metadata), order / description / removal with their audit rows, and the public read. After every refusal nothing
/// is stored.
/// </summary>
public sealed class ShowcasePhotoTests : IDisposable
{
    private const string AdminEmail = "admin@mechware.com.bd";
    private const string AdminPassword = "MechAdmin#2026!";
    private const string AdminSecret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    private const string StaffPassword = "Staff-Showcase#2026!";
    private const string StaffSecret = "KRUGS4ZANFZSAYJAMNXWIZJAMJQXGZJT";
    private const string Eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
    private const string AdminUrl = "/api/v1/admin/company-profile/photos";
    private const string PublicUrl = "/api/v1/storefront/company-profile/photos";
    private static readonly TotpService Totp = new();

    private readonly string _storage = Path.Combine(Path.GetTempPath(), "mw-showcase-it-" + Guid.NewGuid().ToString("N"));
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
        var email = $"sc.{Guid.NewGuid():N}"[..20] + "@mechware.com.bd";
        await using (var db = Db(factory))
        {
            var user = User.Create(email, null, IdentityTestKit.Hasher.HashPassword(StaffPassword), "Showcase " + role, "en");
            user.VerifyEmail(DateTime.UtcNow);
            user.AssignRole(Guid.NewGuid(), role);
            user.ConfigureTwoFactorSecret(TwoFactorSecrets.SealSecret(user.Id, StaffSecret), TwoFactorSecrets.SealRecoveryCodes(user.Id, "[]"), DateTime.UtcNow);
            user.EnableTwoFactor(DateTime.UtcNow);
            db.Users.Add(user);
            await db.SaveChangesAsync();
        }

        return await LoginAsync(factory, email, StaffPassword, StaffSecret);
    }

    /// <summary>A real picture: a red square in the top-left corner on a colour that differs per <paramref name="seed"/>.</summary>
    private static byte[] Picture(SKEncodedImageFormat format, int width, int height, byte seed = 0)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(new SKColor(seed, 0, 255));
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

    private static MultipartFormDataContent Form(string? fileName, byte[]? bytes, string? altEn = "Lathe in the workshop", string? altBn = null,
        string claimedType = "image/jpeg")
    {
        var form = new MultipartFormDataContent();
        if (bytes is not null)
        {
            var file = new ByteArrayContent(bytes);
            file.Headers.ContentType = MediaTypeHeaderValue.Parse(claimedType);
            form.Add(file, "file", fileName ?? "x.jpg");
        }

        if (altEn is not null) form.Add(new StringContent(altEn), "altEn");
        if (altBn is not null) form.Add(new StringContent(altBn), "altBn");
        return form;
    }

    private string[] StoredFiles() =>
        Directory.Exists(_storage) ? Directory.GetFiles(_storage, "*", SearchOption.AllDirectories) : [];

    private static async Task<int> RowsAsync(DbBackedFactory factory)
    {
        await using var db = Db(factory);
        return await db.ShowcasePhotos.CountAsync();
    }

    private static async Task<string> ErrorCodeOf(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return doc.RootElement.GetProperty("error").GetProperty("code").GetString()!;
    }

    private static async Task<Guid> UploadAsync(HttpClient admin, byte[] bytes, string name = "photo.png", string altEn = "Lathe in the workshop")
    {
        var response = await admin.PostAsync(AdminUrl, Form(name, bytes, altEn, claimedType: "image/png"));
        response.StatusCode.Should().Be(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return doc.RootElement.GetProperty("data").GetProperty("id").GetGuid();
    }

    private static async Task<List<Guid>> IdsAsync(HttpClient client, string url)
    {
        using var doc = JsonDocument.Parse(await client.GetStringAsync(url));
        return [.. doc.RootElement.GetProperty("data").EnumerateArray().Select(i => i.GetProperty("id").GetGuid())];
    }

    // ----- who may change the ribbon -----

    [PostgresFact]
    public async Task Anonymous_Gets401_ABuyerSupportAndFinance_Get403_OnEveryAdminRoute()
    {
        var factory = Factory();
        var photo = Guid.NewGuid();
        (HttpMethod Method, string Path, Func<HttpContent?> Body)[] endpoints =
        [
            (HttpMethod.Get, AdminUrl, () => null),
            (HttpMethod.Post, AdminUrl, () => Form("a.png", Picture(SKEncodedImageFormat.Png, 300, 300), claimedType: "image/png")),
            (HttpMethod.Put, $"{AdminUrl}/order", () => JsonContent.Create(new { order = new[] { photo } })),
            (HttpMethod.Put, $"{AdminUrl}/{photo}/alt", () => JsonContent.Create(new { altEn = "x" })),
            (HttpMethod.Delete, $"{AdminUrl}/{photo}", () => null),
            (HttpMethod.Get, $"{AdminUrl}/{photo}/file", () => null)
        ];

        using var anonymous = factory.CreateClient();
        foreach (var e in endpoints)
            (await anonymous.SendAsync(new HttpRequestMessage(e.Method, e.Path) { Content = e.Body() })).StatusCode.Should().Be(HttpStatusCode.Unauthorized, e.Path);

        using var buyer = factory.CreateClient();
        var login = await buyer.PostAsJsonAsync("/api/v1/auth/login", new { identifier = "buyer@mechware.com.bd", password = "BuyerPass#2026!" });
        using (var doc = JsonDocument.Parse(await login.Content.ReadAsStringAsync()))
            buyer.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", doc.RootElement.GetProperty("data").GetProperty("accessToken").GetString());
        using var support = await StaffAsync(factory, Permissions.Roles.Support);
        using var finance = await StaffAsync(factory, Permissions.Roles.Finance);
        foreach (var client in new[] { buyer, support, finance })
            foreach (var e in endpoints)
                (await client.SendAsync(new HttpRequestMessage(e.Method, e.Path) { Content = e.Body() })).StatusCode.Should().Be(HttpStatusCode.Forbidden, e.Path);

        StoredFiles().Should().BeEmpty();
        (await RowsAsync(factory)).Should().Be(0);
    }

    // ----- the good path -----

    [PostgresFact]
    public async Task AValidPhoto_IsReencodedWithoutMetadata_Listed_AndServedPubliclyWithLongCache()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        byte[] upload = JpegWithSecret(2400, 1200);
        Encoding.ASCII.GetString(upload).Should().Contain("23.8103N");

        var response = await admin.PostAsync(AdminUrl, Form("Shop floor.JPG", upload, "  CNC panel,\r\n close up ", " সিএনসি প্যানেল "));

        response.StatusCode.Should().Be(HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
        string body = await response.Content.ReadAsStringAsync();
        body.Should().NotContain("Key").And.NotContain("sha256").And.NotContain(_storage.Replace("\\", "\\\\"), "where it is kept is not told");
        using var created = JsonDocument.Parse(body);
        var data = created.RootElement.GetProperty("data");
        var id = data.GetProperty("id").GetGuid();
        response.Headers.Location!.ToString().Should().Be($"{AdminUrl}/{id}");
        (data.GetProperty("width").GetInt32(), data.GetProperty("height").GetInt32()).Should().Be((2000, 1000), "the longest edge is cut to 2000 px");
        (data.GetProperty("altEn").GetString(), data.GetProperty("altBn").GetString()).Should().Be(("CNC panel, close up", "সিএনসি প্যানেল"));
        data.GetProperty("sortOrder").GetInt32().Should().Be(0);
        data.GetProperty("url").GetString().Should().Be($"{PublicUrl}/{id:N}");
        data.GetProperty("thumbUrl").GetString().Should().Be($"{PublicUrl}/{id:N}/thumb");
        data.GetProperty("createdAtUtc").GetDateTime().Should().BeCloseTo(DateTime.UtcNow, TimeSpan.FromMinutes(2));

        var files = StoredFiles();
        files.Should().HaveCount(2);
        files.Should().Contain(f => f.Replace('\\', '/').EndsWith($"content/company-profile/{id:N}.jpg"));
        files.Should().Contain(f => f.Replace('\\', '/').EndsWith($"content/company-profile/{id:N}-thumb.jpg"));
        foreach (var f in files) Encoding.ASCII.GetString(await File.ReadAllBytesAsync(f)).Should().NotContain("23.8103N").And.NotContain("owner-phone");

        (await IdsAsync(admin, AdminUrl)).Should().Equal(id);

        await using (var db = Db(factory))
        {
            var row = await db.ShowcasePhotos.AsNoTracking().SingleAsync();
            row.CreatedBy.Should().NotBeNull("the uploader is kept");
            (await db.AuditLogs.AsNoTracking().CountAsync(a => a.Action == "content.photo.added" && a.EntityId == id.ToString())).Should().Be(1);
        }

        using var anonymous = factory.CreateClient();
        var list = await anonymous.GetAsync(PublicUrl);
        list.StatusCode.Should().Be(HttpStatusCode.OK);
        list.Headers.CacheControl!.Public.Should().BeTrue();
        list.Headers.CacheControl.MaxAge.Should().Be(TimeSpan.FromSeconds(60));
        using (var doc = JsonDocument.Parse(await list.Content.ReadAsStringAsync()))
        {
            var item = doc.RootElement.GetProperty("data").EnumerateArray().Single();
            item.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(["id", "altEn", "altBn", "width", "height", "url", "thumbUrl"]);
            item.GetProperty("url").GetString().Should().Be($"{PublicUrl}/{id:N}");
        }

        var image = await anonymous.GetAsync($"{PublicUrl}/{id:N}");
        image.StatusCode.Should().Be(HttpStatusCode.OK);
        image.Content.Headers.ContentType!.MediaType.Should().Be("image/jpeg");
        image.Headers.GetValues("X-Content-Type-Options").Should().Contain("nosniff");
        image.Headers.GetValues("Cross-Origin-Resource-Policy").Should().Equal("cross-origin");
        image.Headers.CacheControl!.Public.Should().BeTrue();
        image.Headers.CacheControl.MaxAge.Should().Be(TimeSpan.FromDays(365));
        (await image.Content.ReadAsByteArrayAsync())[..3].Should().Equal(0xFF, 0xD8, 0xFF);

        var thumb = await anonymous.GetAsync($"{PublicUrl}/{id:N}/thumb");
        thumb.StatusCode.Should().Be(HttpStatusCode.OK);
        using (var decoded = SKBitmap.Decode(await thumb.Content.ReadAsByteArrayAsync()))
            (decoded.Width, decoded.Height).Should().Be((480, 240));

        var staff = await admin.GetAsync($"{AdminUrl}/{id}/file?thumb=true");
        staff.StatusCode.Should().Be(HttpStatusCode.OK);
        staff.Content.Headers.ContentType!.MediaType.Should().Be("image/jpeg");
        staff.Headers.CacheControl!.NoStore.Should().BeTrue();
        staff.Headers.CacheControl.Private.Should().BeTrue();

        (await anonymous.GetAsync($"{PublicUrl}/{Guid.NewGuid():N}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await admin.GetAsync($"{AdminUrl}/{Guid.NewGuid()}/file")).StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    // ----- refusals: nothing is stored -----

    [PostgresFact]
    public async Task AFileThatIsNotAnAcceptedPicture_OrNoEnglishDescription_IsRefusedWith400_AndNothingIsStored()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        byte[] png = Picture(SKEncodedImageFormat.Png, 300, 300);

        foreach (var (name, bytes, altEn, altBn, reason) in new (string, byte[], string?, string?, string)[]
        {
            ("logo.svg", Encoding.ASCII.GetBytes("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'><rect/></svg>"), "x", null, "Only JPEG, PNG or WebP"),
            ("page.jpg", Encoding.ASCII.GetBytes("<html><script>alert(document.cookie)</script></html>"), "x", null, "Only JPEG, PNG or WebP"),
            ("anim.gif", Encoding.ASCII.GetBytes("GIF89a\u0001\0\u0001\0\0\0\0;"), "x", null, "Only JPEG, PNG or WebP"),
            ("wrong.jpg", png, "x", null, "does not match"),
            ("run.png.exe", png, "x", null, "does not match"),
            ("small.png", Picture(SKEncodedImageFormat.Png, 199, 400), "x", null, "too small"),
            ("empty.jpg", [], "x", null, "empty"),
            ("ok.png", png, null, null, "English"),
            ("ok.png", png, "   ", "বাংলা", "English"),
            ("ok.png", png, new string('a', 201), null, "200"),
            ("ok.png", png, "x", new string('b', 201), "200"),
        })
        {
            var response = await admin.PostAsync(AdminUrl, Form(name, bytes, altEn, altBn, "image/png"));
            response.StatusCode.Should().Be(HttpStatusCode.BadRequest, $"{name}: {await response.Content.ReadAsStringAsync()}");
            (await response.Content.ReadAsStringAsync()).Should().Contain(reason, name);
        }

        (await admin.PostAsync(AdminUrl, Form(null, null))).StatusCode.Should().Be(HttpStatusCode.BadRequest, "no file field");
        StoredFiles().Should().BeEmpty();
        (await RowsAsync(factory)).Should().Be(0);
    }

    [PostgresFact]
    public async Task APictureOver5MB_IsRefusedWith413_AndNothingIsStored()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        byte[] png = Picture(SKEncodedImageFormat.Png, 300, 300);
        byte[] over = [.. png, .. new byte[ProductImageRules.MaxUploadBytes - png.Length + 1]];

        var response = await admin.PostAsync(AdminUrl, Form("big.png", over, claimedType: "image/png"));

        response.StatusCode.Should().Be(HttpStatusCode.RequestEntityTooLarge, await response.Content.ReadAsStringAsync());
        StoredFiles().Should().BeEmpty();
        (await RowsAsync(factory)).Should().Be(0);
    }

    [PostgresFact]
    public async Task TheSamePhotoTwice_IsA409()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        byte[] png = Picture(SKEncodedImageFormat.Png, 300, 300);
        await UploadAsync(admin, png, "a.png");

        var again = await admin.PostAsync(AdminUrl, Form("again.png", png, claimedType: "image/png"));

        again.StatusCode.Should().Be(HttpStatusCode.Conflict, await again.Content.ReadAsStringAsync());
        (await ErrorCodeOf(again)).Should().Be("IMAGE_EXISTS");
        StoredFiles().Should().HaveCount(2);
        (await RowsAsync(factory)).Should().Be(1);
    }

    [PostgresFact]
    public async Task AFullRibbon_RefusesTheNextPhoto()
    {
        var factory = Factory();
        await using (var db = Db(factory))
        {
            for (int i = 0; i < ShowcasePhotoRules.MaxPhotos; i++)
                db.ShowcasePhotos.Add(new ShowcasePhoto(Guid.NewGuid(), i.ToString("x").PadLeft(64, '0'), 800, 600, $"Photo {i}", null, i, null, DateTime.UtcNow));
            await db.SaveChangesAsync();
        }

        using var admin = await AdminAsync(factory);
        var response = await admin.PostAsync(AdminUrl, Form("ok.png", Picture(SKEncodedImageFormat.Png, 300, 300), claimedType: "image/png"));

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest, await response.Content.ReadAsStringAsync());
        (await response.Content.ReadAsStringAsync()).Should().Contain("at most 60");
        StoredFiles().Should().BeEmpty();
        (await RowsAsync(factory)).Should().Be(ShowcasePhotoRules.MaxPhotos);
    }

    [PostgresFact]
    public async Task AVirus_IsRefused_EvenBehindAValidPicture_AndNothingIsStored()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);

        var response = await admin.PostAsync(AdminUrl,
            Form("tail.png", [.. Picture(SKEncodedImageFormat.Png, 300, 300), .. Encoding.ASCII.GetBytes(Eicar)], claimedType: "image/png"));

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync()).Should().Contain("virus");
        StoredFiles().Should().BeEmpty();
        (await RowsAsync(factory)).Should().Be(0);
    }

    [PostgresFact]
    public async Task WhenTheScannerIsDown_NothingIsAccepted_And503IsAnswered()
    {
        int closedPort;
        using (var probe = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0)) { probe.Start(); closedPort = ((IPEndPoint)probe.LocalEndpoint).Port; }
        var factory = Factory(("Antivirus:Host", "127.0.0.1"), ("Antivirus:Port", closedPort.ToString()), ("Antivirus:TimeoutSeconds", "2"));
        using var admin = await AdminAsync(factory);

        var response = await admin.PostAsync(AdminUrl, Form("ok.png", Picture(SKEncodedImageFormat.Png, 300, 300), claimedType: "image/png"));

        response.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable, await response.Content.ReadAsStringAsync());
        (await ErrorCodeOf(response)).Should().Be("SCAN_UNAVAILABLE");
        StoredFiles().Should().BeEmpty("an unscanned file is never kept");
        (await RowsAsync(factory)).Should().Be(0);
    }

    // ----- the ribbon -----

    [PostgresFact]
    public async Task Reorder_Alt_AndDelete_AreSavedAudited_AndShownPublicly()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        using var anonymous = factory.CreateClient();
        var a = await UploadAsync(admin, Picture(SKEncodedImageFormat.Png, 300, 300, 1), "a.png");
        var b = await UploadAsync(admin, Picture(SKEncodedImageFormat.Png, 300, 300, 2), "b.png");
        var c = await UploadAsync(admin, Picture(SKEncodedImageFormat.Png, 300, 300, 3), "c.png");
        (await IdsAsync(anonymous, PublicUrl)).Should().Equal(new[] { a, b, c }, "new photos go last");

        var reorder = await admin.PutAsJsonAsync($"{AdminUrl}/order", new { order = new[] { c, a, b } });
        reorder.StatusCode.Should().Be(HttpStatusCode.OK, await reorder.Content.ReadAsStringAsync());
        using (var doc = JsonDocument.Parse(await reorder.Content.ReadAsStringAsync()))
            doc.RootElement.GetProperty("data").EnumerateArray().Select(p => (p.GetProperty("id").GetGuid(), p.GetProperty("sortOrder").GetInt32()))
                .Should().Equal((c, 0), (a, 1), (b, 2));
        (await IdsAsync(anonymous, PublicUrl)).Should().Equal(c, a, b);

        foreach (var wrong in new[] { new[] { c, a }, [c, c, a], [c, a, Guid.NewGuid()], [c, a, b, Guid.NewGuid()], [] })
            (await admin.PutAsJsonAsync($"{AdminUrl}/order", new { order = wrong })).StatusCode.Should().Be(HttpStatusCode.BadRequest, "exactly the current photos");
        (await IdsAsync(admin, AdminUrl)).Should().Equal(new[] { c, a, b }, "a refused order changes nothing");

        var alt = await admin.PutAsJsonAsync($"{AdminUrl}/{a}/alt", new { altEn = "  Drive, front view ", altBn = "ড্রাইভ, সামনে থেকে" });
        alt.StatusCode.Should().Be(HttpStatusCode.OK, await alt.Content.ReadAsStringAsync());
        using (var doc = JsonDocument.Parse(await alt.Content.ReadAsStringAsync()))
            (doc.RootElement.GetProperty("data").GetProperty("altEn").GetString(), doc.RootElement.GetProperty("data").GetProperty("altBn").GetString())
                .Should().Be(("Drive, front view", "ড্রাইভ, সামনে থেকে"));
        (await admin.PutAsJsonAsync($"{AdminUrl}/{a}/alt", new { altEn = "   ", altBn = "x" })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PutAsJsonAsync($"{AdminUrl}/{Guid.NewGuid()}/alt", new { altEn = "x" })).StatusCode.Should().Be(HttpStatusCode.NotFound);
        using (var doc = JsonDocument.Parse(await anonymous.GetStringAsync(PublicUrl)))
            doc.RootElement.GetProperty("data")[1].GetProperty("altEn").GetString().Should().Be("Drive, front view");

        (await admin.DeleteAsync($"{AdminUrl}/{a}")).StatusCode.Should().Be(HttpStatusCode.NoContent);
        StoredFiles().Should().HaveCount(4).And.NotContain(f => f.Contains($"{a:N}"));
        (await anonymous.GetAsync($"{PublicUrl}/{a:N}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await anonymous.GetAsync($"{PublicUrl}/{a:N}/thumb")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await admin.DeleteAsync($"{AdminUrl}/{a}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        using (var doc = JsonDocument.Parse(await admin.GetStringAsync(AdminUrl)))
            doc.RootElement.GetProperty("data").EnumerateArray().Select(p => (p.GetProperty("id").GetGuid(), p.GetProperty("sortOrder").GetInt32()))
                .Should().Equal(new[] { (c, 0), (b, 1) }, "the gap closes");
        (await IdsAsync(anonymous, PublicUrl)).Should().Equal(c, b);

        await using var db = Db(factory);
        var actions = await db.AuditLogs.AsNoTracking().Where(x => x.Action.StartsWith("content.photo.")).Select(x => x.Action).ToListAsync();
        actions.Should().BeEquivalentTo(["content.photo.added", "content.photo.added", "content.photo.added", "content.photo.reordered",
            "content.photo.alt_changed", "content.photo.deleted"]);
    }
}
