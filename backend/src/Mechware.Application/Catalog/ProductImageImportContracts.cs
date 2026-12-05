namespace Mechware.Application.Catalog;

/// <summary>The zip limits (see the importer).</summary>
public static class ImageImportLimits
{
    public const long MaxZipBytes = 50L * 1024 * 1024;
    public const int MaxEntries = 200;
    public const long MaxTotalBytes = 250L * 1024 * 1024;
}

/// <summary>What happens to one entry of the zip: <c>add</c> (would be / was added), <c>refused</c> or <c>ignored</c> (folders, hidden files).</summary>
public static class ImageImportResult
{
    public const string Add = "add";
    public const string Refused = "refused";
    public const string Ignored = "ignored";
}

/// <summary>One entry of the zip in the report. <c>Order</c> is the number in the name (1 = main on a product without pictures).</summary>
public sealed record ImageImportEntry(
    string File, string? Sku, Guid? ProductId, string? ProductTitle, int? Order, string Result, string? Code, string Message);

public sealed record ImageImportReport(
    bool Committed, bool Replayed, int ToAdd, int Refused, int Ignored, int ProductsChanged, IReadOnlyList<ImageImportEntry> Entries);

public interface IProductImageImporter
{
    /// <summary>Checks the zip with every rule of the single upload and writes nothing.</summary>
    Task<ImageImportReport> DryRunAsync(Stream zip, CancellationToken ct = default);

    /// <summary>
    /// Adds the pictures, all or none per product. The same <paramref name="idempotencyKey"/> with the same zip returns the first
    /// report (<c>Replayed</c>); with another zip it is a 409.
    /// </summary>
    Task<ImageImportReport> CommitAsync(Stream zip, string? idempotencyKey, CancellationToken ct = default);
}
