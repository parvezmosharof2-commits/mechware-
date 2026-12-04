using Mechware.Application.Catalog;
using Mechware.Domain.Content;

namespace Mechware.Application.Content;

/// <summary>A project photo as staff see it; <c>Url</c> and <c>ThumbUrl</c> are the public paths.</summary>
public sealed record ProfileProjectPhotoDto(Guid Id, string CaptionEn, string? CaptionBn, int Width, int Height, int SortOrder, string Url, string ThumbUrl);

public sealed record ProfileProjectVideoDto(string Url, long Bytes);

/// <summary>A company-profile project as staff see it (published or not), with its photos (first = cover) and video.</summary>
public sealed record ProfileProjectDto(
    Guid Id, string Key, int SortOrder, bool IsPublished, bool IsFeatured, int? FeaturedOrder, int? Year, string Tech, string? Sector, bool MadeInBd,
    string TitleEn, string? TitleBn, string SummaryEn, string? SummaryBn, string? ClientEn, string? ClientBn, string IndustryEn, string? IndustryBn,
    string TechnologyEn, string? TechnologyBn, string StoryEn, string? StoryBn, string DidEn, string? DidBn,
    IReadOnlyList<ProfileProjectPhotoDto> Photos, ProfileProjectVideoDto? Video, DateTime CreatedAtUtc, DateTime? UpdatedAtUtc);

public sealed record PublicProfileProjectPhotoDto(Guid Id, string CaptionEn, string? CaptionBn, int Width, int Height, string Url, string ThumbUrl);

/// <summary>A published project as the website shows it.</summary>
public sealed record PublicProfileProjectDto(
    string Key, int? Year, string Tech, string? Sector, bool MadeInBd, bool IsFeatured, int? FeaturedOrder,
    string TitleEn, string? TitleBn, string SummaryEn, string? SummaryBn, string? ClientEn, string? ClientBn, string IndustryEn, string? IndustryBn,
    string TechnologyEn, string? TechnologyBn, string StoryEn, string? StoryBn, string DidEn, string? DidBn,
    IReadOnlyList<PublicProfileProjectPhotoDto> Photos, string? VideoUrl);

/// <summary>
/// The projects (case studies) of the public company profile (<c>content.manage</c> to change them). Photos pass the product-picture
/// gate; the video must be an MP4 (first bytes), at most 12 MB, and scan clean (scanner unavailable = refused). Every change runs
/// under one lock and writes an audit row <c>content.project.*</c>; removed files are deleted after the commit.
/// </summary>
public interface IProfileProjectService
{
    Task<IReadOnlyList<ProfileProjectDto>> ListAsync(CancellationToken ct = default);

    Task<ProfileProjectDto> GetAsync(Guid projectId, CancellationToken ct = default);

    /// <summary>Published projects only, in order.</summary>
    Task<IReadOnlyList<PublicProfileProjectDto>> ListPublicAsync(CancellationToken ct = default);

    Task<ProfileProjectDto> CreateAsync(ProfileProjectFields fields, CancellationToken ct = default);

    Task<ProfileProjectDto> UpdateAsync(Guid projectId, ProfileProjectFields fields, CancellationToken ct = default);

    Task DeleteAsync(Guid projectId, CancellationToken ct = default);

    /// <summary><paramref name="orderedIds"/> must be exactly the current projects, each once.</summary>
    Task<IReadOnlyList<ProfileProjectDto>> ReorderAsync(IReadOnlyList<Guid> orderedIds, CancellationToken ct = default);

    /// <summary>The carousel, in order (at most 12); every project not listed leaves it.</summary>
    Task<IReadOnlyList<ProfileProjectDto>> SetFeaturedAsync(IReadOnlyList<Guid> orderedIds, CancellationToken ct = default);

    Task<ProfileProjectDto> AddPhotoAsync(Guid projectId, string? fileName, Stream content, string? captionEn, string? captionBn, CancellationToken ct = default);

    Task<ProfileProjectDto> ReorderPhotosAsync(Guid projectId, IReadOnlyList<Guid> orderedIds, CancellationToken ct = default);

    Task<ProfileProjectDto> SetPhotoCaptionAsync(Guid projectId, Guid photoId, string? captionEn, string? captionBn, CancellationToken ct = default);

    Task DeletePhotoAsync(Guid projectId, Guid photoId, CancellationToken ct = default);

    /// <summary>Checks, scans and stores the MP4, replacing the project's video; nothing is kept when a check fails.</summary>
    Task<ProfileProjectDto> SetVideoAsync(Guid projectId, string? fileName, Stream content, CancellationToken ct = default);

    Task DeleteVideoAsync(Guid projectId, CancellationToken ct = default);

    /// <summary>A photo's JPEG. With <paramref name="projectId"/> it must belong to that project; public reads see published projects only.</summary>
    Task<ProductImageFile> OpenPhotoAsync(Guid? projectId, Guid photoId, bool thumb, bool publishedOnly, CancellationToken ct = default);

    /// <summary>A video's MP4 by video id (public) or by project id (staff preview); public reads see published projects only.</summary>
    Task<ProductImageFile> OpenVideoAsync(Guid? projectId, Guid? videoId, bool publishedOnly, CancellationToken ct = default);
}

public sealed record ProfileClientDto(Guid Id, string Name, int SortOrder, bool IsPublished, DateTime CreatedAtUtc, DateTime? UpdatedAtUtc);

public sealed record ProfileClientFields(string? Name, bool IsPublished);

/// <summary>The client names of the public company profile (<c>content.manage</c>); names are unique ignoring case. Audit <c>content.client.*</c>.</summary>
public interface IProfileClientService
{
    Task<IReadOnlyList<ProfileClientDto>> ListAsync(CancellationToken ct = default);

    /// <summary>Published names, in order.</summary>
    Task<IReadOnlyList<string>> ListPublicAsync(CancellationToken ct = default);

    Task<ProfileClientDto> CreateAsync(ProfileClientFields fields, CancellationToken ct = default);

    Task<ProfileClientDto> UpdateAsync(Guid clientId, ProfileClientFields fields, CancellationToken ct = default);

    Task DeleteAsync(Guid clientId, CancellationToken ct = default);

    Task<IReadOnlyList<ProfileClientDto>> ReorderAsync(IReadOnlyList<Guid> orderedIds, CancellationToken ct = default);
}
