using System.Text;
using FluentAssertions;
using Mechware.Application.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Content;
using Mechware.Infrastructure.Documents;
using Microsoft.Extensions.Logging.Abstractions;

namespace Mechware.UnitTests.Catalog;

/// <summary>
/// The company profile's projects and client names: key format, the two lists, the year, text lengths and cleaning, the limits, and
/// the MP4 check of the video gate (<see cref="VideoUpload"/>), including files that only pretend to be MP4.
/// </summary>
public class ProfileProjectRulesTests
{
    private static ProfileProjectFields Fields(string key = "p01", string tech = "siemens", string? sector = "water", int? year = 2024,
        string? titleEn = "Web-based ETP SCADA", string? storyEn = "A SCADA system.", string? clientEn = null, string? titleBn = null) =>
        new(key, true, year, tech, sector, true, titleEn, titleBn, "Plant control from anywhere.", null, clientEn, null, "Garment exporter", null,
            "Siemens", null, storyEn, null, "We built the SCADA.", null);

    private static string Hash(int n) => n.ToString("x").PadLeft(64, '0');

    private static ProfileProject Project(ProfileProjectFields? f = null) => new(Guid.NewGuid(), f ?? Fields(), 0, null, DateTime.UtcNow);

    /// <summary>An ISO-BMFF ftyp box with <paramref name="major"/> and the compatible brands, then an mdat header and some bytes.</summary>
    public static byte[] Mp4(string major = "isom", params string[] compatible)
    {
        int size = 16 + 4 * compatible.Length;
        var bytes = new List<byte> { 0, 0, (byte)(size >> 8), (byte)size };
        bytes.AddRange(Encoding.ASCII.GetBytes("ftyp" + major));
        bytes.AddRange([0, 0, 2, 0]);
        foreach (var c in compatible) bytes.AddRange(Encoding.ASCII.GetBytes(c));
        bytes.AddRange([0, 0, 0, 72]);
        bytes.AddRange(Encoding.ASCII.GetBytes("mdat"));
        bytes.AddRange(new byte[64]);
        return [.. bytes];
    }

    // ----- key, lists, year -----

    [Theory]
    [InlineData("p01", true)]
    [InlineData("n23", true)]
    [InlineData("etp-scada", true)]
    [InlineData("ab", true)]
    [InlineData("a", false)]
    [InlineData("P01", false)]
    [InlineData("p_01", false)]
    [InlineData("p 01", false)]
    [InlineData("../x", false)]
    [InlineData("", false)]
    public void TheKey_IsASlugOf2To40(string key, bool ok)
    {
        var act = () => ProfileProjectRules.Clean(Fields(key: key));
        if (ok) act.Should().NotThrow();
        else act.Should().Throw<ValidationException>().Which.Errors.Single().Field.Should().Be("key");
        FluentActions.Invoking(() => ProfileProjectRules.Clean(Fields(key: new string('a', 41)))).Should().Throw<ValidationException>();
        ProfileProjectRules.Clean(Fields(key: new string('a', 40))).Key.Should().HaveLength(40);
        ProfileProjectRules.Clean(Fields(key: "  p02 ")).Key.Should().Be("p02", "surrounding spaces are trimmed");
    }

    [Fact]
    public void TechSectorAndYear_AreFromTheLists()
    {
        foreach (var t in new[] { "siemens", "mitsubishi", "delta", "yaskawa", "omron", "schneider", "other" })
            ProfileProjectRules.Clean(Fields(tech: t)).Tech.Should().Be(t);
        ProfileProjectRules.Clean(Fields(tech: " Siemens ")).Tech.Should().Be("siemens");
        ProfileProjectRules.Techs.Should().Equal("siemens", "mitsubishi", "delta", "yaskawa", "omron", "schneider", "other");
        FluentActions.Invoking(() => ProfileProjectRules.Clean(Fields(tech: "beckhoff"))).Should().Throw<ValidationException>().Which.Errors.Single().Field.Should().Be("tech");
        FluentActions.Invoking(() => ProfileProjectRules.Clean(Fields(tech: ""))).Should().Throw<ValidationException>();

        foreach (var s in new[] { "textile", "food", "pharma", "paper", "electronics", "chemicals", "steel", "water" })
            ProfileProjectRules.Clean(Fields(sector: s)).Sector.Should().Be(s);
        ProfileProjectRules.Clean(Fields(sector: null)).Sector.Should().BeNull();
        ProfileProjectRules.Clean(Fields(sector: "  ")).Sector.Should().BeNull();
        FluentActions.Invoking(() => ProfileProjectRules.Clean(Fields(sector: "mining"))).Should().Throw<ValidationException>().Which.Errors.Single().Field.Should().Be("sector");

        ProfileProjectRules.Clean(Fields(year: null)).Year.Should().BeNull();
        ProfileProjectRules.Clean(Fields(year: 2000)).Year.Should().Be(2000);
        ProfileProjectRules.Clean(Fields(year: 2100)).Year.Should().Be(2100);
        FluentActions.Invoking(() => ProfileProjectRules.Clean(Fields(year: 1999))).Should().Throw<ValidationException>();
        FluentActions.Invoking(() => ProfileProjectRules.Clean(Fields(year: 2101))).Should().Throw<ValidationException>();
    }

    // ----- texts -----

    [Fact]
    public void Texts_AreRequiredInEnglish_Cleaned_AndRefusedWhenTooLong()
    {
        FluentActions.Invoking(() => ProfileProjectRules.Clean(Fields(titleEn: "   "))).Should().Throw<ValidationException>().Which.Errors.Single().Field.Should().Be("titleEn");
        FluentActions.Invoking(() => ProfileProjectRules.Clean(Fields(storyEn: null))).Should().Throw<ValidationException>().Which.Errors.Single().Field.Should().Be("storyEn");
        ProfileProjectRules.Clean(Fields(titleEn: new string('a', 120))).TitleEn.Should().HaveLength(120);
        FluentActions.Invoking(() => ProfileProjectRules.Clean(Fields(titleEn: new string('a', 121)))).Should().Throw<ValidationException>().WithMessage("*120*");
        FluentActions.Invoking(() => ProfileProjectRules.Clean(Fields(titleBn: new string('ক', 121)))).Should().Throw<ValidationException>();
        ProfileProjectRules.Clean(Fields(storyEn: new string('s', 1500))).StoryEn.Should().HaveLength(1500);
        FluentActions.Invoking(() => ProfileProjectRules.Clean(Fields(storyEn: new string('s', 1501)))).Should().Throw<ValidationException>().WithMessage("*1500*");
        ProfileProjectRules.Clean(Fields(clientEn: "  ")).ClientEn.Should().BeNull("the client is optional");
        FluentActions.Invoking(() => ProfileProjectRules.Clean(Fields(clientEn: new string('c', 151)))).Should().Throw<ValidationException>();

        var f = ProfileProjectRules.Clean(Fields(titleEn: "  Web\u202E-based \r\n ETP\u200B SCADA ", titleBn: " র\u200D্যাব ",
            storyEn: "First line.  \r\n\r\n\r\n  Second\tline.\u2028Third.\n\n"));
        f.TitleEn.Should().Be("Web-based ETP SCADA", "bidi overrides and zero-width spaces are removed, spaces collapsed");
        f.TitleBn.Should().Be("র\u200D্যাব", "the Bangla joiner shapes the letters and is kept");
        f.StoryEn.Should().Be("First line.\n\nSecond line.\nThird.", "a story keeps its paragraphs (one empty line at most)");
        f.TitleBn.Should().NotBeNull();
        ProfileProjectRules.Clean(Fields()).SummaryBn.Should().BeNull("an empty Bangla text shows the English one");
    }

    [Fact]
    public void ARefusedUpdate_LeavesTheProjectAsItWas()
    {
        var project = Project();
        project.Invoking(p => p.Update(Fields(key: "Bad Key", titleEn: "New"), DateTime.UtcNow)).Should().Throw<ValidationException>();
        (project.Key, project.TitleEn).Should().Be(("p01", "Web-based ETP SCADA"));
    }

    // ----- photos -----

    [Fact]
    public void Photos_HaveOurKeys_ACaption_AtMost12_AndNoDuplicate()
    {
        var project = Project();
        var first = project.AddPhoto(Guid.NewGuid(), Hash(1), 800, 600, " Control panel ", null, DateTime.UtcNow);
        first.FullKey.Should().Be($"content/company-profile/projects/{first.Id:N}.jpg");
        first.ThumbKey.Should().Be($"content/company-profile/projects/{first.Id:N}-thumb.jpg");
        first.CaptionEn.Should().Be("Control panel");
        ProfileProjectRules.PhotoUrl(first.Id).Should().Be($"/api/v1/storefront/company-profile/projects/photos/{first.Id:N}");
        ProfileProjectRules.PhotoThumbUrl(first.Id).Should().Be($"/api/v1/storefront/company-profile/projects/photos/{first.Id:N}/thumb");

        project.Invoking(p => p.AddPhoto(Guid.NewGuid(), Hash(1), 800, 600, "x", null, DateTime.UtcNow)).Should().Throw<ConflictException>();
        project.Invoking(p => p.AddPhoto(Guid.NewGuid(), Hash(2), 800, 600, "  ", "বাংলা", DateTime.UtcNow)).Should().Throw<ValidationException>()
            .Which.Errors.Single().Field.Should().Be("captionEn");
        project.Invoking(p => p.AddPhoto(Guid.NewGuid(), Hash(2), 800, 600, new string('a', 201), null, DateTime.UtcNow)).Should().Throw<ValidationException>();
        project.Invoking(p => p.AddPhoto(Guid.NewGuid(), "ABC", 800, 600, "x", null, DateTime.UtcNow)).Should().Throw<ValidationException>();

        for (int i = 2; i <= ProfileProjectRules.MaxPhotos; i++) project.AddPhoto(Guid.NewGuid(), Hash(i), 800, 600, $"Photo {i}", null, DateTime.UtcNow);
        project.Photos.Select(p => p.SortOrder).Should().Equal(Enumerable.Range(0, 12));
        project.Invoking(p => p.AddPhoto(Guid.NewGuid(), Hash(99), 800, 600, "x", null, DateTime.UtcNow)).Should().Throw<ValidationException>().WithMessage("*12*");

        project.RemovePhoto(project.Photos[3], DateTime.UtcNow);
        project.Photos.OrderBy(p => p.SortOrder).Select(p => p.SortOrder).Should().Equal(Enumerable.Range(0, 11), "the gap closes");
    }

    [Fact]
    public void Reorder_NeedsExactlyTheCurrentItems_EachOnce()
    {
        var project = Project();
        var (a, b, c) = (project.AddPhoto(Guid.NewGuid(), Hash(1), 8, 6, "a", null, DateTime.UtcNow),
            project.AddPhoto(Guid.NewGuid(), Hash(2), 8, 6, "b", null, DateTime.UtcNow), project.AddPhoto(Guid.NewGuid(), Hash(3), 8, 6, "c", null, DateTime.UtcNow));
        void Reorder(params Guid[] ids) => ProfileProjectRules.Reorder(project.Photos, ids, p => p.Id, (p, i) => p.MoveTo(i), "photo");

        Reorder(c.Id, a.Id, b.Id);
        project.Photos.OrderBy(p => p.SortOrder).Select(p => p.Id).Should().Equal(c.Id, a.Id, b.Id);
        FluentActions.Invoking(() => Reorder(a.Id, b.Id)).Should().Throw<ValidationException>();
        FluentActions.Invoking(() => Reorder(a.Id, a.Id, b.Id)).Should().Throw<ValidationException>();
        FluentActions.Invoking(() => Reorder(a.Id, b.Id, Guid.NewGuid())).Should().Throw<ValidationException>();
        project.Photos.OrderBy(p => p.SortOrder).Select(p => p.Id).Should().Equal(new[] { c.Id, a.Id, b.Id }, "a refused order changes nothing");
    }

    [Fact]
    public void Featuring_SetsBothFieldsTogether()
    {
        var project = Project();
        project.Feature(3);
        (project.IsFeatured, project.FeaturedOrder).Should().Be((true, 3));
        project.Feature(null);
        (project.IsFeatured, project.FeaturedOrder).Should().Be((false, (int?)null));
    }

    // ----- clients -----

    [Fact]
    public void AClientName_IsRequired_Cleaned_AtMost100_AndFoldedForUniqueness()
    {
        var client = new ProfileClient(Guid.NewGuid(), "  Square  Food\t& Beverage ", true, 0, DateTime.UtcNow);
        client.Name.Should().Be("Square Food & Beverage");
        client.NormalizedName.Should().Be(new ProfileClient(Guid.NewGuid(), "square food & BEVERAGE", true, 1, DateTime.UtcNow).NormalizedName);
        FluentActions.Invoking(() => new ProfileClient(Guid.NewGuid(), "   ", true, 0, DateTime.UtcNow)).Should().Throw<ValidationException>();
        FluentActions.Invoking(() => new ProfileClient(Guid.NewGuid(), new string('n', 101), true, 0, DateTime.UtcNow)).Should().Throw<ValidationException>();
        new ProfileClient(Guid.NewGuid(), new string('n', 100), true, 0, DateTime.UtcNow).Name.Should().HaveLength(100);
    }

    // ----- the MP4 gate -----

    [Fact]
    public void Mp4_IsRecognisedByItsFtypBox_MajorOrCompatibleBrand()
    {
        foreach (var brand in new[] { "isom", "iso2", "mp41", "mp42", "avc1" })
            ProfileProjectRules.IsMp4(Mp4(brand)).Should().BeTrue(brand);
        ProfileProjectRules.IsMp4(Mp4("M4V ", "M4V ", "M4A ", "mp42", "isom")).Should().BeTrue("an MP4 brand among the compatible ones");
        ProfileProjectRules.IsMp4(Mp4("qt  ", "qt  ")).Should().BeFalse("a QuickTime movie is not an MP4");
        ProfileProjectRules.IsMp4(Mp4("3gp4", "3gp4")).Should().BeFalse();
        ProfileProjectRules.IsMp4(Encoding.ASCII.GetBytes("<html><script>alert(document.cookie)</script></html>")).Should().BeFalse();
        ProfileProjectRules.IsMp4([.. "MZ"u8, .. new byte[100]]).Should().BeFalse("a program renamed to .mp4");
        ProfileProjectRules.IsMp4([.. "GIF89a"u8, .. new byte[100]]).Should().BeFalse();
        ProfileProjectRules.IsMp4([0, 0, 0, 24, .. "ftyp"u8]).Should().BeFalse("too short to hold a brand");
        byte[] hugeBox = Mp4();
        hugeBox[2] = 0xFF;
        ProfileProjectRules.IsMp4(hugeBox).Should().BeFalse("an ftyp box of 65 KB is not a real one");
        ProfileProjectRules.VideoNameAgrees("loop.MP4").Should().BeTrue();
        ProfileProjectRules.VideoNameAgrees("loop").Should().BeTrue();
        ProfileProjectRules.VideoNameAgrees("loop.mov").Should().BeFalse();
        ProfileProjectRules.VideoNameAgrees("loop.mp4.exe").Should().BeFalse();
        ProfileProjectRules.VideoKeyFor(Guid.Empty).Should().Be("content/company-profile/projects/00000000000000000000000000000000.mp4");
    }

    [Fact]
    public async Task TheVideoGate_RefusesFakes_EmptyAndOversize_AndHashesWhatArrived()
    {
        await FluentActions.Awaiting(() => VideoUpload.ReadAsync("clip.mp4", new MemoryStream(Encoding.ASCII.GetBytes("<!doctype html><html><body>hi</body></html>" + new string(' ', 80))), default))
            .Should().ThrowAsync<ValidationException>().WithMessage("*Only MP4*");
        await FluentActions.Awaiting(() => VideoUpload.ReadAsync("clip.mp4", new MemoryStream([.. "MZ\x90\0"u8, .. new byte[500]]), default))
            .Should().ThrowAsync<ValidationException>().WithMessage("*Only MP4*");
        await FluentActions.Awaiting(() => VideoUpload.ReadAsync("short.mp4", new MemoryStream("<b>"u8.ToArray()), default))
            .Should().ThrowAsync<ValidationException>().WithMessage("*Only MP4*");
        await FluentActions.Awaiting(() => VideoUpload.ReadAsync("clip.mp4", new MemoryStream([]), default))
            .Should().ThrowAsync<ValidationException>().WithMessage("*empty*");
        await FluentActions.Awaiting(() => VideoUpload.ReadAsync("clip.mov", new MemoryStream(Mp4()), default))
            .Should().ThrowAsync<ValidationException>().WithMessage("*does not match*");
        byte[] mp4 = Mp4();
        await FluentActions.Awaiting(() => VideoUpload.ReadAsync("big.mp4", new MemoryStream([.. mp4, .. new byte[ProfileProjectRules.MaxVideoBytes - mp4.Length + 1]]), default))
            .Should().ThrowAsync<PayloadTooLargeException>();

        var ok = await VideoUpload.ReadAsync("clip.mp4", new MemoryStream([.. mp4, .. new byte[ProfileProjectRules.MaxVideoBytes - mp4.Length]]), default);
        ok.Upload.LongLength.Should().Be(ProfileProjectRules.MaxVideoBytes, "exactly 12 MB is allowed");
        ok.Sha256.Should().MatchRegex("^[0-9a-f]{64}$");
    }

    private sealed class FixedScanner(ScanOutcome outcome) : IVirusScanner
    {
        public Task<ScanResult> ScanAsync(Stream content, CancellationToken ct = default) => Task.FromResult(new ScanResult(outcome, "Eicar"));
    }

    [Fact]
    public async Task TheVideoScan_FailsClosed()
    {
        byte[] mp4 = Mp4();
        await VideoUpload.ScanAsync(new FixedScanner(ScanOutcome.Clean), mp4, NullLogger.Instance, default);
        (await FluentActions.Awaiting(() => VideoUpload.ScanAsync(new FixedScanner(ScanOutcome.Unavailable), mp4, NullLogger.Instance, default))
            .Should().ThrowAsync<ServiceUnavailableException>()).Which.Code.Should().Be("SCAN_UNAVAILABLE");
        await FluentActions.Awaiting(() => VideoUpload.ScanAsync(new FixedScanner(ScanOutcome.Infected), mp4, NullLogger.Instance, default))
            .Should().ThrowAsync<ValidationException>().WithMessage("*virus*");
    }
}
