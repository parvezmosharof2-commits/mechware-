using Mechware.Application.Catalog;
using Mechware.Domain.Content;

namespace Mechware.Application.Content;

/// <summary>A hero media slot as staff see it; <c>Url</c> is the public path (with <c>?v=</c>), null when the slot is empty.</summary>
public sealed record ProfileHeroFileDto(bool HasFile, long? Bytes, DateTime? UploadedAt, string? Url);

/// <summary>The company profile's hero as staff see it. A null text means the website shows its built-in one.</summary>
public sealed record ProfileHeroDto(
    string? EyebrowEn, string? EyebrowBn, string? TaglineEn, string? TaglineBn, string? LeadEn, string? LeadBn,
    string? CtaProjectsEn, string? CtaProjectsBn, string? CtaContactEn, string? CtaContactBn,
    ProfileHeroFileDto Poster, ProfileHeroFileDto Video, ProfileHeroFileDto VideoMobile, int Version, DateTime? UpdatedAtUtc);

/// <summary>
/// The hero as the website shows it: null texts and null media URLs mean "use the built-in one". The URLs are relative to the API
/// and carry <c>?v=</c><see cref="Version"/>, so a new upload changes them.
/// </summary>
public sealed record PublicProfileHeroDto(
    string? EyebrowEn, string? EyebrowBn, string? TaglineEn, string? TaglineBn, string? LeadEn, string? LeadBn,
    string? CtaProjectsEn, string? CtaProjectsBn, string? CtaContactEn, string? CtaContactBn,
    string? PosterUrl, string? VideoUrl, string? VideoMobileUrl, int Version);

/// <summary>A stored hero file and the hero's current media version (the public route caches long only for the current one).</summary>
public sealed record ProfileHeroMedia(ProductImageFile File, int Version);

/// <summary>
/// The hero of the public company profile (<c>content.manage</c> to change it): ten optional texts (English and Bangla), a poster
/// picture (the product-picture gate, re-encoded to a JPEG of at most 2400 px) and two MP4 background videos (wide at most 25 MB,
/// phone at most 10 MB; first bytes checked, scanned, scanner unavailable = refused). Every change runs under one lock and writes an
/// audit row <c>content.hero.*</c>; a replaced or removed file is deleted from the store after the commit.
/// </summary>
public interface IProfileHeroService
{
    Task<ProfileHeroDto> GetAsync(CancellationToken ct = default);

    Task<PublicProfileHeroDto> GetPublicAsync(CancellationToken ct = default);

    /// <summary>Replaces all ten texts; null or blank clears one.</summary>
    Task<ProfileHeroDto> SetTextsAsync(ProfileHeroTexts texts, CancellationToken ct = default);

    /// <summary>Checks, scans and stores the file in <paramref name="slot"/>; nothing is kept when a check fails.</summary>
    Task<ProfileHeroDto> SetFileAsync(ProfileHeroSlot slot, string? fileName, Stream content, CancellationToken ct = default);

    /// <summary>Empties <paramref name="slot"/> (an empty slot is a not-found).</summary>
    Task<ProfileHeroDto> DeleteFileAsync(ProfileHeroSlot slot, CancellationToken ct = default);

    /// <summary>The stored file of <paramref name="slot"/>; an empty slot is a not-found.</summary>
    Task<ProfileHeroMedia> OpenFileAsync(ProfileHeroSlot slot, CancellationToken ct = default);
}
