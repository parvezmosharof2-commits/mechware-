using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Net.Http.Headers;
using Mechware.Api.Authorization;
using Mechware.Application.Catalog;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Identity;

namespace Mechware.Api.Controllers;

public sealed class UploadImageForm
{
    public IFormFile? File { get; set; }
}

public sealed record ReorderImagesRequest(IReadOnlyList<Guid>? Order);

public sealed record ImageAltRequest(string? AltEn, string? AltBn);

/// <summary>
/// C10.4a: staff add, order, describe and remove a product's pictures. Every action needs <c>catalog.manage</c>; the upload is checked,
/// scanned and re-encoded before anything is stored (see <see cref="IProductImageService.UploadAsync"/>).
/// </summary>
[ApiController]
[Route("api/v1/admin/products/{productId:guid}/images")]
[RequirePermission(Permissions.CatalogManage)]
public sealed class AdminProductImagesController(IProductImageService images) : ControllerBase
{
    /// <summary>5 MB of picture plus room for the multipart envelope; anything larger is cut off by the server.</summary>
    private const long MaxRequestBytes = ProductImageRules.MaxUploadBytes + 256 * 1024;

    [HttpGet]
    public async Task<IActionResult> List(Guid productId, CancellationToken ct) => Ok(new { data = await images.ListAsync(productId, ct) });

    [HttpPost]
    [RequestSizeLimit(MaxRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxRequestBytes)]
    public async Task<IActionResult> Upload(Guid productId, [FromForm] UploadImageForm form, CancellationToken ct)
    {
        if (form.File is null) throw new ValidationException("file", "Choose a picture to upload.");
        await using var content = form.File.OpenReadStream();
        var image = await images.UploadAsync(productId, form.File.FileName, content, ct);
        return Created($"/api/v1/admin/products/{productId}/images/{image.Id}", new { data = image });
    }

    [HttpPut("order")]
    public async Task<IActionResult> Reorder(Guid productId, [FromBody] ReorderImagesRequest request, CancellationToken ct) =>
        Ok(new { data = await images.ReorderAsync(productId, request.Order ?? [], ct) });

    [HttpPost("{imageId:guid}/main")]
    public async Task<IActionResult> SetMain(Guid productId, Guid imageId, CancellationToken ct) =>
        Ok(new { data = await images.SetMainAsync(productId, imageId, ct) });

    [HttpPut("{imageId:guid}/alt")]
    public async Task<IActionResult> SetAlt(Guid productId, Guid imageId, [FromBody] ImageAltRequest request, CancellationToken ct) =>
        Ok(new { data = await images.SetAltTextAsync(productId, imageId, request.AltEn, request.AltBn, ct) });

    [HttpDelete("{imageId:guid}")]
    public async Task<IActionResult> Delete(Guid productId, Guid imageId, CancellationToken ct)
    {
        await images.DeleteAsync(productId, imageId, ct);
        return NoContent();
    }

    /// <summary>The stored picture of any product (drafts too) for the console preview; never cached.</summary>
    [HttpGet("{imageId:guid}/file")]
    public async Task<IActionResult> File(Guid productId, Guid imageId, [FromQuery] bool thumb, CancellationToken ct)
    {
        var file = await images.OpenStaffAsync(productId, imageId, thumb, ct);
        return ProductImageResponse.Send(this, file, imageId, "private, no-store", crossOrigin: false);
    }
}

/// <summary>
/// C10.4a public pictures of published products. The bytes are the server's own JPEG and never change for an id (a new upload is a
/// new id), so they are cached for a year. <c>nosniff</c> and our content type; CORP cross-origin so the storefront on its own origin
/// can show them in an <c>img</c>.
/// </summary>
[ApiController]
[Route("api/v1/storefront/product-images")]
[EnableRateLimiting(StorefrontController.ReadRateLimitPolicy)]
public sealed class ProductImagesController(IProductImageService images) : ControllerBase
{
    private const string LongCache = "public, max-age=31536000, immutable";

    [HttpGet("{imageId:guid}")]
    public async Task<IActionResult> Get(Guid imageId, CancellationToken ct) =>
        ProductImageResponse.Send(this, await images.OpenPublicAsync(imageId, thumb: false, ct), imageId, LongCache, crossOrigin: true);

    [HttpGet("{imageId:guid}/thumb")]
    public async Task<IActionResult> Thumb(Guid imageId, CancellationToken ct) =>
        ProductImageResponse.Send(this, await images.OpenPublicAsync(imageId, thumb: true, ct), imageId, LongCache, crossOrigin: true);
}

internal static class ProductImageResponse
{
    public static IActionResult Send(ControllerBase controller, ProductImageFile file, Guid imageId, string cacheControl, bool crossOrigin)
    {
        var headers = controller.Response.Headers;
        headers.CacheControl = cacheControl;
        headers.XContentTypeOptions = "nosniff";
        headers.ContentDisposition = new ContentDispositionHeaderValue("inline") { FileName = $"product-image-{imageId:N}.jpg" }.ToString();
        if (crossOrigin) headers["Cross-Origin-Resource-Policy"] = "cross-origin";
        return controller.File(file.Content, file.ContentType, enableRangeProcessing: false);
    }
}
