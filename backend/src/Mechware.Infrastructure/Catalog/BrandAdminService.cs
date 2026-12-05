using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Mechware.Application.Catalog;
using Mechware.Application.Identity;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Identity;
using Mechware.Infrastructure.Persistence;
using Npgsql;

namespace Mechware.Infrastructure.Catalog;

/// <summary>
/// Staff brand management (C1.8): list with product counts, create, edit, hide/show and delete of an unused brand. Names are unique
/// ignoring case, slugs are unique; an edit carries the <c>xmin</c> version (409 <c>BRAND_STALE</c>). Every change is audited; a
/// change the storefront shows (name, slug, hidden) queues a <see cref="ProductUpdatedEvent"/> for each live product of the brand
/// in the same transaction (search reindex, product-page eviction) and evicts the cached storefront brand list after commit.
/// Brands have no slug history: a changed slug does not redirect old brand-filter links.
/// </summary>
public sealed class BrandAdminService(
    MechwareDbContext db, ICurrentUserService user, TimeProvider clock, ILogger<BrandAdminService> logger, IStorefrontCacheInvalidator? cache = null)
    : IBrandAdminService
{
    private Guid Actor => user.UserId ?? throw new UnauthorizedAccessException("Sign in to manage brands.");

    private static string? Like(string? q) =>
        q?.Trim() is { Length: > 0 } term ? "%" + term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%" : null;

    public async Task<PagedResult<BrandAdminDto>> ListAsync(string? q, int page, int pageSize, CancellationToken ct = default)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, IBrandAdminService.MaxPageSize);
        var query = db.Brands.AsNoTracking();
        if (Like(q) is { } like)
            query = query.Where(b => EF.Functions.ILike(b.Name, like, "\\") || EF.Functions.ILike(b.Slug, like, "\\"));

        var total = await query.CountAsync(ct);
        var rows = await Rows(query.OrderBy(b => b.Name).ThenBy(b => b.Id).Skip((page - 1) * pageSize).Take(pageSize)).ToListAsync(ct);
        return new PagedResult<BrandAdminDto>(rows.Select(ToDto).ToList(), page, pageSize, total);
    }

    public async Task<BrandAdminDto> CreateAsync(CreateBrandRequest request, CancellationToken ct = default)
    {
        var actor = Actor;
        var name = request.Name?.Trim() ?? string.Empty;
        if (name.Length == 0) throw new ValidationException("name", "Brand name is required.");
        var slug = string.IsNullOrWhiteSpace(request.Slug) ? await FreeSlugAsync(name, ct) : await RequireFreeSlugAsync(request.Slug, null, ct);
        await RequireFreeNameAsync(name, null, ct);

        var brand = new Brand(Guid.NewGuid(), name, slug, null, isVerified: true);
        brand.Update(name, slug, Website(request.WebsiteUrl), request.DescriptionEn, request.DescriptionBn);
        db.Brands.Add(brand);
        db.AuditLogs.Add(Audit("catalog.brand.created", brand.Id, null, Summary(brand), actor));
        await SaveAsync(ct);
        await EvictAsync(ct);
        return await RowAsync(brand.Id, ct);
    }

    public async Task<BrandAdminDto> UpdateAsync(Guid id, UpdateBrandRequest request, CancellationToken ct = default)
    {
        var actor = Actor;
        var expected = RequireVersion(request.ExpectedVersion);
        var brand = await LoadAsync(id, expected, ct);
        var name = request.Name?.Trim() ?? string.Empty;
        if (name.Length == 0) throw new ValidationException("name", "Brand name is required.");
        var slug = string.IsNullOrWhiteSpace(request.Slug) || request.Slug.Trim() == brand.Slug ? brand.Slug : await RequireFreeSlugAsync(request.Slug, id, ct);
        await RequireFreeNameAsync(name, id, ct);

        var before = Summary(brand);
        var shown = (brand.Name, brand.Slug);
        brand.Update(name, slug, Website(request.WebsiteUrl), request.DescriptionEn, request.DescriptionBn);
        if (shown != (brand.Name, brand.Slug)) await ReindexProductsAsync(id, ct);
        db.AuditLogs.Add(Audit("catalog.brand.updated", brand.Id, before, Summary(brand), actor));
        await SaveAsync(ct);
        await EvictAsync(ct);
        return await RowAsync(id, ct);
    }

    public async Task<BrandAdminDto> SetHiddenAsync(Guid id, bool hidden, TaxonomyVersionRequest request, CancellationToken ct = default)
    {
        var actor = Actor;
        var expected = RequireVersion(request.ExpectedVersion);
        var brand = await LoadAsync(id, expected, ct);
        if (brand.IsHidden == hidden) return await RowAsync(id, ct);

        brand.SetHidden(hidden);
        await ReindexProductsAsync(id, ct);
        db.AuditLogs.Add(Audit(hidden ? "catalog.brand.hidden" : "catalog.brand.shown", brand.Id,
            JsonSerializer.Serialize(new { IsHidden = !hidden }), JsonSerializer.Serialize(new { IsHidden = hidden, brand.Name }), actor));
        await SaveAsync(ct);
        await EvictAsync(ct);
        return await RowAsync(id, ct);
    }

    public async Task DeleteAsync(Guid id, long? expectedVersion, CancellationToken ct = default)
    {
        var actor = Actor;
        var expected = RequireVersion(expectedVersion);
        var brand = await LoadAsync(id, expected, ct);

        var used = await db.Products.CountAsync(p => p.BrandId == id && p.DeletedAtUtc == null, ct);
        if (used > 0)
            throw new ConflictException("BRAND_IN_USE",
                $"{used} {(used == 1 ? "product uses" : "products use")} this brand. Give them another brand first, or hide the brand instead.");
        if (await db.MarginFloors.AnyAsync(f => f.BrandId == id, ct))
            throw new ConflictException("BRAND_IN_USE", "A margin floor uses this brand. Remove that floor first (Pricing, Margin floors).");

        db.AuditLogs.Add(Audit("catalog.brand.deleted", brand.Id, Summary(brand), null, actor));
        db.Brands.Remove(brand);   // removed products that still point here lose the brand (ON DELETE SET NULL)
        await SaveAsync(ct);
        await EvictAsync(ct);
    }

    // ----- helpers -----

    private static long RequireVersion(long? version) =>
        version is { } v and >= 0 ? v : throw new ValidationException("expectedVersion", "Send the version you loaded (expectedVersion).");

    private async Task<Brand> LoadAsync(Guid id, long expected, CancellationToken ct)
    {
        var brand = await db.Brands.FirstOrDefaultAsync(b => b.Id == id, ct) ?? throw new KeyNotFoundException("The brand does not exist.");
        var entry = db.Entry(brand).Property<uint>("xmin");
        if (expected != entry.CurrentValue) throw Stale();
        entry.OriginalValue = (uint)expected;
        return brand;
    }

    private static ConflictException Stale() =>
        new("BRAND_STALE", "Someone else changed this brand since you opened it. Reload and try again.");

    /// <summary>Saves; a lost race on the unique name or slug index is the same 409 as the up-front check.</summary>
    private async Task SaveAsync(CancellationToken ct)
    {
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { throw Stale(); }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation } pg)
        {
            throw pg.ConstraintName == "ux_brands_slug"
                ? new ConflictException("SLUG_IN_USE", "Another brand already uses this web address name.")
                : new ConflictException("BRAND_NAME_IN_USE", "Another brand already has this name.");
        }
    }

    /// <summary>An address typed without a scheme gets https:// in front; one with another scheme is left for the domain to refuse.</summary>
    private static string? Website(string? raw)
    {
        var web = raw?.Trim();
        if (string.IsNullOrEmpty(web)) return null;
        return web.Contains("://", StringComparison.Ordinal) ? web : "https://" + web;
    }

    private async Task RequireFreeNameAsync(string name, Guid? self, CancellationToken ct)
    {
        var lower = name.ToLowerInvariant();
        if (await db.Brands.AnyAsync(b => b.Name.ToLower() == lower && b.Id != self, ct))
            throw new ConflictException("BRAND_NAME_IN_USE", $"Another brand is already called '{name}'.");
    }

    private async Task<string> RequireFreeSlugAsync(string raw, Guid? self, CancellationToken ct)
    {
        var slug = raw.Trim().ToLowerInvariant();
        if (!Slug.IsValid(slug) || slug.Length > Brand.MaxSlugLength)
            throw new ValidationException("slug", $"Use only small letters a-z, digits and single hyphens (at most {Brand.MaxSlugLength} characters).");
        if (await db.Brands.AnyAsync(b => b.Slug == slug && b.Id != self, ct))
            throw new ConflictException("SLUG_IN_USE", $"Another brand already uses the web address name '{slug}'.");
        return slug;
    }

    private async Task<string> FreeSlugAsync(string name, CancellationToken ct)
    {
        string baseSlug;
        try { baseSlug = Slug.From(name); }
        catch (ValidationException) { throw new ValidationException("slug", "The name has no letters a-z or digits; type a web address name."); }
        if (baseSlug.Length > Brand.MaxSlugLength - 4) baseSlug = baseSlug[..(Brand.MaxSlugLength - 4)].TrimEnd('-');

        var taken = (await db.Brands.Where(b => b.Slug == baseSlug || b.Slug.StartsWith(baseSlug + "-")).Select(b => b.Slug).ToListAsync(ct)).ToHashSet();
        if (!taken.Contains(baseSlug)) return baseSlug;
        for (var n = 2; ; n++)
            if (!taken.Contains($"{baseSlug}-{n}")) return $"{baseSlug}-{n}";
    }

    private async Task ReindexProductsAsync(Guid brandId, CancellationToken ct)
    {
        var products = await db.Products.Where(p => p.BrandId == brandId && p.DeletedAtUtc == null).ToListAsync(ct);
        foreach (var p in products) p.RequestReindex();
    }

    private async Task EvictAsync(CancellationToken ct)
    {
        if (cache is null) return;
        try { await cache.InvalidateBrandsAsync(ct); }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // The change is committed; the cached brand list expires on its own (5 minutes).
            logger.LogWarning(ex, "Could not evict the storefront brand cache after a brand change.");
        }
    }

    private sealed record BrandRow(Brand Brand, int ProductCount, uint Version);

    /// <summary>The version is read as <c>xid</c> and widened in memory (PostgreSQL has no xid to bigint cast).</summary>
    private IQueryable<BrandRow> Rows(IQueryable<Brand> brands) =>
        brands.Select(b => new BrandRow(b, db.Products.Count(p => p.BrandId == b.Id && p.DeletedAtUtc == null), EF.Property<uint>(b, "xmin")));

    private static BrandAdminDto ToDto(BrandRow r) => new(r.Brand.Id, r.Brand.Name, r.Brand.Slug, r.Brand.WebsiteUrl, r.Brand.DescriptionEn,
        r.Brand.DescriptionBn, r.Brand.IsHidden, r.ProductCount, r.Version);

    private async Task<BrandAdminDto> RowAsync(Guid id, CancellationToken ct) =>
        ToDto(await Rows(db.Brands.AsNoTracking().Where(b => b.Id == id)).SingleOrDefaultAsync(ct) ?? throw new KeyNotFoundException("The brand does not exist."));

    private static string Summary(Brand b) => JsonSerializer.Serialize(new
    {
        b.Name,
        b.Slug,
        b.WebsiteUrl,
        b.IsHidden,
        DescriptionEnLength = b.DescriptionEn?.Length ?? 0,
        DescriptionBnLength = b.DescriptionBn?.Length ?? 0
    });

    private AuditLog Audit(string action, Guid id, string? oldValues, string? newValues, Guid actor) =>
        new(Guid.NewGuid(), actor, user.IpAddress, action, "brands", id.ToString(), oldValues, newValues, user.CorrelationId, clock.GetUtcNow().UtcDateTime);
}
