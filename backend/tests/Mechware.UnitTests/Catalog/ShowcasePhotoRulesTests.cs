using System.Text;
using FluentAssertions;
using Mechware.Application.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Content;
using Mechware.Domain.Identity;
using Mechware.Infrastructure.Documents;
using SkiaSharp;

namespace Mechware.UnitTests.Catalog;

/// <summary>
/// The company-profile photo ribbon: who may change it (a deliberate RBAC decision), keys and URLs, descriptions, the order, and the
/// shared picture gate (<see cref="PictureUpload"/>) that product pictures use too.
/// </summary>
public class ShowcasePhotoRulesTests
{
    private static string Hash(int n) => n.ToString("x").PadLeft(64, '0');

    private static ShowcasePhoto Photo(int n, int sortOrder = 0) =>
        new(Guid.NewGuid(), Hash(n), 800, 600, "Lathe in the workshop", null, sortOrder, null, DateTime.UtcNow);

    // ----- permission -----

    [Fact]
    public void PermissionCode_IsStable() => Permissions.ContentManage.Should().Be("content.manage");

    [Theory]
    [InlineData(Permissions.Roles.Buyer, false)]
    [InlineData(Permissions.Roles.Seller, false)]
    [InlineData(Permissions.Roles.Support, false)]
    [InlineData(Permissions.Roles.Moderator, false)]
    [InlineData(Permissions.Roles.Finance, false)]
    [InlineData(Permissions.Roles.Admin, true)]
    public void OnlyAdmin_HoldsContentManage(string role, bool granted) =>
        Permissions.GetDefaultPermissionsForRole(role).Contains(Permissions.ContentManage).Should().Be(granted);

    // ----- keys, URLs, the photo -----

    [Fact]
    public void KeysAndUrls_AreBuiltFromTheId_AndMatchThePattern()
    {
        var photo = Photo(1);
        photo.FullKey.Should().Be($"content/company-profile/{photo.Id:N}.jpg").And.MatchRegex(ShowcasePhotoRules.KeyPattern().ToString());
        photo.ThumbKey.Should().Be($"content/company-profile/{photo.Id:N}-thumb.jpg").And.MatchRegex(ShowcasePhotoRules.KeyPattern().ToString());
        ShowcasePhotoRules.KeyPattern().IsMatch("content/company-profile/../x.jpg").Should().BeFalse();
        ShowcasePhotoRules.PublicUrl(photo.Id).Should().Be($"/api/v1/storefront/company-profile/photos/{photo.Id:N}");
        ShowcasePhotoRules.PublicThumbUrl(photo.Id).Should().Be($"/api/v1/storefront/company-profile/photos/{photo.Id:N}/thumb");
    }

    [Fact]
    public void APhoto_NeedsAHexDigest_ASize_AndAPosition()
    {
        var id = Guid.NewGuid();
        FluentActions.Invoking(() => new ShowcasePhoto(id, "abc", 800, 600, "x", null, 0, null, DateTime.UtcNow)).Should().Throw<ValidationException>();
        FluentActions.Invoking(() => new ShowcasePhoto(id, Hash(1).ToUpperInvariant().Replace('0', 'A'), 800, 600, "x", null, 0, null, DateTime.UtcNow))
            .Should().Throw<ValidationException>();
        FluentActions.Invoking(() => new ShowcasePhoto(id, Hash(1), 0, 600, "x", null, 0, null, DateTime.UtcNow)).Should().Throw<ValidationException>();
        FluentActions.Invoking(() => new ShowcasePhoto(id, Hash(1), 800, 600, "x", null, -1, null, DateTime.UtcNow)).Should().Throw<ValidationException>();
    }

    // ----- descriptions -----

    [Fact]
    public void TheEnglishDescription_IsRequired_Cleaned_AndAtMost200()
    {
        var photo = Photo(1);
        photo.SetAlt("  CNC ‮ panel\r\n  close up ", " সিএনসি প্যানেল ");
        (photo.AltEn, photo.AltBn).Should().Be(("CNC panel close up", "সিএনসি প্যানেল"));
        photo.SetAlt("CNC", "   ");
        photo.AltBn.Should().BeNull("an empty Bangla text shows the English one");

        photo.Invoking(p => p.SetAlt("   ", "x")).Should().Throw<ValidationException>().Which.Message.Should().Contain("English");
        photo.Invoking(p => p.SetAlt(null, null)).Should().Throw<ValidationException>();
        photo.Invoking(p => p.SetAlt(new string('a', 200), new string('b', 200))).Should().NotThrow();
        photo.Invoking(p => p.SetAlt(new string('a', 201), null)).Should().Throw<ValidationException>().Which.Message.Should().Contain("200");
        photo.Invoking(p => p.SetAlt("ok", new string('b', 400))).Should().Throw<ValidationException>("a long text is refused, never cut");
        (photo.AltEn, photo.AltBn).Should().Be((new string('a', 200), new string('b', 200)), "a refused change leaves the photo as it was");
    }

    // ----- order -----

    [Fact]
    public void Reorder_NeedsExactlyTheCurrentPhotos_EachOnce()
    {
        var (a, b, c) = (Photo(1, 0), Photo(2, 1), Photo(3, 2));
        ShowcasePhoto[] all = [a, b, c];

        ShowcasePhotoRules.Reorder(all, [c.Id, a.Id, b.Id]);
        all.OrderBy(p => p.SortOrder).Select(p => p.Id).Should().Equal(c.Id, a.Id, b.Id);
        all.Select(p => p.SortOrder).Order().Should().Equal(0, 1, 2);

        FluentActions.Invoking(() => ShowcasePhotoRules.Reorder(all, [a.Id, b.Id])).Should().Throw<ValidationException>("every photo must be listed");
        FluentActions.Invoking(() => ShowcasePhotoRules.Reorder(all, [a.Id, a.Id, b.Id])).Should().Throw<ValidationException>("no repeats");
        FluentActions.Invoking(() => ShowcasePhotoRules.Reorder(all, [a.Id, b.Id, Guid.NewGuid()])).Should().Throw<ValidationException>("no strangers");
        FluentActions.Invoking(() => ShowcasePhotoRules.Reorder(all, [a.Id, b.Id, c.Id, Guid.NewGuid()])).Should().Throw<ValidationException>();
        all.OrderBy(p => p.SortOrder).Select(p => p.Id).Should().Equal(new[] { c.Id, a.Id, b.Id }, "a refused order changes nothing");
    }

    // ----- the shared picture gate -----

    private sealed class FixedScanner(ScanOutcome outcome) : IVirusScanner
    {
        public Task<ScanResult> ScanAsync(Stream content, CancellationToken ct = default) =>
            Task.FromResult(new ScanResult(outcome, outcome == ScanOutcome.Infected ? "Test\r\nSig" : null));
    }

    private static byte[] Png(int width, int height)
    {
        using var bitmap = new SKBitmap(width, height);
        using (var canvas = new SKCanvas(bitmap)) canvas.Clear(SKColors.Teal);
        using var data = bitmap.Encode(SKEncodedImageFormat.Png, 90);
        return data.ToArray();
    }

    [Fact]
    public async Task TheGate_ChecksTypeNameAndSize_BeforeAnythingElse()
    {
        await FluentActions.Awaiting(() => PictureUpload.ReadAsync("a.svg", new MemoryStream(Encoding.ASCII.GetBytes("<svg onload='x'/>")), default))
            .Should().ThrowAsync<ValidationException>().WithMessage("*Only JPEG, PNG or WebP*");
        await FluentActions.Awaiting(() => PictureUpload.ReadAsync("a.jpg", new MemoryStream(Png(300, 300)), default))
            .Should().ThrowAsync<ValidationException>().WithMessage("*does not match*");
        await FluentActions.Awaiting(() => PictureUpload.ReadAsync("a.png", new MemoryStream(Png(150, 300)), default))
            .Should().ThrowAsync<ValidationException>().WithMessage("*too small*");
        await FluentActions.Awaiting(() => PictureUpload.ReadAsync("a.png", new MemoryStream([]), default))
            .Should().ThrowAsync<ValidationException>().WithMessage("*empty*");
        byte[] png = Png(300, 300);
        await FluentActions.Awaiting(() => PictureUpload.ReadAsync("a.png", new MemoryStream([.. png, .. new byte[ProductImageRulesMax - png.Length + 1]]), default))
            .Should().ThrowAsync<PayloadTooLargeException>();

        var ok = await PictureUpload.ReadAsync("a.png", new MemoryStream(png), default);
        ok.Sha256.Should().MatchRegex("^[0-9a-f]{64}$");
    }

    private const long ProductImageRulesMax = Mechware.Domain.Catalog.ProductImageRules.MaxUploadBytes;

    [Fact]
    public async Task TheScan_FailsClosed_AndAVirusIsA400()
    {
        var picture = await PictureUpload.ReadAsync("a.png", new MemoryStream(Png(300, 300)), default);
        var logged = new List<ScanOutcome>();

        await PictureUpload.ScanAsync(new FixedScanner(ScanOutcome.Clean), picture.Upload, s => logged.Add(s.Outcome), default);
        logged.Should().BeEmpty();

        (await FluentActions.Awaiting(() => PictureUpload.ScanAsync(new FixedScanner(ScanOutcome.Unavailable), picture.Upload, s => logged.Add(s.Outcome), default))
            .Should().ThrowAsync<ServiceUnavailableException>()).Which.Code.Should().Be("SCAN_UNAVAILABLE");
        await FluentActions.Awaiting(() => PictureUpload.ScanAsync(new FixedScanner(ScanOutcome.Infected), picture.Upload, s => logged.Add(s.Outcome), default))
            .Should().ThrowAsync<ValidationException>().WithMessage("*virus*");
        logged.Should().Equal(ScanOutcome.Unavailable, ScanOutcome.Infected);
        PictureUpload.LoggableSignature(new ScanResult(ScanOutcome.Infected, "Test\r\nSig")).Should().Be("TestSig");
    }

    [Fact]
    public async Task TheStoredPicture_IsOurJpeg_AndASmallCopy()
    {
        var picture = await PictureUpload.ReadAsync("a.png", new MemoryStream(Png(2400, 1200)), default);
        var image = PictureUpload.Reencode(picture);
        (image.Width, image.Height).Should().Be((2000, 1000));
        image.Jpeg[..3].Should().Equal(0xFF, 0xD8, 0xFF);
        using var thumb = SKBitmap.Decode(image.Thumb);
        (thumb.Width, thumb.Height).Should().Be((480, 240));
        image.Sha256.Should().Be(picture.Sha256, "the digest is of what was uploaded");
    }
}
