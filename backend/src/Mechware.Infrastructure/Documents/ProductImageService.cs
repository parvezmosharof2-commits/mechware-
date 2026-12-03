using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Npgsql;
using Mechware.Application.Catalog;
using Mechware.Application.Identity;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Identity;
using Mechware.Infrastructure.Persistence;

namespace Mechware.Infrastructure.Documents;

/// <summary>
/// C10.4a product pictures through the C3 object store and scanner. An upload is accepted only when every check passes, in this
/// order, and nothing is kept when one fails: the product exists; at most 5 MB arrives (counted, the declared length is not
/// trusted); the first bytes say JPEG, PNG or WebP (SVG and everything else refused before the rest is read); a name with an
/// extension agrees with the content; the header's size is 200-6000 px a side; the picture is not already on the product and the
/// product has room; the malware scan is clean (unavailable = refused); the pixels decode. What is stored is the server's own JPEG
/// (<see cref="ImageReencoding"/>: no EXIF/GPS/ICC/comments, longest edge <see cref="FullEdge"/>) and a listing copy
/// (<see cref="ThumbEdge"/>), under keys built here. Every change writes an audit row on the product.
/// </summary>
public sealed class ProductImageService(
    MechwareDbContext db, IObjectStorage storage, IVirusScanner scanner, ICurrentUserService user, TimeProvider clock,
    ILogger<ProductImageService> logger) : IProductImageService
{
    public const int FullEdge = 2000;
    public const int ThumbEdge = 480;
    private const long MaxPixels = (long)ProductImageRules.MaxSide * ProductImageRules.MaxSide;
    private const string Unreadable = "The picture could not be read. It may be damaged or only partly uploaded.";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public const string InfectedMessage = "This file contains a virus and was not saved.";
    public const string ImportedAction = "catalog.images.imported";
    public const string DownloadedAction = "catalog.image.downloaded";

    public async Task<ProductImageDto> UploadAsync(Guid productId, string? fileName, Stream content, CancellationToken ct = default)
    {
        var prepared = await PrepareAsync(productId, fileName, content, ct);
        return (await AddPreparedAsync(productId, [prepared], bulk: false, ct)).Single();
    }

    /// <summary>
    /// Every refusal an upload can meet, with nothing written: the product exists, the size is counted while reading, the type is
    /// read from the first bytes, the name agrees, the pixel size is in range, the picture is new to the product and the product has
    /// room, the scan is clean (unavailable = refused) and the pixels decode. Single uploads, the zip check and the zip import all
    /// run exactly this.
    /// </summary>
    public async Task<PreparedImage> PrepareAsync(Guid productId, string? fileName, Stream content, CancellationToken ct = default)
    {
        if (!await db.Products.AnyAsync(p => p.Id == productId && p.DeletedAtUtc == null, ct))
            throw new KeyNotFoundException("The product does not exist.");

        var (upload, type) = await ReadCheckedAsync(content, ct);
        if (!ProductImageRules.NameAgrees(fileName, type))
            throw new ValidationException("file", "The file name does not match the picture inside. Use a .jpg, .png or .webp file.");

        var (width, height) = ImageReencoding.ReadSize(upload, Unreadable);
        if (ProductImageRules.SizeProblem(width, height) is { } problem) throw new ValidationException("file", problem);

        string sha256 = Convert.ToHexStringLower(SHA256.HashData(upload));
        // The cheap refusals come before the scan; they are repeated under the lock when the picture is added, where they decide.
        if (await db.ProductMedia.AnyAsync(m => m.ProductId == productId && m.Sha256 == sha256, ct)) throw Duplicate();
        if (await db.ProductMedia.CountAsync(m => m.ProductId == productId && m.Type == MediaType.Image, ct) >= Product.MaxImages) throw Full();

        using (var scanned = new MemoryStream(upload, writable: false))
        {
            var scan = await scanner.ScanAsync(scanned, ct);
            if (scan.Outcome == ScanOutcome.Unavailable)
            {
                logger.LogError("Malware scanner unavailable; picture for product {ProductId} refused", productId);
                throw new ServiceUnavailableException("SCAN_UNAVAILABLE", "The picture could not be checked for viruses, so it was not saved. Try again in a few minutes.");
            }

            if (scan.Outcome == ScanOutcome.Infected)
            {
                logger.LogWarning("Infected picture refused for product {ProductId}: {Signature}", productId,
                    scan.Signature?.Replace("\r", string.Empty).Replace("\n", string.Empty));
                throw new ValidationException("file", InfectedMessage);
            }
        }

        var full = ImageReencoding.Reencode(upload, FullEdge, 85, ProductImageRules.MaxSide, MaxPixels,
            ProductImageRules.SizeProblem(int.MaxValue, int.MaxValue)!, Unreadable);
        var thumb = ImageReencoding.Reencode(full.Jpeg, ThumbEdge, 80, ProductImageRules.MaxSide, MaxPixels, Unreadable, Unreadable);
        return new PreparedImage(sha256, full.Jpeg, full.Width, full.Height, thumb.Jpeg);
    }

    /// <summary>
    /// Adds checked pictures at the end of the gallery, all or none, in one locked transaction. One picture (an upload) writes an
    /// audit row <c>catalog.image.added</c>; several (the zip import, <paramref name="bulk"/>) write one row
    /// <c>catalog.images.imported</c> for the product.
    /// </summary>
    public Task<IReadOnlyList<ProductImageDto>> AddPreparedAsync(Guid productId, IReadOnlyList<PreparedImage> images, bool bulk, CancellationToken ct = default) =>
        AddAsync(productId, images, user.UserId, added =>
        {
            if (bulk) db.AuditLogs.Add(Audit(ImportedAction, productId, null, new { Images = added.Select(Snapshot).ToList() }));
            else foreach (var media in added) db.AuditLogs.Add(Audit("catalog.image.added", productId, null, Snapshot(media)));
        }, ct);

    /// <summary>
    /// C10.4c: a picture the Worker downloaded from an import's <c>image_url</c>. It is added as the staff member who committed the
    /// import (the Worker itself is nobody) and audited <c>catalog.image.downloaded</c> with the download row and the source host
    /// (not the full URL: a query string can carry a token).
    /// </summary>
    public async Task<ProductImageDto> AddDownloadedAsync(Guid productId, PreparedImage image, Guid? importedBy, Guid downloadId, string sourceHost, CancellationToken ct = default) =>
        (await AddAsync(productId, [image], importedBy, added =>
        {
            foreach (var media in added)
                db.AuditLogs.Add(Audit(DownloadedAction, productId, null, new { Image = Snapshot(media), DownloadId = downloadId, SourceHost = sourceHost }, importedBy));
        }, ct)).Single();

    private async Task<IReadOnlyList<ProductImageDto>> AddAsync(
        Guid productId, IReadOnlyList<PreparedImage> images, Guid? actor, Action<IReadOnlyList<ProductMedia>> audit, CancellationToken ct)
    {
        var added = new List<(ProductMedia Media, string Key, string ThumbKey, PreparedImage Image)>();
        db.ChangeTracker.Clear();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockAsync(productId, ct);
        var product = await LoadAsync(productId, ct);
        foreach (var image in images)
        {
            Guid id = Guid.NewGuid();
            string key = ProductImageRules.KeyFor(productId, id);
            var media = product.AddUploadedImage(id, image.Width, image.Height, key, image.Sha256, image.Jpeg.Length, actor);
            added.Add((media, key, ProductImageRules.ThumbKeyOf(key), image));
        }

        audit([.. added.Select(a => a.Media)]);

        var keys = new List<string>();
        try
        {
            foreach (var a in added)
            {
                keys.Add(a.Key);
                using (var stored = new MemoryStream(a.Image.Jpeg, writable: false)) await storage.PutAsync(a.Key, stored, ct);
                keys.Add(a.ThumbKey);
                using (var stored = new MemoryStream(a.Image.Thumb, writable: false)) await storage.PutAsync(a.ThumbKey, stored, ct);
            }

            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            await TryDeleteAsync([.. keys]);
            throw Duplicate();
        }
        catch
        {
            await TryDeleteAsync([.. keys]);
            throw;
        }

        return [.. added.Select(a => ToDto(a.Media))];
    }

    public async Task<IReadOnlyList<ProductImageDto>> ListAsync(Guid productId, CancellationToken ct = default)
    {
        if (!await db.Products.AnyAsync(p => p.Id == productId && p.DeletedAtUtc == null, ct))
            throw new KeyNotFoundException("The product does not exist.");
        var rows = await db.ProductMedia.AsNoTracking().Where(m => m.ProductId == productId && m.Type == MediaType.Image).ToListAsync(ct);
        return [.. rows.OrderBy(m => m.Position).ThenBy(m => m.CreatedAtUtc).Select(ToDto)];
    }

    public async Task<IReadOnlyList<ProductImageDto>> ReorderAsync(Guid productId, IReadOnlyList<Guid> orderedIds, CancellationToken ct = default)
    {
        await ChangeAsync(productId, "catalog.image.reordered", product =>
        {
            var before = Order(product);
            product.ReorderMedia(orderedIds);
            return (before, Order(product));
        }, ct);
        return await ListAsync(productId, ct);
    }

    public async Task<IReadOnlyList<ProductImageDto>> SetMainAsync(Guid productId, Guid imageId, CancellationToken ct = default)
    {
        await ChangeAsync(productId, "catalog.image.reordered", product =>
        {
            var before = Order(product);
            product.SetMainMedia(imageId);
            return (before, Order(product));
        }, ct);
        return await ListAsync(productId, ct);
    }

    public async Task<ProductImageDto> SetAltTextAsync(Guid productId, Guid imageId, string? altEn, string? altBn, CancellationToken ct = default)
    {
        ProductMedia? changed = null;
        await ChangeAsync(productId, "catalog.image.alt_changed", product =>
        {
            var media = product.Media.FirstOrDefault(m => m.Id == imageId) ?? throw new KeyNotFoundException("The picture does not exist.");
            var before = new { ImageId = media.Id, AltEn = media.AltText, AltBn = media.AltTextBn };
            changed = product.SetMediaAltText(imageId, altEn, altBn);
            return (before, new { ImageId = changed.Id, AltEn = changed.AltText, AltBn = changed.AltTextBn });
        }, ct);
        return ToDto(changed!);
    }

    public async Task DeleteAsync(Guid productId, Guid imageId, CancellationToken ct = default)
    {
        ProductMedia? removed = null;
        await ChangeAsync(productId, "catalog.image.removed", product =>
        {
            removed = product.RemoveMedia(imageId);
            return (Snapshot(removed), null);
        }, ct);
        // The row is gone first: a failure here leaves an unreachable file, never a broken picture.
        if (removed!.StorageKey is { } key) await TryDeleteAsync(key, ProductImageRules.ThumbKeyOf(key));
    }

    public async Task<ProductImageFile> OpenPublicAsync(Guid imageId, bool thumb, CancellationToken ct = default)
    {
        var key = await (from m in db.ProductMedia.AsNoTracking()
                         join p in db.Products.AsNoTracking() on m.ProductId equals p.Id
                         where m.Id == imageId && m.StorageKey != null && p.Status == ProductStatus.Active && p.DeletedAtUtc == null
                         select m.StorageKey).FirstOrDefaultAsync(ct);
        return await OpenAsync(imageId, key, thumb, ct);
    }

    public async Task<ProductImageFile> OpenStaffAsync(Guid productId, Guid imageId, bool thumb, CancellationToken ct = default)
    {
        var key = await (from m in db.ProductMedia.AsNoTracking()
                         join p in db.Products.AsNoTracking() on m.ProductId equals p.Id
                         where m.Id == imageId && m.ProductId == productId && m.StorageKey != null && p.DeletedAtUtc == null
                         select m.StorageKey).FirstOrDefaultAsync(ct);
        return await OpenAsync(imageId, key, thumb, ct);
    }

    private async Task<ProductImageFile> OpenAsync(Guid imageId, string? key, bool thumb, CancellationToken ct)
    {
        if (key is null) throw new KeyNotFoundException("The picture does not exist.");
        var stream = await storage.OpenReadAsync(thumb ? ProductImageRules.ThumbKeyOf(key) : key, ct);
        if (stream is null)
        {
            logger.LogError("Product picture {ImageId} has no stored file", imageId);
            throw new KeyNotFoundException("The picture does not exist.");
        }

        return new ProductImageFile(stream, ProductImageRules.StoredContentType, stream.CanSeek ? stream.Length : null);
    }

    /// <summary>One locked, audited change of the gallery. The product row is locked so two editors cannot interleave.</summary>
    private async Task ChangeAsync(Guid productId, string action, Func<Product, (object? Before, object? After)> change, CancellationToken ct)
    {
        db.ChangeTracker.Clear();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockAsync(productId, ct);
        var product = await LoadAsync(productId, ct);
        var (before, after) = change(product);
        db.AuditLogs.Add(Audit(action, productId, before, after));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    private async Task LockAsync(Guid productId, CancellationToken ct) =>
        await db.Database.SqlQuery<int>($"SELECT 1 AS \"Value\" FROM products WHERE id = {productId} AND deleted_at IS NULL FOR UPDATE").ToListAsync(ct);

    private async Task<Product> LoadAsync(Guid productId, CancellationToken ct) =>
        await db.Products.Include(p => p.Media).FirstOrDefaultAsync(p => p.Id == productId && p.DeletedAtUtc == null, ct)
        ?? throw new KeyNotFoundException("The product does not exist.");

    /// <summary>Counts what arrives and checks the first bytes as soon as they are in, so a wrong file is not read to the end.</summary>
    private static async Task<(byte[] Upload, ProductImageType Type)> ReadCheckedAsync(Stream source, CancellationToken ct)
    {
        using var buffer = new MemoryStream();
        byte[] chunk = new byte[81920];
        var type = ProductImageType.Unknown;
        int read;
        while ((read = await source.ReadAsync(chunk, ct)) > 0)
        {
            if (buffer.Length + read > ProductImageRules.MaxUploadBytes)
                throw new PayloadTooLargeException("FILE_TOO_LARGE", $"The picture is too large. The limit is {ProductImageRules.MaxUploadBytes / (1024 * 1024)} MB.");
            buffer.Write(chunk, 0, read);
            if (type == ProductImageType.Unknown && buffer.Length >= ProductImageRules.HeadLength)
                type = CheckType(buffer.GetBuffer().AsSpan(0, ProductImageRules.HeadLength));
        }

        if (buffer.Length == 0) throw new ValidationException("file", "The file is empty.");
        if (type == ProductImageType.Unknown) type = CheckType(buffer.GetBuffer().AsSpan(0, (int)buffer.Length));
        return (buffer.ToArray(), type);
    }

    private static ProductImageType CheckType(ReadOnlySpan<byte> head)
    {
        var type = ProductImageRules.Detect(head);
        return type != ProductImageType.Unknown ? type
            : throw new ValidationException("file", "Only JPEG, PNG or WebP pictures can be used.");
    }

    private static ConflictException Duplicate() => new("IMAGE_EXISTS", "This picture is already on the product.");

    private static ValidationException Full() =>
        new("file", $"A product can have at most {Product.MaxImages} pictures. Remove one first.");

    private async Task TryDeleteAsync(params string[] keys)
    {
        foreach (var key in keys)
        {
            try
            {
                await storage.DeleteAsync(key);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Could not delete stored product picture {Key}", key);
            }
        }
    }

    private static object Snapshot(ProductMedia m) =>
        new { ImageId = m.Id, m.Position, m.Width, m.Height, m.SizeBytes, m.Sha256, m.Url };

    private static object Order(Product p) => new { Order = p.Media.OrderBy(m => m.Position).Select(m => m.Id).ToList() };

    private AuditLog Audit(string action, Guid productId, object? before, object? after) => Audit(action, productId, before, after, user.UserId);

    private AuditLog Audit(string action, Guid productId, object? before, object? after, Guid? actor) =>
        new(Guid.NewGuid(), actor, user.IpAddress, action, "products", productId.ToString(),
            before is null ? null : JsonSerializer.Serialize(before, Json), after is null ? null : JsonSerializer.Serialize(after, Json),
            user.CorrelationId, clock.GetUtcNow().UtcDateTime);

    private static ProductImageDto ToDto(ProductMedia m) => new(
        m.Id, m.Position, m.Position == 0, m.Url, m.IsUploaded ? ProductImageRules.PublicThumbUrl(m.Id) : null, m.AltText, m.AltTextBn,
        m.Width, m.Height, m.SizeBytes, m.IsUploaded, m.CreatedAtUtc);
}
