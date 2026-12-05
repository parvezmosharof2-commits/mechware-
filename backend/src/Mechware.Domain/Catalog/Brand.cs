using Mechware.Domain.Common;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Common.Primitives;

namespace Mechware.Domain.Catalog;

public sealed class Brand : Entity<Guid>
{
    public const int MaxNameLength = 100;
    public const int MaxSlugLength = 100;
    public const int MaxWebsiteLength = 500;
    public const int MaxDescriptionLength = 1000;

    public string Name { get; private set; } = string.Empty;
    public string Slug { get; private set; } = string.Empty;
    public string? LogoUrl { get; private set; }
    public bool IsVerified { get; private set; }

    /// <summary>The maker's own website (https only), shown to staff; optional.</summary>
    public string? WebsiteUrl { get; private set; }
    public string? DescriptionEn { get; private set; }
    public string? DescriptionBn { get; private set; }

    /// <summary>Hidden brands stay out of the storefront brand list and the search brand filter; their products stay on sale.</summary>
    public bool IsHidden { get; private set; }

    private Brand() { }

    public Brand(Guid id, string name, string slug, string? logoUrl, bool isVerified) : base(id)
    {
        if (string.IsNullOrWhiteSpace(name)) throw new ValidationException("name", "Brand name is required.");
        Name = name.Trim();
        Slug = Catalog.Slug.Require(slug);
        LogoUrl = SafeUrl.RequireOptional(logoUrl, "logoUrl");
        IsVerified = isVerified;
    }

    /// <summary>Staff edit (C1.8): name, slug, website and short descriptions. The caller checks name and slug uniqueness.</summary>
    public void Update(string name, string slug, string? websiteUrl, string? descriptionEn, string? descriptionBn)
    {
        var n = name?.Trim() ?? string.Empty;
        if (n.Length == 0) throw new ValidationException("name", "Brand name is required.");
        if (n.Length > MaxNameLength) throw new ValidationException("name", $"The brand name is at most {MaxNameLength} characters.");
        var s = Catalog.Slug.Require(slug);
        if (s.Length > MaxSlugLength) throw new ValidationException("slug", $"The web address name is at most {MaxSlugLength} characters.");
        var web = websiteUrl?.Trim();
        if (string.IsNullOrEmpty(web)) web = null;
        else if (web.Length > MaxWebsiteLength || !web.StartsWith("https://", StringComparison.OrdinalIgnoreCase) || !SafeUrl.IsSafe(web))
            throw new ValidationException("websiteUrl", "Enter the full website address starting with https://.");

        Name = n;
        Slug = s;
        WebsiteUrl = web;
        DescriptionEn = Description(descriptionEn, "descriptionEn");
        DescriptionBn = Description(descriptionBn, "descriptionBn");
        UpdatedAtUtc = DateTime.UtcNow;
    }

    public void SetHidden(bool hidden)
    {
        if (IsHidden == hidden) return;
        IsHidden = hidden;
        UpdatedAtUtc = DateTime.UtcNow;
    }

    private static string? Description(string? text, string field)
    {
        var t = text?.Trim();
        if (string.IsNullOrEmpty(t)) return null;
        if (t.Length > MaxDescriptionLength) throw new ValidationException(field, $"The description is at most {MaxDescriptionLength} characters.");
        return t;
    }
}
