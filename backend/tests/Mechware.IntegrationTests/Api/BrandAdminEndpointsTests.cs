using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Mechware.Domain.Catalog;
using Mechware.Domain.Pricing.PriceLists;
using Mechware.IntegrationTests.Support;

namespace Mechware.IntegrationTests.Api;

/// <summary>C1.8: staff brand management through the real API on PostgreSQL (and Redis for the storefront brand list).</summary>
public sealed class BrandAdminEndpointsTests : IDisposable
{
    private const string Base = "/api/v1/admin/catalog/brands";
    private readonly DbBackedFactory _factory = TaxonomyTestKit.Factory(redisDatabase: 14);
    private readonly string _sfx = Guid.NewGuid().ToString("N")[..6];

    public void Dispose() => _factory.Dispose();

    private static Guid Id(JsonElement row) => row.GetProperty("id").GetGuid();
    private static long Version(JsonElement row) => row.GetProperty("rowVersion").GetInt64();

    private async Task<JsonElement> CreateAsync(HttpClient admin, string name, string? website = null, string? slug = null) =>
        await TaxonomyTestKit.DataOf(await admin.PostAsJsonAsync(Base, new { name, slug, websiteUrl = website }), HttpStatusCode.Created);

    private async Task<Guid> CategoryAsync()
    {
        await using var db = TaxonomyTestKit.Db(_factory);
        var category = Category.CreateRoot(Guid.NewGuid(), "Brand test", "ব্র্যান্ড টেস্ট", $"brand-test-{Guid.NewGuid():N}"[..20]);
        db.Categories.Add(category);
        await db.SaveChangesAsync();
        return category.Id;
    }

    private async Task<JsonElement> RowAsync(HttpClient admin, Guid id, string q)
    {
        var page = await TaxonomyTestKit.DataOf(await admin.GetAsync($"{Base}?q={q}"));
        return page.GetProperty("items").EnumerateArray().Single(r => r.GetProperty("id").GetGuid() == id);
    }

    [PostgresFact]
    public async Task Create_NormalisesTheWebsite_RefusesDuplicateNamesAndSlugs_ListsWithCounts_AndShowsInThePickerAtOnce()
    {
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var brand = await TaxonomyTestKit.DataOf(await admin.PostAsJsonAsync(Base, new
        {
            name = $"Acme Pumps {_sfx}",
            websiteUrl = "acme-pumps.example.com",
            descriptionEn = "German pumps.",
            descriptionBn = "জার্মান পাম্প।"
        }), HttpStatusCode.Created);
        brand.GetProperty("slug").GetString().Should().Be($"acme-pumps-{_sfx}");
        brand.GetProperty("websiteUrl").GetString().Should().Be("https://acme-pumps.example.com");
        brand.GetProperty("descriptionBn").GetString().Should().Be("জার্মান পাম্প।");
        brand.GetProperty("isHidden").GetBoolean().Should().BeFalse();
        brand.GetProperty("productCount").GetInt32().Should().Be(0);

        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync(Base, new { name = $"ACME PUMPS {_sfx}" }), HttpStatusCode.Conflict, "BRAND_NAME_IN_USE");
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync(Base, new { name = $"Other {_sfx}", slug = $"acme-pumps-{_sfx}" }), HttpStatusCode.Conflict, "SLUG_IN_USE");
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync(Base, new { name = $"Plain {_sfx}", websiteUrl = "http://plain.example.com" }), HttpStatusCode.BadRequest, "websiteUrl");
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync(Base, new { name = "  " }), HttpStatusCode.BadRequest, "name");

        await TaxonomyTestKit.ProductAsync(_factory, await CategoryAsync(), Id(brand));
        var row = await RowAsync(admin, Id(brand), $"pumps-{_sfx}");
        row.GetProperty("productCount").GetInt32().Should().Be(1);
        var picker = await TaxonomyTestKit.DataOf(await admin.GetAsync($"/api/v1/admin/brands?q=acme-pumps-{_sfx}"));
        picker.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("id").GetGuid()).Should().Contain(Id(brand));
        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.brand.created", Id(brand))).Should().Be(1);
    }

    [PostgresFact]
    public async Task Update_RenamesAndReindexesTheBrandsProducts_RefusesAStaleVersionAndATakenName()
    {
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var brand = await CreateAsync(admin, $"Volta {_sfx}");
        var other = await CreateAsync(admin, $"Ampere {_sfx}");
        var (product, _) = await TaxonomyTestKit.ProductAsync(_factory, await CategoryAsync(), Id(brand));
        var eventsBefore = await TaxonomyTestKit.ReindexEventsAsync(_factory, product);

        var updated = await TaxonomyTestKit.DataOf(await admin.PutAsJsonAsync($"{Base}/{Id(brand)}", new
        {
            name = $"Volta Electric {_sfx}",
            slug = $"volta-electric-{_sfx}",
            websiteUrl = "https://volta.example.com",
            expectedVersion = Version(brand)
        }));
        updated.GetProperty("name").GetString().Should().Be($"Volta Electric {_sfx}");
        updated.GetProperty("slug").GetString().Should().Be($"volta-electric-{_sfx}");
        (await TaxonomyTestKit.ReindexEventsAsync(_factory, product)).Should().BeGreaterThan(eventsBefore);
        var doc = await TaxonomyTestKit.SearchDocumentAsync(_factory, product);
        doc.BrandName.Should().Be($"Volta Electric {_sfx}");
        doc.BrandSlug.Should().Be($"volta-electric-{_sfx}");

        await TaxonomyTestKit.Refused(await admin.PutAsJsonAsync($"{Base}/{Id(brand)}", new { name = "Late", expectedVersion = Version(brand) }),
            HttpStatusCode.Conflict, "BRAND_STALE");
        await TaxonomyTestKit.Refused(await admin.PutAsJsonAsync($"{Base}/{Id(other)}", new { name = $"volta electric {_sfx}", expectedVersion = Version(other) }),
            HttpStatusCode.Conflict, "BRAND_NAME_IN_USE");
        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.brand.updated", Id(brand))).Should().Be(1);
    }

    [PostgresAndRedisFact]
    public async Task Hide_TakesTheBrandOutOfTheStorefrontListAndTheSearchFilter_KeepsItsName_AndShowBringsItBack()
    {
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var brand = await CreateAsync(admin, $"Hidden Works {_sfx}");
        var (product, _) = await TaxonomyTestKit.ProductAsync(_factory, await CategoryAsync(), Id(brand));
        using var guest = _factory.CreateClient();

        var hidden = await TaxonomyTestKit.DataOf(await admin.PostAsJsonAsync($"{Base}/{Id(brand)}/hide", new { expectedVersion = Version(brand) }));
        hidden.GetProperty("isHidden").GetBoolean().Should().BeTrue();
        (await guest.GetStringAsync("/api/v1/storefront/brands")).Should().NotContain($"hidden-works-{_sfx}");
        var doc = await TaxonomyTestKit.SearchDocumentAsync(_factory, product);
        doc.BrandSlug.Should().BeEmpty("a hidden brand is no search filter");
        doc.BrandName.Should().Be($"Hidden Works {_sfx}");
        (await TaxonomyTestKit.ReindexEventsAsync(_factory, product)).Should().BeGreaterThan(0);

        var shown = await TaxonomyTestKit.DataOf(await admin.PostAsJsonAsync($"{Base}/{Id(brand)}/show", new { expectedVersion = Version(hidden) }));
        shown.GetProperty("isHidden").GetBoolean().Should().BeFalse();
        (await guest.GetStringAsync("/api/v1/storefront/brands")).Should().Contain($"hidden-works-{_sfx}");
        (await TaxonomyTestKit.SearchDocumentAsync(_factory, product)).BrandSlug.Should().Be($"hidden-works-{_sfx}");
        await TaxonomyTestKit.Refused(await admin.PostAsJsonAsync($"{Base}/{Id(brand)}/hide", new { expectedVersion = Version(brand) }),
            HttpStatusCode.Conflict, "BRAND_STALE");
        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.brand.hidden", Id(brand))).Should().Be(1);
        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.brand.shown", Id(brand))).Should().Be(1);
    }

    [PostgresFact]
    public async Task Delete_RefusesABrandInUse_AndDeletesAnUnusedOne()
    {
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var used = await CreateAsync(admin, $"Used {_sfx}");
        var floored = await CreateAsync(admin, $"Floored {_sfx}");
        var unused = await CreateAsync(admin, $"Unused {_sfx}");
        await TaxonomyTestKit.ProductAsync(_factory, await CategoryAsync(), Id(used));
        await using (var db = TaxonomyTestKit.Db(_factory))
        {
            db.MarginFloors.Add(MarginFloor.Create(Guid.NewGuid(), MarginFloorScope.Brand, Id(floored), null, 9m, await TaxonomyTestKit.AdminIdAsync(_factory), DateTime.UtcNow));
            await db.SaveChangesAsync();
        }

        await TaxonomyTestKit.Refused(await admin.DeleteAsync($"{Base}/{Id(used)}?expectedVersion={Version(used)}"), HttpStatusCode.Conflict, "BRAND_IN_USE");
        await TaxonomyTestKit.Refused(await admin.DeleteAsync($"{Base}/{Id(floored)}?expectedVersion={Version(floored)}"), HttpStatusCode.Conflict, "margin floor");
        await TaxonomyTestKit.Refused(await admin.DeleteAsync($"{Base}/{Id(unused)}?expectedVersion={Version(unused) + 1}"), HttpStatusCode.Conflict, "BRAND_STALE");
        await TaxonomyTestKit.Refused(await admin.DeleteAsync($"{Base}/{Id(unused)}"), HttpStatusCode.BadRequest, "expectedVersion");

        (await admin.DeleteAsync($"{Base}/{Id(unused)}?expectedVersion={Version(unused)}")).StatusCode.Should().Be(HttpStatusCode.NoContent);
        await using (var db = TaxonomyTestKit.Db(_factory))
        {
            (await db.Brands.AnyAsync(b => b.Id == Id(unused))).Should().BeFalse();
            (await db.Brands.CountAsync(b => b.Id == Id(used) || b.Id == Id(floored))).Should().Be(2);
        }

        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.brand.deleted", Id(unused))).Should().Be(1);
    }
}
