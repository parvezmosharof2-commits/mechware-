using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Mechware.Application.Catalog;
using Mechware.Application.Identity;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Identity;
using Mechware.Domain.Sellers;
using Mechware.Infrastructure.Persistence;

namespace Mechware.Infrastructure.Catalog;

/// <summary>
/// C1.9: staff create ONE draft product with its first SKU without a CSV file. Every field rule is the import's
/// (<see cref="CatalogProductRules"/>), and the write runs under the import's advisory lock, so a part number or SKU cannot slip in
/// between an import and a single create. The product id is derived from (staff member, Idempotency-Key): a double click finds the
/// first product; the request hash kept in the audit row tells a replay from another body under the same key. The new SKU raises
/// <see cref="ProductUpdatedEvent"/> (search and page cache, through the outbox), as an imported one does.
/// </summary>
public sealed class ProductCreateService(MechwareDbContext db, ICatalogImportLookup lookup, ICurrentUserService user, TimeProvider clock)
    : IProductCreateService
{
    public const string CreatedAction = "catalog.product.created";
    public const int MaxIdempotencyKeyLength = 100;

    /// <summary>Import column → request field, so a refusal lands next to the right box on the form.</summary>
    private static readonly Dictionary<string, string> Fields = new(StringComparer.Ordinal)
    {
        ["product_slug"] = "slug",
        ["product_title_en"] = "titleEn",
        ["product_title_bn"] = "titleBn",
        ["sku"] = "sku",
        ["manufacturer_part_number"] = "manufacturerPartNumber",
        ["price_bdt"] = "priceBdt",
        ["min_order_qty"] = "minOrderQty",
        ["pack_size"] = "packSize",
        ["supply_status"] = "supplyStatus"
    };

    public async Task<ProductCreatedDto> CreateAsync(CreateProductRequest request, string? idempotencyKey, CancellationToken ct = default)
    {
        var actor = user.UserId ?? throw new UnauthorizedAccessException("Sign in to manage products.");
        if (idempotencyKey is not { Length: >= 8 and <= MaxIdempotencyKeyLength } || idempotencyKey.Any(c => c is <= ' ' or > '~'))
            throw new ValidationException("Idempotency-Key", $"The Idempotency-Key header is 8 to {MaxIdempotencyKeyLength} printable ASCII characters.");

        var errors = new List<ValidationError>();
        void Add(string field, string message)
        {
            if (!errors.Any(e => e.Field == field)) errors.Add(new(field, message));   // the first problem of each field
        }

        void Report(ProductRuleError e) => Add(Fields[e.Column], e.Message);
        string Clean(string column, string? raw) => CatalogProductRules.Clean(column, raw, numeric: false, Report);

        string titleEn = Clean("product_title_en", request.TitleEn), titleBn = Clean("product_title_bn", request.TitleBn);
        string slug = Clean("product_slug", request.Slug), supplyText = Clean("supply_status", request.SupplyStatus);
        string sku = CatalogProductRules.NormaliseSku(Clean("sku", request.Sku)), pn = Clean("manufacturer_part_number", request.ManufacturerPartNumber);

        CatalogProductRules.Required("product_title_en", titleEn, "The English title", Report);
        CatalogProductRules.Required("product_title_bn", titleBn, "The Bangla title", Report);
        if (request.CategoryId is null) Add("categoryId", "A category is required.");
        if (request.SellerId is null) Add("sellerId", "A seller is required.");
        CatalogProductRules.Required("sku", sku, "The SKU", Report);
        CatalogProductRules.Required("manufacturer_part_number", pn, "The manufacturer part number", Report);
        if (request.PriceBdt is null) Add("priceBdt", "The price is required.");

        CatalogProductRules.CheckSlug(slug, Report);
        CatalogProductRules.CheckTitle("product_title_en", titleEn, Report);
        CatalogProductRules.CheckTitle("product_title_bn", titleBn, Report);
        CatalogProductRules.CheckSku(sku, Report);
        if (pn.Length > 0) CatalogProductRules.CheckPartNumber(pn, Report);
        if (request.PriceBdt is { } price) CatalogProductRules.CheckPrice(price, Report);
        CatalogProductRules.CheckOrderUnits(request.MinOrderQty, request.PackSize, Report);
        var supply = CatalogProductRules.CheckSupplyStatus(supplyText, Report);
        if (errors.Count > 0) throw new ValidationException(errors);

        Guid categoryId = request.CategoryId!.Value, sellerId = request.SellerId!.Value;
        Guid? brandId = request.BrandId;
        long priceMinor = CatalogProductRules.ToMinor(request.PriceBdt!.Value);
        string partKey = PartNumbers.Normalise(pn);
        string hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new object?[]
        {
            titleEn, titleBn, slug, categoryId, brandId, sellerId, sku, pn, priceMinor, request.MinOrderQty, request.PackSize, supply?.ToString()
        }))));
        var id = IdOf(actor, idempotencyKey);

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({CatalogImportCommitter.LockKey}, 0))", ct);
        if (await ReplayAsync(id, hash, ct) is { } replay) return replay;

        if (!await db.Sellers.AnyAsync(s => s.Id == sellerId && s.Status == SellerStatus.Approved, ct)) Add("sellerId", CatalogProductRules.SellerNotApproved);
        if (!await db.Categories.AnyAsync(c => c.Id == categoryId, ct)) Add("categoryId", "The category does not exist.");
        if (brandId is { } b && !await db.Brands.AnyAsync(x => x.Id == b, ct)) Add("brandId", "The brand does not exist.");

        // The import's uniqueness rule: a part number (compared by its key) and a SKU belong to one product only.
        var clashes = await lookup.ExistingVariantsAsync([partKey], [sku], ct);
        if (clashes.FirstOrDefault(v => v.PartNumberKey == partKey) is { } byPart)
            Add("manufacturerPartNumber", $"The part number already belongs to product '{byPart.ProductSlug}'.");
        if (clashes.FirstOrDefault(v => v.Sku == sku) is { } bySku)
            Add("sku", $"The SKU is already used by product '{bySku.ProductSlug}'.");

        if (slug.Length > 0)
        {
            if (await db.Products.AnyAsync(p => p.Slug == slug && p.DeletedAtUtc == null, ct))
                Add("slug", $"Another product already uses the slug '{slug}'.");
        }
        else slug = await FreeSlugAsync(titleEn, Add, ct);

        if (errors.Count > 0) throw new ValidationException(errors);

        var product = CatalogProductRules.NewDraft(id, sellerId, categoryId, brandId, titleEn, titleBn, slug, supply, null);
        var variant = CatalogProductRules.AddSku(product, sku, pn, priceMinor, request.MinOrderQty, request.PackSize);
        // A live slug wins over history: a retired slug that pointed elsewhere would otherwise redirect away from this product.
        await db.SlugHistories.Where(h => h.EntityType == SlugEntityType.Product && h.OldSlug == slug).ExecuteDeleteAsync(ct);
        db.Products.Add(product);
        db.AuditLogs.Add(new AuditLog(Guid.NewGuid(), actor, user.IpAddress, CreatedAction, "products", id.ToString(), null,
            JsonSerializer.Serialize(new
            {
                product.Slug,
                product.TitleEn,
                product.TitleBn,
                product.SellerId,
                product.CategoryId,
                product.BrandId,
                variant.Sku,
                variant.ManufacturerPartNumber,
                variant.PriceMinor,
                variant.MinOrderQty,
                variant.PackSize,
                SupplyStatus = product.SupplyStatus.ToString(),
                RequestHash = hash
            }), user.CorrelationId, clock.GetUtcNow().UtcDateTime));
        try
        {
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            throw new ConflictException("CONCURRENT_MODIFICATION", "The catalogue changed while saving. Nothing was written; try again.");
        }

        return new ProductCreatedDto(id, slug, variant.Id, false);
    }

    private async Task<ProductCreatedDto?> ReplayAsync(Guid id, string hash, CancellationToken ct)
    {
        var product = await db.Products.AsNoTracking().Where(p => p.Id == id)
            .Select(p => new { p.Slug, VariantId = p.Variants.OrderByDescending(v => v.IsDefault).Select(v => v.Id).FirstOrDefault() })
            .FirstOrDefaultAsync(ct);
        if (product is null) return null;

        var entityId = id.ToString();
        var stored = await db.AuditLogs.AsNoTracking().Where(a => a.Action == CreatedAction && a.EntityId == entityId)
            .Select(a => a.NewValuesJson).FirstOrDefaultAsync(ct);
        string? storedHash = null;
        if (stored is not null)
        {
            using var doc = JsonDocument.Parse(stored);
            if (doc.RootElement.TryGetProperty("RequestHash", out var h)) storedHash = h.GetString();
        }

        if (storedHash != hash)
            throw new ConflictException("IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used for a different product.");
        return new ProductCreatedDto(id, product.Slug, product.VariantId, true);
    }

    /// <summary>A slug made from the English title; "-2", "-3" … is added while a live product has it.</summary>
    private async Task<string> FreeSlugAsync(string titleEn, Action<string, string> add, CancellationToken ct)
    {
        string baseSlug;
        try { baseSlug = Slug.From(titleEn); }
        catch (ValidationException)
        {
            add("slug", "The English title has no letters a-z or digits; type a slug.");
            return string.Empty;
        }

        if (baseSlug.Length > Slug.MaxLength - 6) baseSlug = baseSlug[..(Slug.MaxLength - 6)].TrimEnd('-');
        var taken = (await db.Products.Where(p => p.DeletedAtUtc == null && (p.Slug == baseSlug || p.Slug.StartsWith(baseSlug + "-")))
            .Select(p => p.Slug).ToListAsync(ct)).ToHashSet(StringComparer.Ordinal);
        if (!taken.Contains(baseSlug)) return baseSlug;
        for (var n = 2; ; n++)
            if (!taken.Contains($"{baseSlug}-{n}")) return $"{baseSlug}-{n}";
    }

    private static Guid IdOf(Guid actor, string key)
    {
        var h = SHA256.HashData(Encoding.UTF8.GetBytes($"product-create|{actor:N}|{key}"));
        (h[7], h[8]) = ((byte)((h[7] & 0x0F) | 0x80), (byte)((h[8] & 0x3F) | 0x80));
        return new Guid(h.AsSpan(0, 16));
    }
}
