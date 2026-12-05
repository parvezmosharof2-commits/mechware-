using FluentAssertions;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Content;
using Mechware.Infrastructure.Documents;

namespace Mechware.UnitTests.Catalog;

/// <summary>
/// The company profile's hero: text cleaning and limits (field names are the JSON names), the slot limits, keys and URLs, the
/// version that cache-busts the URLs, and the MP4 gate with the hero's own size limits.
/// </summary>
public class ProfileHeroRulesTests
{
    private static ProfileHeroTexts Texts(string? eyebrowEn = null, string? eyebrowBn = null, string? taglineEn = null, string? leadEn = null,
        string? leadBn = null, string? ctaProjectsEn = null, string? ctaContactBn = null) =>
        new(eyebrowEn, eyebrowBn, taglineEn, null, leadEn, leadBn, ctaProjectsEn, null, null, ctaContactBn);

    [Fact]
    public void Texts_AreTrimmedAndCleaned_BlankIsNull()
    {
        var t = ProfileHeroRules.Clean(Texts(eyebrowEn: "  Industrial\u0007 automation‮ ", eyebrowBn: " র‍্যাব ", taglineEn: "   ",
            leadEn: "Line one\r\nline two​"));
        t.EyebrowEn.Should().Be("Industrial automation", "control and invisible characters are removed, spaces collapsed");
        t.EyebrowBn.Should().Be("র‍্যাব", "the Bangla joiner is kept");
        t.TaglineEn.Should().BeNull("blank means the built-in text");
        t.LeadEn.Should().Be("Line one line two", "one line");
        t.LeadBn.Should().BeNull();
    }

    [Theory]
    [InlineData("eyebrowEn", 120)]
    [InlineData("eyebrowBn", 120)]
    [InlineData("taglineEn", 120)]
    [InlineData("taglineBn", 120)]
    [InlineData("leadEn", 400)]
    [InlineData("leadBn", 400)]
    [InlineData("ctaProjectsEn", 40)]
    [InlineData("ctaProjectsBn", 40)]
    [InlineData("ctaContactEn", 40)]
    [InlineData("ctaContactBn", 40)]
    public void EachText_HasItsLimit_AndTooLongIsRefusedWithItsJsonName(string field, int max)
    {
        ProfileHeroTexts With(string value)
        {
            var v = new Dictionary<string, string?> { [field] = value };
            string? Get(string f) => v.GetValueOrDefault(f);
            return new(Get("eyebrowEn"), Get("eyebrowBn"), Get("taglineEn"), Get("taglineBn"), Get("leadEn"), Get("leadBn"),
                Get("ctaProjectsEn"), Get("ctaProjectsBn"), Get("ctaContactEn"), Get("ctaContactBn"));
        }

        FluentActions.Invoking(() => ProfileHeroRules.Clean(With(new string('ক', max)))).Should().NotThrow();
        FluentActions.Invoking(() => ProfileHeroRules.Clean(With(new string('a', max + 1)))).Should().Throw<ValidationException>()
            .Which.Errors.Single().Field.Should().Be(field);
    }

    [Fact]
    public void Slots_HaveTheirLimits_KeysAndUrls()
    {
        ProfileHeroRules.MaxVideoBytes.Should().Be(25L * 1024 * 1024);
        ProfileHeroRules.MaxVideoMobileBytes.Should().Be(10L * 1024 * 1024);
        ProfileHeroRules.MaxUploadBytes(ProfileHeroSlot.Poster).Should().Be(5L * 1024 * 1024, "the product-picture gate");
        ProfileHeroRules.MaxUploadBytes(ProfileHeroSlot.Video).Should().Be(ProfileHeroRules.MaxVideoBytes);
        ProfileHeroRules.MaxUploadBytes(ProfileHeroSlot.VideoMobile).Should().Be(ProfileHeroRules.MaxVideoMobileBytes);
        ProfileHeroRules.PosterEdge.Should().Be(2400);

        var id = Guid.NewGuid();
        ProfileHeroRules.KeyFor(ProfileHeroSlot.Poster, id).Should().Be($"content/company-profile/hero/{id:N}.jpg");
        ProfileHeroRules.KeyFor(ProfileHeroSlot.Video, id).Should().Be($"content/company-profile/hero/{id:N}-video.mp4");
        ProfileHeroRules.KeyFor(ProfileHeroSlot.VideoMobile, id).Should().Be($"content/company-profile/hero/{id:N}-video-mobile.mp4");
        ProfileHeroRules.PublicUrl(ProfileHeroSlot.Poster, 3).Should().Be("/api/v1/storefront/company-profile/hero/poster?v=3");
        ProfileHeroRules.PublicUrl(ProfileHeroSlot.Video, 3).Should().Be("/api/v1/storefront/company-profile/hero/video?v=3");
        ProfileHeroRules.PublicUrl(ProfileHeroSlot.VideoMobile, 3).Should().Be("/api/v1/storefront/company-profile/hero/video-mobile?v=3");
        ProfileHeroRules.ContentTypeOf(ProfileHeroSlot.Poster).Should().Be("image/jpeg");
        ProfileHeroRules.ContentTypeOf(ProfileHeroSlot.Video).Should().Be("video/mp4");
    }

    [Fact]
    public void Files_AreSetReplacedAndCleared_AndEveryMediaChangeBumpsTheVersion()
    {
        var hero = ProfileHero.CreateEmpty(DateTime.UtcNow);
        hero.Id.Should().Be(ProfileHeroRules.SingletonId);
        hero.Version.Should().Be(0);
        hero.FileOf(ProfileHeroSlot.Video).Should().BeNull();

        hero.SetFile(ProfileHeroSlot.Video, Guid.NewGuid(), 1000, DateTime.UtcNow).Should().BeNull();
        var first = hero.FileOf(ProfileHeroSlot.Video)!;
        first.ContentType.Should().Be("video/mp4");
        first.Bytes.Should().Be(1000);
        hero.Version.Should().Be(1);

        hero.SetFile(ProfileHeroSlot.Video, Guid.NewGuid(), 2000, DateTime.UtcNow).Should().Be(first, "the replaced file is returned for deletion");
        hero.FileOf(ProfileHeroSlot.Video)!.Key.Should().NotBe(first.Key, "a new upload is a new key");
        hero.Version.Should().Be(2);

        hero.SetTexts(Texts(eyebrowEn: "Hi"), DateTime.UtcNow);
        hero.Version.Should().Be(2, "a text change does not change the media URLs");

        hero.ClearFile(ProfileHeroSlot.Video, DateTime.UtcNow).Should().NotBeNull();
        hero.ClearFile(ProfileHeroSlot.Video, DateTime.UtcNow).Should().BeNull("already empty");
        hero.Version.Should().Be(3);
        hero.FileOf(ProfileHeroSlot.Poster).Should().BeNull();
    }

    [Fact]
    public void AFile_OutsideItsSlotLimit_IsRefused()
    {
        var hero = ProfileHero.CreateEmpty(DateTime.UtcNow);
        FluentActions.Invoking(() => hero.SetFile(ProfileHeroSlot.Video, Guid.NewGuid(), ProfileHeroRules.MaxVideoBytes + 1, DateTime.UtcNow))
            .Should().Throw<ValidationException>();
        FluentActions.Invoking(() => hero.SetFile(ProfileHeroSlot.VideoMobile, Guid.NewGuid(), ProfileHeroRules.MaxVideoMobileBytes + 1, DateTime.UtcNow))
            .Should().Throw<ValidationException>();
        FluentActions.Invoking(() => hero.SetFile(ProfileHeroSlot.Poster, Guid.NewGuid(), 0, DateTime.UtcNow)).Should().Throw<ValidationException>();
        FluentActions.Invoking(() => hero.SetFile(ProfileHeroSlot.Poster, Guid.Empty, 10, DateTime.UtcNow)).Should().Throw<ValidationException>();
        hero.SetFile(ProfileHeroSlot.VideoMobile, Guid.NewGuid(), ProfileHeroRules.MaxVideoMobileBytes, DateTime.UtcNow);
        hero.Version.Should().Be(1);
    }

    [Fact]
    public async Task TheVideoGate_UsesTheHeroLimits_AndRefusesFakes()
    {
        byte[] mp4 = ProfileProjectRulesTests.Mp4();
        await FluentActions.Awaiting(() => VideoUpload.ReadAsync("hero.mp4", new MemoryStream("<!doctype html><html>hi</html>                                     "u8.ToArray()),
                ProfileHeroRules.MaxVideoBytes, default))
            .Should().ThrowAsync<ValidationException>().WithMessage("*Only MP4*");
        await FluentActions.Awaiting(() => VideoUpload.ReadAsync("hero.mp4",
                new MemoryStream([.. mp4, .. new byte[ProfileHeroRules.MaxVideoMobileBytes - mp4.Length + 1]]), ProfileHeroRules.MaxVideoMobileBytes, default))
            .Should().ThrowAsync<PayloadTooLargeException>().WithMessage("*10 MB*");

        var wide = await VideoUpload.ReadAsync("hero.mp4", new MemoryStream([.. mp4, .. new byte[ProfileHeroRules.MaxVideoBytes - mp4.Length]]),
            ProfileHeroRules.MaxVideoBytes, default);
        wide.Upload.LongLength.Should().Be(ProfileHeroRules.MaxVideoBytes, "exactly 25 MB is allowed for the wide video");
        await FluentActions.Awaiting(() => VideoUpload.ReadAsync("hero.mp4", new MemoryStream([.. mp4, .. new byte[ProfileHeroRules.MaxVideoBytes - mp4.Length + 1]]),
                ProfileHeroRules.MaxVideoBytes, default))
            .Should().ThrowAsync<PayloadTooLargeException>().WithMessage("*25 MB*");
    }
}
