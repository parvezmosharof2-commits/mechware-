using Mechware.Application.Catalog;

namespace Mechware.Application.Content;

/// <summary>A company-profile photo as staff see it. <c>Url</c> and <c>ThumbUrl</c> are the public paths.</summary>
public sealed record ShowcasePhotoDto(
    Guid Id, string AltEn, string? AltBn, int Width, int Height, int SortOrder, string Url, string ThumbUrl, DateTime CreatedAtUtc);

/// <summary>A company-profile photo as the website shows it.</summary>
public sealed record PublicShowcasePhotoDto(Guid Id, string AltEn, string? AltBn, int Width, int Height, string Url, string ThumbUrl);

/// <summary>
/// The "Real machines, real screens" ribbon of the public company profile (<c>content.manage</c> to change it). An upload passes the
/// same gate as a product picture (size, first bytes, name, pixel size, duplicate, room, malware scan fail closed, re-encoding);
/// every change writes an audit row <c>content.photo.*</c>.
/// </summary>
public interface IShowcasePhotoService
{
    Task<IReadOnlyList<ShowcasePhotoDto>> ListAsync(CancellationToken ct = default);

    Task<IReadOnlyList<PublicShowcasePhotoDto>> ListPublicAsync(CancellationToken ct = default);

    /// <summary>Checks, scans and re-encodes the picture and adds it at the end; nothing is kept when a check fails.</summary>
    Task<ShowcasePhotoDto> UploadAsync(string? fileName, Stream content, string? altEn, string? altBn, CancellationToken ct = default);

    /// <summary><paramref name="orderedIds"/> must be exactly the current photos, each once.</summary>
    Task<IReadOnlyList<ShowcasePhotoDto>> ReorderAsync(IReadOnlyList<Guid> orderedIds, CancellationToken ct = default);

    Task<ShowcasePhotoDto> SetAltAsync(Guid photoId, string? altEn, string? altBn, CancellationToken ct = default);

    /// <summary>Removes the row, then the stored files.</summary>
    Task DeleteAsync(Guid photoId, CancellationToken ct = default);

    /// <summary>The stored JPEG (full size or the small copy); an unknown id is a not-found.</summary>
    Task<ProductImageFile> OpenAsync(Guid photoId, bool thumb, CancellationToken ct = default);
}
