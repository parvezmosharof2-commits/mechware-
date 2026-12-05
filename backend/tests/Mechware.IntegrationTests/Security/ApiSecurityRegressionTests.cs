using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using FluentAssertions;
using Mechware.IntegrationTests.Support;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Mechware.Application.Identity;
using Mechware.Infrastructure.Identity;

namespace Mechware.IntegrationTests.Security;

/// <summary>
/// Security regression suite (brief §11.1, §16): authorisation coverage of every route, forged-credential
/// rejection, brute-force throttling and error-leakage. New endpoints fail this suite until they are
/// either protected or consciously added to <see cref="PublicEndpoints"/>.
/// </summary>
public class ApiSecurityRegressionTests : IClassFixture<ApiSecurityRegressionTests.SweepFactory>
{
    public sealed class SweepFactory : DbBackedFactory;

    private readonly SweepFactory _factory;

    public ApiSecurityRegressionTests(SweepFactory factory) => _factory = factory;

    /// <summary>The reviewed anonymous surface. Adding to this list is a security review decision.</summary>
    private static readonly HashSet<string> PublicEndpoints =
    [
        "POST api/v1/auth/register",
        "POST api/v1/auth/otp/send",
        "POST api/v1/auth/verify-otp",
        "POST api/v1/auth/login",
        "POST api/v1/auth/google",
        "POST api/v1/auth/refresh",
        "POST api/v1/auth/logout",
        "POST api/v1/auth/password/forgot",
        "POST api/v1/auth/password/reset",
        "POST api/v1/auth/2fa/enroll/complete",   // authority is the single-use, 10-minute token that password + admin setup code earn (M1)
        "GET api/v1/locations/bd",
        "GET api/v1/storefront/products/{slug}",
        "GET api/v1/storefront/pn",   // part-number look-up: published products only, at most 10, storefront rate limit (PartNumberLookupTests)
        "GET api/v1/storefront/products/{slug}/documents/{documentId:guid}",   // a published product's datasheet, public like its page; unpublished or obsolete products, other products' ids and missing files are 404 (ProductDocumentUploadTests)
        "GET api/v1/storefront/product-images/{imageId:guid}",         // C10.4a a published product's picture (our JPEG); unpublished products and unknown ids are 404 (ProductImageUploadTests)
        "GET api/v1/storefront/product-images/{imageId:guid}/thumb",
        "GET api/v1/storefront/company-profile/photos",   // the company profile's photo ribbon (ids, descriptions, sizes, our URLs); every stored photo is public (ShowcasePhotoTests)
        "GET api/v1/storefront/company-profile/photos/{photoId:guid}",   // our JPEG; unknown or deleted ids are 404
        "GET api/v1/storefront/company-profile/photos/{photoId:guid}/thumb",
        "GET api/v1/storefront/company-profile/projects",   // published projects only (text, our photo/video URLs); 60 s cache (ProfileProjectTests)
        "GET api/v1/storefront/company-profile/projects/photos/{photoId:guid}",   // our JPEG of a published project; unpublished, unknown or deleted = 404
        "GET api/v1/storefront/company-profile/projects/photos/{photoId:guid}/thumb",
        "GET api/v1/storefront/company-profile/projects/videos/{videoId:guid}",   // a published project's scanned MP4 (video/mp4, nosniff, ranges); otherwise 404
        "GET api/v1/storefront/company-profile/clients",   // published client names only (ProfileClientTests)
        "GET api/v1/storefront/company-profile/hero",   // the hero's texts (null = built-in) and our media URLs with ?v=; read-only, 60 s cache (ProfileHeroTests)
        "GET api/v1/storefront/company-profile/hero/poster",   // our re-encoded JPEG (no EXIF); empty slot = 404
        "GET api/v1/storefront/company-profile/hero/video",   // the scanned wide MP4 (video/mp4, nosniff, ranges); empty slot = 404
        "GET api/v1/storefront/company-profile/hero/video-mobile",   // the scanned phone MP4 (same); empty slot = 404
        "GET api/v1/storefront/categories",
        "GET api/v1/storefront/brands",   // name, slug and logo of brands with a published product, public like the category tree (StorefrontReadTests)
        "GET api/v1/search",   // published products only (the index holds nothing else), validated input, storefront rate limit (SearchApiTests)
        "GET api/v1/search/autocomplete",   // titles of published products only, limit 10, storefront rate limit (SearchApiTests)
        // The cart is open to guests (E1.3): a signed-in user is keyed by the access token, a guest by the signed __Host-mw_cart cookie; prices are the server's own (CartApiTests).
        // Quick-order line validation (D5.2): reads only the pasted text; public prices and stock bands the storefront already shows; per-IP rate limit.
        "POST api/v1/quick-order/validate",
        "GET api/v1/cart",
        "DELETE api/v1/cart",
        "POST api/v1/cart/items",
        "PUT api/v1/cart/items/{variantId:guid}",
        "DELETE api/v1/cart/items/{variantId:guid}",
        "POST api/v1/payments/webhooks/{provider}",   // provider-to-server; its authority is the HMAC signature over the raw body, checked in PaymentService
        "GET api/v1/storefront/categories/{slug}/products",
        "* /health/live",
        "* /health/ready",
    ];

    /// <summary>Anonymous endpoints that accept credentials or trigger messages must use the strict limiter.</summary>
    private static readonly HashSet<string> CredentialEndpoints =
    [
        "POST api/v1/auth/register",
        "POST api/v1/auth/otp/send",
        "POST api/v1/auth/verify-otp",
        "POST api/v1/auth/login",
        "POST api/v1/auth/google",
        "POST api/v1/auth/password/forgot",
        "POST api/v1/auth/password/reset",
        "POST api/v1/auth/2fa/enroll/complete",
    ];

    private sealed record Route(string Key, string Method, string Pattern, Endpoint Endpoint)
    {
        public bool IsAnonymous => Endpoint.Metadata.GetMetadata<IAllowAnonymous>() is not null
            || Endpoint.Metadata.GetOrderedMetadata<IAuthorizeData>().Count == 0;
    }

    private List<Route> Routes()
    {
        var sources = _factory.Services.GetServices<EndpointDataSource>();
        return sources.SelectMany(s => s.Endpoints).OfType<RouteEndpoint>()
            .SelectMany(e =>
            {
                var methods = e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods ?? ["*"];
                var pattern = e.RoutePattern.RawText ?? string.Empty;
                return methods.Select(m => new Route($"{m} {pattern}", m, pattern, e));
            })
            .Where(r => !r.Pattern.StartsWith("swagger", StringComparison.OrdinalIgnoreCase))
            .ToList();
    }

    // A value each route constraint accepts, so the probe reaches the endpoint (and its authorization) instead of a 404 (D4.7: {versionNo:int}).
    private static string Concrete(string pattern) =>
        "/" + Regex.Replace(pattern.TrimStart('/'), "{([^}:]+)(:[^}]+)?}", m =>
            m.Groups[2].Value.Contains("guid", StringComparison.OrdinalIgnoreCase) ? Guid.NewGuid().ToString()
            : m.Groups[2].Value.Contains("int", StringComparison.OrdinalIgnoreCase) ? "1" : "probe");

    [PostgresFact]
    public void EveryEndpoint_IsProtectedOrOnTheReviewedPublicAllowList()
    {
        var routes = Routes();
        routes.Should().NotBeEmpty();

        var anonymous = routes.Where(r => r.IsAnonymous).Select(r => r.Key).ToHashSet();
        anonymous.Except(PublicEndpoints).Should().BeEmpty("every endpoint must be [Authorize]/[RequirePermission] unless reviewed as public");
        PublicEndpoints.Except(anonymous).Should().BeEmpty("stale allow-list entries hide mistakes; remove endpoints that are gone or now protected");
    }

    [PostgresFact]
    public void CredentialEndpoints_UseTheStrictRateLimitPolicy()
    {
        var routes = Routes().ToDictionary(r => r.Key);
        foreach (var key in CredentialEndpoints)
        {
            routes.Should().ContainKey(key);
            routes[key].Endpoint.Metadata.GetMetadata<EnableRateLimitingAttribute>()?.PolicyName
                .Should().Be("AuthStrictPolicy", "{0} accepts credentials or sends messages", key);
        }
    }

    public static TheoryData<string?> ForgedAuthorizationHeaders => new()
    {
        null,
        "Bearer ",
        "Bearer garbage",
        "Bearer a.b.c",
        "Basic YWRtaW46YWRtaW4=",
        "Bearer " + ForgedToken("""{"alg":"none","typ":"JWT"}""", sign: false),
        "Bearer " + ForgedToken("""{"alg":"HS256","typ":"JWT"}""", sign: true),
    };

    [Theory]
    [MemberData(nameof(ForgedAuthorizationHeaders))]
    public async Task ProtectedEndpoints_RejectMissingOrForgedCredentials_With401(string? authorization)
    {
        var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
        var protectedRoutes = Routes().Where(r => !r.IsAnonymous && r.Method != "*").ToList();
        protectedRoutes.Should().NotBeEmpty();

        foreach (var route in protectedRoutes)
        {
            using var request = new HttpRequestMessage(new HttpMethod(route.Method), Concrete(route.Pattern));
            if (route.Method is "POST" or "PUT" or "PATCH")
                request.Content = new StringContent("{}", Encoding.UTF8, "application/json");
            if (authorization is not null)
                request.Headers.TryAddWithoutValidation("Authorization", authorization);

            using var response = await client.SendAsync(request);
            response.StatusCode.Should().Be(HttpStatusCode.Unauthorized, "{0} {1} must not be reachable with '{2}'", route.Method, route.Pattern, authorization ?? "<none>");
        }
    }

    /// <summary>A token with admin claims signed with a key that is not the server's.</summary>
    private static string ForgedToken(string header, bool sign)
    {
        static string B64(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var exp = DateTimeOffset.UtcNow.AddHours(1).ToUnixTimeSeconds();
        var payload = $$"""{"sub":"{{Guid.NewGuid()}}","iss":"https://api.mechware.com.bd","aud":"https://mechware.com.bd","exp":{{exp}},"roles":["SuperAdmin"],"permission":["orders.refund","users.manage","sellers.manage.own"]}""";
        var input = $"{B64(Encoding.UTF8.GetBytes(header))}.{B64(Encoding.UTF8.GetBytes(payload))}";
        if (!sign) return input + ".";
        var sig = HMACSHA256.HashData(Encoding.UTF8.GetBytes("attacker-guessed-secret-0123456789abcdef"), Encoding.ASCII.GetBytes(input));
        return $"{input}.{B64(sig)}";
    }

    public static TheoryData<string, string> HostileBodies => new()
    {
        { "application/json", "{" },
        { "application/json", "{\"identifier\": {\"$ne\": null}, \"password\": [1,2,3]}" },
        { "application/json", "{\"identifier\":\"' OR 1=1 --\",\"password\":\"x\"}" },
        { "application/json", "[" + string.Concat(Enumerable.Repeat("[", 200)) + string.Concat(Enumerable.Repeat("]", 200)) + "]" },
        { "application/json", "{\"identifier\":\"" + new string('A', 200_000) + "\",\"password\":\"x\"}" },
        { "application/json", "\"\\ud800\"" },
        { "text/plain", "identifier=admin&password=admin" },
        { "application/xml", "<?xml version=\"1.0\"?><!DOCTYPE x [<!ENTITY e SYSTEM \"file:///etc/passwd\">]><x>&e;</x>" },
    };

    [Theory]
    [MemberData(nameof(HostileBodies))]
    public async Task HostileInput_NeverCausesA500_OrLeaksInternals(string contentType, string body)
    {
        var client = _factory.CreateClient();
        using var content = new StringContent(body, Encoding.UTF8);
        content.Headers.ContentType = new MediaTypeHeaderValue(contentType);

        using var response = await client.PostAsync("/api/v1/auth/register", content);
        var text = await response.Content.ReadAsStringAsync();

        ((int)response.StatusCode).Should().BeLessThan(500, "hostile input must be rejected as a client error, body: {0}", text.Length > 300 ? text[..300] : text);
        text.Should().NotContainAny("StackTrace", "   at Mechware.", "Npgsql", "Exception:", "/home/", "System.Text.Json.JsonException");
    }

    [Theory]
    [InlineData("/api/v1/locations/bd?level=%27%3B%20DROP%20TABLE%20users%3B--")]
    [InlineData("/api/v1/locations/bd?parentId=not-a-guid")]
    [InlineData("/api/v1/locations/bd?level=" + "division%00")]
    [InlineData("/api/v1/../../etc/passwd")]
    [InlineData("/api/v1/auth/%2e%2e/%2e%2e/health/live")]
    public async Task HostileQueriesAndPaths_NeverCauseA500(string url)
    {
        var client = _factory.CreateClient();
        using var response = await client.GetAsync(url);
        ((int)response.StatusCode).Should().BeLessThan(500);
        (await response.Content.ReadAsStringAsync()).Should().NotContainAny("StackTrace", "   at Mechware.");
    }

    /// <summary>The headers every API response carries, including on errors (OWASP ZAP checks these on each run).</summary>
    [Theory]
    [InlineData("/health/live")]
    [InlineData("/api/v1/storefront/categories")]
    [InlineData("/api/v1/orders/00000000-0000-0000-0000-000000000001")]
    public async Task EveryResponse_CarriesTheSecurityHeaders(string url)
    {
        var client = _factory.CreateClient();
        using var response = await client.GetAsync(url);

        string Header(string name) => response.Headers.TryGetValues(name, out var v) ? string.Join(",", v) : "";
        Header("Cross-Origin-Resource-Policy").Should().Be("same-origin");
        Header("X-Content-Type-Options").Should().Be("nosniff");
        Header("X-Frame-Options").Should().Be("DENY");
        Header("Content-Security-Policy").Should().Contain("frame-ancestors 'none'");
        Header("Strict-Transport-Security").Should().StartWith("max-age=");
    }

    [PostgresFact]
    public async Task Production_RefusesToStart_WithThePublishedDevelopmentJwtSecret()
    {
        await using var factory = ProductionFactory(jwtSecret: "super_secret_mechware_256bit_production_ready_jwt_key_here_for_local_dev");
        FluentActions.Invoking(() => factory.CreateClient()).Should().Throw<Exception>()
            .Where(e => e.ToString().Contains("published development value"));
    }

    [PostgresFact]
    public async Task Production_RefusesToStart_WithoutAJwtSecret()
    {
        await using var factory = ProductionFactory(jwtSecret: "");
        FluentActions.Invoking(() => factory.CreateClient()).Should().Throw<Exception>()
            .Where(e => e.ToString().Contains("JWT Secret is required"));
    }

    [PostgresTheory]
    [InlineData(null, "Encryption:FieldKey is not set")]
    [InlineData("development", "published development key")]
    public async Task Production_RefusesToStart_WithoutARealFieldEncryptionKey(string? key, string message)
    {
        await using var factory = new DbBackedFactory("Production", new Dictionary<string, string>
        {
            ["Jwt:Secret"] = "prod-like-secret-" + Guid.NewGuid().ToString("N"),
            ["Invoicing:Mode"] = "Off",   // Production names the invoicing mode (ADR-0012 §3, E6.3c)
            ["Storage:AccessKey"] = "test-access-key",
            ["Storage:SecretKey"] = "test-secret-key",
            ["Documents:LocalPath"] = TestEncryption.DocumentsPath,
            ["Antivirus:Host"] = "127.0.0.1",
            ["Email:Host"] = "localhost",
            ["Email:FromAddress"] = "no-reply@mechware.test",
            ["Storefront:BaseUrl"] = "https://shop.mechware.test",
            ["Search:ApiKey"] = "test-search-key",
            ["Encryption:FieldKey"] = key is null ? "" : Convert.ToBase64String(Mechware.Infrastructure.Security.FieldEncryption.DevelopmentKey)
        });
        FluentActions.Invoking(() => factory.CreateClient()).Should().Throw<Exception>().Where(e => e.ToString().Contains(message));
    }

    [PostgresTheory]
    [InlineData(false, true, "Documents:LocalPath is not set")]
    [InlineData(true, false, "Antivirus:Host is not set")]
    [InlineData(false, false, "Documents:LocalPath is not set")]
    public async Task Production_RefusesToStart_WithoutAStoragePathOrAMalwareScanner(bool withPath, bool withScanner, string message)
    {
        // Uploads in production need a persistent directory and a real scanner; the temp directory and the EICAR-only
        // development scanner are for Development and tests.
        var settings = new Dictionary<string, string>
        {
            ["Jwt:Secret"] = "prod-like-secret-" + Guid.NewGuid().ToString("N"),
            ["Invoicing:Mode"] = "Off",   // Production names the invoicing mode (ADR-0012 §3, E6.3c)
            ["Storage:AccessKey"] = "test-access-key",
            ["Storage:SecretKey"] = "test-secret-key",
            ["Encryption:FieldKey"] = TestFieldKey,
            ["Encryption:PreviousFieldKeys"] = TestEncryption.PreviousKeyBase64
        };
        if (withPath) settings["Documents:LocalPath"] = TestEncryption.DocumentsPath;
        if (withScanner) settings["Antivirus:Host"] = "127.0.0.1";
        await using var factory = new DbBackedFactory("Production", settings);
        FluentActions.Invoking(() => factory.CreateClient()).Should().Throw<Exception>().Where(e => e.ToString().Contains(message));
    }

    [PostgresTheory]
    [InlineData("Documents:MaxCadBytes", "0", "every size limit must be above zero")]
    [InlineData("Documents:MaxDatasheetBytes", "-1", "every size limit must be above zero")]
    [InlineData("Documents:MaxCadBytes", "70000000", "must stay below")]
    public async Task TheApi_RefusesToStart_WithAnUploadLimitThatCannotWork(string key, string value, string message)
    {
        await using var factory = new DbBackedFactory(settings: new Dictionary<string, string> { [key] = value });
        FluentActions.Invoking(() => factory.CreateClient()).Should().Throw<Exception>().Where(e => e.ToString().Contains(message));
    }

    [PostgresFact]
    public async Task Production_HidesSwagger_AndThrottlesLoginBruteForce()
    {
        await using var factory = ProductionFactory(jwtSecret: "prod-like-secret-" + Guid.NewGuid().ToString("N"));
        var client = factory.CreateClient();

        (await client.GetAsync("/swagger/index.html")).StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await client.GetAsync("/swagger/v1/swagger.json")).StatusCode.Should().Be(HttpStatusCode.NotFound);

        var statuses = new List<HttpStatusCode>();
        for (var i = 0; i < 8; i++)
        {
            using var response = await client.PostAsync("/api/v1/auth/login",
                new StringContent("{\"identifier\":\"admin@mechware.com.bd\",\"password\":\"guess-" + i + "\"}", Encoding.UTF8, "application/json"));
            statuses.Add(response.StatusCode);
        }

        statuses.Take(5).Should().NotContain(HttpStatusCode.TooManyRequests);
        statuses.Skip(5).Should().OnlyContain(s => s == HttpStatusCode.TooManyRequests, "production allows 5 credential attempts per minute per IP");
    }

    private static readonly (string Email, string Password)[] PublishedDemoAccounts =
    [
        ("admin@mechware.com.bd", "MechAdmin#2026!"),
        ("seller.alpha@mechware.com.bd", "SellerAlpha#2026!"),
        ("seller.beta@mechware.com.bd", "SellerBeta#2026!"),
        ("buyer@mechware.com.bd", "BuyerPass#2026!")
    ];

    /// <summary>Sends a typed login request (the API's own DTO), not a hand-built JSON string.</summary>
    private static async Task<HttpStatusCode> LoginAsync(HttpClient client, LoginRequestDto request)
    {
        using var response = await client.PostAsJsonAsync("/api/v1/auth/login", request);
        return response.StatusCode;
    }

    /// <summary>
    /// C1 in docs/security/THREAT_MODEL_COMPANIES_APPROVALS.md: the demo admin, with a password and TOTP secret
    /// published in this public repository, used to exist in every environment.
    /// </summary>
    [PostgresFact]
    public async Task Production_HasNoDemoAccounts_EveryPublishedCredentialIsRefused()
    {
        await using var factory = ProductionFactory(jwtSecret: "prod-like-secret-" + Guid.NewGuid().ToString("N"));
        var client = factory.CreateClient();

        foreach (var (email, password) in PublishedDemoAccounts)
        {
            (await LoginAsync(client, new LoginRequestDto(email, password))).Should().Be(HttpStatusCode.Unauthorized, $"{email} must not exist in Production");
        }
    }

    [PostgresFact]
    public async Task Staging_HasNoDemoAccountsEither()
    {
        await using var factory = new DbBackedFactory("Staging", new Dictionary<string, string>
        {
            ["Jwt:Secret"] = "staging-like-secret-" + Guid.NewGuid().ToString("N"),
            ["Invoicing:Mode"] = "Off",   // Production names the invoicing mode (ADR-0012 §3, E6.3c)
            ["Storage:AccessKey"] = "test-access-key",
            ["Encryption:FieldKey"] = TestFieldKey,
            ["Encryption:PreviousFieldKeys"] = TestEncryption.PreviousKeyBase64,
            ["Storage:SecretKey"] = "test-secret-key",
            ["Documents:LocalPath"] = TestEncryption.DocumentsPath,
            ["Antivirus:Host"] = "127.0.0.1",
            ["Email:Host"] = "localhost",
            ["Email:FromAddress"] = "no-reply@mechware.test",
            ["Storefront:BaseUrl"] = "https://shop.mechware.test",
            ["Search:ApiKey"] = "test-search-key"
        });
        var client = factory.CreateClient();

        (await LoginAsync(client, new LoginRequestDto("admin@mechware.com.bd", "MechAdmin#2026!"))).Should().Be(HttpStatusCode.Unauthorized);
    }

    /// <summary>The control: without it a broken test could pass because the credentials were never valid.</summary>
    [PostgresFact]
    public async Task Development_SeedsTheDemoAccounts_SoTheProductionCheckIsMeaningful()
    {
        await using var factory = new DbBackedFactory("Development");
        var client = factory.CreateClient();

        (await LoginAsync(client, new LoginRequestDto("buyer@mechware.com.bd", "BuyerPass#2026!"))).Should().Be(HttpStatusCode.OK);
        (await LoginAsync(client, new LoginRequestDto("admin@mechware.com.bd", "MechAdmin#2026!"))).Should().Be(HttpStatusCode.Accepted, "the admin account asks for its second factor");
    }

    /// <summary>
    /// Production starts with no accounts, so the first administrator comes from deployment secrets. That account
    /// must still demand its second factor: a password alone never opens it.
    /// </summary>
    [PostgresFact]
    public async Task Production_BootstrapAdmin_CanSignInOnlyWithPasswordAndTotp()
    {
        var totp = new TotpService();
        string secret = totp.GenerateBase32Secret(16);
        string password = "Bs1!" + Guid.NewGuid().ToString("N");
        const string email = "first.admin@example.test";

        await using var factory = new DbBackedFactory("Production", new Dictionary<string, string>
        {
            ["Jwt:Secret"] = "prod-like-secret-" + Guid.NewGuid().ToString("N"),
            ["Invoicing:Mode"] = "Off",   // Production names the invoicing mode (ADR-0012 §3, E6.3c)
            ["Storage:AccessKey"] = "test-access-key",
            ["Encryption:FieldKey"] = TestFieldKey,
            ["Encryption:PreviousFieldKeys"] = TestEncryption.PreviousKeyBase64,
            ["Storage:SecretKey"] = "test-secret-key",
            ["Documents:LocalPath"] = TestEncryption.DocumentsPath,
            ["Antivirus:Host"] = "127.0.0.1",
            ["Email:Host"] = "localhost",
            ["Email:FromAddress"] = "no-reply@mechware.test",
            ["Storefront:BaseUrl"] = "https://shop.mechware.test",
            ["Search:ApiKey"] = "test-search-key",
            ["Identity:BootstrapAdmin:Email"] = email,
            ["Identity:BootstrapAdmin:Password"] = password,
            ["Identity:BootstrapAdmin:TotpSecret"] = secret
        });
        var client = factory.CreateClient();

        (await LoginAsync(client, new LoginRequestDto(email, "wrong-" + password))).Should().Be(HttpStatusCode.Unauthorized);
        (await LoginAsync(client, new LoginRequestDto(email, password))).Should().Be(HttpStatusCode.Accepted, "the password alone only reaches the second-factor step");
        (await LoginAsync(client, new LoginRequestDto(email, password, "000000"))).Should().Be(HttpStatusCode.Unauthorized);

        string code = totp.ComputeTotpCode(secret, DateTimeOffset.UtcNow);
        using var ok = await client.PostAsJsonAsync("/api/v1/auth/login", new LoginRequestDto(email, password, code));
        ok.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await ok.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        body.GetProperty("data").GetProperty("user").GetProperty("roles").EnumerateArray().Select(r => r.GetString()).Should().Contain("admin");

        // Provisioning one administrator must not bring the published demo accounts back.
        (await LoginAsync(client, new LoginRequestDto("admin@mechware.com.bd", "MechAdmin#2026!"))).Should().Be(HttpStatusCode.Unauthorized);
    }

    /// <summary>Production refuses to start without a field key (threat model v1, H4); the test key is shared by all tests.</summary>
    private static readonly string TestFieldKey = TestEncryption.KeyBase64;

    private static DbBackedFactory ProductionFactory(string jwtSecret) =>
        new("Production", new Dictionary<string, string>
        {
            ["Jwt:Secret"] = jwtSecret,
            ["Invoicing:Mode"] = "Off",   // Production names the invoicing mode (ADR-0012 §3, E6.3c)
            ["Storage:AccessKey"] = "test-access-key",
            ["Encryption:FieldKey"] = TestFieldKey,
            ["Encryption:PreviousFieldKeys"] = TestEncryption.PreviousKeyBase64,
            ["Storage:SecretKey"] = "test-secret-key",
            ["Documents:LocalPath"] = TestEncryption.DocumentsPath,
            ["Antivirus:Host"] = "127.0.0.1",
            ["Email:Host"] = "localhost",
            ["Email:FromAddress"] = "no-reply@mechware.test",
            ["Storefront:BaseUrl"] = "https://shop.mechware.test",
            ["Search:ApiKey"] = "test-search-key"
        });
}
