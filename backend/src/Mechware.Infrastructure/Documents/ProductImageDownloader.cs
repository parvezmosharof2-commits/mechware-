using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Mechware.Application.Catalog;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Infrastructure.Persistence;
using Mechware.Infrastructure.Security;

namespace Mechware.Infrastructure.Documents;

/// <summary>
/// C10.4c: works through the picture URLs a catalogue import queued (<see cref="CatalogImageDownload"/>). Rows are claimed with
/// <c>FOR UPDATE SKIP LOCKED</c> and a lease (a stopped Worker's rows are taken again later, at most
/// <see cref="CatalogImageDownload.MaxAttempts"/> times), downloaded through <see cref="OutboundImageFetcher"/> (SSRF rules, limits,
/// at most 4 at once and one per host) and then go through exactly the checks of a staff upload
/// (<see cref="IProductImageService.PrepareAsync"/>: size, magic bytes, pixel size, duplicate, room, ClamAV fail-closed, re-encode)
/// before <see cref="IProductImageService.AddDownloadedAsync"/> adds them as the importing staff member. Each row ends as
/// <c>added</c> or <c>refused</c> with a reason code; a scanner outage puts it back in the queue for a later try.
/// </summary>
public sealed class ProductImageDownloader(
    IServiceScopeFactory scopes, OutboundImageFetcher fetcher, TimeProvider clock, ILogger<ProductImageDownloader> logger)
{
    public const int BatchSize = 8;
    public static readonly TimeSpan Lease = TimeSpan.FromMinutes(10);
    public static readonly TimeSpan RetryDelay = TimeSpan.FromMinutes(1);

    private sealed record Claimed(Guid Id, Guid ProductId, string Url, Guid? RequestedBy, int Attempts);

    /// <summary>Claims up to <paramref name="max"/> due rows and finishes them; returns how many were claimed.</summary>
    public async Task<int> ProcessBatchAsync(int max = BatchSize, CancellationToken ct = default)
    {
        var claimed = await ClaimAsync(max, ct);
        await Parallel.ForEachAsync(claimed, new ParallelOptions { MaxDegreeOfParallelism = OutboundImageFetcher.MaxParallel, CancellationToken = ct },
            async (row, token) => await ProcessAsync(row, token));
        return claimed.Count;
    }

    private async Task<List<Claimed>> ClaimAsync(int max, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<MechwareDbContext>();
        var now = clock.GetUtcNow().UtcDateTime;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var rows = await db.CatalogImageDownloads
            .FromSql($"SELECT * FROM catalog_image_downloads WHERE status IN ('queued', 'downloading') AND available_at <= {now} ORDER BY available_at, row_number LIMIT {max} FOR UPDATE SKIP LOCKED")
            .ToListAsync(ct);
        foreach (var row in rows) row.Claim(now, Lease);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return [.. rows.Select(r => new Claimed(r.Id, r.ProductId, r.Url, r.RequestedBy, r.Attempts))];
    }

    private async Task ProcessAsync(Claimed row, CancellationToken ct)
    {
        try
        {
            if (row.Attempts > CatalogImageDownload.MaxAttempts)
            {
                await FinishAsync(row, CatalogImageDownload.Refused, CatalogImageDownload.ReasonDownloadFailed, null, ct);
                return;
            }

            var fetched = await fetcher.FetchAsync(row.Url, ct);
            if (fetched.ReasonCode is { } refused)
            {
                logger.LogInformation("Import picture {DownloadId} refused: {Reason}", row.Id, refused);
                await FinishAsync(row, CatalogImageDownload.Refused, refused, null, ct);
                return;
            }

            await using var scope = scopes.CreateAsyncScope();
            var images = scope.ServiceProvider.GetRequiredService<IProductImageService>();
            try
            {
                using var content = new MemoryStream(fetched.Content!, writable: false);
                // No file name: the URL's path is only a label and CDNs often serve another format than its extension says.
                var prepared = await images.PrepareAsync(row.ProductId, null, content, ct);
                var host = OutboundUrlPolicy.HostOf(new Uri(row.Url));
                var added = await images.AddDownloadedAsync(row.ProductId, prepared, row.RequestedBy, row.Id, host, ct);
                await FinishAsync(row, CatalogImageDownload.Added, null, added.Id, ct);
            }
            catch (ServiceUnavailableException)
            {
                // The virus scanner is down: never add unscanned, try again later (the attempt count stops endless retries).
                if (row.Attempts >= CatalogImageDownload.MaxAttempts)
                    await FinishAsync(row, CatalogImageDownload.Refused, CatalogImageDownload.ReasonScanUnavailable, null, ct);
                else await RequeueAsync(row, ct);
            }
            catch (Exception ex) when (ex is DomainException or KeyNotFoundException or InvalidDataException or NotSupportedException or IOException)
            {
                var (code, _) = ProductImageImporter.Describe(ex);
                await FinishAsync(row, CatalogImageDownload.Refused, code, null, ct);
            }
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // Shutting down: the lease runs out and the row is claimed again.
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Import picture {DownloadId} failed", row.Id);
        }
    }

    /// <summary>Only the claim that is still current may finish the row (a row whose lease ran out may belong to another run).</summary>
    private async Task FinishAsync(Claimed row, string status, string? reason, Guid? mediaId, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<MechwareDbContext>();
        var now = clock.GetUtcNow().UtcDateTime;
        await db.CatalogImageDownloads
            .Where(d => d.Id == row.Id && d.Status == CatalogImageDownload.Downloading && d.Attempts == row.Attempts)
            .ExecuteUpdateAsync(u => u.SetProperty(d => d.Status, status).SetProperty(d => d.ReasonCode, reason)
                .SetProperty(d => d.MediaId, mediaId).SetProperty(d => d.UpdatedAtUtc, now), ct);
    }

    private async Task RequeueAsync(Claimed row, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<MechwareDbContext>();
        var now = clock.GetUtcNow().UtcDateTime;
        await db.CatalogImageDownloads
            .Where(d => d.Id == row.Id && d.Status == CatalogImageDownload.Downloading && d.Attempts == row.Attempts)
            .ExecuteUpdateAsync(u => u.SetProperty(d => d.Status, CatalogImageDownload.Queued)
                .SetProperty(d => d.AvailableAtUtc, now + RetryDelay).SetProperty(d => d.UpdatedAtUtc, now), ct);
    }
}
