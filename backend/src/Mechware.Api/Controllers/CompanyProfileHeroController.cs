using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Net.Http.Headers;
using Mechware.Api.Authorization;
using Mechware.Application.Content;
using Mechware.Domain.Catalog;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Content;
using Mechware.Domain.Identity;

namespace Mechware.Api.Controllers;

public sealed class ProfileHeroFileForm
{
    public IFormFile? File { get; set; }
}

/// <summary>
/// Staff edit the hero of the public company profile: ten optional texts (English and Bangla), the background poster picture
/// (the product-picture gate) and the background videos (wide and phone, MP4). Every action needs <c>content.manage</c>, which only
/// the Admin role holds.
/// </summary>
[ApiController]
[Route("api/v1/admin/company-profile/hero")]
[RequirePermission(Permissions.ContentManage)]
public sealed class AdminCompanyProfileHeroController(IProfileHeroService hero) : ControllerBase
{
    private const long Envelope = 256 * 1024;
    private const long MaxPosterRequestBytes = ProductImageRules.MaxUploadBytes + Envelope;
    private const long MaxVideoRequestBytes = ProfileHeroRules.MaxVideoBytes + Envelope;
    private const long MaxVideoMobileRequestBytes = ProfileHeroRules.MaxVideoMobileBytes + Envelope;

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct) => Ok(new { data = await hero.GetAsync(ct) });

    /// <summary>All ten texts at once; null or blank clears one (the website then shows its built-in text).</summary>
    [HttpPut("texts")]
    public async Task<IActionResult> SetTexts([FromBody] ProfileHeroTexts request, CancellationToken ct) =>
        Ok(new { data = await hero.SetTextsAsync(request, ct) });

    [HttpPut("poster")]
    [RequestSizeLimit(MaxPosterRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxPosterRequestBytes)]
    public Task<IActionResult> SetPoster([FromForm] ProfileHeroFileForm form, CancellationToken ct) =>
        SetFileAsync(ProfileHeroSlot.Poster, form, "Choose a picture to upload.", ct);

    [HttpPut("video")]
    [RequestSizeLimit(MaxVideoRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxVideoRequestBytes)]
    public Task<IActionResult> SetVideo([FromForm] ProfileHeroFileForm form, CancellationToken ct) =>
        SetFileAsync(ProfileHeroSlot.Video, form, "Choose a video to upload.", ct);

    [HttpPut("video-mobile")]
    [RequestSizeLimit(MaxVideoMobileRequestBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxVideoMobileRequestBytes)]
    public Task<IActionResult> SetVideoMobile([FromForm] ProfileHeroFileForm form, CancellationToken ct) =>
        SetFileAsync(ProfileHeroSlot.VideoMobile, form, "Choose a video to upload.", ct);

    [HttpDelete("poster")]
    public async Task<IActionResult> DeletePoster(CancellationToken ct) => Ok(new { data = await hero.DeleteFileAsync(ProfileHeroSlot.Poster, ct) });

    [HttpDelete("video")]
    public async Task<IActionResult> DeleteVideo(CancellationToken ct) => Ok(new { data = await hero.DeleteFileAsync(ProfileHeroSlot.Video, ct) });

    [HttpDelete("video-mobile")]
    public async Task<IActionResult> DeleteVideoMobile(CancellationToken ct) =>
        Ok(new { data = await hero.DeleteFileAsync(ProfileHeroSlot.VideoMobile, ct) });

    private async Task<IActionResult> SetFileAsync(ProfileHeroSlot slot, ProfileHeroFileForm form, string missing, CancellationToken ct)
    {
        if (form.File is null) throw new ValidationException("file", missing);
        await using var content = form.File.OpenReadStream();
        return Ok(new { data = await hero.SetFileAsync(slot, form.File.FileName, content, ct) });
    }
}

/// <summary>
/// The company profile's hero for everyone: the texts and media URLs (cached for a minute) and the media files themselves. The URLs
/// carry <c>?v=</c> the media version; a request for the current version is cached for a year (a new upload changes the URL), any
/// other for a minute. Videos are served with byte ranges (Safari plays nothing without them). An empty slot is a 404.
/// </summary>
[ApiController]
[Route("api/v1/storefront/company-profile/hero")]
[EnableRateLimiting(StorefrontController.ReadRateLimitPolicy)]
public sealed class CompanyProfileHeroController(IProfileHeroService hero) : ControllerBase
{
    private const string LongCache = "public, max-age=31536000, immutable";
    private const string ShortCache = "public, max-age=60";

    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct)
    {
        var data = await hero.GetPublicAsync(ct);
        Response.Headers.CacheControl = ShortCache;
        return Ok(new { data });
    }

    [HttpGet("poster")]
    public Task<IActionResult> Poster([FromQuery] int? v, CancellationToken ct) => SendAsync(ProfileHeroSlot.Poster, v, ct);

    [HttpGet("video")]
    public Task<IActionResult> Video([FromQuery] int? v, CancellationToken ct) => SendAsync(ProfileHeroSlot.Video, v, ct);

    [HttpGet("video-mobile")]
    public Task<IActionResult> VideoMobile([FromQuery] int? v, CancellationToken ct) => SendAsync(ProfileHeroSlot.VideoMobile, v, ct);

    private async Task<IActionResult> SendAsync(ProfileHeroSlot slot, int? v, CancellationToken ct)
    {
        var media = await hero.OpenFileAsync(slot, ct);
        var headers = Response.Headers;
        headers.CacheControl = v == media.Version ? LongCache : ShortCache;
        headers.XContentTypeOptions = "nosniff";
        headers["Cross-Origin-Resource-Policy"] = "cross-origin";
        string name = slot switch
        {
            ProfileHeroSlot.Poster => "hero-poster.jpg",
            ProfileHeroSlot.Video => "hero-video.mp4",
            _ => "hero-video-mobile.mp4"
        };
        headers.ContentDisposition = new ContentDispositionHeaderValue("inline") { FileName = name }.ToString();
        return File(media.File.Content, media.File.ContentType, enableRangeProcessing: slot != ProfileHeroSlot.Poster);
    }
}
