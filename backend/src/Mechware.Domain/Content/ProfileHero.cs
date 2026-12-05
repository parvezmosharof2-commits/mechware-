using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Common.Primitives;

namespace Mechware.Domain.Content;

/// <summary>The hero texts as staff send them (a full replace). Null or blank means "the website's built-in text".</summary>
public sealed record ProfileHeroTexts(
    string? EyebrowEn, string? EyebrowBn, string? TaglineEn, string? TaglineBn, string? LeadEn, string? LeadBn,
    string? CtaProjectsEn, string? CtaProjectsBn, string? CtaContactEn, string? CtaContactBn);

/// <summary>The three files of the hero: the background poster picture, the wide background video and the optional phone video.</summary>
public enum ProfileHeroSlot
{
    Poster,
    Video,
    VideoMobile
}

/// <summary>
/// The rules of the company profile's hero. Texts are cleaned like project texts (control and invisible characters removed, spaces
/// collapsed, one line) and a value that is too long is refused, never cut. The poster is the server's JPEG (the product-picture
/// gate, long edge <see cref="PosterEdge"/>); a video is an MP4 checked by its first bytes and scanned. Keys are built from a new id
/// per upload, never from a client path, so a replaced file gets a new key and the old one is deleted after the new one is saved.
/// </summary>
public static class ProfileHeroRules
{
    /// <summary>The one row of the hero.</summary>
    public static readonly Guid SingletonId = new("6d1f3c2a-8b4e-4f7a-9c5d-0e2b1a3c4d5e");

    public const int MaxEyebrow = 120;
    public const int MaxTagline = 120;
    public const int MaxLead = 400;
    public const int MaxCta = 40;

    /// <summary>The longest edge of the stored poster JPEG.</summary>
    public const int PosterEdge = 2400;

    /// <summary>The wide background video: at most 25 MB, counted as it arrives.</summary>
    public const long MaxVideoBytes = 25L * 1024 * 1024;

    /// <summary>The phone background video: at most 10 MB, counted as it arrives.</summary>
    public const long MaxVideoMobileBytes = 10L * 1024 * 1024;

    /// <summary>The ceiling of the stored poster JPEG (the upload itself passes the 5 MB product-picture gate).</summary>
    public const long MaxPosterBytes = 16L * 1024 * 1024;

    public const string PosterContentType = "image/jpeg";
    public const string VideoContentType = ProfileProjectRules.VideoContentType;

    public const string PublicBase = "/api/v1/storefront/company-profile/hero";

    /// <summary>The largest stored file of a slot (video uploads are counted against it as they arrive).</summary>
    public static long MaxBytes(ProfileHeroSlot slot) => slot switch
    {
        ProfileHeroSlot.Video => MaxVideoBytes,
        ProfileHeroSlot.VideoMobile => MaxVideoMobileBytes,
        _ => MaxPosterBytes
    };

    /// <summary>The largest upload a slot accepts: the poster goes through the product-picture gate and its 5 MB.</summary>
    public static long MaxUploadBytes(ProfileHeroSlot slot) => slot == ProfileHeroSlot.Poster ? ProductImageRules.MaxUploadBytes : MaxBytes(slot);

    public static string ContentTypeOf(ProfileHeroSlot slot) => slot == ProfileHeroSlot.Poster ? PosterContentType : VideoContentType;

    public static string KeyFor(ProfileHeroSlot slot, Guid fileId) => slot switch
    {
        ProfileHeroSlot.Poster => $"content/company-profile/hero/{fileId:N}.jpg",
        ProfileHeroSlot.Video => $"content/company-profile/hero/{fileId:N}-video.mp4",
        _ => $"content/company-profile/hero/{fileId:N}-video-mobile.mp4"
    };

    /// <summary>The public path of a slot, with <c>?v=</c> so a new upload changes the URL.</summary>
    public static string PublicUrl(ProfileHeroSlot slot, int version) => slot switch
    {
        ProfileHeroSlot.Poster => $"{PublicBase}/poster?v={version}",
        ProfileHeroSlot.Video => $"{PublicBase}/video?v={version}",
        _ => $"{PublicBase}/video-mobile?v={version}"
    };

    /// <summary>Every text cleaned and checked; the field names are the JSON property names.</summary>
    public static ProfileHeroTexts Clean(ProfileHeroTexts t) => new(
        Text(t.EyebrowEn, "eyebrowEn", MaxEyebrow, "English eyebrow"), Text(t.EyebrowBn, "eyebrowBn", MaxEyebrow, "Bangla eyebrow"),
        Text(t.TaglineEn, "taglineEn", MaxTagline, "English tagline"), Text(t.TaglineBn, "taglineBn", MaxTagline, "Bangla tagline"),
        Text(t.LeadEn, "leadEn", MaxLead, "English lead text"), Text(t.LeadBn, "leadBn", MaxLead, "Bangla lead text"),
        Text(t.CtaProjectsEn, "ctaProjectsEn", MaxCta, "English projects button text"),
        Text(t.CtaProjectsBn, "ctaProjectsBn", MaxCta, "Bangla projects button text"),
        Text(t.CtaContactEn, "ctaContactEn", MaxCta, "English contact button text"),
        Text(t.CtaContactBn, "ctaContactBn", MaxCta, "Bangla contact button text"));

    private static string? Text(string? raw, string field, int max, string label) => ProfileProjectRules.Text(raw, field, max, label);
}

/// <summary>A stored hero file as the row records it.</summary>
public sealed record ProfileHeroFile(string Key, string ContentType, long Bytes, DateTime UploadedAtUtc);

/// <summary>
/// The hero of the public company profile: one row (<see cref="ProfileHeroRules.SingletonId"/>). Every text may be empty (then the
/// website shows its own); each media slot is empty or one stored file. <see cref="Version"/> grows with every media change and is
/// put on the public media URLs, so browsers and caches fetch a new file.
/// </summary>
public sealed class ProfileHero : Entity<Guid>
{
    public string? EyebrowEn { get; private set; }
    public string? EyebrowBn { get; private set; }
    public string? TaglineEn { get; private set; }
    public string? TaglineBn { get; private set; }
    public string? LeadEn { get; private set; }
    public string? LeadBn { get; private set; }
    public string? CtaProjectsEn { get; private set; }
    public string? CtaProjectsBn { get; private set; }
    public string? CtaContactEn { get; private set; }
    public string? CtaContactBn { get; private set; }

    public string? PosterKey { get; private set; }
    public string? PosterContentType { get; private set; }
    public long? PosterBytes { get; private set; }
    public DateTime? PosterUploadedAtUtc { get; private set; }

    public string? VideoKey { get; private set; }
    public string? VideoContentType { get; private set; }
    public long? VideoBytes { get; private set; }
    public DateTime? VideoUploadedAtUtc { get; private set; }

    public string? VideoMobileKey { get; private set; }
    public string? VideoMobileContentType { get; private set; }
    public long? VideoMobileBytes { get; private set; }
    public DateTime? VideoMobileUploadedAtUtc { get; private set; }

    /// <summary>Starts at 0; +1 on every media upload or removal.</summary>
    public int Version { get; private set; }

    private ProfileHero() { }

    private ProfileHero(DateTime nowUtc) : base(ProfileHeroRules.SingletonId) => CreatedAtUtc = nowUtc;

    /// <summary>The empty hero (every text and file the website's own).</summary>
    public static ProfileHero CreateEmpty(DateTime nowUtc) => new(nowUtc);

    /// <summary>Replaces all ten texts (cleaned by <see cref="ProfileHeroRules.Clean"/>).</summary>
    public void SetTexts(ProfileHeroTexts texts, DateTime nowUtc)
    {
        var t = ProfileHeroRules.Clean(texts);
        (EyebrowEn, EyebrowBn, TaglineEn, TaglineBn, LeadEn, LeadBn) = (t.EyebrowEn, t.EyebrowBn, t.TaglineEn, t.TaglineBn, t.LeadEn, t.LeadBn);
        (CtaProjectsEn, CtaProjectsBn, CtaContactEn, CtaContactBn) = (t.CtaProjectsEn, t.CtaProjectsBn, t.CtaContactEn, t.CtaContactBn);
        UpdatedAtUtc = nowUtc;
    }

    public ProfileHeroTexts Texts() =>
        new(EyebrowEn, EyebrowBn, TaglineEn, TaglineBn, LeadEn, LeadBn, CtaProjectsEn, CtaProjectsBn, CtaContactEn, CtaContactBn);

    public ProfileHeroFile? FileOf(ProfileHeroSlot slot) => slot switch
    {
        ProfileHeroSlot.Poster => PosterKey is null ? null : new(PosterKey, PosterContentType!, PosterBytes!.Value, PosterUploadedAtUtc!.Value),
        ProfileHeroSlot.Video => VideoKey is null ? null : new(VideoKey, VideoContentType!, VideoBytes!.Value, VideoUploadedAtUtc!.Value),
        _ => VideoMobileKey is null ? null : new(VideoMobileKey, VideoMobileContentType!, VideoMobileBytes!.Value, VideoMobileUploadedAtUtc!.Value)
    };

    /// <summary>A new file in <paramref name="slot"/> under a key built from <paramref name="fileId"/>; returns the file it replaces.</summary>
    public ProfileHeroFile? SetFile(ProfileHeroSlot slot, Guid fileId, long bytes, DateTime nowUtc)
    {
        if (fileId == Guid.Empty) throw new ValidationException("file", "A file needs an id.");
        if (bytes <= 0 || bytes > ProfileHeroRules.MaxBytes(slot)) throw new ValidationException("file", "The file size is out of range.");
        var old = FileOf(slot);
        Put(slot, new ProfileHeroFile(ProfileHeroRules.KeyFor(slot, fileId), ProfileHeroRules.ContentTypeOf(slot), bytes, nowUtc));
        Changed(nowUtc);
        return old;
    }

    /// <summary>Empties <paramref name="slot"/>; returns the file it held, or null when it was empty (nothing changes then).</summary>
    public ProfileHeroFile? ClearFile(ProfileHeroSlot slot, DateTime nowUtc)
    {
        var old = FileOf(slot);
        if (old is null) return null;
        Put(slot, null);
        Changed(nowUtc);
        return old;
    }

    private void Changed(DateTime nowUtc)
    {
        Version++;
        UpdatedAtUtc = nowUtc;
    }

    private void Put(ProfileHeroSlot slot, ProfileHeroFile? f)
    {
        switch (slot)
        {
            case ProfileHeroSlot.Poster:
                (PosterKey, PosterContentType, PosterBytes, PosterUploadedAtUtc) = (f?.Key, f?.ContentType, f?.Bytes, f?.UploadedAtUtc);
                break;
            case ProfileHeroSlot.Video:
                (VideoKey, VideoContentType, VideoBytes, VideoUploadedAtUtc) = (f?.Key, f?.ContentType, f?.Bytes, f?.UploadedAtUtc);
                break;
            default:
                (VideoMobileKey, VideoMobileContentType, VideoMobileBytes, VideoMobileUploadedAtUtc) = (f?.Key, f?.ContentType, f?.Bytes, f?.UploadedAtUtc);
                break;
        }
    }
}
