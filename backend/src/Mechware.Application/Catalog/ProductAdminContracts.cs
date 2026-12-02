namespace Mechware.Application.Catalog;

/// <summary>One row of the staff product list. Prices are the catalogue's VAT-inclusive list prices in poisha.</summary>
public sealed record ProductListItemDto(
    Guid Id, string Slug, string TitleEn, string TitleBn,
    Guid? BrandId, string? BrandName,
    Guid CategoryId, string CategoryName, string CategoryPath,
    Guid SellerId, string SellerStoreName,
    string Status, string SupplyStatus, int VariantCount, long? MinPriceMinor, long? MaxPriceMinor,
    DateTime? UpdatedAtUtc, long RowVersion);

/// <summary>The product as the edit form needs it. <c>RowVersion</c> is what an update sends back as <c>expectedVersion</c>.</summary>
public sealed record ProductAdminDetailDto(
    Guid Id, string Slug, string TitleEn, string TitleBn,
    string ShortDescriptionEn, string ShortDescriptionBn, string DescriptionHtml,
    Guid? BrandId, string? BrandName, Guid CategoryId, string CategoryName, string CategoryPath,
    Guid SellerId, string SellerStoreName,
    string Status, IReadOnlyList<string> AllowedTransitions, string? RejectionReason, string SupplyStatus,
    decimal LengthCm, decimal WidthCm, decimal HeightCm,
    DateTime? UpdatedAtUtc, long RowVersion,
    IReadOnlyList<ProductAdminVariantDto> Variants);

public sealed record ProductAdminVariantDto(
    Guid Id, string Sku, bool IsDefault, string Status, decimal WeightKg, long PriceMinor, long? CompareAtPriceMinor,
    long? SalePriceMinor, DateTime? SaleStartsAtUtc, DateTime? SaleEndsAtUtc, int MinOrderQty, int PackSize, string? ManufacturerPartNumber);

/// <summary>
/// Whole-form update of the editorial fields (PUT): every field is sent, a null <c>BrandId</c> means no brand. The slug is not
/// editable here. The dimensions are optional (null keeps them). <c>DescriptionHtml</c> must already be inside the allowed markup.
/// </summary>
public sealed record UpdateProductRequest(
    string? TitleEn, string? TitleBn, string? ShortDescriptionEn, string? ShortDescriptionBn, string? DescriptionHtml,
    Guid? BrandId, Guid? CategoryId, decimal? LengthCm, decimal? WidthCm, decimal? HeightCm, long? ExpectedVersion);

/// <summary>A null field is left as it is. <c>Status</c> is <c>active</c> or <c>inactive</c>. A price change needs <c>ExpectedVersion</c> too.</summary>
public sealed record UpdateVariantRequest(decimal? WeightKg, long? PriceMinor, string? Status, long? ExpectedVersion);

public sealed record ProductLifecycleRequest(long? ExpectedVersion);

/// <summary>One attribute of a product: the definition and the chosen value (numbers are in the definition's unit).</summary>
public sealed record ProductAttributeDto(
    string Code, string NameEn, string NameBn, string DataType, string? Unit, string ValueEn, string ValueBn,
    decimal? NumericValue, decimal? NumericMax);

/// <summary>An attribute staff can set: <c>DataType</c> is string, number, boolean or range.</summary>
public sealed record AttributeDefinitionDto(string Code, string NameEn, string NameBn, string DataType, string? Unit);

public sealed record ProductAttributesDto(long RowVersion, IReadOnlyList<ProductAttributeDto> Attributes, IReadOnlyList<AttributeDefinitionDto> Definitions);

/// <summary><c>Value</c> is text: "0.75 kW" for a number (read in the attribute's unit), "true"/"false" for a yes-no, "a-b unit" for a range.</summary>
public sealed record ProductAttributeInput(string? Code, string? Value);

/// <summary>Replaces the product's attributes: any attribute not listed is removed; an empty list clears them all.</summary>
public sealed record SetProductAttributesRequest(IReadOnlyList<ProductAttributeInput>? Attributes, long? ExpectedVersion);

public interface IProductAdminService
{
    public const int MaxPageSize = 50;

    Task<PagedResult<ProductListItemDto>> ListAsync(string? q, string? status, Guid? brandId, Guid? categoryId, string? supplyStatus,
        Guid? sellerId, int page, int pageSize, CancellationToken ct = default);

    Task<ProductAdminDetailDto> GetAsync(Guid productId, CancellationToken ct = default);
    Task<ProductAdminDetailDto> UpdateAsync(Guid productId, UpdateProductRequest request, CancellationToken ct = default);
    Task<ProductAdminDetailDto> UpdateVariantAsync(Guid productId, Guid variantId, UpdateVariantRequest request, CancellationToken ct = default);

    /// <summary><paramref name="action"/> is <c>publish</c>, <c>archive</c> or <c>restore</c>.</summary>
    Task<ProductAdminDetailDto> TransitionAsync(Guid productId, string action, ProductLifecycleRequest? request, CancellationToken ct = default);

    Task<ProductAttributesDto> GetAttributesAsync(Guid productId, CancellationToken ct = default);
    Task<ProductAttributesDto> SetAttributesAsync(Guid productId, SetProductAttributesRequest request, CancellationToken ct = default);
}

/// <summary>
/// C1.9: one new product from the console form, as a draft with its first SKU. The same rules as a CSV import row
/// (docs/catalog/IMPORT_FORMAT.md): a blank <c>Slug</c> is made from the English title ("-2", "-3" … while taken); the SKU is
/// stored in capitals; <c>PriceBdt</c> is the VAT-inclusive price in taka with at most 2 decimals; <c>MinOrderQty</c> must be a
/// whole number of <c>PackSize</c> (both default to 1); <c>SupplyStatus</c> is active (default), nrnd or obsolete.
/// </summary>
public sealed record CreateProductRequest(
    string? TitleEn, string? TitleBn, string? Slug, Guid? CategoryId, Guid? BrandId, Guid? SellerId,
    string? Sku, string? ManufacturerPartNumber, decimal? PriceBdt, int? MinOrderQty, int? PackSize, string? SupplyStatus);

/// <summary><c>Replayed</c>: the same person sent the same Idempotency-Key and body again; nothing new was stored.</summary>
public sealed record ProductCreatedDto(Guid Id, string Slug, Guid VariantId, bool Replayed);

public interface IProductCreateService
{
    /// <summary>
    /// Creates the draft (not public until published). Every refused field is a 400 with that field; the same Idempotency-Key
    /// (8-100 printable characters, per staff member) and body returns the first product, another body 409 <c>IDEMPOTENCY_KEY_REUSED</c>.
    /// </summary>
    Task<ProductCreatedDto> CreateAsync(CreateProductRequest request, string? idempotencyKey, CancellationToken ct = default);
}
