using System.Security.Cryptography;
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

/// <summary>An MP4 upload that passed the cheap checks (size counted, first bytes, name), with the SHA-256 of what arrived.</summary>
internal sealed record CheckedVideo(byte[] Upload, string Sha256);

/// <summary>
/// The first steps of a project video upload: at most <see cref="ProfileProjectRules.MaxVideoBytes"/> counted as it arrives (413),
/// the first bytes are an MP4 <c>ftyp</c> box (checked as soon as they are in, so a wrong file is not read to the end), and a name
/// with an extension says .mp4. Then the malware scan, fail closed (unavailable = 503 <c>SCAN_UNAVAILABLE</c>).
/// </summary>
internal static class VideoUpload
{
    public const string WrongType = "Only MP4 videos can be used.";

    public static Task<CheckedVideo> ReadAsync(string? fileName, Stream source, CancellationToken ct) =>
        ReadAsync(fileName, source, ProfileProjectRules.MaxVideoBytes, ct);

    /// <summary>The same gate with another size limit (the company profile's hero videos).</summary>
    public static async Task<CheckedVideo> ReadAsync(string? fileName, Stream source, long maxBytes, CancellationToken ct)
    {
        using var buffer = new MemoryStream();
        byte[] chunk = new byte[81920];
        bool checkedType = false;
        int read;
        while ((read = await source.ReadAsync(chunk, ct)) > 0)
        {
            if (buffer.Length + read > maxBytes)
                throw new PayloadTooLargeException("FILE_TOO_LARGE", $"The video is too large. The limit is {maxBytes / (1024 * 1024)} MB.");
            buffer.Write(chunk, 0, read);
            if (!checkedType && buffer.Length >= ProfileProjectRules.VideoHeadLength)
            {
                CheckType(buffer.GetBuffer().AsSpan(0, ProfileProjectRules.VideoHeadLength));
                checkedType = true;
            }
        }

        if (buffer.Length == 0) throw new ValidationException("file", "The file is empty.");
        if (!checkedType) CheckType(buffer.GetBuffer().AsSpan(0, (int)buffer.Length));
        if (!ProfileProjectRules.VideoNameAgrees(fileName))
            throw new ValidationException("file", "The file name does not match the video inside. Use an .mp4 file.");
        byte[] upload = buffer.ToArray();
        return new CheckedVideo(upload, Convert.ToHexStringLower(SHA256.HashData(upload)));
    }

    public static async Task ScanAsync(IVirusScanner scanner, byte[] upload, ILogger logger, CancellationToken ct)
    {
        using var scanned = new MemoryStream(upload, writable: false);
        var scan = await scanner.ScanAsync(scanned, ct);
        if (scan.Outcome == ScanOutcome.Clean) return;
        if (scan.Outcome == ScanOutcome.Infected)
        {
            logger.LogWarning("Infected company profile video refused: {Signature}", PictureUpload.LoggableSignature(scan));
            throw new ValidationException("file", PictureUpload.InfectedMessage);
        }

        logger.LogError("Malware scanner unavailable; company profile video refused");
        throw new ServiceUnavailableException("SCAN_UNAVAILABLE", "The video could not be checked for viruses, so it was not saved. Try again in a few minutes.");
    }

    private static void CheckType(ReadOnlySpan<byte> head)
    {
        if (!ProfileProjectRules.IsMp4(head)) throw new ValidationException("file", WrongType);
    }
}

/// <summary>
/// The company profile's projects through the C3 object store and scanner. A photo passes the product-picture gate
/// (<see cref="PictureUpload"/>) plus an English caption, the per-project duplicate and room checks (12); a video passes
/// <see cref="VideoUpload"/>. Nothing is kept when a check fails. Every change runs under one advisory lock, writes an audit row
/// <c>content.project.*</c>, and stored files that are no longer used are deleted after the commit (a failure there leaves an
/// unreachable file, never a broken project).
/// </summary>
public sealed class ProfileProjectService(
    MechwareDbContext db, IObjectStorage storage, IVirusScanner scanner, ICurrentUserService user, TimeProvider clock,
    ILogger<ProfileProjectService> logger) : IProfileProjectService
{
    public const string CreatedAction = "content.project.created";
    public const string UpdatedAction = "content.project.updated";
    public const string DeletedAction = "content.project.deleted";
    public const string ReorderedAction = "content.project.reordered";
    public const string FeaturedAction = "content.project.featured_changed";
    public const string PhotoAddedAction = "content.project.photo_added";
    public const string PhotosReorderedAction = "content.project.photos_reordered";
    public const string CaptionChangedAction = "content.project.photo_caption_changed";
    public const string PhotoDeletedAction = "content.project.photo_deleted";
    public const string VideoSetAction = "content.project.video_set";
    public const string VideoDeletedAction = "content.project.video_deleted";
    private const string AuditEntity = "profile_projects";
    private const string ListId = "company-profile-projects";
    private const string LockKey = "content-profile-projects";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    // ----- reads -----

    public async Task<IReadOnlyList<ProfileProjectDto>> ListAsync(CancellationToken ct = default) =>
        [.. (await Query().AsNoTracking().OrderBy(p => p.SortOrder).ThenBy(p => p.CreatedAtUtc).ThenBy(p => p.Id).ToListAsync(ct)).Select(ToDto)];

    public async Task<ProfileProjectDto> GetAsync(Guid projectId, CancellationToken ct = default) =>
        ToDto(await Query().AsNoTracking().FirstOrDefaultAsync(p => p.Id == projectId, ct) ?? throw NotFound());

    public async Task<IReadOnlyList<PublicProfileProjectDto>> ListPublicAsync(CancellationToken ct = default) =>
        [.. (await Query().AsNoTracking().Where(p => p.IsPublished).OrderBy(p => p.SortOrder).ThenBy(p => p.CreatedAtUtc).ThenBy(p => p.Id).ToListAsync(ct))
            .Select(p => new PublicProfileProjectDto(p.Key, p.Year, p.Tech, p.Sector, p.MadeInBd, p.IsFeatured, p.FeaturedOrder,
                p.TitleEn, p.TitleBn, p.SummaryEn, p.SummaryBn, p.ClientEn, p.ClientBn, p.IndustryEn, p.IndustryBn,
                p.TechnologyEn, p.TechnologyBn, p.StoryEn, p.StoryBn, p.DidEn, p.DidBn,
                [.. p.Photos.OrderBy(x => x.SortOrder).Select(x => new PublicProfileProjectPhotoDto(
                    x.Id, x.CaptionEn, x.CaptionBn, x.Width, x.Height, ProfileProjectRules.PhotoUrl(x.Id), ProfileProjectRules.PhotoThumbUrl(x.Id)))],
                p.Video is null ? null : ProfileProjectRules.VideoUrl(p.Video.Id)))];

    // ----- the project -----

    public async Task<ProfileProjectDto> CreateAsync(ProfileProjectFields fields, CancellationToken ct = default)
    {
        ProfileProject? created = null;
        await ChangeAsync(async () =>
        {
            if (await db.ProfileProjects.CountAsync(ct) >= ProfileProjectRules.MaxProjects)
                throw new ValidationException("key", $"The company profile can have at most {ProfileProjectRules.MaxProjects} projects. Remove one first.");
            int next = (await db.ProfileProjects.MaxAsync(p => (int?)p.SortOrder, ct) ?? -1) + 1;
            created = new ProfileProject(Guid.NewGuid(), fields, next, user.UserId, Now());
            if (await db.ProfileProjects.AnyAsync(p => p.Key == created.Key, ct)) throw KeyTaken();
            db.ProfileProjects.Add(created);
            return Audit(CreatedAction, created.Id, null, Snapshot(created));
        }, ct);
        return await GetAsync(created!.Id, ct);
    }

    public async Task<ProfileProjectDto> UpdateAsync(Guid projectId, ProfileProjectFields fields, CancellationToken ct = default)
    {
        await ChangeAsync(async () =>
        {
            var project = await db.ProfileProjects.FirstOrDefaultAsync(p => p.Id == projectId, ct) ?? throw NotFound();
            var before = Snapshot(project);
            project.Update(fields, Now());
            if (await db.ProfileProjects.AnyAsync(p => p.Key == project.Key && p.Id != projectId, ct)) throw KeyTaken();
            return Audit(UpdatedAction, projectId, before, Snapshot(project));
        }, ct);
        return await GetAsync(projectId, ct);
    }

    public async Task DeleteAsync(Guid projectId, CancellationToken ct = default)
    {
        string[] keys = [];
        await ChangeAsync(async () =>
        {
            var projects = await db.ProfileProjects.Include(p => p.Photos).Include(p => p.Video).ToListAsync(ct);
            var removed = projects.FirstOrDefault(p => p.Id == projectId) ?? throw NotFound();
            keys = [.. removed.Photos.SelectMany(p => new[] { p.FullKey, p.ThumbKey }), .. removed.Video is null ? [] : new[] { removed.Video.Key }];
            db.ProfileProjects.Remove(removed);
            var rest = projects.Where(p => p.Id != projectId).ToList();
            Resequence(rest);
            return Audit(DeletedAction, projectId, new { Project = Snapshot(removed), Photos = removed.Photos.Count, HasVideo = removed.Video is not null }, null);
        }, ct);
        await TryDeleteAsync(keys);
    }

    public async Task<IReadOnlyList<ProfileProjectDto>> ReorderAsync(IReadOnlyList<Guid> orderedIds, CancellationToken ct = default)
    {
        await ChangeAsync(async () =>
        {
            var projects = await db.ProfileProjects.ToListAsync(ct);
            var before = Order(projects);
            ProfileProjectRules.Reorder(projects, orderedIds, p => p.Id, (p, i) => p.MoveTo(i), "project");
            return Audit(ReorderedAction, null, before, Order(projects));
        }, ct);
        return await ListAsync(ct);
    }

    public async Task<IReadOnlyList<ProfileProjectDto>> SetFeaturedAsync(IReadOnlyList<Guid> orderedIds, CancellationToken ct = default)
    {
        if (orderedIds.Distinct().Count() != orderedIds.Count) throw new ValidationException("order", "List each featured project once.");
        if (orderedIds.Count > ProfileProjectRules.MaxFeatured)
            throw new ValidationException("order", $"At most {ProfileProjectRules.MaxFeatured} projects can be featured.");
        await ChangeAsync(async () =>
        {
            var projects = await db.ProfileProjects.ToListAsync(ct);
            var byId = projects.ToDictionary(p => p.Id);
            if (orderedIds.Any(id => !byId.ContainsKey(id)))
                throw new ValidationException("order", "A featured project does not exist. Reload the page and try again.");
            var before = Featured(projects);
            foreach (var p in projects) p.Feature(null);
            for (int i = 0; i < orderedIds.Count; i++) byId[orderedIds[i]].Feature(i);
            return Audit(FeaturedAction, null, before, Featured(projects));
        }, ct);
        return await ListAsync(ct);
    }

    // ----- photos -----

    public async Task<ProfileProjectDto> AddPhotoAsync(Guid projectId, string? fileName, Stream content, string? captionEn, string? captionBn,
        CancellationToken ct = default)
    {
        var (en, bn) = ProfileProjectRules.CleanCaptions(captionEn, captionBn);
        var picture = await PictureUpload.ReadAsync(fileName, content, ct);

        // The cheap refusals come before the scan; they are repeated under the lock, where they decide.
        var current = await db.ProfileProjects.AsNoTracking().Where(p => p.Id == projectId)
            .Select(p => new { Count = p.Photos.Count, Same = p.Photos.Any(x => x.Sha256 == picture.Sha256) }).FirstOrDefaultAsync(ct) ?? throw NotFound();
        if (current.Same) throw new ConflictException("IMAGE_EXISTS", "This photo is already in the project.");
        if (current.Count >= ProfileProjectRules.MaxPhotos)
            throw new ValidationException("file", $"A project can have at most {ProfileProjectRules.MaxPhotos} photos. Remove one first.");

        await PictureUpload.ScanAsync(scanner, picture.Upload, scan =>
        {
            if (scan.Outcome == ScanOutcome.Unavailable) logger.LogError("Malware scanner unavailable; company profile project photo refused");
            else logger.LogWarning("Infected company profile project photo refused: {Signature}", PictureUpload.LoggableSignature(scan));
        }, ct);
        var image = PictureUpload.Reencode(picture);

        var keys = new List<string>();
        try
        {
            await ChangeAsync(async () =>
            {
                var project = await db.ProfileProjects.Include(p => p.Photos).FirstOrDefaultAsync(p => p.Id == projectId, ct) ?? throw NotFound();
                var photo = project.AddPhoto(Guid.NewGuid(), image.Sha256, image.Width, image.Height, en, bn, Now());
                db.ProfileProjectPhotos.Add(photo);
                keys.Add(photo.FullKey);
                using (var stored = new MemoryStream(image.Jpeg, writable: false)) await storage.PutAsync(photo.FullKey, stored, ct);
                keys.Add(photo.ThumbKey);
                using (var stored = new MemoryStream(image.Thumb, writable: false)) await storage.PutAsync(photo.ThumbKey, stored, ct);
                return Audit(PhotoAddedAction, projectId, null, PhotoSnapshot(photo));
            }, ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            await TryDeleteAsync([.. keys]);
            throw new ConflictException("IMAGE_EXISTS", "This photo is already in the project.");
        }
        catch
        {
            await TryDeleteAsync([.. keys]);
            throw;
        }

        return await GetAsync(projectId, ct);
    }

    public async Task<ProfileProjectDto> ReorderPhotosAsync(Guid projectId, IReadOnlyList<Guid> orderedIds, CancellationToken ct = default)
    {
        await ChangeAsync(async () =>
        {
            var project = await db.ProfileProjects.Include(p => p.Photos).FirstOrDefaultAsync(p => p.Id == projectId, ct) ?? throw NotFound();
            var before = PhotoOrder(project);
            ProfileProjectRules.Reorder(project.Photos, orderedIds, p => p.Id, (p, i) => p.MoveTo(i), "photo");
            project.Touch(Now());
            return Audit(PhotosReorderedAction, projectId, before, PhotoOrder(project));
        }, ct);
        return await GetAsync(projectId, ct);
    }

    public async Task<ProfileProjectDto> SetPhotoCaptionAsync(Guid projectId, Guid photoId, string? captionEn, string? captionBn, CancellationToken ct = default)
    {
        await ChangeAsync(async () =>
        {
            var project = await db.ProfileProjects.Include(p => p.Photos).FirstOrDefaultAsync(p => p.Id == projectId, ct) ?? throw NotFound();
            var photo = project.Photos.FirstOrDefault(p => p.Id == photoId) ?? throw PhotoNotFound();
            var before = new { PhotoId = photo.Id, photo.CaptionEn, photo.CaptionBn };
            photo.SetCaption(captionEn, captionBn);
            project.Touch(Now());
            return Audit(CaptionChangedAction, projectId, before, new { PhotoId = photo.Id, photo.CaptionEn, photo.CaptionBn });
        }, ct);
        return await GetAsync(projectId, ct);
    }

    public async Task DeletePhotoAsync(Guid projectId, Guid photoId, CancellationToken ct = default)
    {
        ProfileProjectPhoto? removed = null;
        await ChangeAsync(async () =>
        {
            var project = await db.ProfileProjects.Include(p => p.Photos).FirstOrDefaultAsync(p => p.Id == projectId, ct) ?? throw NotFound();
            removed = project.Photos.FirstOrDefault(p => p.Id == photoId) ?? throw PhotoNotFound();
            project.RemovePhoto(removed, Now());
            db.ProfileProjectPhotos.Remove(removed);
            return Audit(PhotoDeletedAction, projectId, PhotoSnapshot(removed), null);
        }, ct);
        await TryDeleteAsync(removed!.FullKey, removed.ThumbKey);
    }

    // ----- the video -----

    public async Task<ProfileProjectDto> SetVideoAsync(Guid projectId, string? fileName, Stream content, CancellationToken ct = default)
    {
        var video = await VideoUpload.ReadAsync(fileName, content, ct);
        if (!await db.ProfileProjects.AnyAsync(p => p.Id == projectId, ct)) throw NotFound();
        await VideoUpload.ScanAsync(scanner, video.Upload, logger, ct);

        string? newKey = null;
        string? oldKey = null;
        try
        {
            await ChangeAsync(async () =>
            {
                var project = await db.ProfileProjects.Include(p => p.Video).FirstOrDefaultAsync(p => p.Id == projectId, ct) ?? throw NotFound();
                var old = project.Video;
                if (old is not null)
                {
                    // The old row goes first, in its own statement, so the one-video-per-project index never sees two.
                    oldKey = old.Key;
                    db.ProfileProjectVideos.Remove(old);
                    project.SetVideo(null, Now());
                    await db.SaveChangesAsync(ct);
                }

                var added = new ProfileProjectVideo(Guid.NewGuid(), projectId, video.Upload.LongLength, video.Sha256, Now());
                db.ProfileProjectVideos.Add(added);
                project.SetVideo(added, Now());
                newKey = added.Key;
                using (var stored = new MemoryStream(video.Upload, writable: false)) await storage.PutAsync(added.Key, stored, ct);
                return Audit(VideoSetAction, projectId, old is null ? null : VideoSnapshot(old), VideoSnapshot(added));
            }, ct);
        }
        catch
        {
            if (newKey is not null) await TryDeleteAsync(newKey);
            throw;
        }

        if (oldKey is not null) await TryDeleteAsync(oldKey);
        return await GetAsync(projectId, ct);
    }

    public async Task DeleteVideoAsync(Guid projectId, CancellationToken ct = default)
    {
        string? key = null;
        await ChangeAsync(async () =>
        {
            var project = await db.ProfileProjects.Include(p => p.Video).FirstOrDefaultAsync(p => p.Id == projectId, ct) ?? throw NotFound();
            var old = project.Video ?? throw new KeyNotFoundException("The project has no video.");
            key = old.Key;
            db.ProfileProjectVideos.Remove(old);
            project.SetVideo(null, Now());
            return Audit(VideoDeletedAction, projectId, VideoSnapshot(old), null);
        }, ct);
        await TryDeleteAsync(key!);
    }

    // ----- files -----

    public async Task<ProductImageFile> OpenPhotoAsync(Guid? projectId, Guid photoId, bool thumb, bool publishedOnly, CancellationToken ct = default)
    {
        var query = db.ProfileProjectPhotos.AsNoTracking().Where(p => p.Id == photoId);
        if (projectId is { } pid) query = query.Where(p => p.ProjectId == pid);
        if (publishedOnly) query = query.Where(p => db.ProfileProjects.Any(x => x.Id == p.ProjectId && x.IsPublished));
        var keys = await query.Select(p => new { p.FullKey, p.ThumbKey }).FirstOrDefaultAsync(ct) ?? throw PhotoNotFound();
        var stream = await OpenStoredAsync(thumb ? keys.ThumbKey : keys.FullKey, photoId, ct) ?? throw PhotoNotFound();
        return new ProductImageFile(stream, ProductImageRules.StoredContentType, stream.CanSeek ? stream.Length : null);
    }

    public async Task<ProductImageFile> OpenVideoAsync(Guid? projectId, Guid? videoId, bool publishedOnly, CancellationToken ct = default)
    {
        var query = db.ProfileProjectVideos.AsNoTracking();
        if (videoId is { } vid) query = query.Where(v => v.Id == vid);
        if (projectId is { } pid) query = query.Where(v => v.ProjectId == pid);
        if (publishedOnly) query = query.Where(v => db.ProfileProjects.Any(x => x.Id == v.ProjectId && x.IsPublished));
        var found = await query.Select(v => new { v.Id, v.Key }).FirstOrDefaultAsync(ct) ?? throw new KeyNotFoundException("The video does not exist.");
        var stream = await OpenStoredAsync(found.Key, found.Id, ct) ?? throw new KeyNotFoundException("The video does not exist.");
        return new ProductImageFile(stream, ProfileProjectRules.VideoContentType, stream.CanSeek ? stream.Length : null);
    }

    private async Task<Stream?> OpenStoredAsync(string key, Guid id, CancellationToken ct)
    {
        var stream = await storage.OpenReadAsync(key, ct);
        if (stream is null) logger.LogError("Company profile project file {FileId} has no stored file", id);
        return stream;
    }

    // ----- helpers -----

    private IQueryable<ProfileProject> Query() => db.ProfileProjects.Include(p => p.Photos).Include(p => p.Video).AsSplitQuery();

    /// <summary>One locked, audited change: the lambda loads and changes tracked rows and returns the audit row.</summary>
    private async Task ChangeAsync(Func<Task<AuditLog>> change, CancellationToken ct)
    {
        db.ChangeTracker.Clear();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({LockKey}, 0))", ct);
        db.AuditLogs.Add(await change());
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "ux_profile_projects_key" })
        {
            throw KeyTaken();
        }

        await tx.CommitAsync(ct);
    }

    /// <summary>After a removal the order closes its gap (0, 1, 2, ...) and so does the carousel.</summary>
    private static void Resequence(List<ProfileProject> projects)
    {
        var ordered = projects.OrderBy(p => p.SortOrder).ThenBy(p => p.CreatedAtUtc).ThenBy(p => p.Id).ToList();
        for (int i = 0; i < ordered.Count; i++) ordered[i].MoveTo(i);
        var featured = projects.Where(p => p.IsFeatured).OrderBy(p => p.FeaturedOrder).ToList();
        for (int i = 0; i < featured.Count; i++) featured[i].Feature(i);
    }

    private DateTime Now() => clock.GetUtcNow().UtcDateTime;

    private static KeyNotFoundException NotFound() => new("The project does not exist.");

    private static KeyNotFoundException PhotoNotFound() => new("The photo does not exist.");

    private static ConflictException KeyTaken() => new("PROJECT_KEY_EXISTS", "Another project already uses this key. Choose a different one.");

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
                logger.LogError(ex, "Could not delete stored company profile project file {Key}", key);
            }
        }
    }

    private static object Snapshot(ProfileProject p) => new
    {
        ProjectId = p.Id,
        Slug = p.Key,
        p.SortOrder,
        p.IsPublished,
        p.IsFeatured,
        p.FeaturedOrder,
        p.Year,
        p.Tech,
        p.Sector,
        p.MadeInBd,
        p.TitleEn,
        p.TitleBn,
        p.SummaryEn,
        p.SummaryBn,
        p.ClientEn,
        p.ClientBn,
        p.IndustryEn,
        p.IndustryBn,
        p.TechnologyEn,
        p.TechnologyBn,
        p.StoryEn,
        p.StoryBn,
        p.DidEn,
        p.DidBn
    };

    private static object PhotoSnapshot(ProfileProjectPhoto p) => new { PhotoId = p.Id, p.SortOrder, p.Width, p.Height, p.Sha256, p.CaptionEn, p.CaptionBn };

    private static object VideoSnapshot(ProfileProjectVideo v) => new { VideoId = v.Id, v.Bytes, v.Sha256 };

    private static object Order(List<ProfileProject> projects) => new { Order = projects.OrderBy(p => p.SortOrder).Select(p => p.Id).ToList() };

    private static object Featured(List<ProfileProject> projects) =>
        new { Featured = projects.Where(p => p.IsFeatured).OrderBy(p => p.FeaturedOrder).Select(p => p.Id).ToList() };

    private static object PhotoOrder(ProfileProject project) => new { Order = project.Photos.OrderBy(p => p.SortOrder).Select(p => p.Id).ToList() };

    private AuditLog Audit(string action, Guid? entityId, object? before, object? after) =>
        new(Guid.NewGuid(), user.UserId, user.IpAddress, action, AuditEntity, entityId?.ToString() ?? ListId,
            before is null ? null : JsonSerializer.Serialize(before, Json), after is null ? null : JsonSerializer.Serialize(after, Json),
            user.CorrelationId, clock.GetUtcNow().UtcDateTime);

    private static ProfileProjectDto ToDto(ProfileProject p) => new(
        p.Id, p.Key, p.SortOrder, p.IsPublished, p.IsFeatured, p.FeaturedOrder, p.Year, p.Tech, p.Sector, p.MadeInBd,
        p.TitleEn, p.TitleBn, p.SummaryEn, p.SummaryBn, p.ClientEn, p.ClientBn, p.IndustryEn, p.IndustryBn,
        p.TechnologyEn, p.TechnologyBn, p.StoryEn, p.StoryBn, p.DidEn, p.DidBn,
        [.. p.Photos.OrderBy(x => x.SortOrder).Select(x => new ProfileProjectPhotoDto(
            x.Id, x.CaptionEn, x.CaptionBn, x.Width, x.Height, x.SortOrder, ProfileProjectRules.PhotoUrl(x.Id), ProfileProjectRules.PhotoThumbUrl(x.Id)))],
        p.Video is null ? null : new ProfileProjectVideoDto(ProfileProjectRules.VideoUrl(p.Video.Id), p.Video.Bytes),
        p.CreatedAtUtc, p.UpdatedAtUtc);
}
