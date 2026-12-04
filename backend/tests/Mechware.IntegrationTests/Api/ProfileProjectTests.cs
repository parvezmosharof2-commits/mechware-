using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Mechware.Domain.Content;
using Mechware.Domain.Identity;
using Mechware.Infrastructure.Identity;
using Mechware.Infrastructure.Persistence;
using Mechware.IntegrationTests.Identity;
using Mechware.IntegrationTests.Support;
using SkiaSharp;

namespace Mechware.IntegrationTests.Api;

/// <summary>
/// The company profile's projects and client names through the real API: who may change them (<c>content.manage</c>), the project
/// text rules, publish filtering on the public list, order and the carousel, photos (the product-picture gate) and the MP4 loop
/// (type by first bytes, 12 MB, virus, scanner down, byte ranges), removal of stored files, and the audit rows. After every refused
/// upload nothing is stored.
/// </summary>
public sealed class ProfileProjectTests : IDisposable
{
    private const string AdminEmail = "admin@mechware.com.bd";
    private const string AdminPassword = "MechAdmin#2026!";
    private const string AdminSecret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    private const string StaffPassword = "Staff-Projects#2026!";
    private const string StaffSecret = "KRUGS4ZANFZSAYJAMNXWIZJAMJQXGZJT";
    private const string Eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
    private const string AdminUrl = "/api/v1/admin/company-profile/projects";
    private const string PublicUrl = "/api/v1/storefront/company-profile/projects";
    private const string AdminClients = "/api/v1/admin/company-profile/clients";
    private const string PublicClients = "/api/v1/storefront/company-profile/clients";
    private static readonly TotpService Totp = new();

    private readonly string _storage = Path.Combine(Path.GetTempPath(), "mw-projects-it-" + Guid.NewGuid().ToString("N"));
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

    private static async Task<HttpClient> StaffAsync(DbBackedFactory factory, string role)
    {
        factory.CreateClient().Dispose();
        var email = $"pp.{Guid.NewGuid():N}"[..20] + "@mechware.com.bd";
        await using (var db = Db(factory))
        {
            var user = User.Create(email, null, IdentityTestKit.Hasher.HashPassword(StaffPassword), "Projects " + role, "en");
            user.VerifyEmail(DateTime.UtcNow);
            user.AssignRole(Guid.NewGuid(), role);
            user.ConfigureTwoFactorSecret(TwoFactorSecrets.SealSecret(user.Id, StaffSecret), TwoFactorSecrets.SealRecoveryCodes(user.Id, "[]"), DateTime.UtcNow);
            user.EnableTwoFactor(DateTime.UtcNow);
            db.Users.Add(user);
            await db.SaveChangesAsync();
        }

        return await LoginAsync(factory, email, StaffPassword, StaffSecret);
    }

    private static byte[] Picture(int width, int height, byte seed = 0)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(new SKColor(seed, 0, 255));
            using var red = new SKPaint { Color = SKColors.Red };
            canvas.DrawRect(0, 0, width / 4f, height / 4f, red);
        }

        using var data = bitmap.Encode(SKEncodedImageFormat.Png, 90);
        return data.ToArray();
    }

    /// <summary>An ISO-BMFF ftyp box (isom, compatible mp42), an mdat header and <paramref name="payload"/> bytes that differ by <paramref name="seed"/>.</summary>
    private static byte[] Mp4(int payload = 4096, byte seed = 0)
    {
        var bytes = new List<byte> { 0, 0, 0, 24 };
        bytes.AddRange(Encoding.ASCII.GetBytes("ftypisom"));
        bytes.AddRange([0, 0, 2, 0]);
        bytes.AddRange(Encoding.ASCII.GetBytes("isommp42"));
        bytes.AddRange([0, 0, 0, 8]);
        bytes.AddRange(Encoding.ASCII.GetBytes("mdat"));
        for (int i = 0; i < payload; i++) bytes.Add((byte)(i + seed));
        return [.. bytes];
    }

    private static object Fields(string key, bool published = true, string title = "Web-based ETP SCADA", string tech = "siemens", string? sector = "water",
        int? year = 2024, string? clientEn = "Naturub Accessories") => new
        {
            key,
            isPublished = published,
            year,
            tech,
            sector,
            madeInBd = true,
            titleEn = title,
            titleBn = "ওয়েব-ভিত্তিক ইটিপি স্ক্যাডা",
            summaryEn = "Plant control from anywhere.",
            summaryBn = (string?)null,
            clientEn,
            clientBn = (string?)null,
            industryEn = "Garment exporter",
            industryBn = (string?)null,
            technologyEn = "Siemens",
            technologyBn = (string?)null,
            storyEn = "A SCADA system for an effluent treatment plant.\n\nIt opens in a web browser.",
            storyBn = (string?)null,
            didEn = "We built the web-based SCADA.",
            didBn = (string?)null
        };

    private static MultipartFormDataContent PhotoForm(byte[] bytes, string name = "photo.png", string? captionEn = "Control panel", string? captionBn = null)
    {
        var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = MediaTypeHeaderValue.Parse("image/png");
        form.Add(file, "file", name);
        if (captionEn is not null) form.Add(new StringContent(captionEn), "captionEn");
        if (captionBn is not null) form.Add(new StringContent(captionBn), "captionBn");
        return form;
    }

    private static MultipartFormDataContent VideoForm(byte[] bytes, string name = "loop.mp4")
    {
        var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = MediaTypeHeaderValue.Parse("video/mp4");
        form.Add(file, "file", name);
        return form;
    }

    private string[] StoredFiles() =>
        Directory.Exists(_storage) ? Directory.GetFiles(_storage, "*", SearchOption.AllDirectories) : [];

    private static async Task<JsonElement> DataAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        string body = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(expected, body);
        using var doc = JsonDocument.Parse(body);
        return doc.RootElement.GetProperty("data").Clone();
    }

    private static async Task<string> ErrorCodeOf(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return doc.RootElement.GetProperty("error").GetProperty("code").GetString()!;
    }

    private static async Task<Guid> CreateAsync(HttpClient admin, string key, bool published = true) =>
        (await DataAsync(await admin.PostAsJsonAsync(AdminUrl, Fields(key, published)), HttpStatusCode.Created)).GetProperty("id").GetGuid();

    private static async Task<JsonElement> AddPhotoAsync(HttpClient admin, Guid project, byte seed, string caption = "Control panel") =>
        await DataAsync(await admin.PostAsync($"{AdminUrl}/{project}/photos", PhotoForm(Picture(300, 300, seed), captionEn: caption)), HttpStatusCode.Created);

    private static async Task<List<string>> PublicKeysAsync(HttpClient client)
    {
        using var doc = JsonDocument.Parse(await client.GetStringAsync(PublicUrl));
        return [.. doc.RootElement.GetProperty("data").EnumerateArray().Select(i => i.GetProperty("key").GetString()!)];
    }

    private static async Task<List<string>> AuditActionsAsync(DbBackedFactory factory, string prefix)
    {
        await using var db = Db(factory);
        return await db.AuditLogs.AsNoTracking().Where(x => x.Action.StartsWith(prefix)).OrderBy(x => x.CreatedAtUtc).Select(x => x.Action).ToListAsync();
    }

    // ----- who may change them -----

    [PostgresFact]
    public async Task Anonymous_Gets401_ABuyerSupportAndFinance_Get403_OnEveryAdminRoute()
    {
        var factory = Factory();
        var (id, photo) = (Guid.NewGuid(), Guid.NewGuid());
        (HttpMethod Method, string Path, Func<HttpContent?> Body)[] endpoints =
        [
            (HttpMethod.Get, AdminUrl, () => null),
            (HttpMethod.Get, $"{AdminUrl}/{id}", () => null),
            (HttpMethod.Post, AdminUrl, () => JsonContent.Create(Fields("p01"))),
            (HttpMethod.Put, $"{AdminUrl}/{id}", () => JsonContent.Create(Fields("p01"))),
            (HttpMethod.Delete, $"{AdminUrl}/{id}", () => null),
            (HttpMethod.Put, $"{AdminUrl}/order", () => JsonContent.Create(new { order = new[] { id } })),
            (HttpMethod.Put, $"{AdminUrl}/featured", () => JsonContent.Create(new { order = new[] { id } })),
            (HttpMethod.Post, $"{AdminUrl}/{id}/photos", () => PhotoForm(Picture(300, 300))),
            (HttpMethod.Put, $"{AdminUrl}/{id}/photos/order", () => JsonContent.Create(new { order = new[] { photo } })),
            (HttpMethod.Put, $"{AdminUrl}/{id}/photos/{photo}/caption", () => JsonContent.Create(new { captionEn = "x" })),
            (HttpMethod.Delete, $"{AdminUrl}/{id}/photos/{photo}", () => null),
            (HttpMethod.Get, $"{AdminUrl}/{id}/photos/{photo}/file", () => null),
            (HttpMethod.Put, $"{AdminUrl}/{id}/video", () => VideoForm(Mp4())),
            (HttpMethod.Delete, $"{AdminUrl}/{id}/video", () => null),
            (HttpMethod.Get, $"{AdminUrl}/{id}/video/file", () => null),
            (HttpMethod.Get, AdminClients, () => null),
            (HttpMethod.Post, AdminClients, () => JsonContent.Create(new { name = "Acme", isPublished = true })),
            (HttpMethod.Put, $"{AdminClients}/{id}", () => JsonContent.Create(new { name = "Acme", isPublished = true })),
            (HttpMethod.Delete, $"{AdminClients}/{id}", () => null),
            (HttpMethod.Put, $"{AdminClients}/order", () => JsonContent.Create(new { order = new[] { id } })),
        ];

        using var anonymous = factory.CreateClient();
        foreach (var e in endpoints)
            (await anonymous.SendAsync(new HttpRequestMessage(e.Method, e.Path) { Content = e.Body() })).StatusCode.Should().Be(HttpStatusCode.Unauthorized, $"{e.Method} {e.Path}");

        using var buyer = factory.CreateClient();
        var login = await buyer.PostAsJsonAsync("/api/v1/auth/login", new { identifier = "buyer@mechware.com.bd", password = "BuyerPass#2026!" });
        using (var doc = JsonDocument.Parse(await login.Content.ReadAsStringAsync()))
            buyer.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", doc.RootElement.GetProperty("data").GetProperty("accessToken").GetString());
        using var support = await StaffAsync(factory, Permissions.Roles.Support);
        using var finance = await StaffAsync(factory, Permissions.Roles.Finance);
        foreach (var client in new[] { buyer, support, finance })
            foreach (var e in endpoints)
                (await client.SendAsync(new HttpRequestMessage(e.Method, e.Path) { Content = e.Body() })).StatusCode.Should().Be(HttpStatusCode.Forbidden, $"{e.Method} {e.Path}");

        StoredFiles().Should().BeEmpty();
        await using var db = Db(factory);
        (await db.ProfileProjects.CountAsync()).Should().Be(0);
        (await db.ProfileClients.CountAsync()).Should().Be(0);
    }

    // ----- the project -----

    [PostgresFact]
    public async Task Projects_AreCreatedEditedAndDeleted_AndThePublicListShowsPublishedOnes()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        using var anonymous = factory.CreateClient();

        var created = await DataAsync(await admin.PostAsJsonAsync(AdminUrl, Fields("  etp-scada ", title: "  Web-based\r\n ETP SCADA ")), HttpStatusCode.Created);
        var a = created.GetProperty("id").GetGuid();
        created.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(["id", "key", "sortOrder", "isPublished", "isFeatured", "featuredOrder", "year",
            "tech", "sector", "madeInBd", "titleEn", "titleBn", "summaryEn", "summaryBn", "clientEn", "clientBn", "industryEn", "industryBn", "technologyEn",
            "technologyBn", "storyEn", "storyBn", "didEn", "didBn", "photos", "video", "createdAtUtc", "updatedAtUtc"]);
        created.GetProperty("key").GetString().Should().Be("etp-scada");
        created.GetProperty("titleEn").GetString().Should().Be("Web-based ETP SCADA");
        created.GetProperty("storyEn").GetString().Should().Be("A SCADA system for an effluent treatment plant.\n\nIt opens in a web browser.");
        created.GetProperty("sortOrder").GetInt32().Should().Be(0);
        created.GetProperty("isFeatured").GetBoolean().Should().BeFalse();
        created.GetProperty("video").ValueKind.Should().Be(JsonValueKind.Null);

        var b = await CreateAsync(admin, "n23", published: false);
        (await DataAsync(await admin.GetAsync($"{AdminUrl}/{b}"), HttpStatusCode.OK)).GetProperty("sortOrder").GetInt32().Should().Be(1, "new projects go last");
        (await DataAsync(await admin.GetAsync(AdminUrl), HttpStatusCode.OK)).GetArrayLength().Should().Be(2, "staff see unpublished ones too");

        var list = await anonymous.GetAsync(PublicUrl);
        list.Headers.CacheControl!.Public.Should().BeTrue();
        list.Headers.CacheControl.MaxAge.Should().Be(TimeSpan.FromSeconds(60));
        var items = await DataAsync(list, HttpStatusCode.OK);
        items.GetArrayLength().Should().Be(1, "an unpublished project is not public");
        items[0].EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(["key", "year", "tech", "sector", "madeInBd", "isFeatured", "featuredOrder",
            "titleEn", "titleBn", "summaryEn", "summaryBn", "clientEn", "clientBn", "industryEn", "industryBn", "technologyEn", "technologyBn", "storyEn",
            "storyBn", "didEn", "didBn", "photos", "videoUrl"]);
        items[0].GetProperty("key").GetString().Should().Be("etp-scada");

        // refusals
        (await ErrorCodeOf(await admin.PostAsJsonAsync(AdminUrl, Fields("n23")))).Should().Be("PROJECT_KEY_EXISTS");
        (await admin.PostAsJsonAsync(AdminUrl, Fields("n23"))).StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await admin.PutAsJsonAsync($"{AdminUrl}/{a}", Fields("n23"))).StatusCode.Should().Be(HttpStatusCode.Conflict, "the key of another project");
        foreach (var bad in new[] { Fields("Bad Key"), Fields("p02", tech: "beckhoff"), Fields("p02", sector: "mining"), Fields("p02", year: 1999),
                     Fields("p02", title: " "), Fields("p02", title: new string('t', 121)), Fields("p02", clientEn: new string('c', 151)) })
            (await admin.PostAsJsonAsync(AdminUrl, bad)).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.GetAsync($"{AdminUrl}/{Guid.NewGuid()}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await admin.PutAsJsonAsync($"{AdminUrl}/{Guid.NewGuid()}", Fields("p09"))).StatusCode.Should().Be(HttpStatusCode.NotFound);

        // edit: publish b, change a's text; a full replace (client cleared)
        var edited = await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/{b}", Fields("n23", published: true, title: "Two-station winding machine",
            tech: "other", sector: null, year: null, clientEn: null)), HttpStatusCode.OK);
        (edited.GetProperty("titleEn").GetString(), edited.GetProperty("tech").GetString(), edited.GetProperty("clientEn").ValueKind)
            .Should().Be(("Two-station winding machine", "other", JsonValueKind.Null));
        edited.GetProperty("sector").ValueKind.Should().Be(JsonValueKind.Null);
        edited.GetProperty("updatedAtUtc").GetDateTime().Should().BeOnOrAfter(edited.GetProperty("createdAtUtc").GetDateTime());
        (await PublicKeysAsync(anonymous)).Should().Equal("etp-scada", "n23");

        (await admin.DeleteAsync($"{AdminUrl}/{a}")).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await admin.DeleteAsync($"{AdminUrl}/{a}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await DataAsync(await admin.GetAsync($"{AdminUrl}/{b}"), HttpStatusCode.OK)).GetProperty("sortOrder").GetInt32().Should().Be(0, "the gap closes");
        (await PublicKeysAsync(anonymous)).Should().Equal("n23");

        (await AuditActionsAsync(factory, "content.project.")).Should().Equal(
            "content.project.created", "content.project.created", "content.project.updated", "content.project.deleted");
        await using var db = Db(factory);
        (await db.ProfileProjects.AsNoTracking().SingleAsync()).CreatedBy.Should().NotBeNull("the author is kept");
    }

    [PostgresFact]
    public async Task TheOrder_AndTheCarousel_AreSetByStaff()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        using var anonymous = factory.CreateClient();
        var a = await CreateAsync(admin, "p01");
        var b = await CreateAsync(admin, "p02");
        var c = await CreateAsync(admin, "p03");

        var reordered = await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/order", new { order = new[] { c, a, b } }), HttpStatusCode.OK);
        reordered.EnumerateArray().Select(p => (p.GetProperty("id").GetGuid(), p.GetProperty("sortOrder").GetInt32())).Should().Equal((c, 0), (a, 1), (b, 2));
        (await PublicKeysAsync(anonymous)).Should().Equal("p03", "p01", "p02");
        foreach (var wrong in new[] { new[] { c, a }, [c, c, a], [c, a, Guid.NewGuid()], [] })
            (await admin.PutAsJsonAsync($"{AdminUrl}/order", new { order = wrong })).StatusCode.Should().Be(HttpStatusCode.BadRequest);

        var featured = await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/featured", new { order = new[] { b, c } }), HttpStatusCode.OK);
        featured.EnumerateArray().ToDictionary(p => p.GetProperty("id").GetGuid(), p => (p.GetProperty("isFeatured").GetBoolean(),
                p.GetProperty("featuredOrder").ValueKind == JsonValueKind.Null ? (int?)null : p.GetProperty("featuredOrder").GetInt32()))
            .Should().BeEquivalentTo(new Dictionary<Guid, (bool, int?)> { [a] = (false, null), [b] = (true, 0), [c] = (true, 1) });
        using (var doc = JsonDocument.Parse(await anonymous.GetStringAsync(PublicUrl)))
            doc.RootElement.GetProperty("data").EnumerateArray().Where(p => p.GetProperty("isFeatured").GetBoolean())
                .OrderBy(p => p.GetProperty("featuredOrder").GetInt32()).Select(p => p.GetProperty("key").GetString()).Should().Equal("p02", "p03");

        await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/featured", new { order = new[] { a } }), HttpStatusCode.OK);
        (await DataAsync(await admin.GetAsync($"{AdminUrl}/{b}"), HttpStatusCode.OK)).GetProperty("isFeatured").GetBoolean().Should().BeFalse("not listed = out");
        (await admin.PutAsJsonAsync($"{AdminUrl}/featured", new { order = new[] { a, a } })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PutAsJsonAsync($"{AdminUrl}/featured", new { order = new[] { Guid.NewGuid() } })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PutAsJsonAsync($"{AdminUrl}/featured", new { order = Enumerable.Range(0, 13).Select(_ => Guid.NewGuid()) })).StatusCode
            .Should().Be(HttpStatusCode.BadRequest, "at most 12");
        await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/featured", new { order = Array.Empty<Guid>() }), HttpStatusCode.OK);

        (await AuditActionsAsync(factory, "content.project.")).Where(x => x != "content.project.created")
            .Should().Equal("content.project.reordered", "content.project.featured_changed", "content.project.featured_changed", "content.project.featured_changed");
    }

    // ----- photos -----

    [PostgresFact]
    public async Task Photos_AreAddedOrderedCaptionedAndRemoved_AndServedOnlyForPublishedProjects()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        using var anonymous = factory.CreateClient();
        var project = await CreateAsync(admin, "p01");

        var created = await AddPhotoAsync(admin, project, 1, "  Wired control cabinet ");
        var p1 = created.GetProperty("photos")[0];
        var a = p1.GetProperty("id").GetGuid();
        p1.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(["id", "captionEn", "captionBn", "width", "height", "sortOrder", "url", "thumbUrl"]);
        p1.GetProperty("captionEn").GetString().Should().Be("Wired control cabinet");
        p1.GetProperty("url").GetString().Should().Be($"{PublicUrl}/photos/{a:N}");
        p1.GetProperty("thumbUrl").GetString().Should().Be($"{PublicUrl}/photos/{a:N}/thumb");
        var b = (await AddPhotoAsync(admin, project, 2)).GetProperty("photos")[1].GetProperty("id").GetGuid();
        var c = (await AddPhotoAsync(admin, project, 3)).GetProperty("photos")[2].GetProperty("id").GetGuid();
        StoredFiles().Should().HaveCount(6).And.OnlyContain(f => f.Replace('\\', '/').Contains("content/company-profile/projects/"));

        // refusals: same photo, no caption, not a picture
        var again = await admin.PostAsync($"{AdminUrl}/{project}/photos", PhotoForm(Picture(300, 300, 1)));
        again.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await ErrorCodeOf(again)).Should().Be("IMAGE_EXISTS");
        (await admin.PostAsync($"{AdminUrl}/{project}/photos", PhotoForm(Picture(300, 300, 9), captionEn: "  "))).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PostAsync($"{AdminUrl}/{project}/photos", PhotoForm(Encoding.ASCII.GetBytes("<html>x</html>"), "x.png"))).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PostAsync($"{AdminUrl}/{Guid.NewGuid()}/photos", PhotoForm(Picture(300, 300, 9)))).StatusCode.Should().Be(HttpStatusCode.NotFound);
        StoredFiles().Should().HaveCount(6);

        // public: list carries the photos in order; bytes are our JPEG with the long cache
        using (var doc = JsonDocument.Parse(await anonymous.GetStringAsync(PublicUrl)))
        {
            var photos = doc.RootElement.GetProperty("data")[0].GetProperty("photos");
            photos.EnumerateArray().Select(p => p.GetProperty("id").GetGuid()).Should().Equal(a, b, c);
            photos[0].EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(["id", "captionEn", "captionBn", "width", "height", "url", "thumbUrl"]);
        }

        var image = await anonymous.GetAsync($"{PublicUrl}/photos/{a:N}");
        image.StatusCode.Should().Be(HttpStatusCode.OK);
        image.Content.Headers.ContentType!.MediaType.Should().Be("image/jpeg");
        image.Headers.GetValues("X-Content-Type-Options").Should().Contain("nosniff");
        image.Headers.GetValues("Cross-Origin-Resource-Policy").Should().Equal("cross-origin");
        image.Headers.CacheControl!.MaxAge.Should().Be(TimeSpan.FromDays(365));
        (await image.Content.ReadAsByteArrayAsync())[..3].Should().Equal(0xFF, 0xD8, 0xFF);
        (await anonymous.GetAsync($"{PublicUrl}/photos/{a:N}/thumb")).StatusCode.Should().Be(HttpStatusCode.OK);
        var staffFile = await admin.GetAsync($"{AdminUrl}/{project}/photos/{a}/file?thumb=true");
        staffFile.StatusCode.Should().Be(HttpStatusCode.OK);
        staffFile.Headers.CacheControl!.NoStore.Should().BeTrue();
        (await admin.GetAsync($"{AdminUrl}/{Guid.NewGuid()}/photos/{a}/file")).StatusCode.Should().Be(HttpStatusCode.NotFound, "another project's photo");

        // order and caption
        var ordered = await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/{project}/photos/order", new { order = new[] { c, a, b } }), HttpStatusCode.OK);
        ordered.GetProperty("photos").EnumerateArray().Select(p => (p.GetProperty("id").GetGuid(), p.GetProperty("sortOrder").GetInt32()))
            .Should().Equal((c, 0), (a, 1), (b, 2));
        (await admin.PutAsJsonAsync($"{AdminUrl}/{project}/photos/order", new { order = new[] { c, a } })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        var captioned = await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/{project}/photos/{a}/caption",
            new { captionEn = " Panel meters ", captionBn = "প্যানেল মিটার" }), HttpStatusCode.OK);
        captioned.GetProperty("photos")[1].GetProperty("captionBn").GetString().Should().Be("প্যানেল মিটার");
        (await admin.PutAsJsonAsync($"{AdminUrl}/{project}/photos/{a}/caption", new { captionEn = "" })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PutAsJsonAsync($"{AdminUrl}/{project}/photos/{Guid.NewGuid()}/caption", new { captionEn = "x" })).StatusCode.Should().Be(HttpStatusCode.NotFound);

        // unpublished: staff still see the file, the public does not
        await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/{project}", Fields("p01", published: false)), HttpStatusCode.OK);
        (await anonymous.GetAsync($"{PublicUrl}/photos/{a:N}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await anonymous.GetAsync($"{PublicUrl}/photos/{a:N}/thumb")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await admin.GetAsync($"{AdminUrl}/{project}/photos/{a}/file")).StatusCode.Should().Be(HttpStatusCode.OK);

        // delete: the files go, the gap closes
        (await admin.DeleteAsync($"{AdminUrl}/{project}/photos/{a}")).StatusCode.Should().Be(HttpStatusCode.NoContent);
        StoredFiles().Should().HaveCount(4).And.NotContain(f => f.Contains($"{a:N}"));
        (await admin.DeleteAsync($"{AdminUrl}/{project}/photos/{a}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await DataAsync(await admin.GetAsync($"{AdminUrl}/{project}"), HttpStatusCode.OK)).GetProperty("photos").EnumerateArray()
            .Select(p => (p.GetProperty("id").GetGuid(), p.GetProperty("sortOrder").GetInt32())).Should().Equal((c, 0), (b, 1));

        (await AuditActionsAsync(factory, "content.project.photo")).Should().Equal("content.project.photo_added", "content.project.photo_added",
            "content.project.photo_added", "content.project.photos_reordered", "content.project.photo_caption_changed", "content.project.photo_deleted");
    }

    [PostgresFact]
    public async Task AProject_HoldsAtMost12Photos()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        var project = await CreateAsync(admin, "p01");
        for (byte i = 1; i <= ProfileProjectRules.MaxPhotos; i++) await AddPhotoAsync(admin, project, i);

        var response = await admin.PostAsync($"{AdminUrl}/{project}/photos", PhotoForm(Picture(300, 300, 200)));
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await response.Content.ReadAsStringAsync()).Should().Contain("at most 12");
        StoredFiles().Should().HaveCount(24);
    }

    // ----- the video -----

    [PostgresFact]
    public async Task AnMp4_IsStoredAsUploaded_ServedWithRanges_Replaced_AndRemoved()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        using var anonymous = factory.CreateClient();
        var project = await CreateAsync(admin, "p01");
        byte[] mp4 = Mp4(10_000, 1);

        var set = await DataAsync(await admin.PutAsync($"{AdminUrl}/{project}/video", VideoForm(mp4, "Loop.MP4")), HttpStatusCode.OK);
        var video = set.GetProperty("video");
        video.GetProperty("bytes").GetInt64().Should().Be(mp4.Length);
        string url = video.GetProperty("url").GetString()!;
        url.Should().MatchRegex($"^{PublicUrl}/videos/[0-9a-f]{{32}}$");
        var stored = StoredFiles().Should().ContainSingle().Subject;
        stored.Replace('\\', '/').Should().EndWith($"content/company-profile/projects/{url[^32..]}.mp4");
        (await File.ReadAllBytesAsync(stored)).Should().Equal(mp4, "stored as uploaded");

        using (var doc = JsonDocument.Parse(await anonymous.GetStringAsync(PublicUrl)))
            doc.RootElement.GetProperty("data")[0].GetProperty("videoUrl").GetString().Should().Be(url);

        var full = await anonymous.GetAsync(url);
        full.StatusCode.Should().Be(HttpStatusCode.OK);
        full.Content.Headers.ContentType!.MediaType.Should().Be("video/mp4");
        full.Headers.GetValues("X-Content-Type-Options").Should().Contain("nosniff");
        full.Headers.GetValues("Cross-Origin-Resource-Policy").Should().Equal("cross-origin");
        full.Headers.AcceptRanges.Should().Contain("bytes");
        full.Headers.CacheControl!.Public.Should().BeTrue();
        full.Headers.CacheControl.MaxAge.Should().Be(TimeSpan.FromDays(365));
        full.Content.Headers.ContentDisposition!.DispositionType.Should().Be("inline");
        (await full.Content.ReadAsByteArrayAsync()).Should().Equal(mp4);

        var ranged = new HttpRequestMessage(HttpMethod.Get, url);
        ranged.Headers.Range = new RangeHeaderValue(100, 199);
        var part = await anonymous.SendAsync(ranged);
        part.StatusCode.Should().Be(HttpStatusCode.PartialContent);
        part.Content.Headers.ContentRange!.ToString().Should().Be($"bytes 100-199/{mp4.Length}");
        (await part.Content.ReadAsByteArrayAsync()).Should().Equal(mp4[100..200]);

        (await admin.GetAsync($"{AdminUrl}/{project}/video/file")).StatusCode.Should().Be(HttpStatusCode.OK);

        // replace: a new id and file, the old file is gone
        var replaced = await DataAsync(await admin.PutAsync($"{AdminUrl}/{project}/video", VideoForm(Mp4(5_000, 2))), HttpStatusCode.OK);
        string url2 = replaced.GetProperty("video").GetProperty("url").GetString()!;
        url2.Should().NotBe(url);
        StoredFiles().Should().ContainSingle().Which.Should().Contain(url2[^32..]);
        (await anonymous.GetAsync(url)).StatusCode.Should().Be(HttpStatusCode.NotFound);

        // unpublished: no public video
        await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/{project}", Fields("p01", published: false)), HttpStatusCode.OK);
        (await anonymous.GetAsync(url2)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/{project}", Fields("p01")), HttpStatusCode.OK);
        (await anonymous.GetAsync(url2)).StatusCode.Should().Be(HttpStatusCode.OK);

        (await admin.DeleteAsync($"{AdminUrl}/{project}/video")).StatusCode.Should().Be(HttpStatusCode.NoContent);
        StoredFiles().Should().BeEmpty();
        (await anonymous.GetAsync(url2)).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await admin.DeleteAsync($"{AdminUrl}/{project}/video")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await DataAsync(await admin.GetAsync($"{AdminUrl}/{project}"), HttpStatusCode.OK)).GetProperty("video").ValueKind.Should().Be(JsonValueKind.Null);

        (await AuditActionsAsync(factory, "content.project.video")).Should().Equal("content.project.video_set", "content.project.video_set", "content.project.video_deleted");
    }

    [PostgresFact]
    public async Task AVideoThatIsNotAnMp4_TooLarge_OrInfected_IsRefused_AndNothingIsStored()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        var project = await CreateAsync(admin, "p01");

        foreach (var (name, bytes, reason) in new (string, byte[], string)[]
        {
            ("page.mp4", Encoding.ASCII.GetBytes("<!doctype html><html><script>alert(document.cookie)</script></html>" + new string(' ', 64)), "Only MP4"),
            ("setup.mp4", [.. "MZ"u8, .. new byte[4096]], "Only MP4"),
            ("movie.mp4", [0, 0, 0, 20, .. "ftypqt  "u8, 0, 0, 2, 0, .. "qt  "u8, .. new byte[4096]], "Only MP4"),
            ("loop.mov", Mp4(), "does not match"),
            ("empty.mp4", [], "empty"),
            ("tail.mp4", [.. Mp4(), .. Encoding.ASCII.GetBytes(Eicar)], "virus"),
        })
        {
            var response = await admin.PutAsync($"{AdminUrl}/{project}/video", VideoForm(bytes, name));
            response.StatusCode.Should().Be(HttpStatusCode.BadRequest, $"{name}: {await response.Content.ReadAsStringAsync()}");
            (await response.Content.ReadAsStringAsync()).Should().Contain(reason, name);
        }

        byte[] mp4 = Mp4();
        var big = await admin.PutAsync($"{AdminUrl}/{project}/video", VideoForm([.. mp4, .. new byte[ProfileProjectRules.MaxVideoBytes - mp4.Length + 1]]));
        big.StatusCode.Should().Be(HttpStatusCode.RequestEntityTooLarge, await big.Content.ReadAsStringAsync());
        (await admin.PutAsync($"{AdminUrl}/{Guid.NewGuid()}/video", VideoForm(mp4))).StatusCode.Should().Be(HttpStatusCode.NotFound);

        StoredFiles().Should().BeEmpty();
        await using var db = Db(factory);
        (await db.ProfileProjectVideos.CountAsync()).Should().Be(0);
    }

    [PostgresFact]
    public async Task WhenTheScannerIsDown_NoVideoOrPhotoIsAccepted_And503IsAnswered()
    {
        int closedPort;
        using (var probe = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0)) { probe.Start(); closedPort = ((IPEndPoint)probe.LocalEndpoint).Port; }
        var factory = Factory(("Antivirus:Host", "127.0.0.1"), ("Antivirus:Port", closedPort.ToString()), ("Antivirus:TimeoutSeconds", "2"));
        using var admin = await AdminAsync(factory);
        var project = await CreateAsync(admin, "p01");

        var video = await admin.PutAsync($"{AdminUrl}/{project}/video", VideoForm(Mp4()));
        video.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable, await video.Content.ReadAsStringAsync());
        (await ErrorCodeOf(video)).Should().Be("SCAN_UNAVAILABLE");
        var photo = await admin.PostAsync($"{AdminUrl}/{project}/photos", PhotoForm(Picture(300, 300)));
        photo.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);

        StoredFiles().Should().BeEmpty("an unscanned file is never kept");
        await using var db = Db(factory);
        (await db.ProfileProjectVideos.CountAsync()).Should().Be(0);
        (await db.ProfileProjectPhotos.CountAsync()).Should().Be(0);
    }

    [PostgresFact]
    public async Task DeletingAProject_RemovesItsPhotosAndVideo_RowsAndFiles()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        var keep = await CreateAsync(admin, "keep");
        await AddPhotoAsync(admin, keep, 7);
        var gone = await CreateAsync(admin, "gone");
        await AddPhotoAsync(admin, gone, 1);
        await AddPhotoAsync(admin, gone, 2);
        await DataAsync(await admin.PutAsync($"{AdminUrl}/{gone}/video", VideoForm(Mp4())), HttpStatusCode.OK);
        await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/featured", new { order = new[] { gone, keep } }), HttpStatusCode.OK);
        StoredFiles().Should().HaveCount(7);

        (await admin.DeleteAsync($"{AdminUrl}/{gone}")).StatusCode.Should().Be(HttpStatusCode.NoContent);

        StoredFiles().Should().HaveCount(2, "only the other project's photo is left");
        var left = await DataAsync(await admin.GetAsync($"{AdminUrl}/{keep}"), HttpStatusCode.OK);
        (left.GetProperty("sortOrder").GetInt32(), left.GetProperty("featuredOrder").GetInt32()).Should().Be((0, 0), "the order and the carousel close their gaps");
        await using var db = Db(factory);
        (await db.ProfileProjectPhotos.CountAsync()).Should().Be(1);
        (await db.ProfileProjectVideos.CountAsync()).Should().Be(0);
        (await db.AuditLogs.AsNoTracking().CountAsync(x => x.Action == "content.project.deleted" && x.EntityId == gone.ToString())).Should().Be(1);
    }

    // ----- client names -----

    [PostgresFact]
    public async Task Clients_AreAddedRenamedOrderedAndRemoved_NamesAreUniqueIgnoringCase_AndThePublicSeesPublishedOnes()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        using var anonymous = factory.CreateClient();

        var a = await DataAsync(await admin.PostAsJsonAsync(AdminClients, new { name = "  Square  Food & Beverage ", isPublished = true }), HttpStatusCode.Created);
        a.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(["id", "name", "sortOrder", "isPublished", "createdAtUtc", "updatedAtUtc"]);
        a.GetProperty("name").GetString().Should().Be("Square Food & Beverage");
        var aId = a.GetProperty("id").GetGuid();
        var bId = (await DataAsync(await admin.PostAsJsonAsync(AdminClients, new { name = "RFL", isPublished = false }), HttpStatusCode.Created)).GetProperty("id").GetGuid();
        var cId = (await DataAsync(await admin.PostAsJsonAsync(AdminClients, new { name = "Getwell", isPublished = true }), HttpStatusCode.Created)).GetProperty("id").GetGuid();

        var dup = await admin.PostAsJsonAsync(AdminClients, new { name = "square food & BEVERAGE", isPublished = true });
        dup.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await ErrorCodeOf(dup)).Should().Be("CLIENT_EXISTS");
        (await admin.PutAsJsonAsync($"{AdminClients}/{cId}", new { name = "rfl", isPublished = true })).StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await admin.PostAsJsonAsync(AdminClients, new { name = "  ", isPublished = true })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PostAsJsonAsync(AdminClients, new { name = new string('n', 101), isPublished = true })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PutAsJsonAsync($"{AdminClients}/{Guid.NewGuid()}", new { name = "X", isPublished = true })).StatusCode.Should().Be(HttpStatusCode.NotFound);

        var list = await anonymous.GetAsync(PublicClients);
        list.Headers.CacheControl!.MaxAge.Should().Be(TimeSpan.FromSeconds(60));
        (await DataAsync(list, HttpStatusCode.OK)).EnumerateArray().Select(n => n.GetString()).Should().Equal("Square Food & Beverage", "Getwell");

        var renamed = await DataAsync(await admin.PutAsJsonAsync($"{AdminClients}/{bId}", new { name = "RFL Group", isPublished = true }), HttpStatusCode.OK);
        renamed.GetProperty("name").GetString().Should().Be("RFL Group");
        await DataAsync(await admin.PutAsJsonAsync($"{AdminClients}/{aId}", new { name = "SQUARE Food & Beverage", isPublished = true }), HttpStatusCode.OK);

        var ordered = await DataAsync(await admin.PutAsJsonAsync($"{AdminClients}/order", new { order = new[] { cId, bId, aId } }), HttpStatusCode.OK);
        ordered.EnumerateArray().Select(c => (c.GetProperty("id").GetGuid(), c.GetProperty("sortOrder").GetInt32())).Should().Equal((cId, 0), (bId, 1), (aId, 2));
        (await admin.PutAsJsonAsync($"{AdminClients}/order", new { order = new[] { cId, bId } })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await DataAsync(await anonymous.GetAsync(PublicClients), HttpStatusCode.OK)).EnumerateArray().Select(n => n.GetString())
            .Should().Equal("Getwell", "RFL Group", "SQUARE Food & Beverage");

        (await admin.DeleteAsync($"{AdminClients}/{bId}")).StatusCode.Should().Be(HttpStatusCode.NoContent);
        (await admin.DeleteAsync($"{AdminClients}/{bId}")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await DataAsync(await admin.GetAsync(AdminClients), HttpStatusCode.OK)).EnumerateArray()
            .Select(c => (c.GetProperty("id").GetGuid(), c.GetProperty("sortOrder").GetInt32())).Should().Equal((cId, 0), (aId, 1));

        (await AuditActionsAsync(factory, "content.client.")).Should().Equal("content.client.created", "content.client.created", "content.client.created",
            "content.client.updated", "content.client.updated", "content.client.reordered", "content.client.deleted");
    }
}
