using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Net.Http.Headers;
using Mechware.Api.Authorization;
using Mechware.Application.Catalog;
using Mechware.Application.Content;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Content;
using Mechware.Domain.Identity;

namespace Mechware.Api.Controllers;

public sealed class ProfileProjectPhotoForm
{
    public IFormFile? File { get; set; }
    public string? CaptionEn { get; set; }
    public string? CaptionBn { get; set; }
}

public sealed class ProfileProjectVideoForm
{
    public IFormFile? File { get; set; }
}

public sealed record PhotoCaptionRequest(string? CaptionEn, string? CaptionBn);

/// <summary>
/// Staff write the company profile's projects (case studies): text and settings, the list order, the "One project, up close"
/// carousel, photos (the product-picture gate) and a short MP4 loop. Every action needs <c>content.manage</c>.
/// </summary>
[ApiController]
[Route("api/v1/admin/company-profile/projects")]
[RequirePermission(Permissions.ContentManage)]
public sealed class AdminCompanyProfileProjectsController(IProfileProjectService projects) : ControllerBase
{
    private const long MaxPhotoRequestBytes = ProductImageRules.MaxUploadBytes + 256 * 1024;
    private const long MaxVideoRequestBytes = ProfileProjectRules.MaxVideoBytes + 256 * 1024;

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken ct) => Ok(new { data = await projects.ListAsync(ct) });

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Get(Guid id, CancellationToken ct) => Ok(new { data = await projects.GetAsync(id, ct) });

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] ProfileProjectFields request, CancellationToken ct)
    {
        var project = await projects.CreateAsync(request, ct);
        return Created($"/api/v1/admin/company-profile/projects/{project.Id}", new { data = project });
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, [FromBody] ProfileProjectFields request, CancellationToken ct) =>
        Ok(new { data = await projects.UpdateAsync(id, request, ct) });

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        await projects.DeleteAsync(id, ct);
        return NoContent();
    }

    [HttpPut("order")]
    public async Task<IActionResult> Reorder([FromBody] ReorderImagesRequest request, CancellationToken ct) =>
        Ok(new { data = await projects.ReorderAsync(request.Order ?? [], ct) });

    /// <summary>The carousel projects in order; every project not listed leaves the carousel.</summary>
    [HttpPut("featured")]
    public async Task<IActionResult> Featured([FromBody] ReorderImagesRequest request, CancellationToken ct) =>
        Ok(new { data = await projects.SetFeaturedAsync(request.Order ?? [], ct) });

    [HttpPost("{id:guid}/photos")]
    [RequestSizeLimit(MaxPhotoRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxPhotoRequestBytes)]
    public async Task<IActionResult> AddPhoto(Guid id, [FromForm] ProfileProjectPhotoForm form, CancellationToken ct)
    {
        if (form.File is null) throw new ValidationException("file", "Choose a photo to upload.");
        await using var content = form.File.OpenReadStream();
        var project = await projects.AddPhotoAsync(id, form.File.FileName, content, form.CaptionEn, form.CaptionBn, ct);
        return Created($"/api/v1/admin/company-profile/projects/{id}", new { data = project });
    }

    [HttpPut("{id:guid}/photos/order")]
    public async Task<IActionResult> ReorderPhotos(Guid id, [FromBody] ReorderImagesRequest request, CancellationToken ct) =>
        Ok(new { data = await projects.ReorderPhotosAsync(id, request.Order ?? [], ct) });

    [HttpPut("{id:guid}/photos/{photoId:guid}/caption")]
    public async Task<IActionResult> SetCaption(Guid id, Guid photoId, [FromBody] PhotoCaptionRequest request, CancellationToken ct) =>
        Ok(new { data = await projects.SetPhotoCaptionAsync(id, photoId, request.CaptionEn, request.CaptionBn, ct) });

    [HttpDelete("{id:guid}/photos/{photoId:guid}")]
    public async Task<IActionResult> DeletePhoto(Guid id, Guid photoId, CancellationToken ct)
    {
        await projects.DeletePhotoAsync(id, photoId, ct);
        return NoContent();
    }

    /// <summary>The stored photo for the console preview (published or not); never cached.</summary>
    [HttpGet("{id:guid}/photos/{photoId:guid}/file")]
    public async Task<IActionResult> PhotoFile(Guid id, Guid photoId, [FromQuery] bool thumb, CancellationToken ct) =>
        ProductImageResponse.Send(this, await projects.OpenPhotoAsync(id, photoId, thumb, publishedOnly: false, ct), photoId, "private, no-store",
            crossOrigin: false, "project-photo");

    [HttpPut("{id:guid}/video")]
    [RequestSizeLimit(MaxVideoRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxVideoRequestBytes)]
    public async Task<IActionResult> SetVideo(Guid id, [FromForm] ProfileProjectVideoForm form, CancellationToken ct)
    {
        if (form.File is null) throw new ValidationException("file", "Choose a video to upload.");
        await using var content = form.File.OpenReadStream();
        return Ok(new { data = await projects.SetVideoAsync(id, form.File.FileName, content, ct) });
    }

    [HttpDelete("{id:guid}/video")]
    public async Task<IActionResult> DeleteVideo(Guid id, CancellationToken ct)
    {
        await projects.DeleteVideoAsync(id, ct);
        return NoContent();
    }

    /// <summary>The stored video for the console preview (published or not); never cached; ranges served.</summary>
    [HttpGet("{id:guid}/video/file")]
    public async Task<IActionResult> VideoFile(Guid id, CancellationToken ct) =>
        ProjectVideoResponse.Send(this, await projects.OpenVideoAsync(id, null, publishedOnly: false, ct), id, "private, no-store", crossOrigin: false);
}

/// <summary>
/// The company profile's published projects for everyone. The list is cached for a minute; photo and video bytes never change for an
/// id (a new upload is a new id), so they are cached for a year, with <c>nosniff</c> and CORP cross-origin. Media of an unpublished
/// project is a 404.
/// </summary>
[ApiController]
[Route("api/v1/storefront/company-profile/projects")]
[EnableRateLimiting(StorefrontController.ReadRateLimitPolicy)]
public sealed class CompanyProfileProjectsController(IProfileProjectService projects) : ControllerBase
{
    private const string LongCache = "public, max-age=31536000, immutable";

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken ct)
    {
        var list = await projects.ListPublicAsync(ct);
        Response.Headers.CacheControl = "public, max-age=60";
        return Ok(new { data = list });
    }

    [HttpGet("photos/{photoId:guid}")]
    public async Task<IActionResult> Photo(Guid photoId, CancellationToken ct) =>
        ProductImageResponse.Send(this, await projects.OpenPhotoAsync(null, photoId, thumb: false, publishedOnly: true, ct), photoId, LongCache,
            crossOrigin: true, "project-photo");

    [HttpGet("photos/{photoId:guid}/thumb")]
    public async Task<IActionResult> Thumb(Guid photoId, CancellationToken ct) =>
        ProductImageResponse.Send(this, await projects.OpenPhotoAsync(null, photoId, thumb: true, publishedOnly: true, ct), photoId, LongCache,
            crossOrigin: true, "project-photo");

    [HttpGet("videos/{videoId:guid}")]
    public async Task<IActionResult> Video(Guid videoId, CancellationToken ct) =>
        ProjectVideoResponse.Send(this, await projects.OpenVideoAsync(null, videoId, publishedOnly: true, ct), videoId, LongCache, crossOrigin: true);
}

/// <summary>An MP4 as stored: <c>video/mp4</c>, inline, <c>nosniff</c>, and byte ranges (browsers seek and loop video with them).</summary>
internal static class ProjectVideoResponse
{
    public static IActionResult Send(ControllerBase controller, ProductImageFile file, Guid id, string cacheControl, bool crossOrigin)
    {
        var headers = controller.Response.Headers;
        headers.CacheControl = cacheControl;
        headers.XContentTypeOptions = "nosniff";
        headers.ContentDisposition = new ContentDispositionHeaderValue("inline") { FileName = $"project-video-{id:N}.mp4" }.ToString();
        if (crossOrigin) headers["Cross-Origin-Resource-Policy"] = "cross-origin";
        return controller.File(file.Content, file.ContentType, enableRangeProcessing: true);
    }
}
