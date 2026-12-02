using System.Text.RegularExpressions;
using Mechware.Domain.Common;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Common.Primitives;

namespace Mechware.Domain.Catalog;

public enum MediaType { Image = 1, Video = 2 }

/// <summary>What an uploaded image's first bytes say it is. The file name and the claimed content type only add refusals.</summary>
public enum ProductImageType { Unknown = 0, Jpeg = 1, Png = 2, WebP = 3 }

/// <summary>
/// Product image uploads (C10.4a). The type is read from the first bytes (JPEG, PNG or WebP only; SVG, GIF, HEIC and anything
/// else is refused), a name that says another type is refused too, and the picture must be between <see cref="MinSide"/> and
/// <see cref="MaxSide"/> pixels on each side. What is stored is the server's own JPEG re-encoding, never the upload.
/// </summary>
public static partial class ProductImageRules
{
    public const long MaxUploadBytes = 5L * 1024 * 1024;
    public const int MinSide = 200;
    public const int MaxSide = 6000;
    public const int MaxAltLength = 255;

    /// <summary>The bytes needed to tell the three types apart (WebP: "RIFF" + size + "WEBP").</summary>
    public const int HeadLength = 12;

    public const string StoredContentType = "image/jpeg";

    public static ProductImageType Detect(ReadOnlySpan<byte> head)
    {
        if (head.StartsWith(new byte[] { 0xFF, 0xD8, 0xFF })) return ProductImageType.Jpeg;
        if (head.StartsWith(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A })) return ProductImageType.Png;
        if (head.Length >= 12 && head.StartsWith("RIFF"u8) && head[8..12].SequenceEqual("WEBP"u8)) return ProductImageType.WebP;
        return ProductImageType.Unknown;
    }

    /// <summary>
    /// The name is only a label, but when it has an extension it must be one of ours and agree with the content: an
    /// <c>.svg</c>, <c>.exe</c> or <c>.png</c> holding a JPEG is refused. No extension at all is accepted (pasted images).
    /// </summary>
    public static bool NameAgrees(string? fileName, ProductImageType type)
    {
        string name = (fileName ?? string.Empty).Trim();
        int dot = name.LastIndexOf('.');
        if (dot < 0 || dot == name.Length - 1) return dot < 0;
        string ext = name[(dot + 1)..].ToLowerInvariant();
        return type switch
        {
            ProductImageType.Jpeg => ext is "jpg" or "jpeg",
            ProductImageType.Png => ext == "png",
            ProductImageType.WebP => ext == "webp",
            _ => false
        };
    }

    /// <summary>Both sides within <see cref="MinSide"/>..<see cref="MaxSide"/>; otherwise the reason, in plain words.</summary>
    public static string? SizeProblem(int width, int height)
    {
        if (width < MinSide || height < MinSide) return $"The picture is too small. Each side needs at least {MinSide} pixels.";
        if (width > MaxSide || height > MaxSide) return $"The picture is too big. Each side can be at most {MaxSide} pixels.";
        return null;
    }

    /// <summary>The key of a stored image: the product's id and the image's id, chosen by the server.</summary>
    public static string KeyFor(Guid productId, Guid imageId) => $"products/{productId:N}/images/{imageId:N}.jpg";

    /// <summary>The small copy used on listings, next to the full one.</summary>
    public static string ThumbKeyOf(string key) => key[..^".jpg".Length] + "-thumb.jpg";

    /// <summary>Where buyers fetch it. The id is enough: it is random and the endpoint serves only images of published products.</summary>
    public static string PublicUrl(Guid imageId) => $"/api/v1/storefront/product-images/{imageId:N}";

    public static string PublicThumbUrl(Guid imageId) => $"/api/v1/storefront/product-images/{imageId:N}/thumb";

    /// <summary>The same pattern as the database CHECK <c>ck_product_media_storage_key</c>.</summary>
    [GeneratedRegex("^products/[0-9a-f]{32}/images/[0-9a-f]{32}\\.jpg$", RegexOptions.CultureInvariant)]
    public static partial Regex KeyPattern();

    /// <summary>Trimmed, without control or invisible formatting characters, at most <see cref="MaxAltLength"/>.</summary>
    public static string CleanAlt(string? raw)
    {
        string text = new([.. (raw ?? string.Empty).Where(c => !char.IsControl(c)
            && char.GetUnicodeCategory(c) is not (System.Globalization.UnicodeCategory.Format
                or System.Globalization.UnicodeCategory.LineSeparator or System.Globalization.UnicodeCategory.ParagraphSeparator))]);
        text = string.Join(' ', text.Split(' ', StringSplitOptions.RemoveEmptyEntries));
        return text.Length > MaxAltLength ? text[..MaxAltLength].TrimEnd() : text;
    }
}

public sealed class ProductMedia : Entity<Guid>
{
    public Guid ProductId { get; private set; }
    public Guid? VariantId { get; private set; }
    public string Url { get; private set; } = string.Empty;
    public string AltText { get; private set; } = string.Empty;

    /// <summary>The Bangla alt text; null shows the English one.</summary>
    public string? AltTextBn { get; private set; }

    public MediaType Type { get; private set; }
    public int Position { get; private set; }
    public int Width { get; private set; }
    public int Height { get; private set; }
    public string? BlurDataUrl { get; private set; }

    /// <summary>Set for an image uploaded by staff (C10.4a): where the stored JPEG is. Null for a URL-only media row (seed, import).</summary>
    public string? StorageKey { get; private set; }

    /// <summary>Lower-case hex SHA-256 of the upload as it arrived (uploads only); the same file is not added twice to one product.</summary>
    public string? Sha256 { get; private set; }

    public long? SizeBytes { get; private set; }
    public Guid? UploadedBy { get; private set; }

    public bool IsUploaded => StorageKey is not null;

    private ProductMedia() { }

    internal ProductMedia(Guid id, Guid productId, Guid? variantId, string url, string altText, MediaType type,
        int position, int width, int height, string? blurDataUrl) : base(id)
    {
        SafeUrl.Require(url, "url");
        if (string.IsNullOrWhiteSpace(altText)) throw new ValidationException("altText", "Meaningful alt text is required.");
        if (width <= 0 || height <= 0) throw new ValidationException("dimensions", "Media width/height are required (CLS).");

        ProductId = productId;
        VariantId = variantId;
        Url = url;
        AltText = altText;
        Type = type;
        Position = position;
        Width = width;
        Height = height;
        BlurDataUrl = SafeUrl.RequireBlurPlaceholder(blurDataUrl, "blurDataUrl");
    }

    /// <summary>An uploaded, scanned and re-encoded image. The URL is ours, built from the id.</summary>
    internal static ProductMedia Uploaded(Guid id, Guid productId, string altEn, string? altBn, int position, int width, int height,
        string storageKey, string sha256, long sizeBytes, Guid? uploadedBy)
    {
        if (!ProductImageRules.KeyPattern().IsMatch(storageKey) || storageKey != ProductImageRules.KeyFor(productId, id))
            throw new ValidationException("storageKey", "Not a product image key.");
        if (sha256.Length != 64) throw new ValidationException("sha256", "A SHA-256 hex digest is required.");
        if (sizeBytes <= 0) throw new ValidationException("file", "The file is empty.");
        var media = new ProductMedia(id, productId, null, ProductImageRules.PublicUrl(id), altEn, MediaType.Image, position, width, height, null)
        {
            StorageKey = storageKey,
            Sha256 = sha256,
            SizeBytes = sizeBytes,
            UploadedBy = uploadedBy
        };
        media.SetAltText(altEn, altBn);
        return media;
    }

    internal void SetAltText(string? altEn, string? altBn)
    {
        string en = ProductImageRules.CleanAlt(altEn);
        if (en.Length == 0) throw new ValidationException("altEn", "Describe the picture in a few words (English).");
        string bn = ProductImageRules.CleanAlt(altBn);
        AltText = en;
        AltTextBn = bn.Length == 0 ? null : bn;
    }

    internal void MoveTo(int position) => Position = position;
}
