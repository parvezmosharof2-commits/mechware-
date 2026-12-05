using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Mechware.Domain.Catalog;
using Mechware.Domain.Identity;
using Mechware.Domain.Sellers;
using Mechware.IntegrationTests.Support;

namespace Mechware.IntegrationTests.Api;

/// <summary>C1.9: staff create one draft product (first SKU) with the CSV import's rules, through the real API on PostgreSQL.</summary>
public sealed class ProductCreateEndpointsTests : IDisposable
{
    private const string Base = "/api/v1/admin/products";
    private readonly DbBackedFactory _factory = TaxonomyTestKit.Factory(redisDatabase: 12);
    private readonly string _sfx = Guid.NewGuid().ToString("N")[..6];
    private Guid _sellerId, _pendingSellerId, _categoryId, _brandId;

    public void Dispose() => _factory.Dispose();

    private async Task SeedAsync()
    {
        _factory.CreateClient().Dispose();
        await using var db = TaxonomyTestKit.Db(_factory);
        var owner = User.Create($"np-{_sfx}@example.test", null, null, "New Product Seller");
        var pendingOwner = User.Create($"np-pending-{_sfx}@example.test", null, null, "Pending Seller");
        var seller = new Seller(Guid.NewGuid(), owner.Id, $"NP Seller {_sfx}", $"np-seller-{_sfx}", null, null, null, 4.5m, 10, 99m, DateTime.UtcNow);
        seller.Approve(DateTime.UtcNow);
        var pending = new Seller(Guid.NewGuid(), pendingOwner.Id, $"NP Pending {_sfx}", $"np-pending-{_sfx}", null, null, null, 4.5m, 10, 99m, DateTime.UtcNow);
        var category = Category.CreateRoot(Guid.NewGuid(), "NP category", "এনপি বিভাগ", $"np-cat-{_sfx}");
        var brand = new Brand(Guid.NewGuid(), $"NP Brand {_sfx}", $"np-brand-{_sfx}", null, false);
        db.Users.AddRange(owner, pendingOwner);
        db.Sellers.AddRange(seller, pending);
        db.Categories.Add(category);
        db.Brands.Add(brand);
        await db.SaveChangesAsync();
        (_sellerId, _pendingSellerId, _categoryId, _brandId) = (seller.Id, pending.Id, category.Id, brand.Id);
    }

    private Dictionary<string, object?> Body(string n = "1") => new()
    {
        ["titleEn"] = $"Contactor {_sfx} {n}",
        ["titleBn"] = $"কন্টাক্টর {n}",
        ["categoryId"] = _categoryId,
        ["brandId"] = _brandId,
        ["sellerId"] = _sellerId,
        ["sku"] = $"np-{_sfx}-{n}",
        ["manufacturerPartNumber"] = $"LC1-{_sfx}-{n}",
        ["priceBdt"] = 1250.50m,
        ["minOrderQty"] = 4,
        ["packSize"] = 2
    };

    private static Task<HttpResponseMessage> PostAsync(HttpClient client, object body, string? key = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, Base) { Content = JsonContent.Create(body) };
        if (key != "") request.Headers.Add("Idempotency-Key", key ?? Guid.NewGuid().ToString());
        return client.SendAsync(request);
    }

    private static async Task<IReadOnlyList<string>> RefusedFieldsAsync(HttpResponseMessage response)
    {
        string raw = await response.Content.ReadAsStringAsync();
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest, raw);
        using var doc = JsonDocument.Parse(raw);
        return [.. doc.RootElement.GetProperty("error").GetProperty("details").EnumerateArray().Select(d => d.GetProperty("field").GetString()!)];
    }

    private async Task<int> ProductCountAsync()
    {
        await using var db = TaxonomyTestKit.Db(_factory);
        return await db.Products.CountAsync(p => p.SellerId == _sellerId || p.SellerId == _pendingSellerId);
    }

    [PostgresFact]
    public async Task Anonymous_Gets401_AndBuyerSellerSupportFinanceAndModerator_Get403_AndNothingIsWritten()
    {
        await SeedAsync();
        using var anonymous = _factory.CreateClient();
        (await PostAsync(anonymous, Body())).StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        using var buyer = await TaxonomyTestKit.LoginAsync(_factory, "buyer@mechware.com.bd", "BuyerPass#2026!", null);
        using var seller = await TaxonomyTestKit.LoginAsync(_factory, "seller.alpha@mechware.com.bd", "SellerAlpha#2026!", null);
        using var support = await TaxonomyTestKit.StaffAsync(_factory, Permissions.Roles.Support);
        using var finance = await TaxonomyTestKit.StaffAsync(_factory, Permissions.Roles.Finance);
        using var moderator = await TaxonomyTestKit.StaffAsync(_factory, Permissions.Roles.Moderator);
        foreach (var client in new[] { buyer, seller, support, finance, moderator })
            (await PostAsync(client, Body())).StatusCode.Should().Be(HttpStatusCode.Forbidden);

        (await ProductCountAsync()).Should().Be(0);
        await using var db = TaxonomyTestKit.Db(_factory);
        (await db.AuditLogs.CountAsync(a => a.Action == "catalog.product.created")).Should().Be(0);
    }

    [PostgresAndRedisFact]
    public async Task Create_MakesADraftWithItsFirstSku_AutoSlug_Audit_AndSearchEvent_AndItIsNotPublic()
    {
        await SeedAsync();
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var body = Body();
        body["titleEn"] = $"  Contactor {_sfx} 1 ";
        var created = await TaxonomyTestKit.DataOf(await PostAsync(admin, body), HttpStatusCode.Created);
        var id = created.GetProperty("id").GetGuid();
        created.GetProperty("slug").GetString().Should().Be($"contactor-{_sfx}-1");
        created.GetProperty("replayed").GetBoolean().Should().BeFalse();

        var detail = await TaxonomyTestKit.DataOf(await admin.GetAsync($"{Base}/{id}"));
        detail.GetProperty("status").GetString().Should().Be("draft");
        detail.GetProperty("titleEn").GetString().Should().Be($"Contactor {_sfx} 1");
        detail.GetProperty("titleBn").GetString().Should().Be("কন্টাক্টর 1");
        detail.GetProperty("sellerId").GetGuid().Should().Be(_sellerId);
        detail.GetProperty("brandId").GetGuid().Should().Be(_brandId);
        detail.GetProperty("categoryId").GetGuid().Should().Be(_categoryId);
        detail.GetProperty("supplyStatus").GetString().Should().Be("active");
        var variant = detail.GetProperty("variants").EnumerateArray().Single();
        variant.GetProperty("id").GetGuid().Should().Be(created.GetProperty("variantId").GetGuid());
        variant.GetProperty("sku").GetString().Should().Be($"NP-{_sfx.ToUpperInvariant()}-1");
        variant.GetProperty("manufacturerPartNumber").GetString().Should().Be($"LC1-{_sfx}-1");
        variant.GetProperty("priceMinor").GetInt64().Should().Be(125_050);
        (variant.GetProperty("minOrderQty").GetInt32(), variant.GetProperty("packSize").GetInt32()).Should().Be((4, 2));
        variant.GetProperty("isDefault").GetBoolean().Should().BeTrue();

        await using (var db = TaxonomyTestKit.Db(_factory))
        {
            var stored = await db.ProductVariants.AsNoTracking().SingleAsync(v => v.ProductId == id);
            stored.PartNumberKey.Should().Be(PartNumbers.Normalise($"LC1-{_sfx}-1"));
        }

        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.product.created", id)).Should().Be(1);
        (await TaxonomyTestKit.ReindexEventsAsync(_factory, id)).Should().BeGreaterThan(0, "a new SKU queues the search reindex, as an imported one does");

        using var guest = _factory.CreateClient();
        (await guest.GetAsync($"/api/v1/storefront/products/{created.GetProperty("slug").GetString()}")).StatusCode
            .Should().Be(HttpStatusCode.NotFound, "a draft is not public until it is published");

        // The same English title again gets "-2"; an explicit slug is kept as typed; an obsolete one keeps its supply status.
        var second = Body("2");
        second["titleEn"] = $"Contactor {_sfx} 1";
        (await TaxonomyTestKit.DataOf(await PostAsync(admin, second), HttpStatusCode.Created)).GetProperty("slug").GetString().Should().Be($"contactor-{_sfx}-1-2");
        var third = Body("3");
        third["slug"] = $"my-own-{_sfx}";
        third["supplyStatus"] = "Obsolete";
        third.Remove("brandId");
        third.Remove("minOrderQty");
        third.Remove("packSize");
        var made = await TaxonomyTestKit.DataOf(await PostAsync(admin, third), HttpStatusCode.Created);
        made.GetProperty("slug").GetString().Should().Be($"my-own-{_sfx}");
        var thirdDetail = await TaxonomyTestKit.DataOf(await admin.GetAsync($"{Base}/{made.GetProperty("id").GetGuid()}"));
        thirdDetail.GetProperty("supplyStatus").GetString().Should().Be("obsolete");
        thirdDetail.GetProperty("brandId").ValueKind.Should().Be(JsonValueKind.Null);
        thirdDetail.GetProperty("variants")[0].GetProperty("minOrderQty").GetInt32().Should().Be(1);
    }

    [PostgresFact]
    public async Task Every_refused_field_is_named_and_nothing_is_written()
    {
        await SeedAsync();
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        (await TaxonomyTestKit.DataOf(await PostAsync(admin, Body("taken")), HttpStatusCode.Created)).GetProperty("slug").GetString().Should().NotBeNull();
        int before = await ProductCountAsync();

        (string Field, object? Value, string Expected)[] cases =
        [
            ("titleEn", null, "titleEn"),
            ("titleEn", "   ", "titleEn"),
            ("titleEn", new string('a', 256), "titleEn"),
            ("titleEn", "=HYPERLINK(\"x\")", "titleEn"),
            ("titleBn", null, "titleBn"),
            ("titleBn", new string('ক', 256), "titleBn"),
            ("slug", "Bad Slug!", "slug"),
            ("slug", $"contactor-{_sfx}-taken", "slug"),
            ("categoryId", null, "categoryId"),
            ("categoryId", Guid.NewGuid(), "categoryId"),
            ("brandId", Guid.NewGuid(), "brandId"),
            ("sellerId", null, "sellerId"),
            ("sellerId", Guid.NewGuid(), "sellerId"),
            ("sku", null, "sku"),
            ("sku", "HAS SPACE", "sku"),
            ("sku", new string('S', 101), "sku"),
            ("manufacturerPartNumber", null, "manufacturerPartNumber"),
            ("manufacturerPartNumber", "#", "manufacturerPartNumber"),
            ("manufacturerPartNumber", new string('P', 65), "manufacturerPartNumber"),
            ("priceBdt", null, "priceBdt"),
            ("priceBdt", 0m, "priceBdt"),
            ("priceBdt", -5m, "priceBdt"),
            ("priceBdt", 12.345m, "priceBdt"),
            ("priceBdt", 1_000_000_000_000m, "priceBdt"),
            ("minOrderQty", 0, "minOrderQty"),
            ("minOrderQty", 5, "minOrderQty"),          // pack size 2: not a whole number of packs
            ("packSize", 0, "packSize"),
            ("supplyStatus", "discontinued", "supplyStatus")
        ];
        foreach (var (field, value, expected) in cases)
        {
            var body = Body("x");
            body[field] = value;
            (await RefusedFieldsAsync(await PostAsync(admin, body))).Should().Contain(expected, $"{field} = {value}");
        }

        var pendingSeller = Body("p");
        pendingSeller["sellerId"] = _pendingSellerId;
        (await RefusedFieldsAsync(await PostAsync(admin, pendingSeller))).Should().Equal("sellerId");
        var noLatin = Body("bn");
        noLatin["titleEn"] = "কন্টাক্টর";
        (await RefusedFieldsAsync(await PostAsync(admin, noLatin))).Should().Equal("slug");
        (await RefusedFieldsAsync(await PostAsync(admin, Body("k"), key: ""))).Should().Equal("Idempotency-Key");
        (await RefusedFieldsAsync(await PostAsync(admin, Body("k"), key: "short"))).Should().Equal("Idempotency-Key");

        var many = await RefusedFieldsAsync(await PostAsync(admin, new { titleEn = "Only English" }));
        many.Should().Contain(["titleBn", "categoryId", "sellerId", "sku", "manufacturerPartNumber", "priceBdt"]).And.OnlyHaveUniqueItems();

        (await ProductCountAsync()).Should().Be(before);
    }

    [PostgresFact]
    public async Task A_sku_or_part_number_already_in_the_catalogue_is_refused_even_spelt_differently()
    {
        await SeedAsync();
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var first = await TaxonomyTestKit.DataOf(await PostAsync(admin, Body("1")), HttpStatusCode.Created);
        var slug = first.GetProperty("slug").GetString();

        var sameSku = Body("2");
        sameSku["sku"] = $"NP-{_sfx.ToUpperInvariant()}-1";
        var skuFields = await PostAsync(admin, sameSku);
        string skuRaw = await skuFields.Content.ReadAsStringAsync();
        skuRaw.Should().Contain("\"field\":\"sku\"").And.Contain(slug);

        var samePart = Body("3");
        samePart["manufacturerPartNumber"] = $"lc1 {_sfx} 1";   // the same part once spaces, hyphens and case are ignored
        (await RefusedFieldsAsync(await PostAsync(admin, samePart))).Should().Equal("manufacturerPartNumber");

        var both = Body("1");
        both["titleEn"] = $"Another {_sfx}";
        (await RefusedFieldsAsync(await PostAsync(admin, both))).Should().BeEquivalentTo(["sku", "manufacturerPartNumber"]);
        (await ProductCountAsync()).Should().Be(1);
    }

    [PostgresFact]
    public async Task The_same_Idempotency_Key_and_body_replays_the_first_product_and_another_body_is_409()
    {
        await SeedAsync();
        using var admin = await TaxonomyTestKit.AdminAsync(_factory);
        var key = $"np-{Guid.NewGuid():N}";

        // A double click: two identical requests at once make one product.
        var responses = await Task.WhenAll(PostAsync(admin, Body(), key), PostAsync(admin, Body(), key));
        responses.Select(r => r.StatusCode).Should().BeEquivalentTo([HttpStatusCode.Created, HttpStatusCode.OK]);
        var ids = new List<Guid>();
        foreach (var r in responses)
        {
            using var doc = JsonDocument.Parse(await r.Content.ReadAsStringAsync());
            ids.Add(doc.RootElement.GetProperty("data").GetProperty("id").GetGuid());
        }

        ids.Distinct().Should().ContainSingle();
        var replay = await TaxonomyTestKit.DataOf(await PostAsync(admin, Body(), key));
        replay.GetProperty("id").GetGuid().Should().Be(ids[0]);
        replay.GetProperty("replayed").GetBoolean().Should().BeTrue();

        var other = Body();
        other["priceBdt"] = 999m;
        await TaxonomyTestKit.Refused(await PostAsync(admin, other, key), HttpStatusCode.Conflict, "IDEMPOTENCY_KEY_REUSED");

        // Another staff member's identical key is theirs: it is a new request (and refused only because the SKU now exists).
        using var catalogue = await TaxonomyTestKit.StaffAsync(_factory, Permissions.Roles.Admin);
        (await RefusedFieldsAsync(await PostAsync(catalogue, Body(), key))).Should().Contain("sku");

        (await ProductCountAsync()).Should().Be(1);
        (await TaxonomyTestKit.AuditRowsAsync(_factory, "catalog.product.created", ids[0])).Should().Be(1);
    }
}
