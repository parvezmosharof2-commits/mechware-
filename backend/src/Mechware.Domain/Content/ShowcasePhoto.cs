using System.Text.RegularExpressions;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Common.Primitives;

namespace Mechware.Domain.Content;

/// <summary>
/// The company profile's "Real machines, real screens" photo ribbon. Staff upload the photos (the same gate as product pictures,
/// C10.4a); what is stored is the server's own JPEG under a key built from the id, never a client path.
/// </summary>
public static partial class ShowcasePhotoRules
{
    public const int MaxPhotos = 60;
    public const int MaxAltLength = 200;

    public static string KeyFor(Guid photoId) => $"content/company-profile/{photoId:N}.jpg";

    public static string ThumbKeyFor(Guid photoId) => $"content/company-profile/{photoId:N}-thumb.jpg";

    /// <summary>Where anyone fetches it; every stored photo is public.</summary>
    public static string PublicUrl(Guid photoId) => $"/api/v1/storefront/company-profile/photos/{photoId:N}";

    public static string PublicThumbUrl(Guid photoId) => $"/api/v1/storefront/company-profile/photos/{photoId:N}/thumb";

    /// <summary>The same pattern as the database CHECK <c>ck_showcase_photos_keys</c> (full or thumb).</summary>
    [GeneratedRegex("^content/company-profile/[0-9a-f]{32}(-thumb)?\\.jpg$", RegexOptions.CultureInvariant)]
    public static partial Regex KeyPattern();

    /// <summary>Cleaned like product alt text (no control or invisible characters, single spaces); longer than <see cref="MaxAltLength"/> is refused.</summary>
    public static string CleanAlt(string? raw, string field)
    {
        string text = ProductImageRules.CleanAlt(raw);
        if (text.Length > MaxAltLength)   // the product cleaner caps at 255, which is still over the limit, so a long text is refused, never cut
            throw new ValidationException(field, $"Keep the description to {MaxAltLength} characters.");
        return text;
    }

    /// <summary>The English description is required; the Bangla one may be empty (then the English one is shown).</summary>
    public static (string AltEn, string? AltBn) CleanAlts(string? altEn, string? altBn)
    {
        string en = CleanAlt(altEn, "altEn");
        if (en.Length == 0) throw new ValidationException("altEn", "Describe the photo in a few words (English).");
        string bn = CleanAlt(altBn, "altBn");
        return (en, bn.Length == 0 ? null : bn);
    }

    /// <summary>
    /// Puts the photos in <paramref name="orderedIds"/> order (0, 1, 2, ...). The list must be exactly the current photos, each once:
    /// a missing, repeated or unknown id is refused, so two editors cannot silently lose each other's changes.
    /// </summary>
    public static void Reorder(IReadOnlyCollection<ShowcasePhoto> photos, IReadOnlyList<Guid> orderedIds)
    {
        if (orderedIds.Count != photos.Count || orderedIds.Distinct().Count() != orderedIds.Count
            || !orderedIds.ToHashSet().SetEquals(photos.Select(p => p.Id)))
            throw new ValidationException("order", "List every photo exactly once. Reload the page and try again.");

        var byId = photos.ToDictionary(p => p.Id);
        for (int i = 0; i < orderedIds.Count; i++) byId[orderedIds[i]].MoveTo(i);
    }
}

public sealed class ShowcasePhoto : Entity<Guid>
{
    /// <summary>Lower-case hex SHA-256 of the upload as it arrived; the same file is not added twice.</summary>
    public string Sha256 { get; private set; } = string.Empty;

    public string FullKey { get; private set; } = string.Empty;
    public string ThumbKey { get; private set; } = string.Empty;
    public int Width { get; private set; }
    public int Height { get; private set; }
    public string AltEn { get; private set; } = string.Empty;

    /// <summary>The Bangla description; null shows the English one.</summary>
    public string? AltBn { get; private set; }

    public int SortOrder { get; private set; }
    public Guid? CreatedBy { get; private set; }

    private ShowcasePhoto() { }

    /// <summary>A scanned, re-encoded photo at <paramref name="sortOrder"/>. The keys are ours, built from the id.</summary>
    public ShowcasePhoto(Guid id, string sha256, int width, int height, string? altEn, string? altBn, int sortOrder, Guid? createdBy, DateTime createdAtUtc)
        : base(id)
    {
        if (id == Guid.Empty) throw new ValidationException("id", "A photo needs an id.");
        if (sha256.Length != 64 || !sha256.All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f'))
            throw new ValidationException("sha256", "A lower-case SHA-256 hex digest is required.");
        if (width <= 0 || height <= 0) throw new ValidationException("dimensions", "Photo width/height are required (CLS).");
        if (sortOrder < 0) throw new ValidationException("sortOrder", "The position cannot be negative.");

        Sha256 = sha256;
        FullKey = ShowcasePhotoRules.KeyFor(id);
        ThumbKey = ShowcasePhotoRules.ThumbKeyFor(id);
        Width = width;
        Height = height;
        SortOrder = sortOrder;
        CreatedBy = createdBy;
        CreatedAtUtc = createdAtUtc;
        SetAlt(altEn, altBn);
    }

    public void SetAlt(string? altEn, string? altBn) => (AltEn, AltBn) = ShowcasePhotoRules.CleanAlts(altEn, altBn);

    internal void MoveTo(int sortOrder) => SortOrder = sortOrder;
}
