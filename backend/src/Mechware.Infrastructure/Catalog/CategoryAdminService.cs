using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Mechware.Application.Catalog;
using Mechware.Application.Identity;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Identity;
using Mechware.Infrastructure.Persistence;

namespace Mechware.Infrastructure.Catalog;

/// <summary>
/// Staff category management (C1.8): tree with product counts, create, rename (with slug history), move (whole subtree rewritten in
/// one transaction, cycles and too-deep trees refused), sibling order, hide/show and delete of an empty node. Tree-shape changes take
/// one advisory lock so two moves cannot build a cycle between them. Every change is audited, and every product under a changed node
/// gets a <see cref="ProductUpdatedEvent"/> in the same transaction (outbox: search reindex and product-page cache eviction); the
/// storefront category tree and listings are evicted after commit.
/// </summary>
public sealed class CategoryAdminService(
    MechwareDbContext db, ICurrentUserService user, TimeProvider clock, ILogger<CategoryAdminService> logger, IStorefrontCacheInvalidator? cache = null)
    : ICategoryAdminService
{
    private const string LockKey = "catalog-category-tree";

    private Guid Actor => user.UserId ?? throw new UnauthorizedAccessException("Sign in to manage categories.");

    public async Task<IReadOnlyList<CategoryTreeNodeDto>> TreeAsync(CancellationToken ct = default)
    {
        var rows = await db.Categories.AsNoTracking()
            .Select(c => new { c.Id, c.ParentId, c.NameEn, c.NameBn, c.Slug, c.MaterializedPath, c.Depth, c.SortOrder, c.DescriptionEn, c.DescriptionBn, c.IsHidden, Version = EF.Property<uint>(c, "xmin") })
            .ToListAsync(ct);
        var counts = await db.Products.AsNoTracking().Where(p => p.DeletedAtUtc == null)
            .GroupBy(p => p.CategoryId).Select(g => new { g.Key, Count = g.Count() }).ToDictionaryAsync(g => g.Key, g => g.Count, ct);
        var byParent = rows.ToLookup(r => r.ParentId);

        List<CategoryTreeNodeDto> Build(Guid? parentId, bool parentHidden) =>
            byParent[parentId].OrderBy(r => r.SortOrder).ThenBy(r => r.NameEn, StringComparer.OrdinalIgnoreCase).Select(r =>
            {
                var children = Build(r.Id, parentHidden || r.IsHidden);
                var own = counts.GetValueOrDefault(r.Id);
                return new CategoryTreeNodeDto(r.Id, r.ParentId, r.NameEn, r.NameBn, r.Slug, PathOf(r.MaterializedPath), r.Depth, r.SortOrder,
                    r.DescriptionEn, r.DescriptionBn, r.IsHidden, parentHidden, own, own + children.Sum(c => c.TotalProductCount), r.Version, children);
            }).ToList();

        return Build(null, false);
    }

    public async Task<CategoryTreeNodeDto> CreateAsync(CreateCategoryRequest request, CancellationToken ct = default)
    {
        var actor = Actor;
        var nameEn = request.NameEn?.Trim() ?? string.Empty;
        var nameBn = request.NameBn?.Trim() ?? string.Empty;
        var errors = new List<ValidationError>();
        if (nameEn.Length == 0) errors.Add(new("nameEn", "English name is required."));
        if (nameBn.Length == 0) errors.Add(new("nameBn", "Bengali name is required."));
        if (request.SortOrder is < 0 or > 1_000_000) errors.Add(new("sortOrder", "The position is a number from 0 to 1,000,000."));
        if (errors.Count > 0) throw new ValidationException(errors);

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockAsync(ct);

        Category? parent = null;
        if (request.ParentId is { } parentId)
            parent = await db.Categories.FirstOrDefaultAsync(c => c.Id == parentId, ct)
                     ?? throw new ValidationException("parentId", "The parent category does not exist.");

        var slug = string.IsNullOrWhiteSpace(request.Slug) ? await FreeSlugAsync(nameEn, ct) : await RequireFreeSlugAsync(request.Slug, null, ct);
        var sortOrder = request.SortOrder ?? await NextSortOrderAsync(parent?.Id, ct);
        var category = parent is null
            ? Category.CreateRoot(Guid.NewGuid(), nameEn, nameBn, slug, sortOrder)
            : Category.CreateChild(parent, Guid.NewGuid(), nameEn, nameBn, slug, sortOrder);
        category.Rename(nameEn, nameBn, request.DescriptionEn, request.DescriptionBn);
        if (category.MaterializedPath.Length > Category.MaxPathLength)
            throw new ValidationException("slug", "The category path would be too long; use a shorter web address name.");

        // A live slug always wins over history: a retired slug of another category stops redirecting.
        await DropRetiredAsync(slug, ct);
        db.Categories.Add(category);
        db.AuditLogs.Add(Audit("catalog.category.created", category.Id, null, Summary(category), actor));
        await SaveAsync(ct);
        await tx.CommitAsync(ct);
        await EvictAsync(ct);
        return await NodeAsync(category.Id, ct);
    }

    public async Task<CategoryTreeNodeDto> UpdateAsync(Guid id, UpdateCategoryRequest request, CancellationToken ct = default)
    {
        var actor = Actor;
        var expected = RequireVersion(request.ExpectedVersion);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockAsync(ct);
        var category = await LoadAsync(id, expected, ct);

        var before = Summary(category);
        var oldNames = (category.NameEn, category.NameBn);
        category.Rename(request.NameEn ?? string.Empty, request.NameBn ?? string.Empty, request.DescriptionEn, request.DescriptionBn);

        var slugChanged = false;
        if (!string.IsNullOrWhiteSpace(request.Slug) && request.Slug.Trim() != category.Slug)
        {
            var slug = await RequireFreeSlugAsync(request.Slug, id, ct);
            var oldPath = category.MaterializedPath;
            var descendants = await db.Categories.Where(c => c.MaterializedPath.StartsWith(oldPath + ".")).ToListAsync(ct);
            await DropRetiredAsync(slug, ct);
            await DropRetiredAsync(category.Slug, ct);
            var retired = category.ChangeSlug(slug, Guid.NewGuid())!;
            db.SlugHistories.Add(retired);
            foreach (var d in descendants) d.RebasePath(oldPath, category.MaterializedPath);
            if (descendants.Append(category).Any(c => c.MaterializedPath.Length > Category.MaxPathLength))
                throw new ValidationException("slug", "A subcategory's path would be too long; use a shorter web address name.");
            slugChanged = true;
        }

        if (slugChanged || oldNames != (category.NameEn, category.NameBn)) await ReindexSubtreeAsync(category.MaterializedPath, ct);
        db.AuditLogs.Add(Audit("catalog.category.updated", category.Id, before, Summary(category), actor));
        await SaveAsync(ct);
        await tx.CommitAsync(ct);
        await EvictAsync(ct);
        return await NodeAsync(id, ct);
    }

    public async Task<CategoryTreeNodeDto> MoveAsync(Guid id, MoveCategoryRequest request, CancellationToken ct = default)
    {
        var actor = Actor;
        var expected = RequireVersion(request.ExpectedVersion);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockAsync(ct);
        var category = await LoadAsync(id, expected, ct);
        if (category.ParentId == request.ParentId) return await NodeAsync(id, ct);

        Category? parent = null;
        if (request.ParentId is { } parentId)
            parent = await db.Categories.FirstOrDefaultAsync(c => c.Id == parentId, ct)
                     ?? throw new ValidationException("parentId", "The new parent category does not exist.");

        var oldPath = category.MaterializedPath;
        var oldDepth = category.Depth;
        var oldParent = category.ParentId;
        var descendants = await db.Categories.Where(c => c.MaterializedPath.StartsWith(oldPath + ".")).ToListAsync(ct);
        var height = descendants.Count == 0 ? 0 : descendants.Max(d => d.Depth) - oldDepth;

        category.MoveUnder(parent, height);
        category.SetSortOrder(await NextSortOrderAsync(parent?.Id, ct));
        foreach (var d in descendants) d.RebaseAfterMove(oldPath, category.MaterializedPath, category.Depth - oldDepth);
        if (descendants.Any(d => d.MaterializedPath.Length > Category.MaxPathLength))
            throw new ValidationException("parentId", "A subcategory's path would be too long after this move.");

        await ReindexSubtreeAsync(category.MaterializedPath, ct);
        db.AuditLogs.Add(Audit("catalog.category.moved", category.Id,
            JsonSerializer.Serialize(new { ParentId = oldParent, Path = PathOf(oldPath) }),
            JsonSerializer.Serialize(new { category.ParentId, Path = PathOf(category.MaterializedPath), MovedSubcategories = descendants.Count }), actor));
        await SaveAsync(ct);
        await tx.CommitAsync(ct);
        await EvictAsync(ct);
        return await NodeAsync(id, ct);
    }

    public async Task<IReadOnlyList<CategoryTreeNodeDto>> ReorderAsync(ReorderCategoriesRequest request, CancellationToken ct = default)
    {
        var actor = Actor;
        var ordered = request.OrderedIds ?? [];
        if (ordered.Count == 0) throw new ValidationException("orderedIds", "Send the categories in their new order.");
        if (ordered.Distinct().Count() != ordered.Count) throw new ValidationException("orderedIds", "A category is listed twice.");

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockAsync(ct);
        if (request.ParentId is { } parentId && !await db.Categories.AnyAsync(c => c.Id == parentId, ct))
            throw new KeyNotFoundException("The parent category does not exist.");

        var siblings = await db.Categories.Where(c => c.ParentId == request.ParentId).ToListAsync(ct);
        if (siblings.Count != ordered.Count || !siblings.Select(s => s.Id).ToHashSet().SetEquals(ordered)) throw Stale();

        var before = siblings.OrderBy(s => s.SortOrder).ThenBy(s => s.NameEn, StringComparer.OrdinalIgnoreCase).Select(s => s.Id).ToList();
        var byId = siblings.ToDictionary(s => s.Id);
        for (var i = 0; i < ordered.Count; i++) byId[ordered[i]].SetSortOrder((i + 1) * 10);

        db.AuditLogs.Add(Audit("catalog.category.reordered", request.ParentId ?? Guid.Empty,
            JsonSerializer.Serialize(new { Order = before }), JsonSerializer.Serialize(new { Order = ordered }), actor));
        await SaveAsync(ct);
        await tx.CommitAsync(ct);
        await EvictAsync(ct);
        return await TreeAsync(ct);
    }

    public async Task<CategoryTreeNodeDto> SetHiddenAsync(Guid id, bool hidden, TaxonomyVersionRequest request, CancellationToken ct = default)
    {
        var actor = Actor;
        var expected = RequireVersion(request.ExpectedVersion);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var category = await LoadAsync(id, expected, ct);
        if (category.IsHidden == hidden) return await NodeAsync(id, ct);

        category.SetHidden(hidden);
        await ReindexSubtreeAsync(category.MaterializedPath, ct);
        db.AuditLogs.Add(Audit(hidden ? "catalog.category.hidden" : "catalog.category.shown", category.Id,
            JsonSerializer.Serialize(new { IsHidden = !hidden }), JsonSerializer.Serialize(new { IsHidden = hidden, Path = PathOf(category.MaterializedPath) }), actor));
        await SaveAsync(ct);
        await tx.CommitAsync(ct);
        await EvictAsync(ct);
        return await NodeAsync(id, ct);
    }

    public async Task DeleteAsync(Guid id, long? expectedVersion, CancellationToken ct = default)
    {
        var actor = Actor;
        var expected = RequireVersion(expectedVersion);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await LockAsync(ct);
        var category = await LoadAsync(id, expected, ct);

        if (await db.Categories.AnyAsync(c => c.ParentId == id, ct))
            throw new ConflictException("CATEGORY_HAS_CHILDREN", "This category has subcategories. Move or delete them first.");
        var live = await db.Products.CountAsync(p => p.CategoryId == id && p.DeletedAtUtc == null, ct);
        if (live > 0)
            throw new ConflictException("CATEGORY_HAS_PRODUCTS",
                $"This category still has {live} {(live == 1 ? "product" : "products")}. Move them to another category first.");
        if (await db.Products.AnyAsync(p => p.CategoryId == id, ct))
            throw new ConflictException("CATEGORY_HAS_PRODUCTS",
                "Products that were removed earlier are still filed under this category, so it cannot be deleted. Hide it instead.");
        if (await db.MarginFloors.AnyAsync(f => f.CategoryId == id, ct))
            throw new ConflictException("CATEGORY_IN_USE", "A margin floor uses this category. Remove that floor first (Pricing, Margin floors).");

        await db.SlugHistories.Where(h => h.EntityType == SlugEntityType.Category && h.EntityId == id).ExecuteDeleteAsync(ct);
        db.AuditLogs.Add(Audit("catalog.category.deleted", category.Id, Summary(category), null, actor));
        db.Categories.Remove(category);
        await SaveAsync(ct);
        await tx.CommitAsync(ct);
        await EvictAsync(ct);
    }

    // ----- helpers -----

    private Task LockAsync(CancellationToken ct) =>
        db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({LockKey}, 0))", ct);

    private static long RequireVersion(long? version) =>
        version is { } v and >= 0 ? v : throw new ValidationException("expectedVersion", "Send the version you loaded (expectedVersion).");

    /// <summary>Loads the node tracked and refuses a stale version; the UPDATE itself is conditional on the same version.</summary>
    private async Task<Category> LoadAsync(Guid id, long expected, CancellationToken ct)
    {
        var category = await db.Categories.FirstOrDefaultAsync(c => c.Id == id, ct) ?? throw new KeyNotFoundException("The category does not exist.");
        var entry = db.Entry(category).Property<uint>("xmin");
        if (expected != entry.CurrentValue) throw Stale();
        entry.OriginalValue = (uint)expected;
        return category;
    }

    private static ConflictException Stale() =>
        new("CATEGORY_STALE", "Someone else changed the categories since you opened this page. Reload and try again.");

    private async Task SaveAsync(CancellationToken ct)
    {
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateConcurrencyException) { throw Stale(); }
    }

    private async Task<int> NextSortOrderAsync(Guid? parentId, CancellationToken ct) =>
        (await db.Categories.Where(c => c.ParentId == parentId).MaxAsync(c => (int?)c.SortOrder, ct) ?? 0) + 10;

    private async Task<string> RequireFreeSlugAsync(string raw, Guid? self, CancellationToken ct)
    {
        var slug = raw.Trim().ToLowerInvariant();
        if (!Slug.IsValid(slug) || slug.Length > Category.MaxSlugLength)
            throw new ValidationException("slug", $"Use only small letters a-z, digits and single hyphens (at most {Category.MaxSlugLength} characters).");
        if (await db.Categories.AnyAsync(c => c.Slug == slug && c.Id != self, ct))
            throw new ConflictException("SLUG_IN_USE", $"Another category already uses the web address name '{slug}'.");
        return slug;
    }

    /// <summary>A slug made from the English name; "-2", "-3" … is added while it is taken.</summary>
    private async Task<string> FreeSlugAsync(string nameEn, CancellationToken ct)
    {
        string baseSlug;
        try { baseSlug = Slug.From(nameEn); }
        catch (ValidationException) { throw new ValidationException("slug", "The English name has no letters a-z or digits; type a web address name."); }
        if (baseSlug.Length > Category.MaxSlugLength - 4) baseSlug = baseSlug[..(Category.MaxSlugLength - 4)].TrimEnd('-');

        var taken = (await db.Categories.Where(c => c.Slug == baseSlug || c.Slug.StartsWith(baseSlug + "-")).Select(c => c.Slug).ToListAsync(ct)).ToHashSet();
        if (!taken.Contains(baseSlug)) return baseSlug;
        for (var n = 2; ; n++)
            if (!taken.Contains($"{baseSlug}-{n}")) return $"{baseSlug}-{n}";
    }

    private Task DropRetiredAsync(string slug, CancellationToken ct) =>
        db.SlugHistories.Where(h => h.EntityType == SlugEntityType.Category && h.OldSlug == slug).ExecuteDeleteAsync(ct);

    /// <summary>Queues a reindex (and page-cache eviction) for every live product in the node at <paramref name="path"/> and below.</summary>
    private async Task ReindexSubtreeAsync(string path, CancellationToken ct)
    {
        var ids = db.Categories.Local.Where(c => c.MaterializedPath == path || c.MaterializedPath.StartsWith(path + ".", StringComparison.Ordinal)).Select(c => c.Id).ToList();
        var stored = await db.Categories.AsNoTracking().Where(c => c.MaterializedPath == path || c.MaterializedPath.StartsWith(path + ".")).Select(c => c.Id).ToListAsync(ct);
        var all = ids.Union(stored).ToList();
        var products = await db.Products.Where(p => all.Contains(p.CategoryId) && p.DeletedAtUtc == null).ToListAsync(ct);
        foreach (var p in products) p.RequestReindex();
    }

    private async Task EvictAsync(CancellationToken ct)
    {
        if (cache is null) return;
        try { await cache.InvalidateCategoriesAsync(ct); }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // The change is committed; the cached tree expires on its own (10 minutes).
            logger.LogWarning(ex, "Could not evict the storefront category cache after a category change.");
        }
    }

    private async Task<CategoryTreeNodeDto> NodeAsync(Guid id, CancellationToken ct)
    {
        static CategoryTreeNodeDto? Find(IEnumerable<CategoryTreeNodeDto> nodes, Guid id)
        {
            foreach (var n in nodes)
            {
                if (n.Id == id) return n;
                if (Find(n.Children, id) is { } hit) return hit;
            }

            return null;
        }

        return Find(await TreeAsync(ct), id) ?? throw new KeyNotFoundException("The category does not exist.");
    }

    private static string PathOf(string materializedPath) =>
        materializedPath.StartsWith("root.", StringComparison.Ordinal) ? materializedPath[5..] : materializedPath;

    private static string Summary(Category c) => JsonSerializer.Serialize(new
    {
        c.NameEn,
        c.NameBn,
        c.Slug,
        Path = PathOf(c.MaterializedPath),
        c.ParentId,
        c.SortOrder,
        c.IsHidden,
        DescriptionEnLength = c.DescriptionEn?.Length ?? 0,
        DescriptionBnLength = c.DescriptionBn?.Length ?? 0
    });

    private AuditLog Audit(string action, Guid id, string? oldValues, string? newValues, Guid actor) =>
        new(Guid.NewGuid(), actor, user.IpAddress, action, "categories", id.ToString(), oldValues, newValues, user.CorrelationId, clock.GetUtcNow().UtcDateTime);
}
