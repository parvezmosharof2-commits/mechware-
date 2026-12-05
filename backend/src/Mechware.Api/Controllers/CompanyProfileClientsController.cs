using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Mechware.Api.Authorization;
using Mechware.Application.Content;
using Mechware.Domain.Identity;

namespace Mechware.Api.Controllers;

/// <summary>Staff keep the client names of the public company profile (add, rename, publish, order, remove); <c>content.manage</c>.</summary>
[ApiController]
[Route("api/v1/admin/company-profile/clients")]
[RequirePermission(Permissions.ContentManage)]
public sealed class AdminCompanyProfileClientsController(IProfileClientService clients) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List(CancellationToken ct) => Ok(new { data = await clients.ListAsync(ct) });

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] ProfileClientFields request, CancellationToken ct)
    {
        var client = await clients.CreateAsync(request, ct);
        return Created($"/api/v1/admin/company-profile/clients/{client.Id}", new { data = client });
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, [FromBody] ProfileClientFields request, CancellationToken ct) =>
        Ok(new { data = await clients.UpdateAsync(id, request, ct) });

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        await clients.DeleteAsync(id, ct);
        return NoContent();
    }

    [HttpPut("order")]
    public async Task<IActionResult> Reorder([FromBody] ReorderImagesRequest request, CancellationToken ct) =>
        Ok(new { data = await clients.ReorderAsync(request.Order ?? [], ct) });
}

/// <summary>The published client names, in order, for everyone; cached for a minute.</summary>
[ApiController]
[Route("api/v1/storefront/company-profile/clients")]
[EnableRateLimiting(StorefrontController.ReadRateLimitPolicy)]
public sealed class CompanyProfileClientsController(IProfileClientService clients) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> List(CancellationToken ct)
    {
        var names = await clients.ListPublicAsync(ct);
        Response.Headers.CacheControl = "public, max-age=60";
        return Ok(new { data = names });
    }
}
