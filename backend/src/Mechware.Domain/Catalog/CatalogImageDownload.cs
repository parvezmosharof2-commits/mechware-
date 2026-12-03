using Mechware.Domain.Common.Primitives;

namespace Mechware.Domain.Catalog;

/// <summary>
/// C10.4c: one <c>image_url</c> of a committed catalogue import, waiting for (or done with) its download. The import commit only
/// writes these rows; the Worker downloads them later through the SSRF-safe fetcher and adds the picture with the same checks as a
/// staff upload. Staff read the result per import (<c>queued</c> → <c>downloading</c> → <c>added</c> | <c>refused</c> + a reason
/// code). A queue row, written by the system: the picture it adds is audited (<c>catalog.image.downloaded</c>), the row is not.
/// </summary>
[NotAudited]
public sealed class CatalogImageDownload
{
    public const string Queued = "queued";
    public const string Downloading = "downloading";
    public const string Added = "added";
    public const string Refused = "refused";

    public const int MaxUrlLength = 2048;

    /// <summary>A claim that was not finished (Worker stopped) is taken again after its lease; after this many claims it is refused.</summary>
    public const int MaxAttempts = 3;

    public const string ReasonDownloadFailed = "DOWNLOAD_FAILED";
    public const string ReasonScanUnavailable = "SCAN_UNAVAILABLE";

    private CatalogImageDownload() { }

    public Guid Id { get; private set; }
    public Guid ImportId { get; private set; }
    public int RowNumber { get; private set; }
    public Guid ProductId { get; private set; }
    public string Sku { get; private set; } = string.Empty;
    public string Url { get; private set; } = string.Empty;
    public string Status { get; private set; } = Queued;
    public string? ReasonCode { get; private set; }
    public Guid? MediaId { get; private set; }

    /// <summary>The staff member who committed the import: the added picture and its audit row are theirs.</summary>
    public Guid? RequestedBy { get; private set; }

    public int Attempts { get; private set; }

    /// <summary>Queued: not before this time (a retry waits). Downloading: the claim's lease ends here.</summary>
    public DateTime AvailableAtUtc { get; private set; }

    public DateTime CreatedAtUtc { get; private set; }
    public DateTime UpdatedAtUtc { get; private set; }

    public static CatalogImageDownload Queue(Guid id, Guid importId, int rowNumber, Guid productId, string sku, string url, Guid? requestedBy, DateTime nowUtc)
    {
        if (string.IsNullOrWhiteSpace(url) || url.Length > MaxUrlLength) throw new ArgumentException("The picture URL is empty or too long.", nameof(url));
        return new CatalogImageDownload
        {
            Id = id,
            ImportId = importId,
            RowNumber = rowNumber,
            ProductId = productId,
            Sku = sku,
            Url = url,
            RequestedBy = requestedBy,
            Status = Queued,
            AvailableAtUtc = nowUtc,
            CreatedAtUtc = nowUtc,
            UpdatedAtUtc = nowUtc
        };
    }

    /// <summary>Taken by a Worker until <paramref name="nowUtc"/> + <paramref name="lease"/>; counts as an attempt.</summary>
    public void Claim(DateTime nowUtc, TimeSpan lease)
    {
        Status = Downloading;
        Attempts++;
        AvailableAtUtc = nowUtc + lease;
        UpdatedAtUtc = nowUtc;
    }

    /// <summary>Plain words for a reason code, for the staff screen.</summary>
    public static string Explain(string? code) => code switch
    {
        null => string.Empty,
        "URL_INVALID" => "The address is not a valid web address.",
        "URL_TOO_LONG" => "The address is longer than 2048 characters.",
        "URL_NOT_HTTPS" => "Only https:// addresses are downloaded.",
        "URL_BAD_PORT" => "Only the standard https port (443) is used.",
        "URL_CREDENTIALS" => "The address contains a user name or password; those are never sent.",
        "URL_PRIVATE_ADDRESS" => "The address points to a private, local or reserved network, so it was not downloaded.",
        "URL_HOST_NOT_ALLOWED" => "This website is not on the list of allowed picture sites.",
        "URL_DNS_FAILED" => "The website's name could not be found.",
        "URL_CONNECT_FAILED" => "The website could not be reached.",
        "URL_TLS_FAILED" => "The website's security certificate was not accepted.",
        "URL_TIMEOUT" => "The website took too long to answer (20 seconds).",
        "URL_TOO_MANY_REDIRECTS" => "The address forwards too many times (more than 3).",
        "URL_BAD_REDIRECT" => "The address forwards to an address that cannot be used.",
        "URL_NOT_IMAGE" => "The address does not return a JPEG, PNG or WebP picture.",
        "URL_TOO_LARGE" => "The picture is larger than 5 MB.",
        "URL_READ_FAILED" => "The download broke off before the picture was complete.",
        "NOT_A_PICTURE" => "The file is not a JPEG, PNG or WebP picture.",
        "BAD_SIZE" => "The picture must be 200 to 6000 pixels on each side.",
        "EMPTY_FILE" => "The address returned an empty file.",
        "INVALID_PICTURE" => "The picture could not be read.",
        "VIRUS_FOUND" => "The file contains a virus and was not saved.",
        "IMAGE_EXISTS" => "This picture is already on the product.",
        "PRODUCT_FULL" => "The product already has the most pictures allowed (12).",
        "PRODUCT_MISSING" => "The product no longer exists.",
        ReasonScanUnavailable => "The virus check was not available, so the picture was not saved. Import the file again later.",
        ReasonDownloadFailed => "The download did not finish after several tries.",
        _ when code.StartsWith("URL_HTTP_", StringComparison.Ordinal) => $"The website answered with error {code["URL_HTTP_".Length..]}.",
        _ => "The picture was not added."
    };
}
