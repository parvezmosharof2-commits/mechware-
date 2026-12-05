namespace Mechware.Application.Catalog;

/// <summary>
/// One node of the staff category tree (C1.8). <c>ProductCount</c> counts the products filed directly here (deleted ones
/// excluded); <c>TotalProductCount</c> includes every subcategory. <c>RowVersion</c> goes back as <c>expectedVersion</c>.
/// <c>IsHidden</c> is this node's own flag; <c>HiddenByParent</c> is true when an ancestor is hidden.
/// </summary>
public sealed record CategoryTreeNodeDto(
    Guid Id, Guid? ParentId, string NameEn, string NameBn, string Slug, string Path, int Depth, int SortOrder,
    string? DescriptionEn, string? DescriptionBn, bool IsHidden, bool HiddenByParent,
    int ProductCount, int TotalProductCount, long RowVersion, IReadOnlyList<CategoryTreeNodeDto> Children);

/// <summary>New category: <c>Slug</c> empty = made from the English name (a number is added when taken); <c>ParentId</c> null =
/// top level; <c>SortOrder</c> null = after its last sibling.</summary>
public sealed record CreateCategoryRequest(
    string? NameEn, string? NameBn, string? Slug, Guid? ParentId, int? SortOrder, string? DescriptionEn, string? DescriptionBn);

/// <summary>Rename (whole form). <c>Slug</c> null or equal = unchanged; a new slug keeps the old one redirecting.</summary>
public sealed record UpdateCategoryRequest(
    string? NameEn, string? NameBn, string? Slug, string? DescriptionEn, string? DescriptionBn, long? ExpectedVersion);

/// <summary>Move under <c>ParentId</c> (null = top level); the node goes after its new siblings.</summary>
public sealed record MoveCategoryRequest(Guid? ParentId, long? ExpectedVersion);

/// <summary>New order of ALL children of <c>ParentId</c> (null = top level); refused when the list is not exactly the current set.</summary>
public sealed record ReorderCategoriesRequest(Guid? ParentId, IReadOnlyList<Guid>? OrderedIds);

public sealed record TaxonomyVersionRequest(long? ExpectedVersion);

public interface ICategoryAdminService
{
    Task<IReadOnlyList<CategoryTreeNodeDto>> TreeAsync(CancellationToken ct = default);
    Task<CategoryTreeNodeDto> CreateAsync(CreateCategoryRequest request, CancellationToken ct = default);
    Task<CategoryTreeNodeDto> UpdateAsync(Guid id, UpdateCategoryRequest request, CancellationToken ct = default);
    Task<CategoryTreeNodeDto> MoveAsync(Guid id, MoveCategoryRequest request, CancellationToken ct = default);
    Task<IReadOnlyList<CategoryTreeNodeDto>> ReorderAsync(ReorderCategoriesRequest request, CancellationToken ct = default);
    Task<CategoryTreeNodeDto> SetHiddenAsync(Guid id, bool hidden, TaxonomyVersionRequest request, CancellationToken ct = default);
    Task DeleteAsync(Guid id, long? expectedVersion, CancellationToken ct = default);
}

/// <summary>One row of the staff brand list. <c>ProductCount</c> excludes deleted products.</summary>
public sealed record BrandAdminDto(
    Guid Id, string Name, string Slug, string? WebsiteUrl, string? DescriptionEn, string? DescriptionBn, bool IsHidden,
    int ProductCount, long RowVersion);

/// <summary>New brand: <c>Slug</c> empty = made from the name. <c>WebsiteUrl</c> without a scheme gets https:// added.</summary>
public sealed record CreateBrandRequest(string? Name, string? Slug, string? WebsiteUrl, string? DescriptionEn, string? DescriptionBn);

/// <summary>Whole-form edit; <c>Slug</c> null = unchanged.</summary>
public sealed record UpdateBrandRequest(
    string? Name, string? Slug, string? WebsiteUrl, string? DescriptionEn, string? DescriptionBn, long? ExpectedVersion);

public interface IBrandAdminService
{
    public const int MaxPageSize = 100;

    Task<PagedResult<BrandAdminDto>> ListAsync(string? q, int page, int pageSize, CancellationToken ct = default);
    Task<BrandAdminDto> CreateAsync(CreateBrandRequest request, CancellationToken ct = default);
    Task<BrandAdminDto> UpdateAsync(Guid id, UpdateBrandRequest request, CancellationToken ct = default);
    Task<BrandAdminDto> SetHiddenAsync(Guid id, bool hidden, TaxonomyVersionRequest request, CancellationToken ct = default);
    Task DeleteAsync(Guid id, long? expectedVersion, CancellationToken ct = default);
}
