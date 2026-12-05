using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Mechware.Api.Authorization;
using Mechware.Application.Content;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Identity;

namespace Mechware.Api.Controllers;

public sealed class ShowcasePhotoForm
{
    public IFormFile? File { get; set; }
    public string? AltEn { get; set; }
    public string? AltBn { get; set; }
}

/// <summary>
/// Staff add, order, describe and remove the photos of the public company profile ("Real machines, real screens"). Every action
/// needs <c>content.manage</c>; an upload passes the product-picture gate (see <see cref="IShowcasePhotoService.UploadAsync"/>).
/// </summary>
[ApiController]
[Route("api/v1/admin/company-profile/photos")]
[RequirePermission(Permissions.ContentManage)]
public sealed class AdminCompanyProfilePhotosController(IShowcasePhotoService photos) : ControllerBase
{
    /// <summary>5 MB of picture plus room for the multipart envelope and the two descriptions.</summary>
    private const long MaxRequestBytes = ProductImageRules.MaxUploadBytes + 256 * 1024;

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken ct) => Ok(new { data = await photos.ListAsync(ct) });

    [HttpPost]
    [RequestSizeLimit(MaxRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxRequestBytes)]
    public async Task<IActionResult> Upload([FromForm] ShowcasePhotoForm form, CancellationToken ct)
    {
        if (form.File is null) throw new ValidationException("file", "Choose a photo to upload.");
        await using var content = form.File.OpenReadStream();
        var photo = await photos.UploadAsync(form.File.FileName, content, form.AltEn, form.AltBn, ct);
        return Created($"/api/v1/admin/company-profile/photos/{photo.Id}", new { data = photo });
    }

    [HttpPut("order")]
    public async Task<IActionResult> Reorder([FromBody] ReorderImagesRequest request, CancellationToken ct) =>
        Ok(new { data = await photos.ReorderAsync(request.Order ?? [], ct) });

    [HttpPut("{photoId:guid}/alt")]
    public async Task<IActionResult> SetAlt(Guid photoId, [FromBody] ImageAltRequest request, CancellationToken ct) =>
        Ok(new { data = await photos.SetAltAsync(photoId, request.AltEn, request.AltBn, ct) });

    [HttpDelete("{photoId:guid}")]
    public async Task<IActionResult> Delete(Guid photoId, CancellationToken ct)
    {
        await photos.DeleteAsync(photoId, ct);
        return NoContent();
    }

    /// <summary>The stored photo for the console preview; never cached.</summary>
    [HttpGet("{photoId:guid}/file")]
    public async Task<IActionResult> File(Guid photoId, [FromQuery] bool thumb, CancellationToken ct) =>
        ProductImageResponse.Send(this, await photos.OpenAsync(photoId, thumb, ct), photoId, "private, no-store", crossOrigin: false, "company-photo");
}

/// <summary>
/// The company profile's photos for everyone. The list is cached for a minute; the bytes are the server's own JPEG and never change
/// for an id (a new upload is a new id), so they are cached for a year, with <c>nosniff</c> and CORP cross-origin like product pictures.
/// </summary>
[ApiController]
[Route("api/v1/storefront/company-profile/photos")]
[EnableRateLimiting(StorefrontController.ReadRateLimitPolicy)]
public sealed class CompanyProfilePhotosController(IShowcasePhotoService photos) : ControllerBase
{
    private const string LongCache = "public, max-age=31536000, immutable";

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken ct)
    {
        var list = await photos.ListPublicAsync(ct);
        Response.Headers.CacheControl = "public, max-age=60";
        return Ok(new { data = list });
    }

    [HttpGet("{photoId:guid}")]
    public async Task<IActionResult> Get(Guid photoId, CancellationToken ct) =>
        ProductImageResponse.Send(this, await photos.OpenAsync(photoId, thumb: false, ct), photoId, LongCache, crossOrigin: true, "company-photo");

    [HttpGet("{photoId:guid}/thumb")]
    public async Task<IActionResult> Thumb(Guid photoId, CancellationToken ct) =>
        ProductImageResponse.Send(this, await photos.OpenAsync(photoId, thumb: true, ct), photoId, LongCache, crossOrigin: true, "company-photo");
}
