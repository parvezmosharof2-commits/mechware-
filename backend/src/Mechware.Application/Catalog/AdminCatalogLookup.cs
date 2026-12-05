namespace Mechware.Application.Catalog;

/// <summary>A brand as staff pick it (margin floors, product editor). The brand table has no Bangla name, so <see cref="NameBn"/> is null;
/// <see cref="IsActive"/> is false for a brand hidden from the storefront (it can still be chosen).</summary>
public sealed record AdminBrandDto(Guid Id, string NameEn, string? NameBn, string Slug, bool IsActive);

/// <summary>A category as staff pick it. <see cref="Path"/> is the English names from the root down to and including this node;
/// <see cref="IsActive"/> is false when the category itself is hidden from the storefront.</summary>
public sealed record AdminCategoryDto(Guid Id, string NameEn, string? NameBn, string Slug, Guid? ParentId, IReadOnlyList<string> Path, bool IsActive);

public interface IAdminCatalogLookup
{
    public const int MaxPageSize = 50;

    /// <summary>Staff brand lookup: <paramref name="q"/> is a case-insensitive "contains" on name and slug (LIKE wildcards literal); sorted by name.</summary>
    Task<PagedResult<AdminBrandDto>> SearchBrandsAsync(string? q, int page, int pageSize, CancellationToken ct = default);

    /// <summary>Staff category lookup: <paramref name="q"/> over English name, Bangla name and slug; sorted by English name; paths from one tree query.</summary>
    Task<PagedResult<AdminCategoryDto>> SearchCategoriesAsync(string? q, int page, int pageSize, CancellationToken ct = default);
}
