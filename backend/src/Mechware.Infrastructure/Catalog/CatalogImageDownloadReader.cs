using Microsoft.EntityFrameworkCore;
using Mechware.Application.Catalog;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Infrastructure.Persistence;

namespace Mechware.Infrastructure.Catalog;

/// <summary>C10.4c: where the picture URLs of one import stand, for the console's "Picture downloads" panel. Reads only.</summary>
public sealed class CatalogImageDownloadReader(MechwareDbContext db) : ICatalogImageDownloadReader
{
    public const int MaxPageSize = 200;
    private static readonly string[] Statuses = [CatalogImageDownload.Queued, CatalogImageDownload.Downloading, CatalogImageDownload.Added, CatalogImageDownload.Refused];

    public async Task<CatalogImageDownloadStatus?> GetAsync(Guid importId, string? status, int page, int pageSize, CancellationToken ct = default)
    {
        if (status is not null && !Statuses.Contains(status))
            throw new ValidationException("status", "Use queued, downloading, added or refused.");
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, MaxPageSize);

        var rows = db.CatalogImageDownloads.AsNoTracking().Where(d => d.ImportId == importId);
        var counts = await rows.GroupBy(d => d.Status).Select(g => new { Status = g.Key, Count = g.Count() }).ToListAsync(ct);
        if (counts.Count == 0) return null;
        int Count(string s) => counts.FirstOrDefault(c => c.Status == s)?.Count ?? 0;

        var shown = status is null ? rows : rows.Where(d => d.Status == status);
        var items = await shown.OrderBy(d => d.RowNumber).ThenBy(d => d.Id).Skip((page - 1) * pageSize).Take(pageSize)
            .Select(d => new { d.RowNumber, d.Sku, d.ProductId, d.Url, d.Status, d.ReasonCode, d.MediaId, d.UpdatedAtUtc })
            .ToListAsync(ct);

        return new CatalogImageDownloadStatus(importId, counts.Sum(c => c.Count), Count(CatalogImageDownload.Queued), Count(CatalogImageDownload.Downloading),
            Count(CatalogImageDownload.Added), Count(CatalogImageDownload.Refused), page, pageSize,
            [.. items.Select(d => new CatalogImageDownloadItem(d.RowNumber, d.Sku, d.ProductId, d.Url, d.Status, d.ReasonCode,
                d.ReasonCode is null ? null : CatalogImageDownload.Explain(d.ReasonCode), d.MediaId, d.UpdatedAtUtc))]);
    }
}
