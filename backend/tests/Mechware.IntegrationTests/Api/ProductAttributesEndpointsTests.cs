using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Mechware.Domain.Catalog;
using Mechware.Infrastructure.Identity;
using Mechware.Infrastructure.Persistence;
using Mechware.Infrastructure.Persistence.Outbox;
using Mechware.IntegrationTests.Identity;
using Mechware.IntegrationTests.Support;

namespace Mechware.IntegrationTests.Api;

/// <summary>C1.7 part 4: staff replace a product's attributes against real PostgreSQL.</summary>
public sealed class ProductAttributesEndpointsTests : IDisposable
{
    private static readonly TotpService Totp = new();
    private readonly DefaultApiFactory _factory = new();

    public void Dispose() => _factory.Dispose();

    private MechwareDbContext Db() => new(new DbContextOptionsBuilder<MechwareDbContext>().UseNpgsql(_factory.ConnectionString).Options);

    private async Task<HttpClient> SignInAsync(string email, string password, string? secret)
    {
        HttpClient client = _factory.CreateClient();
        object body = secret is null
            ? new { identifier = email, password }
            : new { identifier = email, password, totpCode = Totp.ComputeTotpCode(secret, DateTimeOffset.UtcNow) };
        var login = await client.PostAsJsonAsync("/api/v1/auth/login", body);
        login.StatusCode.Should().Be(HttpStatusCode.OK);
        using var doc = JsonDocument.Parse(await login.Content.ReadAsStringAsync());
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", doc.RootElement.GetProperty("data").GetProperty("accessToken").GetString()!);
        return client;
    }

    private Task<HttpClient> AdminAsync() => SignInAsync("admin@mechware.com.bd", "MechAdmin#2026!", "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP");

    private static string Url(Guid id) => $"/api/v1/admin/products/{id}/attributes";

    private async Task<(Guid Id, string Power, string Phase, string Brand, string Ip)> SeedAsync()
    {
        await using var db = Db();
        var seeded = await CatalogTestData.SeedVariantAsync(db, onHand: 1);
        string s = Guid.NewGuid().ToString("N")[..8];
        var power = new AttributeDefinition(Guid.NewGuid(), "Power", "ক্ষমতা", "pw" + s, AttributeDataType.Number, "kW", true);
        var phase = new AttributeDefinition(Guid.NewGuid(), "Phase", "ফেজ", "ph" + s, AttributeDataType.Boolean, null, true);
        var brand = new AttributeDefinition(Guid.NewGuid(), "Series", "সিরিজ", "se" + s, AttributeDataType.String, null, true);
        var ip = new AttributeDefinition(Guid.NewGuid(), "Ambient", "পরিবেশ", "am" + s, AttributeDataType.Range, "A", true);
        db.Attributes.AddRange(power, phase, brand, ip);
        await db.SaveChangesAsync();
        return (seeded.ProductId, power.Code, phase.Code, brand.Code, ip.Code);
    }

    private static async Task<JsonElement> DataOf(HttpResponseMessage r)
    {
        string raw = await r.Content.ReadAsStringAsync();
        r.StatusCode.Should().Be(HttpStatusCode.OK, raw);
        using var doc = JsonDocument.Parse(raw);
        return doc.RootElement.GetProperty("data").Clone();
    }

    [PostgresFact]
    public async Task Put_ReplacesAttributes_ConvertsUnits_Audits_AndQueuesReindex()
    {
        var p = await SeedAsync();
        using var admin = await AdminAsync();
        var start = await DataOf(await admin.GetAsync(Url(p.Id)));
        start.GetProperty("attributes").GetArrayLength().Should().Be(0);
        start.GetProperty("definitions").GetArrayLength().Should().BeGreaterThanOrEqualTo(4);

        int events;
        await using (var db = Db()) events = await db.OutboxMessages.CountAsync(o => o.EventType == nameof(ProductUpdatedEvent) && o.AggregateId == p.Id);

        var first = await DataOf(await admin.PutAsJsonAsync(Url(p.Id), new
        {
            expectedVersion = start.GetProperty("rowVersion").GetInt64(),
            attributes = new[] { new { code = p.Power, value = "750 W" }, new { code = p.Phase, value = "Yes" }, new { code = p.Brand, value = "Alpha" } }
        }));
        var rows = first.GetProperty("attributes").EnumerateArray().ToDictionary(a => a.GetProperty("code").GetString()!);
        rows.Should().HaveCount(3);
        rows[p.Power].GetProperty("numericValue").GetDecimal().Should().Be(0.75m);
        rows[p.Phase].GetProperty("valueEn").GetString().Should().Be("true");

        // Replace: power changes, phase and series are dropped.
        var second = await DataOf(await admin.PutAsJsonAsync(Url(p.Id), new
        {
            expectedVersion = first.GetProperty("rowVersion").GetInt64(),
            attributes = new[] { new { code = p.Power, value = "1.5 kW" } }
        }));
        second.GetProperty("attributes").GetArrayLength().Should().Be(1);
        (await DataOf(await admin.GetAsync(Url(p.Id)))).GetProperty("attributes")[0].GetProperty("numericValue").GetDecimal().Should().Be(1.5m);

        await using var verify = Db();
        (await verify.ProductAttributeValues.CountAsync(a => a.ProductId == p.Id)).Should().Be(1);
        (await verify.AuditLogs.CountAsync(a => a.Action == "catalog.product.attributes_set" && a.EntityId == p.Id.ToString())).Should().Be(2);
        (await verify.OutboxMessages.CountAsync(o => o.EventType == nameof(ProductUpdatedEvent) && o.AggregateId == p.Id)).Should().BeGreaterThan(events);
    }

    [PostgresFact]
    public async Task Put_RefusesBadInput_AndWritesNothing()
    {
        var p = await SeedAsync();
        using var admin = await AdminAsync();
        long v = (await DataOf(await admin.GetAsync(Url(p.Id)))).GetProperty("rowVersion").GetInt64();

        async Task<string> Bad(object[] items)
        {
            var r = await admin.PutAsJsonAsync(Url(p.Id), new { expectedVersion = v, attributes = items });
            string raw = await r.Content.ReadAsStringAsync();
            r.StatusCode.Should().Be(HttpStatusCode.BadRequest, raw);
            return raw;
        }

        (await Bad([new { code = "no_such_attribute", value = "1" }])).Should().Contain("attributes[0].code");
        (await Bad([new { code = p.Power, value = "fast" }])).Should().Contain("attributes[0].value");
        (await Bad([new { code = p.Power, value = "5 A" }])).Should().Contain("attributes[0].value");
        (await Bad([new { code = p.Power, value = "1-2 kW" }])).Should().Contain("range");
        (await Bad([new { code = p.Ip, value = "9-3 A" }])).Should().Contain("high to low");
        (await Bad([new { code = p.Phase, value = "maybe" }])).Should().Contain("true or false");
        (await Bad([new { code = p.Brand, value = "  " }])).Should().Contain("A value is required");
        (await Bad([new { code = p.Brand, value = "a" }, new { code = p.Brand, value = "b" }])).Should().Contain("listed twice");
        (await admin.PutAsJsonAsync(Url(p.Id), new { attributes = Array.Empty<object>() })).StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await admin.PutAsJsonAsync(Url(Guid.NewGuid()), new { expectedVersion = 1, attributes = Array.Empty<object>() })).StatusCode.Should().Be(HttpStatusCode.NotFound);

        await using var verify = Db();
        (await verify.ProductAttributeValues.CountAsync(a => a.ProductId == p.Id)).Should().Be(0);
        (await verify.AuditLogs.CountAsync(a => a.Action == "catalog.product.attributes_set" && a.EntityId == p.Id.ToString())).Should().Be(0);
    }

    [PostgresFact]
    public async Task Put_WithAStaleVersion_Is409()
    {
        var p = await SeedAsync();
        using var admin = await AdminAsync();
        long v = (await DataOf(await admin.GetAsync(Url(p.Id)))).GetProperty("rowVersion").GetInt64();
        var ok = await DataOf(await admin.PutAsJsonAsync(Url(p.Id), new { expectedVersion = v, attributes = new[] { new { code = p.Brand, value = "One" } } }));
        ok.GetProperty("rowVersion").GetInt64().Should().NotBe(v);

        var stale = await admin.PutAsJsonAsync(Url(p.Id), new { expectedVersion = v, attributes = new[] { new { code = p.Brand, value = "Two" } } });
        stale.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await stale.Content.ReadAsStringAsync()).Should().Contain("PRODUCT_STALE");
        (await DataOf(await admin.GetAsync(Url(p.Id)))).GetProperty("attributes")[0].GetProperty("valueEn").GetString().Should().Be("One");
    }

    [PostgresFact]
    public async Task Endpoints_NeedCatalogManage()
    {
        var p = await SeedAsync();
        using var anonymous = _factory.CreateClient();
        using var buyer = await SignInAsync("buyer@mechware.com.bd", "BuyerPass#2026!", null);
        (await anonymous.GetAsync(Url(p.Id))).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await anonymous.PutAsJsonAsync(Url(p.Id), new { expectedVersion = 1, attributes = Array.Empty<object>() })).StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        (await buyer.GetAsync(Url(p.Id))).StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await buyer.PutAsJsonAsync(Url(p.Id), new { expectedVersion = 1, attributes = Array.Empty<object>() })).StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }
}
