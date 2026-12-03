using Mechware.Infrastructure.Documents;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Mechware.Infrastructure.Workers;

/// <summary>
/// C10.4c: every few seconds downloads the picture URLs that catalogue imports queued (<see cref="ProductImageDownloader"/>),
/// batch after batch while there is work. Hosted in <c>Mechware.Worker</c> only, so API replicas never fetch outside URLs.
/// </summary>
public sealed class CatalogImageDownloadWorker(ProductImageDownloader downloader, ILogger<CatalogImageDownloadWorker> logger) : BackgroundService
{
    public static readonly TimeSpan Interval = TimeSpan.FromSeconds(5);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval);
        do
        {
            try
            {
                int claimed;
                do
                {
                    claimed = await downloader.ProcessBatchAsync(ProductImageDownloader.BatchSize, stoppingToken);
                    if (claimed > 0) logger.LogInformation("Import pictures: {Count} downloads finished", claimed);
                } while (claimed > 0 && !stoppingToken.IsCancellationRequested);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Import picture download pass failed");
            }
        } while (await WaitAsync(timer, stoppingToken));
    }

    private static async Task<bool> WaitAsync(PeriodicTimer timer, CancellationToken ct)
    {
        try { return await timer.WaitForNextTickAsync(ct); }
        catch (OperationCanceledException) { return false; }
    }
}
