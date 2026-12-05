using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Mechware.Application.Search;
using Mechware.Domain.Catalog;
using Mechware.Domain.Identity;
using Mechware.Domain.Pricing.PriceLists;
using Mechware.Infrastructure.Identity;
using Mechware.Infrastructure.Persistence;
using Mechware.Infrastructure.Search;
using Mechware.IntegrationTests.Identity;
using Mechware.IntegrationTests.Support;

namespace Mechware.IntegrationTests.Api;

/// <summary>Shared plumbing for the C1.8 category and brand tests: sign-in, JSON, a product filed where a test wants it.</summary>
internal static class TaxonomyTestKit
{
    public const string AdminEmail = "admin@mechware.com.bd";
    private const string AdminPassword = "MechAdmin#2026!";
    private const string AdminSecret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
    private const string StaffPassword = "Staff-Taxonomy#2026!";
    private const string StaffSecret = "KRUGS4ZANFZSAYJAMNXWIZJAMJQXGZJT";
    private static readonly TotpService Totp = new();

    /// <summary>The storefront tree and brand list have one global Redis key each; a Redis database of our own keeps other tests' API hosts off them.</summary>
    public static DbBackedFactory Factory(int redisDatabase) => new(settings: new Dictionary<string, string>
    {
        ["ConnectionStrings:Redis"] = TestInfra.RedisConnection + $",defaultDatabase={redisDatabase}"
    });

    public static MechwareDbContext Db(DbBackedFactory f) => new(new DbContextOptionsBuilder<MechwareDbContext>().UseNpgsql(f.ConnectionString).Options);

    public static async Task<HttpClient> LoginAsync(DbBackedFactory f, string email, string password, string? secret)
    {
        HttpClient client = f.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        object body = secret is null
            ? new { identifier = email, password }
            : new { identifier = email, password, totpCode = Totp.ComputeTotpCode(secret, DateTimeOffset.UtcNow) };
        HttpResponseMessage login = await client.PostAsJsonAsync("/api/v1/auth/login", body);
        login.StatusCode.Should().Be(HttpStatusCode.OK, await login.Content.ReadAsStringAsync());
        using JsonDocument doc = JsonDocument.Parse(await login.Content.ReadAsStringAsync());
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", doc.RootElement.GetProperty("data").GetProperty("accessToken").GetString()!);
        return client;
    }

    public static Task<HttpClient> AdminAsync(DbBackedFactory f) => LoginAsync(f, AdminEmail, AdminPassword, AdminSecret);

    /// <summary>A signed-in staff member of <paramref name="role"/> with two-factor on.</summary>
    public static async Task<HttpClient> StaffAsync(DbBackedFactory f, string role)
    {
        f.CreateClient().Dispose();
        var email = $"tax.{Guid.NewGuid():N}"[..20] + "@mechware.com.bd";
        await using (var db = Db(f))
        {
            var u = User.Create(email, null, IdentityTestKit.Hasher.HashPassword(StaffPassword), "Taxonomy " + role, "en");
            u.VerifyEmail(DateTime.UtcNow);
            u.AssignRole(Guid.NewGuid(), role);
            u.ConfigureTwoFactorSecret(TwoFactorSecrets.SealSecret(u.Id, StaffSecret), TwoFactorSecrets.SealRecoveryCodes(u.Id, "[]"), DateTime.UtcNow);
            u.EnableTwoFactor(DateTime.UtcNow);
            db.Users.Add(u);
            await db.SaveChangesAsync();
        }

        return await LoginAsync(f, email, StaffPassword, StaffSecret);
    }

    public static async Task<JsonElement> DataOf(HttpResponseMessage response, HttpStatusCode status = HttpStatusCode.OK)
    {
        string raw = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(status, raw);
        using var doc = JsonDocument.Parse(raw);
        return doc.RootElement.GetProperty("data").Clone();
    }

    public static async Task Refused(HttpResponseMessage response, HttpStatusCode status, string contains)
    {
        string raw = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(status, raw);
        raw.Should().Contain(contains);
    }

    /// <summary>A published, stocked product filed under <paramref name="categoryId"/> (and <paramref name="brandId"/>); returns its id and slug.</summary>
    public static async Task<(Guid Id, string Slug)> ProductAsync(DbBackedFactory f, Guid categoryId, Guid? brandId = null)
    {
        await using var db = Db(f);
        var seeded = await CatalogTestData.SeedVariantAsync(db, onHand: 3);
        var product = await db.Products.SingleAsync(p => p.Id == seeded.ProductId);
        product.Recategorize(categoryId, brandId);
        await db.SaveChangesAsync();
        return (product.Id, product.Slug);
    }

    public static async Task<int> ReindexEventsAsync(DbBackedFactory f, Guid productId)
    {
        await using var db = Db(f);
        return await db.OutboxMessages.CountAsync(m => m.AggregateId == productId && m.EventType == nameof(ProductUpdatedEvent));
    }

    public static async Task<ProductSearchDocument> SearchDocumentAsync(DbBackedFactory f, Guid productId)
    {
        await using var db = Db(f);
        return (await new ProductSearchDocumentLoader(db, TimeProvider.System).LoadAsync([productId])).Single();
    }

    public static async Task<int> AuditRowsAsync(DbBackedFactory f, string action, Guid entityId)
    {
        await using var db = Db(f);
        var id = entityId.ToString();
        return await db.AuditLogs.CountAsync(a => a.Action == action && a.EntityId == id);
    }

    public static async Task<Guid> AdminIdAsync(DbBackedFactory f)
    {
        await using var db = Db(f);
        return await db.Users.Where(u => u.Email == AdminEmail).Select(u => u.Id).SingleAsync();
    }
}

/// <summary>C1.8: staff category management through the real API on PostgreSQL (and Redis for the storefront checks).</summary>
public sealed class CategoryAdminEndpointsTests : IDisposable
{
    private const string Base = "/api/v1/admin/catalog/categories";
    private readonly DbBackedFactory _factory = TaxonomyTestKit.Factory(redisDatabase: 13);
    private readonly string _sfx = Guid.NewGuid().ToString("N")[..6];

    public void Dispose() => _factory.Dispose();

    private async Task<JsonElement> CreateAsync(HttpClient admin, string nameEn, Guid? parentId = null, string? slug = null) =>
        await TaxonomyTestKit.DataOf(await admin.PostAsJsonAsync(Base, new { nameEn, nameBn = "বিভাগ " + nameEn, slug, parentId }), HttpStatusCode.Created);

    private static Guid Id(JsonElement node) => node.GetProperty("id").GetGuid();
    private static long Version(JsonElement node) => node.GetProperty("rowVersion").GetInt64();

    private static async Task<JsonElement> NodeAsync(HttpClient admin, Guid id)
    {
        var tree = await TaxonomyTestKit.DataOf(await admin.GetAsync(Base));
        static JsonElement? Find(JsonElement nodes, Guid id)
        {
            foreach (var n in nodes.EnumerateArray())
            {
                if (n.GetProperty("id").GetGuid() == id) return n;
                if (Find(n.GetProperty("children"), id) is { } hit) return hit;
            }

            return null;
        }

        return Find(tree, id) ?? throw new InvalidOperationException("node not in tree");
    }

    [PostgresFact]
    public async Task Anonymous_Gets401_AndBuyerSellerAndSupport_Get403_OnEveryCategoryAndBrandEndpoint()
    {
        var id = Guid.NewGuid();
        (HttpMethod Method, string Path, object? Body)[] endpoints =
        [
            (HttpMethod.Get, Base, null),
            (HttpMethod.Post, Base, new { nameEn = "x", nameBn = "y" }),
            (HttpMethod.Put, $"{Base}/{id}", new { nameEn = "x", nameBn = "y", expectedVersion = 1 }),
            (HttpMethod.Post, $"{Base}/{id}/move", new { parentId = (Guid?)null, expectedVersion = 1 }),
            (HttpMethod.Post, $"{Base}/reorder", new { orderedIds = new[] { id } }),
            (HttpMethod.Post, $"{Base}/{id}/hide", new { expectedVersion = 1 }),
            (HttpMethod.Post, $"{Base}/{id}/show", new { expectedVersion = 1 }),
            (HttpMethod.Delete, $"{Base}/{id}?expectedVersion=1", null),
            (HttpMethod.Get, "/api/v1/admin/catalog/brands", null),
            (HttpMethod.Post, "/api/v1/admin/catalog/brands", new { name = "x" }),
            (HttpMethod.Put, $"/api/v1/admin/catalog/brands/{id}", new { name = "x", expectedVersion = 1 }),
            (HttpMethod.Post, $"/api/v1/admin/catalog/brands/{id}/hide", new { expectedVersion = 1 }),
            (HttpMethod.Post, $"/api/v1/admin/catalog/brands/{id}/show", new { expectedVersion = 1 }),
            (HttpMethod.Delete, $"/api/v1/admin/catalog/brands/{id}?expectedVersion=1", null)
        ];
        HttpRequestMessage Build((HttpMethod Method, string Path, object? Body) e) =>
            new(e.Method, e.Path) { Content = e.Body is null ? null : JsonContent.Create(e.Body) };

        using var anonymous = _factory.CreateClient();
        foreach (var e in endpoints) (await anonymous.SendAsync(Build(e))).StatusCode.Should().Be(HttpStatusCode.Unauthorized, e.Path);

        using var buyer = await TaxonomyTestKit.LoginAsync(_factory, "buyer@mechware.com.bd", "BuyerPass#2026!", null);
        using var seller = await TaxonomyTestKit.LoginAsync(_factory, "seller.alpha@mechware.com.bd", "SellerAlpha#2026!", null);
        using var support = await TaxonomyTestKit.StaffAsync(_factory, Permissions.Roles.Support);
        using var finance = await TaxonomyTestKit.StaffAsync(_factory, Permissions.Roles.Finance);
        foreach (var client in new[] { buyer, seller, support, finance })
            foreach (var e in endpoints) (await client.SendAsync(Build(e))).StatusCode.Should().Be(HttpStatusCode.Forbidden, e.Path);

        await using var db = TaxonomyTestKit.Db(_factory);
        (await db.AuditLogs.CountAsync(a => a.Action.StartsWith("catalog.category.") || a.Action.StartsWith("catalog.brand."))).Should().Be(0);
    }

    [PostgresFact]
    public async Task Create_MakesTheSlugFromTheEnglishName_FilesUnderTheParent_AppendsToSiblings_AndShowsInThePickerAtOnce()
    {
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var root = await TaxonomyTestKit.DataOf(await admin.PostAsJsonAsync(Base, new
        {
            nameEn = $"Water Pumps {_sfx}",
            nameBn = "পানির পাম্প",
            descriptionEn = " Centrifugal and submersible. ",
            descriptionBn = "সেন্ট্রিফিউগাল"
        }), HttpStatusCode.Created);
        root.GetProperty("slug").GetString().Should().Be($"water-pumps-{_sfx}");
        root.GetProperty("path").GetString().Should().Be($"water-pumps-{_sfx}");
        root.GetProperty("depth").GetInt32().Should().Be(0);
        root.GetProperty("nameBn").GetString().Should().Be("পানির পাম্প");
        root.GetProperty("descriptionEn").GetString().Should().Be("Centrifugal and submersible.");
        root.GetProperty("isHidden").GetBoolean().Should().BeFalse();
        root.GetProperty("productCount").GetInt32().Should().Be(0);

        var first = await CreateAsync(admin, $"Booster {_sfx}", Id(root));
        var second = await CreateAsync(admin, $"Borehole {_sfx}", Id(root));
        first.GetProperty("path").GetString().Should().Be($"water-pumps-{_sfx}.booster-{_sfx}");
        first.GetProperty("depth").GetInt32().Should().Be(1);
        second.GetProperty("sortOrder").GetInt32().Should().BeGreaterThan(first.GetProperty("sortOrder").GetInt32());

        // The same English name again gets a numbered slug; an explicit slug that is taken is refused.
        var again = await CreateAsync(admin, $"Water Pumps {_sfx}");
        again.GetProperty("slug").GetString().Should().Be($"water-pumps-{_sfx}-2");
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync(Base, new { nameEn = "Other", nameBn = "অন্য", slug = $"water-pumps-{_sfx}" }),
            HttpStatusCode.Conflict, "SLUG_IN_USE");
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync(Base, new { nameEn = "Other", nameBn = "অন্য", slug = "Bad Slug!" }),
            HttpStatusCode.BadRequest, "slug");
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync(Base, new { nameEn = "Only English" }), HttpStatusCode.BadRequest, "nameBn");
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync(Base, new { nameEn = "Orphan", nameBn = "অনাথ", parentId = Guid.NewGuid() }),
            HttpStatusCode.BadRequest, "parentId");

        var tree = await NodeAsync(admin, Id(root));
        tree.GetProperty("children").EnumerateArray().Select(c => c.GetProperty("id").GetGuid()).Should().Equal(Id(first), Id(second));

        var picker = await TaxonomyTestKit.DataOf(await admin.GetAsync($"/api/v1/admin/categories?q=booster-{_sfx}"));
        picker.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetGuid()).Should().Contain(Id(first));

        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.category.created", Id(root))).Should().Be(1);
        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.category.created", Id(second))).Should().Be(1);
    }

    [PostgresAndRedisFact]
    public async Task Rename_WithANewSlug_KeepsTheOldSlugRedirecting_RewritesChildPaths_ReindexesProducts_AndAStaleVersionIs409()
    {
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var parent = await CreateAsync(admin, $"Valves {_sfx}");
        var child = await CreateAsync(admin, $"Ball {_sfx}", Id(parent));
        var (product, _) = await TaxonomyTestKit.ProductAsync(_factory, Id(child));
        var eventsBefore = await TaxonomyTestKit.ReindexEventsAsync(_factory, product);

        var renamed = await TaxonomyTestKit.DataOf(await admin.PutAsJsonAsync($"{Base}/{Id(parent)}", new
        {
            nameEn = $"Industrial Valves {_sfx}",
            nameBn = "শিল্প ভালভ",
            slug = $"industrial-valves-{_sfx}",
            expectedVersion = Version(parent)
        }));
        renamed.GetProperty("nameEn").GetString().Should().Be($"Industrial Valves {_sfx}");
        renamed.GetProperty("slug").GetString().Should().Be($"industrial-valves-{_sfx}");
        Version(renamed).Should().NotBe(Version(parent));

        var childNow = await NodeAsync(admin, Id(child));
        childNow.GetProperty("path").GetString().Should().Be($"industrial-valves-{_sfx}.ball-{_sfx}");
        (await TaxonomyTestKit.ReindexEventsAsync(_factory, product)).Should().BeGreaterThan(eventsBefore);
        (await TaxonomyTestKit.SearchDocumentAsync(_factory, product)).CategoryPath.Should().Equal($"industrial-valves-{_sfx}", $"ball-{_sfx}");

        // The old address keeps working: the storefront answers with a permanent redirect to the new one.
        using var guest = _factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        var old = await guest.GetAsync($"/api/v1/storefront/categories/valves-{_sfx}/products");
        old.StatusCode.Should().Be(HttpStatusCode.MovedPermanently);
        old.Headers.Location!.ToString().Should().Contain($"/categories/industrial-valves-{_sfx}/products");

        await TaxonomyTestKit.Refused(await admin.PutAsJsonAsync($"{Base}/{Id(parent)}", new { nameEn = "Late", nameBn = "দেরি", expectedVersion = Version(parent) }),
            HttpStatusCode.Conflict, "CATEGORY_STALE");
        await TaxonomyTestKit.Refused(await admin.PutAsJsonAsync($"{Base}/{Id(child)}", new { nameEn = "Taken", nameBn = "নেওয়া", slug = $"industrial-valves-{_sfx}", expectedVersion = Version(childNow) }),
            HttpStatusCode.Conflict, "SLUG_IN_USE");
        await TaxonomyTestKit.Refused(await admin.PutAsJsonAsync($"{Base}/{Id(child)}", new { nameEn = "No version", nameBn = "সংস্করণ নেই" }),
            HttpStatusCode.BadRequest, "expectedVersion");
        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.category.updated", Id(parent))).Should().Be(1);
    }

    [PostgresFact]
    public async Task Move_RewritesTheWholeSubtree_RefusesCyclesAndTooDeepTrees_AndReindexesTheProductsUnderIt()
    {
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var a = await CreateAsync(admin, $"Motors {_sfx}");
        var a1 = await CreateAsync(admin, $"AC {_sfx}", Id(a));
        var a11 = await CreateAsync(admin, $"Three Phase {_sfx}", Id(a1));
        var b = await CreateAsync(admin, $"Drives {_sfx}");
        var (product, _) = await TaxonomyTestKit.ProductAsync(_factory, Id(a11));
        var eventsBefore = await TaxonomyTestKit.ReindexEventsAsync(_factory, product);

        // Too deep: B (depth 0) under A11 (depth 2) would be level 4.
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync($"{Base}/{Id(b)}/move", new { parentId = Id(a11), expectedVersion = Version(b) }),
            HttpStatusCode.BadRequest, "levels");
        // A cycle: A under its own grandchild.
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync($"{Base}/{Id(a)}/move", new { parentId = Id(a11), expectedVersion = Version(a) }),
            HttpStatusCode.BadRequest, "own subcategories");
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync($"{Base}/{Id(a)}/move", new { parentId = Id(a), expectedVersion = Version(a) }),
            HttpStatusCode.BadRequest, "under itself");

        var moved = await TaxonomyTestKit.DataOf(await admin.PostAsJsonAsync($"{Base}/{Id(a1)}/move", new { parentId = Id(b), expectedVersion = Version(a1) }));
        moved.GetProperty("parentId").GetGuid().Should().Be(Id(b));
        moved.GetProperty("path").GetString().Should().Be($"drives-{_sfx}.ac-{_sfx}");
        var grandchild = await NodeAsync(admin, Id(a11));
        grandchild.GetProperty("path").GetString().Should().Be($"drives-{_sfx}.ac-{_sfx}.three-phase-{_sfx}");
        grandchild.GetProperty("depth").GetInt32().Should().Be(2);
        (await NodeAsync(admin, Id(b))).GetProperty("totalProductCount").GetInt32().Should().Be(1);
        (await NodeAsync(admin, Id(a))).GetProperty("totalProductCount").GetInt32().Should().Be(0);

        await using (var db = TaxonomyTestKit.Db(_factory))
        {
            var stored = await db.Categories.AsNoTracking().SingleAsync(c => c.Id == Id(a11));
            stored.MaterializedPath.Should().Be($"root.drives-{_sfx}.ac-{_sfx}.three-phase-{_sfx}");
            stored.Depth.Should().Be(2);
        }

        (await TaxonomyTestKit.ReindexEventsAsync(_factory, product)).Should().BeGreaterThan(eventsBefore);
        (await TaxonomyTestKit.SearchDocumentAsync(_factory, product)).CategoryPath.Should().Equal($"drives-{_sfx}", $"ac-{_sfx}", $"three-phase-{_sfx}");

        // Moving a node to the top level, and a stale move.
        var top = await TaxonomyTestKit.DataOf(await admin.PostAsJsonAsync($"{Base}/{Id(a11)}/move", new { parentId = (Guid?)null, expectedVersion = Version(grandchild) }));
        top.GetProperty("depth").GetInt32().Should().Be(0);
        top.GetProperty("path").GetString().Should().Be($"three-phase-{_sfx}");
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync($"{Base}/{Id(a11)}/move", new { parentId = Id(a), expectedVersion = Version(grandchild) }),
            HttpStatusCode.Conflict, "CATEGORY_STALE");
        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.category.moved", Id(a1))).Should().Be(1);
        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.category.moved", Id(a11))).Should().Be(1);
    }

    [PostgresFact]
    public async Task Reorder_SetsTheSiblingOrder_AndRefusesAListThatIsNotTheCurrentSet()
    {
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var parent = await CreateAsync(admin, $"Bearings {_sfx}");
        var c1 = Id(await CreateAsync(admin, $"Ball Bearings {_sfx}", Id(parent)));
        var c2 = Id(await CreateAsync(admin, $"Roller Bearings {_sfx}", Id(parent)));
        var c3 = Id(await CreateAsync(admin, $"Housings {_sfx}", Id(parent)));

        (await admin.PostAsJsonAsync($"{Base}/reorder", new { parentId = Id(parent), orderedIds = new[] { c3, c1, c2 } })).StatusCode.Should().Be(HttpStatusCode.OK);
        (await NodeAsync(admin, Id(parent))).GetProperty("children").EnumerateArray().Select(c => c.GetProperty("id").GetGuid()).Should().Equal(c3, c1, c2);

        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync($"{Base}/reorder", new { parentId = Id(parent), orderedIds = new[] { c1, c2 } }),
            HttpStatusCode.Conflict, "CATEGORY_STALE");
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync($"{Base}/reorder", new { parentId = Id(parent), orderedIds = new[] { c1, c1, c2 } }),
            HttpStatusCode.BadRequest, "twice");
        (await NodeAsync(admin, Id(parent))).GetProperty("children").EnumerateArray().Select(c => c.GetProperty("id").GetGuid()).Should().Equal(c3, c1, c2);
        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.category.reordered", Id(parent))).Should().Be(1);
    }

    [PostgresAndRedisFact]
    public async Task Hide_TakesTheSubtreeOutOfMenusPagesAndFacets_KeepsTheProductOnSale_AndShowBringsItBack()
    {
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var parent = await CreateAsync(admin, $"Seasonal {_sfx}");
        var child = await CreateAsync(admin, $"Fans {_sfx}", Id(parent));
        var (product, productSlug) = await TaxonomyTestKit.ProductAsync(_factory, Id(child));
        using var guest = _factory.CreateClient();
        (await guest.GetAsync($"/api/v1/storefront/categories/fans-{_sfx}/products")).StatusCode.Should().Be(HttpStatusCode.OK);
        (await guest.GetStringAsync("/api/v1/storefront/categories")).Should().Contain($"seasonal-{_sfx}");

        var hidden = await TaxonomyTestKit.DataOf(await admin.PostAsJsonAsync($"{Base}/{Id(parent)}/hide", new { expectedVersion = Version(parent) }));
        hidden.GetProperty("isHidden").GetBoolean().Should().BeTrue();
        var childNode = await NodeAsync(admin, Id(child));
        childNode.GetProperty("isHidden").GetBoolean().Should().BeFalse();
        childNode.GetProperty("hiddenByParent").GetBoolean().Should().BeTrue();

        (await guest.GetStringAsync("/api/v1/storefront/categories")).Should().NotContain($"seasonal-{_sfx}").And.NotContain($"fans-{_sfx}");
        (await guest.GetAsync($"/api/v1/storefront/categories/fans-{_sfx}/products")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await guest.GetAsync($"/api/v1/storefront/categories/seasonal-{_sfx}/products")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await guest.GetAsync($"/api/v1/storefront/products/{productSlug}")).StatusCode.Should().Be(HttpStatusCode.OK, "the product stays on sale");
        (await TaxonomyTestKit.SearchDocumentAsync(_factory, product)).CategoryPath.Should().BeEmpty("a hidden category is no facet");
        (await TaxonomyTestKit.ReindexEventsAsync(_factory, product)).Should().BeGreaterThan(0);

        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync($"{Base}/{Id(parent)}/show", new { expectedVersion = Version(parent) }),
            HttpStatusCode.Conflict, "CATEGORY_STALE");
        var shown = await TaxonomyTestKit.DataOf(await admin.PostAsJsonAsync($"{Base}/{Id(parent)}/show", new { expectedVersion = Version(hidden) }));
        shown.GetProperty("isHidden").GetBoolean().Should().BeFalse();
        (await guest.GetStringAsync("/api/v1/storefront/categories")).Should().Contain($"fans-{_sfx}");
        (await guest.GetAsync($"/api/v1/storefront/categories/fans-{_sfx}/products")).StatusCode.Should().Be(HttpStatusCode.OK);
        (await TaxonomyTestKit.SearchDocumentAsync(_factory, product)).CategoryPath.Should().Equal($"seasonal-{_sfx}", $"fans-{_sfx}");

        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.category.hidden", Id(parent))).Should().Be(1);
        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.category.shown", Id(parent))).Should().Be(1);
    }

    [PostgresFact]
    public async Task Delete_RefusesAParentAUsedCategoryAndAStaleVersion_AndDeletesAnEmptyOne()
    {
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var parent = await CreateAsync(admin, $"Tools {_sfx}");
        var withProduct = await CreateAsync(admin, $"Spanners {_sfx}", Id(parent));
        var withFloor = await CreateAsync(admin, $"Sockets {_sfx}");
        var empty = await CreateAsync(admin, $"Empty {_sfx}");
        await TaxonomyTestKit.ProductAsync(_factory, Id(withProduct));
        await using (var db = TaxonomyTestKit.Db(_factory))
        {
            db.MarginFloors.Add(MarginFloor.Create(Guid.NewGuid(), MarginFloorScope.Category, null, Id(withFloor), 12m, await TaxonomyTestKit.AdminIdAsync(_factory), DateTime.UtcNow));
            await db.SaveChangesAsync();
        }

        await TaxonomyTestKit.Refused(await admin.DeleteAsync($"{Base}/{Id(parent)}?expectedVersion={Version(parent)}"), HttpStatusCode.Conflict, "CATEGORY_HAS_CHILDREN");
        await TaxonomyTestKit.Refused(await admin.DeleteAsync($"{Base}/{Id(withProduct)}?expectedVersion={Version(withProduct)}"), HttpStatusCode.Conflict, "CATEGORY_HAS_PRODUCTS");
        await TaxonomyTestKit.Refused(await admin.DeleteAsync($"{Base}/{Id(withFloor)}?expectedVersion={Version(withFloor)}"), HttpStatusCode.Conflict, "CATEGORY_IN_USE");
        await TaxonomyTestKit.Refused(await admin.DeleteAsync($"{Base}/{Id(empty)}?expectedVersion={Version(empty) + 1}"), HttpStatusCode.Conflict, "CATEGORY_STALE");
        (await admin.DeleteAsync($"{Base}/{Guid.NewGuid()}?expectedVersion=1")).StatusCode.Should().Be(HttpStatusCode.NotFound);

        (await admin.DeleteAsync($"{Base}/{Id(empty)}?expectedVersion={Version(empty)}")).StatusCode.Should().Be(HttpStatusCode.NoContent);
        await using (var db = TaxonomyTestKit.Db(_factory))
        {
            (await db.Categories.AnyAsync(c => c.Id == Id(empty))).Should().BeFalse();
            (await db.Categories.CountAsync(c => c.Id == Id(parent) || c.Id == Id(withProduct) || c.Id == Id(withFloor))).Should().Be(3);
        }

        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.category.deleted", Id(empty))).Should().Be(1);
        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.category.deleted", Id(parent))).Should().Be(0);
    }
}
