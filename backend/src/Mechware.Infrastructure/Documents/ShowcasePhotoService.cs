using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Npgsql;
using Mechware.Application.Catalog;
using Mechware.Application.Content;
using Mechware.Application.Identity;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Content;
using Mechware.Domain.Identity;
using Mechware.Infrastructure.Persistence;

namespace Mechware.Infrastructure.Documents;

/// <summary>
/// The company profile's photo ribbon through the C3 object store and scanner. An upload is accepted only when every check
/// passes, in this order, and nothing is kept when one fails: an English description; the product-picture gate of
/// <see cref="PictureUpload"/> (5 MB counted, first bytes, name, 200-6000 px); not already in the ribbon and the ribbon has room
/// (<see cref="ShowcasePhotoRules.MaxPhotos"/>); the malware scan is clean (unavailable = 503); the pixels decode. What is stored is
/// the server's own JPEG and a small copy under keys built from the id. Every change runs under one advisory lock, so two editors
/// cannot interleave, and writes an audit row <c>content.photo.*</c>.
/// </summary>
public sealed class ShowcasePhotoService(
    MechwareDbContext db, IObjectStorage storage, IVirusScanner scanner, ICurrentUserService user, TimeProvider clock,
    ILogger<ShowcasePhotoService> logger) : IShowcasePhotoService
{
    public const string AddedAction = "content.photo.added";
    public const string ReorderedAction = "content.photo.reordered";
    public const string AltChangedAction = "content.photo.alt_changed";
    public const string DeletedAction = "content.photo.deleted";
    private const string AuditEntity = "showcase_photos";
    private const string RibbonId = "company-profile";
    private const string LockKey = "content-showcase-photos";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task<IReadOnlyList<ShowcasePhotoDto>> ListAsync(CancellationToken ct = default) =>
        [.. (await OrderedAsync(ct)).Select(ToDto)];

    public async Task<IReadOnlyList<PublicShowcasePhotoDto>> ListPublicAsync(CancellationToken ct = default) =>
        [.. (await OrderedAsync(ct)).Select(p => new PublicShowcasePhotoDto(
            p.Id, p.AltEn, p.AltBn, p.Width, p.Height, ShowcasePhotoRules.PublicUrl(p.Id), ShowcasePhotoRules.PublicThumbUrl(p.Id)))];

    public async Task<ShowcasePhotoDto> UploadAsync(string? fileName, Stream content, string? altEn, string? altBn, CancellationToken ct = default)
    {
        var (en, bn) = ShowcasePhotoRules.CleanAlts(altEn, altBn);
        var picture = await PictureUpload.ReadAsync(fileName, content, ct);

        // The cheap refusals come before the scan; they are repeated under the lock, where they decide.
        if (await db.ShowcasePhotos.AnyAsync(p => p.Sha256 == picture.Sha256, ct)) throw Duplicate();
        if (await db.ShowcasePhotos.CountAsync(ct) >= ShowcasePhotoRules.MaxPhotos) throw Full();

        await PictureUpload.ScanAsync(scanner, picture.Upload, scan =>
        {
            if (scan.Outcome == ScanOutcome.Unavailable) logger.LogError("Malware scanner unavailable; company profile photo refused");
            else logger.LogWarning("Infected company profile photo refused: {Signature}", PictureUpload.LoggableSignature(scan));
        }, ct);

        var image = PictureUpload.Reencode(picture);

        db.ChangeTracker.Clear();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockAsync(ct);
        if (await db.ShowcasePhotos.AnyAsync(p => p.Sha256 == image.Sha256, ct)) throw Duplicate();
        if (await db.ShowcasePhotos.CountAsync(ct) >= ShowcasePhotoRules.MaxPhotos) throw Full();
        int next = (await db.ShowcasePhotos.MaxAsync(p => (int?)p.SortOrder, ct) ?? -1) + 1;

        var photo = new ShowcasePhoto(Guid.NewGuid(), image.Sha256, image.Width, image.Height, en, bn, next, user.UserId, clock.GetUtcNow().UtcDateTime);
        db.ShowcasePhotos.Add(photo);
        db.AuditLogs.Add(Audit(AddedAction, photo.Id.ToString(), null, Snapshot(photo)));

        var keys = new List<string>();
        try
        {
            keys.Add(photo.FullKey);
            using (var stored = new MemoryStream(image.Jpeg, writable: false)) await storage.PutAsync(photo.FullKey, stored, ct);
            keys.Add(photo.ThumbKey);
            using (var stored = new MemoryStream(image.Thumb, writable: false)) await storage.PutAsync(photo.ThumbKey, stored, ct);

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

        return ToDto(photo);
    }

    public async Task<IReadOnlyList<ShowcasePhotoDto>> ReorderAsync(IReadOnlyList<Guid> orderedIds, CancellationToken ct = default)
    {
        await ChangeAsync(photos =>
        {
            var before = Order(photos);
            ShowcasePhotoRules.Reorder(photos, orderedIds);
            return Audit(ReorderedAction, RibbonId, before, Order(photos));
        }, ct);
        return await ListAsync(ct);
    }

    public async Task<ShowcasePhotoDto> SetAltAsync(Guid photoId, string? altEn, string? altBn, CancellationToken ct = default)
    {
        ShowcasePhoto? changed = null;
        await ChangeAsync(photos =>
        {
            changed = Find(photos, photoId);
            var before = new { PhotoId = changed.Id, changed.AltEn, changed.AltBn };
            changed.SetAlt(altEn, altBn);
            return Audit(AltChangedAction, photoId.ToString(), before, new { PhotoId = changed.Id, changed.AltEn, changed.AltBn });
        }, ct);
        return ToDto(changed!);
    }

    public async Task DeleteAsync(Guid photoId, CancellationToken ct = default)
    {
        ShowcasePhoto? removed = null;
        await ChangeAsync(photos =>
        {
            removed = Find(photos, photoId);
            db.ShowcasePhotos.Remove(removed);
            // The rest close the gap, so the order stays 0, 1, 2, ...
            ShowcasePhotoRules.Reorder([.. photos.Where(p => p.Id != photoId)], [.. photos.Where(p => p.Id != photoId).Select(p => p.Id)]);
            return Audit(DeletedAction, photoId.ToString(), Snapshot(removed), null);
        }, ct);
        // The row is gone first: a failure here leaves an unreachable file, never a broken photo.
        await TryDeleteAsync(removed!.FullKey, removed.ThumbKey);
    }

    public async Task<ProductImageFile> OpenAsync(Guid photoId, bool thumb, CancellationToken ct = default)
    {
        var keys = await db.ShowcasePhotos.AsNoTracking().Where(p => p.Id == photoId)
            .Select(p => new { p.FullKey, p.ThumbKey }).FirstOrDefaultAsync(ct)
            ?? throw new KeyNotFoundException("The photo does not exist.");
        var stream = await storage.OpenReadAsync(thumb ? keys.ThumbKey : keys.FullKey, ct);
        if (stream is null)
        {
            logger.LogError("Company profile photo {PhotoId} has no stored file", photoId);
            throw new KeyNotFoundException("The photo does not exist.");
        }

        return new ProductImageFile(stream, ProductImageRules.StoredContentType, stream.CanSeek ? stream.Length : null);
    }

    private async Task<List<ShowcasePhoto>> OrderedAsync(CancellationToken ct) =>
        await db.ShowcasePhotos.AsNoTracking().OrderBy(p => p.SortOrder).ThenBy(p => p.CreatedAtUtc).ThenBy(p => p.Id).ToListAsync(ct);

    /// <summary>One locked, audited change of the ribbon: every photo is loaded (in order) and tracked.</summary>
    private async Task ChangeAsync(Func<List<ShowcasePhoto>, AuditLog> change, CancellationToken ct)
    {
        db.ChangeTracker.Clear();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockAsync(ct);
        var photos = await db.ShowcasePhotos.OrderBy(p => p.SortOrder).ThenBy(p => p.CreatedAtUtc).ThenBy(p => p.Id).ToListAsync(ct);
        db.AuditLogs.Add(change(photos));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    private async Task LockAsync(CancellationToken ct) =>
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({LockKey}, 0))", ct);

    private static ShowcasePhoto Find(List<ShowcasePhoto> photos, Guid photoId) =>
        photos.FirstOrDefault(p => p.Id == photoId) ?? throw new KeyNotFoundException("The photo does not exist.");

    private static ConflictException Duplicate() => new("IMAGE_EXISTS", "This photo is already on the company profile.");

    private static ValidationException Full() =>
        new("file", $"The company profile can have at most {ShowcasePhotoRules.MaxPhotos} photos. Remove one first.");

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
                logger.LogError(ex, "Could not delete stored company profile photo {Key}", key);
            }
        }
    }

    private static object Snapshot(ShowcasePhoto p) =>
        new { PhotoId = p.Id, p.SortOrder, p.Width, p.Height, p.Sha256, p.AltEn, p.AltBn };

    private static object Order(List<ShowcasePhoto> photos) => new { Order = photos.OrderBy(p => p.SortOrder).Select(p => p.Id).ToList() };

    private AuditLog Audit(string action, string entityId, object? before, object? after) =>
        new(Guid.NewGuid(), user.UserId, user.IpAddress, action, AuditEntity, entityId,
            before is null ? null : JsonSerializer.Serialize(before, Json), after is null ? null : JsonSerializer.Serialize(after, Json),
            user.CorrelationId, clock.GetUtcNow().UtcDateTime);

    private static ShowcasePhotoDto ToDto(ShowcasePhoto p) => new(
        p.Id, p.AltEn, p.AltBn, p.Width, p.Height, p.SortOrder, ShowcasePhotoRules.PublicUrl(p.Id), ShowcasePhotoRules.PublicThumbUrl(p.Id), p.CreatedAtUtc);
}
