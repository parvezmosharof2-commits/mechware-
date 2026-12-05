using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Mechware.Application.Catalog;
using Mechware.Application.Content;
using Mechware.Application.Identity;
using Mechware.Domain.Content;
using Mechware.Domain.Identity;
using Mechware.Infrastructure.Persistence;

namespace Mechware.Infrastructure.Documents;

/// <summary>
/// The company profile's hero through the C3 object store and scanner. The poster passes the product-picture gate
/// (<see cref="PictureUpload"/>) and is stored as the server's JPEG (long edge <see cref="ProfileHeroRules.PosterEdge"/>); a video
/// passes <see cref="VideoUpload"/> with its slot's limit. Nothing is kept when a check fails. Every change runs under one advisory
/// lock and writes an audit row <c>content.hero.*</c>; a replaced or removed file is deleted after the commit (a failure there leaves
/// an unreachable file, never a broken hero).
/// </summary>
public sealed class ProfileHeroService(
    MechwareDbContext db, IObjectStorage storage, IVirusScanner scanner, ICurrentUserService user, TimeProvider clock,
    ILogger<ProfileHeroService> logger) : IProfileHeroService
{
    public const string TextsChangedAction = "content.hero.texts_changed";
    public const string PosterSetAction = "content.hero.poster_set";
    public const string PosterDeletedAction = "content.hero.poster_deleted";
    public const string VideoSetAction = "content.hero.video_set";
    public const string VideoDeletedAction = "content.hero.video_deleted";
    public const string VideoMobileSetAction = "content.hero.video_mobile_set";
    public const string VideoMobileDeletedAction = "content.hero.video_mobile_deleted";
    private const string AuditEntity = "profile_hero";
    private const string LockKey = "content-profile-hero";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    // ----- reads -----

    public async Task<ProfileHeroDto> GetAsync(CancellationToken ct = default) => ToDto(await LoadAsync(ct));

    public async Task<PublicProfileHeroDto> GetPublicAsync(CancellationToken ct = default)
    {
        var h = await LoadAsync(ct);
        return new PublicProfileHeroDto(h.EyebrowEn, h.EyebrowBn, h.TaglineEn, h.TaglineBn, h.LeadEn, h.LeadBn,
            h.CtaProjectsEn, h.CtaProjectsBn, h.CtaContactEn, h.CtaContactBn,
            Url(h, ProfileHeroSlot.Poster), Url(h, ProfileHeroSlot.Video), Url(h, ProfileHeroSlot.VideoMobile), h.Version);
    }

    public async Task<ProfileHeroMedia> OpenFileAsync(ProfileHeroSlot slot, CancellationToken ct = default)
    {
        var hero = await LoadAsync(ct);
        var file = hero.FileOf(slot) ?? throw NoFile(slot);
        var stream = await storage.OpenReadAsync(file.Key, ct);
        if (stream is null)
        {
            logger.LogError("Company profile hero {Slot} has no stored file", SlotName(slot));
            throw NoFile(slot);
        }

        return new ProfileHeroMedia(new ProductImageFile(stream, file.ContentType, stream.CanSeek ? stream.Length : null), hero.Version);
    }

    // ----- changes -----

    public async Task<ProfileHeroDto> SetTextsAsync(ProfileHeroTexts texts, CancellationToken ct = default)
    {
        ProfileHeroRules.Clean(texts);   // refused before the lock
        await ChangeAsync(async () =>
        {
            var hero = await LoadOrCreateAsync(ct);
            var before = hero.Texts();
            hero.SetTexts(texts, Now());
            return Audit(TextsChangedAction, before, hero.Texts());
        }, ct);
        return await GetAsync(ct);
    }

    public async Task<ProfileHeroDto> SetFileAsync(ProfileHeroSlot slot, string? fileName, Stream content, CancellationToken ct = default)
    {
        byte[] stored = slot == ProfileHeroSlot.Poster ? await ReadPosterAsync(fileName, content, ct) : await ReadVideoAsync(slot, fileName, content, ct);

        string? newKey = null;
        ProfileHeroFile? old = null;
        try
        {
            await ChangeAsync(async () =>
            {
                var hero = await LoadOrCreateAsync(ct);
                old = hero.SetFile(slot, Guid.NewGuid(), stored.LongLength, Now());
                var added = hero.FileOf(slot)!;
                newKey = added.Key;
                using (var bytes = new MemoryStream(stored, writable: false)) await storage.PutAsync(added.Key, bytes, ct);
                return Audit(SetAction(slot), old is null ? null : FileSnapshot(slot, old, hero.Version - 1), FileSnapshot(slot, added, hero.Version));
            }, ct);
        }
        catch
        {
            if (newKey is not null) await TryDeleteAsync(newKey);
            throw;
        }

        if (old is not null) await TryDeleteAsync(old.Key);
        return await GetAsync(ct);
    }

    public async Task<ProfileHeroDto> DeleteFileAsync(ProfileHeroSlot slot, CancellationToken ct = default)
    {
        ProfileHeroFile? old = null;
        await ChangeAsync(async () =>
        {
            var hero = await db.ProfileHeroes.FirstOrDefaultAsync(h => h.Id == ProfileHeroRules.SingletonId, ct) ?? throw NoFile(slot);
            old = hero.ClearFile(slot, Now()) ?? throw NoFile(slot);
            return Audit(DeletedAction(slot), FileSnapshot(slot, old, hero.Version - 1), null);
        }, ct);
        await TryDeleteAsync(old!.Key);
        return await GetAsync(ct);
    }

    // ----- uploads -----

    private async Task<byte[]> ReadPosterAsync(string? fileName, Stream content, CancellationToken ct)
    {
        var picture = await PictureUpload.ReadAsync(fileName, content, ct);
        await PictureUpload.ScanAsync(scanner, picture.Upload, scan =>
        {
            if (scan.Outcome == ScanOutcome.Unavailable) logger.LogError("Malware scanner unavailable; company profile hero poster refused");
            else logger.LogWarning("Infected company profile hero poster refused: {Signature}", PictureUpload.LoggableSignature(scan));
        }, ct);
        return PictureUpload.ReencodeOnly(picture, ProfileHeroRules.PosterEdge).Jpeg;
    }

    private async Task<byte[]> ReadVideoAsync(ProfileHeroSlot slot, string? fileName, Stream content, CancellationToken ct)
    {
        var video = await VideoUpload.ReadAsync(fileName, content, ProfileHeroRules.MaxUploadBytes(slot), ct);
        await VideoUpload.ScanAsync(scanner, video.Upload, logger, ct);
        return video.Upload;
    }

    // ----- helpers -----

    private async Task<ProfileHero> LoadAsync(CancellationToken ct) =>
        await db.ProfileHeroes.AsNoTracking().FirstOrDefaultAsync(h => h.Id == ProfileHeroRules.SingletonId, ct) ?? ProfileHero.CreateEmpty(Now());

    /// <summary>The tracked row; the first change creates it (under the lock, so only once).</summary>
    private async Task<ProfileHero> LoadOrCreateAsync(CancellationToken ct)
    {
        var hero = await db.ProfileHeroes.FirstOrDefaultAsync(h => h.Id == ProfileHeroRules.SingletonId, ct);
        if (hero is not null) return hero;
        hero = ProfileHero.CreateEmpty(Now());
        db.ProfileHeroes.Add(hero);
        return hero;
    }

    /// <summary>One locked, audited change: the lambda loads and changes tracked rows and returns the audit row.</summary>
    private async Task ChangeAsync(Func<Task<AuditLog>> change, CancellationToken ct)
    {
        db.ChangeTracker.Clear();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({LockKey}, 0))", ct);
        db.AuditLogs.Add(await change());
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    private static string? Url(ProfileHero hero, ProfileHeroSlot slot) => hero.FileOf(slot) is null ? null : ProfileHeroRules.PublicUrl(slot, hero.Version);

    private static string SetAction(ProfileHeroSlot slot) => slot switch
    {
        ProfileHeroSlot.Poster => PosterSetAction,
        ProfileHeroSlot.Video => VideoSetAction,
        _ => VideoMobileSetAction
    };

    private static string DeletedAction(ProfileHeroSlot slot) => slot switch
    {
        ProfileHeroSlot.Poster => PosterDeletedAction,
        ProfileHeroSlot.Video => VideoDeletedAction,
        _ => VideoMobileDeletedAction
    };

    private static KeyNotFoundException NoFile(ProfileHeroSlot slot) => new(slot switch
    {
        ProfileHeroSlot.Poster => "The hero has no poster picture.",
        ProfileHeroSlot.Video => "The hero has no video.",
        _ => "The hero has no phone video."
    });

    /// <summary>A fixed word per slot for log lines (the enum name "VideoMobile" reads as a phone number to scanners).</summary>
    private static string SlotName(ProfileHeroSlot slot) => slot switch
    {
        ProfileHeroSlot.Poster => "poster",
        ProfileHeroSlot.Video => "video",
        _ => "phone video"
    };

    private DateTime Now() => clock.GetUtcNow().UtcDateTime;

    private async Task TryDeleteAsync(string key)
    {
        try
        {
            await storage.DeleteAsync(key);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Could not delete stored company profile hero file {Key}", key);
        }
    }

    private static object FileSnapshot(ProfileHeroSlot slot, ProfileHeroFile f, int version) =>
        new { Slot = slot.ToString(), StorageKey = f.Key, f.ContentType, f.Bytes, f.UploadedAtUtc, Version = version };

    private AuditLog Audit(string action, object? before, object? after) =>
        new(Guid.NewGuid(), user.UserId, user.IpAddress, action, AuditEntity, ProfileHeroRules.SingletonId.ToString(),
            before is null ? null : JsonSerializer.Serialize(before, Json), after is null ? null : JsonSerializer.Serialize(after, Json),
            user.CorrelationId, clock.GetUtcNow().UtcDateTime);

    private static ProfileHeroFileDto FileDto(ProfileHero hero, ProfileHeroSlot slot) =>
        hero.FileOf(slot) is { } f ? new(true, f.Bytes, f.UploadedAtUtc, ProfileHeroRules.PublicUrl(slot, hero.Version)) : new(false, null, null, null);

    private static ProfileHeroDto ToDto(ProfileHero h) => new(
        h.EyebrowEn, h.EyebrowBn, h.TaglineEn, h.TaglineBn, h.LeadEn, h.LeadBn, h.CtaProjectsEn, h.CtaProjectsBn, h.CtaContactEn, h.CtaContactBn,
        FileDto(h, ProfileHeroSlot.Poster), FileDto(h, ProfileHeroSlot.Video), FileDto(h, ProfileHeroSlot.VideoMobile), h.Version, h.UpdatedAtUtc);
}
