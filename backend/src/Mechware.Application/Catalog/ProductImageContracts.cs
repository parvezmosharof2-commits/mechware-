namespace Mechware.Application.Catalog;

/// <summary>
/// One picture of a product as staff see it, in gallery order (position 0 is the main image). <c>Uploaded</c> is false for a
/// URL-only row (seed or import): it can be moved, described and removed, but its file is not ours.
/// </summary>
public sealed record ProductImageDto(
    Guid Id, int Position, bool IsMain, string Url, string? ThumbUrl, string AltEn, string? AltBn, int Width, int Height,
    long? SizeBytes, bool Uploaded, DateTime CreatedAtUtc);

/// <summary>A stored picture opened for serving. The caller disposes <see cref="Content"/>.</summary>
public sealed record ProductImageFile(Stream Content, string ContentType, long? Length);

/// <summary>A picture that passed every check: the server's own JPEG, its listing copy and the SHA-256 of what was uploaded.</summary>
public sealed record PreparedImage(string Sha256, byte[] Jpeg, int Width, int Height, byte[] Thumb);

public interface IProductImageService
{
    /// <summary>
    /// Every check of <see cref="UploadAsync"/> (including the malware scan and the re-encoding), writing nothing. Used by the
    /// single upload and by the zip check and import.
    /// </summary>
    Task<PreparedImage> PrepareAsync(Guid productId, string? fileName, Stream content, CancellationToken ct = default);

    /// <summary>Adds checked pictures at the end of the gallery, all or none, in one transaction. <paramref name="bulk"/> = one audit row for the product.</summary>
    Task<IReadOnlyList<ProductImageDto>> AddPreparedAsync(Guid productId, IReadOnlyList<PreparedImage> images, bool bulk, CancellationToken ct = default);

    /// <summary>
    /// C10.4c: one checked picture downloaded from an import's <c>image_url</c>, added on behalf of <paramref name="importedBy"/>
    /// (the staff member who committed the import) and audited <c>catalog.image.downloaded</c> with the source host.
    /// </summary>
    Task<ProductImageDto> AddDownloadedAsync(Guid productId, PreparedImage image, Guid? importedBy, Guid downloadId, string sourceHost, CancellationToken ct = default);

    /// <summary>
    /// Accepts a picture only when it is at most 5 MB (counted as it arrives), its first bytes say JPEG, PNG or WebP, a name with an
    /// extension agrees, each side is 200-6000 px, the malware scan is clean (fail closed) and it decodes. What is stored is the
    /// server's own JPEG re-encoding (no metadata) and a small copy for listings. Audited.
    /// </summary>
    Task<ProductImageDto> UploadAsync(Guid productId, string? fileName, Stream content, CancellationToken ct = default);

    Task<IReadOnlyList<ProductImageDto>> ListAsync(Guid productId, CancellationToken ct = default);

    Task<IReadOnlyList<ProductImageDto>> ReorderAsync(Guid productId, IReadOnlyList<Guid> orderedIds, CancellationToken ct = default);

    Task<IReadOnlyList<ProductImageDto>> SetMainAsync(Guid productId, Guid imageId, CancellationToken ct = default);

    Task<ProductImageDto> SetAltTextAsync(Guid productId, Guid imageId, string? altEn, string? altBn, CancellationToken ct = default);

    Task DeleteAsync(Guid productId, Guid imageId, CancellationToken ct = default);

    /// <summary>An uploaded picture of a published product (full size or the listing copy); anything else is a not-found.</summary>
    Task<ProductImageFile> OpenPublicAsync(Guid imageId, bool thumb, CancellationToken ct = default);

    /// <summary>An uploaded picture of any product that is not deleted, for the console (drafts included).</summary>
    Task<ProductImageFile> OpenStaffAsync(Guid productId, Guid imageId, bool thumb, CancellationToken ct = default);
}
