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
/// The company profile's hero through the real API: only <c>content.manage</c> (the Admin role) changes it, the ten texts round-trip
/// and are validated with their JSON names, the poster is re-encoded (our JPEG, no EXIF, at most 2400 px), the videos are MP4s by
/// their first bytes (scanned, slot limits, byte ranges), replaced and removed files leave the store, and the public read shows
/// texts and versioned URLs. After every refused upload nothing new is stored.
/// </summary>
public sealed class ProfileHeroTests : IDisposable
{
    private const string AdminEmail = "admin@mechware.com.bd";
    private const string AdminPassword = "MechAdmin#2026!";
    private const string AdminSecret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    private const string StaffPassword = "Staff-Hero#2026!";
    private const string StaffSecret = "KRUGS4ZANFZSAYJAMNXWIZJAMJQXGZJT";
    private const string Eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
    private const string AdminUrl = "/api/v1/admin/company-profile/hero";
    private const string PublicUrl = "/api/v1/storefront/company-profile/hero";
    private static readonly TotpService Totp = new();

    private readonly string _storage = Path.Combine(Path.GetTempPath(), "mw-hero-it-" + Guid.NewGuid().ToString("N"));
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
        var email = $"ph.{Guid.NewGuid():N}"[..20] + "@mechware.com.bd";
        await using (var db = Db(factory))
        {
            var user = User.Create(email, null, IdentityTestKit.Hasher.HashPassword(StaffPassword), "Hero " + role, "en");
            user.VerifyEmail(DateTime.UtcNow);
            user.AssignRole(Guid.NewGuid(), role);
            user.ConfigureTwoFactorSecret(TwoFactorSecrets.SealSecret(user.Id, StaffSecret), TwoFactorSecrets.SealRecoveryCodes(user.Id, "[]"), DateTime.UtcNow);
            user.EnableTwoFactor(DateTime.UtcNow);
            db.Users.Add(user);
            await db.SaveChangesAsync();
        }

        return await LoginAsync(factory, email, StaffPassword, StaffSecret);
    }

    private static byte[] Png(int width, int height)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(new SKColor(20, 40, 200));
            using var red = new SKPaint { Color = SKColors.Red };
            canvas.DrawRect(0, 0, width / 4f, height / 4f, red);
        }

        using var data = bitmap.Encode(SKEncodedImageFormat.Png, 90);
        return data.ToArray();
    }

    private const string ExifMarker = "GPS-SECRET-MARKER";

    /// <summary>A JPEG with an EXIF (APP1) segment that carries <see cref="ExifMarker"/>.</summary>
    private static byte[] JpegWithExif(int width, int height)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap)) canvas.Clear(new SKColor(200, 120, 20));
        using var data = bitmap.Encode(SKEncodedImageFormat.Jpeg, 90);
        byte[] jpeg = data.ToArray();
        byte[] payload = [.. "Exif\0\0"u8, .. "II*\0"u8, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, .. Encoding.ASCII.GetBytes(ExifMarker)];
        int length = payload.Length + 2;
        return [.. jpeg[..2], 0xFF, 0xE1, (byte)(length >> 8), (byte)length, .. payload, .. jpeg[2..]];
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

    private static MultipartFormDataContent FileForm(byte[] bytes, string name, string contentType)
    {
        var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = MediaTypeHeaderValue.Parse(contentType);
        form.Add(file, "file", name);
        return form;
    }

    private static MultipartFormDataContent VideoForm(byte[] bytes, string name = "hero.mp4") => FileForm(bytes, name, "video/mp4");

    private static MultipartFormDataContent PictureForm(byte[] bytes, string name = "poster.png") => FileForm(bytes, name, "image/png");

    private static object AllTexts(string? eyebrowEn = "  Industrial\u0007 automation ", string? leadEn = "We build control systems.") => new
    {
        eyebrowEn,
        eyebrowBn = "শিল্প অটোমেশন",
        taglineEn = "Real machines, real screens",
        taglineBn = "আসল মেশিন",
        leadEn,
        leadBn = (string?)null,
        ctaProjectsEn = "See our projects",
        ctaProjectsBn = "প্রকল্প দেখুন",
        ctaContactEn = "Talk to us",
        ctaContactBn = "যোগাযোগ"
    };

    private string[] StoredFiles() =>
        Directory.Exists(_storage) ? Directory.GetFiles(_storage, "*", SearchOption.AllDirectories) : [];

    private static async Task<JsonElement> DataAsync(HttpResponseMessage response, HttpStatusCode expected)
    {
        string body = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(expected, body);
        using var doc = JsonDocument.Parse(body);
        return doc.RootElement.GetProperty("data").Clone();
    }

    private static async Task<(string Code, List<string> Fields)> ErrorOf(HttpResponseMessage response)
    {
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var error = doc.RootElement.GetProperty("error");
        var fields = error.TryGetProperty("details", out var details) && details.ValueKind == JsonValueKind.Array
            ? details.EnumerateArray().Select(d => d.GetProperty("field").GetString()!).ToList()
            : [];
        return (error.GetProperty("code").GetString()!, fields);
    }

    private static async Task<List<string>> AuditActionsAsync(DbBackedFactory factory)
    {
        await using var db = Db(factory);
        return await db.AuditLogs.AsNoTracking().Where(x => x.Action.StartsWith("content.hero.")).OrderBy(x => x.CreatedAtUtc).Select(x => x.Action).ToListAsync();
    }

    // ----- who may change it -----

    [PostgresFact]
    public async Task Anonymous_Gets401_ABuyerSupportAndFinance_Get403_OnEveryAdminRoute()
    {
        var factory = Factory();
        (HttpMethod Method, string Path, Func<HttpContent?> Body)[] endpoints =
        [
            (HttpMethod.Get, AdminUrl, () => null),
            (HttpMethod.Put, $"{AdminUrl}/texts", () => JsonContent.Create(AllTexts())),
            (HttpMethod.Put, $"{AdminUrl}/poster", () => PictureForm(Png(400, 300))),
            (HttpMethod.Put, $"{AdminUrl}/video", () => VideoForm(Mp4())),
            (HttpMethod.Put, $"{AdminUrl}/video-mobile", () => VideoForm(Mp4())),
            (HttpMethod.Delete, $"{AdminUrl}/poster", () => null),
            (HttpMethod.Delete, $"{AdminUrl}/video", () => null),
            (HttpMethod.Delete, $"{AdminUrl}/video-mobile", () => null),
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
        foreach (var (who, client) in new[] { ("buyer", buyer), ("support", support), ("finance", finance) })
            foreach (var e in endpoints)
                (await client.SendAsync(new HttpRequestMessage(e.Method, e.Path) { Content = e.Body() })).StatusCode
                    .Should().Be(HttpStatusCode.Forbidden, $"{who}: {e.Method} {e.Path}");

        StoredFiles().Should().BeEmpty();
        await using var db = Db(factory);
        (await db.ProfileHeroes.CountAsync()).Should().Be(0);
        (await AuditActionsAsync(factory)).Should().BeEmpty();

        // the public read stays open and read-only
        (await anonymous.GetAsync(PublicUrl)).StatusCode.Should().Be(HttpStatusCode.OK);
        (await anonymous.PutAsJsonAsync($"{PublicUrl}", AllTexts())).StatusCode.Should().Be(HttpStatusCode.MethodNotAllowed);
    }

    // ----- texts -----

    [PostgresFact]
    public async Task Texts_RoundTrip_AreCleaned_ClearedWithNull_AndValidatedWithTheirJsonNames()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        using var anonymous = factory.CreateClient();

        var empty = await DataAsync(await admin.GetAsync(AdminUrl), HttpStatusCode.OK);
        empty.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(["eyebrowEn", "eyebrowBn", "taglineEn", "taglineBn", "leadEn", "leadBn",
            "ctaProjectsEn", "ctaProjectsBn", "ctaContactEn", "ctaContactBn", "poster", "video", "videoMobile", "version", "updatedAtUtc"]);
        empty.GetProperty("eyebrowEn").ValueKind.Should().Be(JsonValueKind.Null);
        empty.GetProperty("version").GetInt32().Should().Be(0);
        empty.GetProperty("poster").EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(["hasFile", "bytes", "uploadedAt", "url"]);
        empty.GetProperty("poster").GetProperty("hasFile").GetBoolean().Should().BeFalse();

        var publicEmpty = await anonymous.GetAsync(PublicUrl);
        publicEmpty.Headers.CacheControl!.MaxAge.Should().Be(TimeSpan.FromSeconds(60));
        var pe = await DataAsync(publicEmpty, HttpStatusCode.OK);
        pe.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(["eyebrowEn", "eyebrowBn", "taglineEn", "taglineBn", "leadEn", "leadBn",
            "ctaProjectsEn", "ctaProjectsBn", "ctaContactEn", "ctaContactBn", "posterUrl", "videoUrl", "videoMobileUrl", "version"]);
        pe.GetProperty("posterUrl").ValueKind.Should().Be(JsonValueKind.Null);

        var set = await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/texts", AllTexts()), HttpStatusCode.OK);
        set.GetProperty("eyebrowEn").GetString().Should().Be("Industrial automation", "trimmed, control character removed");
        set.GetProperty("ctaContactBn").GetString().Should().Be("যোগাযোগ");
        set.GetProperty("leadBn").ValueKind.Should().Be(JsonValueKind.Null);
        set.GetProperty("version").GetInt32().Should().Be(0, "texts do not change the media URLs");

        var pub = await DataAsync(await anonymous.GetAsync(PublicUrl), HttpStatusCode.OK);
        pub.GetProperty("taglineEn").GetString().Should().Be("Real machines, real screens");
        pub.GetProperty("eyebrowBn").GetString().Should().Be("শিল্প অটোমেশন");
        pub.GetProperty("leadBn").ValueKind.Should().Be(JsonValueKind.Null);

        // refusals keep the stored texts
        var tooLong = await admin.PutAsJsonAsync($"{AdminUrl}/texts", AllTexts(eyebrowEn: new string('e', 121)));
        tooLong.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await ErrorOf(tooLong)).Fields.Should().Equal("eyebrowEn");
        var leadTooLong = await admin.PutAsJsonAsync($"{AdminUrl}/texts", AllTexts(leadEn: new string('l', 401)));
        (await ErrorOf(leadTooLong)).Fields.Should().Equal("leadEn");
        var cta = await admin.PutAsJsonAsync($"{AdminUrl}/texts", new { ctaContactBn = new string('ক', 41) });
        cta.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await ErrorOf(cta)).Fields.Should().Equal("ctaContactBn");
        (await DataAsync(await admin.GetAsync(AdminUrl), HttpStatusCode.OK)).GetProperty("eyebrowEn").GetString().Should().Be("Industrial automation");

        // null (or blank) clears: the website shows its own text again
        var cleared = await DataAsync(await admin.PutAsJsonAsync($"{AdminUrl}/texts", new { eyebrowEn = "  ", taglineEn = "Only this" }), HttpStatusCode.OK);
        cleared.GetProperty("eyebrowEn").ValueKind.Should().Be(JsonValueKind.Null);
        cleared.GetProperty("ctaContactBn").ValueKind.Should().Be(JsonValueKind.Null);
        cleared.GetProperty("taglineEn").GetString().Should().Be("Only this");
        cleared.GetProperty("updatedAtUtc").ValueKind.Should().NotBe(JsonValueKind.Null);

        (await AuditActionsAsync(factory)).Should().Equal("content.hero.texts_changed", "content.hero.texts_changed");
        await using var db = Db(factory);
        (await db.ProfileHeroes.CountAsync()).Should().Be(1, "one row only");
    }

    // ----- the poster -----

    [PostgresFact]
    public async Task ThePoster_IsReencodedToOurJpeg_WithoutExif_AtMost2400px_ServedWithVersionedUrl_ReplacedAndRemoved()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        using var anonymous = factory.CreateClient();

        byte[] upload = JpegWithExif(3000, 1000);
        upload.AsSpan().IndexOf(Encoding.ASCII.GetBytes(ExifMarker)).Should().BePositive("the upload carries the EXIF segment");
        var set = await DataAsync(await admin.PutAsync($"{AdminUrl}/poster", FileForm(upload, "poster.jpg", "image/jpeg")), HttpStatusCode.OK);
        var poster = set.GetProperty("poster");
        poster.GetProperty("hasFile").GetBoolean().Should().BeTrue();
        poster.GetProperty("uploadedAt").ValueKind.Should().Be(JsonValueKind.String);
        set.GetProperty("version").GetInt32().Should().Be(1);
        string url = poster.GetProperty("url").GetString()!;
        url.Should().Be($"{PublicUrl}/poster?v=1");

        string stored = StoredFiles().Should().ContainSingle().Subject;
        stored.Replace('\\', '/').Should().MatchRegex("content/company-profile/hero/[0-9a-f]{32}\\.jpg$");
        byte[] jpeg = await File.ReadAllBytesAsync(stored);
        poster.GetProperty("bytes").GetInt64().Should().Be(jpeg.Length);
        jpeg[..3].Should().Equal(0xFF, 0xD8, 0xFF);
        jpeg.AsSpan().IndexOf("Exif"u8).Should().Be(-1, "no EXIF segment is kept");
        jpeg.AsSpan().IndexOf(Encoding.ASCII.GetBytes(ExifMarker)).Should().Be(-1);
        using (var decoded = SKBitmap.Decode(jpeg))
        {
            decoded.Width.Should().BeInRange(2001, 2400, "the long edge is at most 2400 px (a JPEG decodes in eighths), beyond the 2000 of product pictures");
            (decoded.Width / (double)decoded.Height).Should().BeApproximately(3.0, 0.01);
        }

        (await DataAsync(await anonymous.GetAsync(PublicUrl), HttpStatusCode.OK)).GetProperty("posterUrl").GetString().Should().Be(url);
        var image = await anonymous.GetAsync(url);
        image.StatusCode.Should().Be(HttpStatusCode.OK);
        image.Content.Headers.ContentType!.MediaType.Should().Be("image/jpeg");
        image.Headers.GetValues("X-Content-Type-Options").Should().Contain("nosniff");
        image.Headers.GetValues("Cross-Origin-Resource-Policy").Should().Equal("cross-origin");
        image.Headers.CacheControl!.MaxAge.Should().Be(TimeSpan.FromDays(365), "the current version never changes");
        (await image.Content.ReadAsByteArrayAsync()).Should().Equal(jpeg);
        (await anonymous.GetAsync($"{PublicUrl}/poster")).Headers.CacheControl!.MaxAge.Should().Be(TimeSpan.FromSeconds(60), "no version = short cache");

        // refusals: not a picture, a wrong name, too small; nothing new is stored
        (await admin.PutAsync($"{AdminUrl}/poster", PictureForm(Encoding.ASCII.GetBytes("<html>x</html>")))).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PutAsync($"{AdminUrl}/poster", PictureForm(Png(400, 300), "poster.gif"))).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PutAsync($"{AdminUrl}/poster", PictureForm(Png(100, 100)))).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        StoredFiles().Should().ContainSingle().Which.Should().Be(stored);

        // replace: a new file and version, the old file is gone after the new one is saved
        var replaced = await DataAsync(await admin.PutAsync($"{AdminUrl}/poster", PictureForm(Png(3000, 1500))), HttpStatusCode.OK);
        replaced.GetProperty("version").GetInt32().Should().Be(2);
        replaced.GetProperty("poster").GetProperty("url").GetString().Should().Be($"{PublicUrl}/poster?v=2");
        string second = StoredFiles().Should().ContainSingle().Subject;
        second.Should().NotBe(stored);
        using (var decoded = SKBitmap.Decode(await File.ReadAllBytesAsync(second)))
            (decoded.Width, decoded.Height).Should().Be((2400, 1200), "the long edge is cut to 2400 px");

        var removed = await DataAsync(await admin.DeleteAsync($"{AdminUrl}/poster"), HttpStatusCode.OK);
        removed.GetProperty("poster").GetProperty("hasFile").GetBoolean().Should().BeFalse();
        removed.GetProperty("poster").GetProperty("url").ValueKind.Should().Be(JsonValueKind.Null);
        removed.GetProperty("version").GetInt32().Should().Be(3);
        StoredFiles().Should().BeEmpty();
        (await anonymous.GetAsync($"{PublicUrl}/poster")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await DataAsync(await anonymous.GetAsync(PublicUrl), HttpStatusCode.OK)).GetProperty("posterUrl").ValueKind.Should().Be(JsonValueKind.Null);
        (await admin.DeleteAsync($"{AdminUrl}/poster")).StatusCode.Should().Be(HttpStatusCode.NotFound, "already empty");

        (await AuditActionsAsync(factory)).Should().Equal("content.hero.poster_set", "content.hero.poster_set", "content.hero.poster_deleted");
    }

    // ----- the videos -----

    [PostgresFact]
    public async Task Videos_AreStoredAsUploaded_ServedWithRanges_Versioned_Replaced_AndRemoved()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);
        using var anonymous = factory.CreateClient();
        byte[] wide = Mp4(10_000, 1);
        byte[] phone = Mp4(3_000, 2);

        var set = await DataAsync(await admin.PutAsync($"{AdminUrl}/video", VideoForm(wide, "Hero.MP4")), HttpStatusCode.OK);
        set.GetProperty("video").GetProperty("bytes").GetInt64().Should().Be(wide.Length);
        set.GetProperty("videoMobile").GetProperty("hasFile").GetBoolean().Should().BeFalse();
        set = await DataAsync(await admin.PutAsync($"{AdminUrl}/video-mobile", VideoForm(phone)), HttpStatusCode.OK);
        set.GetProperty("version").GetInt32().Should().Be(2);
        set.GetProperty("videoMobile").GetProperty("bytes").GetInt64().Should().Be(phone.Length);
        StoredFiles().Should().HaveCount(2).And.OnlyContain(f => f.Replace('\\', '/').Contains("content/company-profile/hero/"));
        StoredFiles().Select(File.ReadAllBytes).Should().ContainEquivalentOf(wide, "stored as uploaded");

        var pub = await DataAsync(await anonymous.GetAsync(PublicUrl), HttpStatusCode.OK);
        string videoUrl = pub.GetProperty("videoUrl").GetString()!;
        videoUrl.Should().Be($"{PublicUrl}/video?v=2");
        pub.GetProperty("videoMobileUrl").GetString().Should().Be($"{PublicUrl}/video-mobile?v=2");
        pub.GetProperty("posterUrl").ValueKind.Should().Be(JsonValueKind.Null);
        pub.GetProperty("version").GetInt32().Should().Be(2);

        var full = await anonymous.GetAsync(videoUrl);
        full.StatusCode.Should().Be(HttpStatusCode.OK);
        full.Content.Headers.ContentType!.MediaType.Should().Be("video/mp4");
        full.Headers.GetValues("X-Content-Type-Options").Should().Contain("nosniff");
        full.Headers.AcceptRanges.Should().Contain("bytes");
        full.Headers.CacheControl!.MaxAge.Should().Be(TimeSpan.FromDays(365));
        full.Content.Headers.ContentDisposition!.DispositionType.Should().Be("inline");
        (await full.Content.ReadAsByteArrayAsync()).Should().Equal(wide);

        var ranged = new HttpRequestMessage(HttpMethod.Get, videoUrl);
        ranged.Headers.Range = new RangeHeaderValue(100, 199);
        var part = await anonymous.SendAsync(ranged);
        part.StatusCode.Should().Be(HttpStatusCode.PartialContent);
        part.Content.Headers.ContentRange!.ToString().Should().Be($"bytes 100-199/{wide.Length}");
        (await part.Content.ReadAsByteArrayAsync()).Should().Equal(wide[100..200]);
        var phoneRange = new HttpRequestMessage(HttpMethod.Get, $"{PublicUrl}/video-mobile?v=2");
        phoneRange.Headers.Range = new RangeHeaderValue(0, 9);
        (await anonymous.SendAsync(phoneRange)).StatusCode.Should().Be(HttpStatusCode.PartialContent);

        // replace the wide video: a new URL version, the old file is gone
        string[] before = StoredFiles();
        var replaced = await DataAsync(await admin.PutAsync($"{AdminUrl}/video", VideoForm(Mp4(5_000, 3))), HttpStatusCode.OK);
        replaced.GetProperty("video").GetProperty("url").GetString().Should().Be($"{PublicUrl}/video?v=3");
        StoredFiles().Should().HaveCount(2);
        StoredFiles().Except(before).Should().ContainSingle();
        (await DataAsync(await anonymous.GetAsync(PublicUrl), HttpStatusCode.OK)).GetProperty("videoUrl").GetString().Should().NotBe(videoUrl);
        (await anonymous.GetAsync(videoUrl)).Headers.CacheControl!.MaxAge.Should().Be(TimeSpan.FromSeconds(60), "an old version is not cached long");

        // delete the wide video; the phone one stays
        var removed = await DataAsync(await admin.DeleteAsync($"{AdminUrl}/video"), HttpStatusCode.OK);
        removed.GetProperty("video").GetProperty("hasFile").GetBoolean().Should().BeFalse();
        removed.GetProperty("videoMobile").GetProperty("hasFile").GetBoolean().Should().BeTrue();
        StoredFiles().Should().ContainSingle().Which.Should().EndWith("-video-mobile.mp4");
        (await anonymous.GetAsync($"{PublicUrl}/video")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await DataAsync(await anonymous.GetAsync(PublicUrl), HttpStatusCode.OK)).GetProperty("videoUrl").ValueKind.Should().Be(JsonValueKind.Null);
        (await admin.DeleteAsync($"{AdminUrl}/video")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        await DataAsync(await admin.DeleteAsync($"{AdminUrl}/video-mobile"), HttpStatusCode.OK);
        StoredFiles().Should().BeEmpty();

        (await AuditActionsAsync(factory)).Should().Equal("content.hero.video_set", "content.hero.video_mobile_set", "content.hero.video_set",
            "content.hero.video_deleted", "content.hero.video_mobile_deleted");
    }

    [PostgresFact]
    public async Task AVideoThatIsNotAnMp4_Infected_OrOverItsSlotLimit_IsRefused_AndNothingIsStored()
    {
        var factory = Factory();
        using var admin = await AdminAsync(factory);

        foreach (var (name, bytes, reason) in new (string, byte[], string)[]
        {
            ("page.mp4", Encoding.ASCII.GetBytes("<!doctype html><html><script>alert(document.cookie)</script></html>" + new string(' ', 64)), "Only MP4"),
            ("setup.mp4", [.. "MZ"u8, .. new byte[4096]], "Only MP4"),
            ("movie.mp4", [0, 0, 0, 20, .. "ftypqt  "u8, 0, 0, 2, 0, .. "qt  "u8, .. new byte[4096]], "Only MP4"),
            ("hero.mov", Mp4(), "does not match"),
            ("empty.mp4", [], "empty"),
            ("tail.mp4", [.. Mp4(), .. Encoding.ASCII.GetBytes(Eicar)], "virus"),
        })
        {
            foreach (var slot in new[] { "video", "video-mobile" })
            {
                var response = await admin.PutAsync($"{AdminUrl}/{slot}", VideoForm(bytes, name));
                response.StatusCode.Should().Be(HttpStatusCode.BadRequest, $"{slot} {name}: {await response.Content.ReadAsStringAsync()}");
                (await response.Content.ReadAsStringAsync()).Should().Contain(reason, name);
            }
        }

        byte[] mp4 = Mp4();
        var big = await admin.PutAsync($"{AdminUrl}/video-mobile", VideoForm([.. mp4, .. new byte[ProfileHeroRules.MaxVideoMobileBytes - mp4.Length + 1]]));
        big.StatusCode.Should().Be(HttpStatusCode.RequestEntityTooLarge, await big.Content.ReadAsStringAsync());
        (await ErrorOf(big)).Code.Should().Be("FILE_TOO_LARGE");

        StoredFiles().Should().BeEmpty();
        await using var db = Db(factory);
        (await db.ProfileHeroes.CountAsync()).Should().Be(0);
    }

    [PostgresFact]
    public async Task WhenTheScannerIsDown_NoPosterOrVideoIsAccepted_And503IsAnswered()
    {
        int closedPort;
        using (var probe = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0)) { probe.Start(); closedPort = ((IPEndPoint)probe.LocalEndpoint).Port; }
        var factory = Factory(("Antivirus:Host", "127.0.0.1"), ("Antivirus:Port", closedPort.ToString()), ("Antivirus:TimeoutSeconds", "2"));
        using var admin = await AdminAsync(factory);

        var video = await admin.PutAsync($"{AdminUrl}/video", VideoForm(Mp4()));
        video.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable, await video.Content.ReadAsStringAsync());
        (await ErrorOf(video)).Code.Should().Be("SCAN_UNAVAILABLE");
        (await admin.PutAsync($"{AdminUrl}/poster", PictureForm(Png(400, 300)))).StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);

        StoredFiles().Should().BeEmpty("an unscanned file is never kept");
        await using var db = Db(factory);
        (await db.ProfileHeroes.CountAsync()).Should().Be(0);
    }
}
