using Microsoft.AspNetCore.Mvc;
using Mechware.Api.Authorization;
using Mechware.Application.Catalog;
using Mechware.Domain.Identity;

namespace Mechware.Api.Controllers;

/// <summary>
/// Staff manage the catalogue's categories and brands (C1.8). Every action needs <c>catalog.manage</c>. Edits carry
/// <c>expectedVersion</c> (the <c>rowVersion</c> last read; a stale one is 409 <c>CATEGORY_STALE</c> / <c>BRAND_STALE</c>).
/// The product editor's pickers stay on <c>GET /admin/brands|categories</c> (<see cref="AdminCatalogLookupController"/>).
/// </summary>
[ApiController]
[Route("api/v1/admin/catalog")]
public sealed class AdminCatalogTaxonomyController(ICategoryAdminService categories, IBrandAdminService brands) : ControllerBase
{
    // ----- categories -----

    /// <summary>The whole tree (three levels at most) with product counts, hidden ones included.</summary>
    [HttpGet("categories")]
    [RequirePermission(Permissions.CatalogManage)]
    public async Task<IActionResult> Tree(CancellationToken ct) => Ok(new { data = await categories.TreeAsync(ct) });

    [HttpPost("categories")]
    [RequirePermission(Permissions.CatalogManage)]
    [RequestSizeLimit(20_000)]
    public async Task<IActionResult> CreateCategory([FromBody] CreateCategoryRequest request, CancellationToken ct) =>
        StatusCode(StatusCodes.Status201Created, new { data = await categories.CreateAsync(request, ct) });

    [HttpPut("categories/{id:guid}")]
    [RequirePermission(Permissions.CatalogManage)]
    [RequestSizeLimit(20_000)]
    public async Task<IActionResult> UpdateCategory(Guid id, [FromBody] UpdateCategoryRequest request, CancellationToken ct) =>
        Ok(new { data = await categories.UpdateAsync(id, request, ct) });

    [HttpPost("categories/{id:guid}/move")]
    [RequirePermission(Permissions.CatalogManage)]
    [RequestSizeLimit(2_000)]
    public async Task<IActionResult> MoveCategory(Guid id, [FromBody] MoveCategoryRequest request, CancellationToken ct) =>
        Ok(new { data = await categories.MoveAsync(id, request, ct) });

    /// <summary>Body: the parent (null = top level) and ALL its children's ids in the new order. Returns the whole tree.</summary>
    [HttpPost("categories/reorder")]
    [RequirePermission(Permissions.CatalogManage)]
    [RequestSizeLimit(50_000)]
    public async Task<IActionResult> ReorderCategories([FromBody] ReorderCategoriesRequest request, CancellationToken ct) =>
        Ok(new { data = await categories.ReorderAsync(request, ct) });

    [HttpPost("categories/{id:guid}/hide")]
    [RequirePermission(Permissions.CatalogManage)]
    [RequestSizeLimit(2_000)]
    public async Task<IActionResult> HideCategory(Guid id, [FromBody] TaxonomyVersionRequest request, CancellationToken ct) =>
        Ok(new { data = await categories.SetHiddenAsync(id, true, request, ct) });

    [HttpPost("categories/{id:guid}/show")]
    [RequirePermission(Permissions.CatalogManage)]
    [RequestSizeLimit(2_000)]
    public async Task<IActionResult> ShowCategory(Guid id, [FromBody] TaxonomyVersionRequest request, CancellationToken ct) =>
        Ok(new { data = await categories.SetHiddenAsync(id, false, request, ct) });

    /// <summary>Only an empty category (no subcategories, no products, no margin floor) can be deleted.</summary>
    [HttpDelete("categories/{id:guid}")]
    [RequirePermission(Permissions.CatalogManage)]
    public async Task<IActionResult> DeleteCategory(Guid id, [FromQuery] long? expectedVersion, CancellationToken ct)
    {
        await categories.DeleteAsync(id, expectedVersion, ct);
        return NoContent();
    }

    // ----- brands -----

    /// <summary>Query: <c>q</c> (part of name or slug), <c>page</c>, <c>pageSize</c> (at most 100). Hidden brands included.</summary>
    [HttpGet("brands")]
    [RequirePermission(Permissions.CatalogManage)]
    public async Task<IActionResult> Brands([FromQuery] string? q, [FromQuery] int page = 1, [FromQuery] int pageSize = 50, CancellationToken ct = default) =>
        Ok(new { data = await brands.ListAsync(q, page, pageSize, ct) });

    [HttpPost("brands")]
    [RequirePermission(Permissions.CatalogManage)]
    [RequestSizeLimit(20_000)]
    public async Task<IActionResult> CreateBrand([FromBody] CreateBrandRequest request, CancellationToken ct) =>
        StatusCode(StatusCodes.Status201Created, new { data = await brands.CreateAsync(request, ct) });

    [HttpPut("brands/{id:guid}")]
    [RequirePermission(Permissions.CatalogManage)]
    [RequestSizeLimit(20_000)]
    public async Task<IActionResult> UpdateBrand(Guid id, [FromBody] UpdateBrandRequest request, CancellationToken ct) =>
        Ok(new { data = await brands.UpdateAsync(id, request, ct) });

    [HttpPost("brands/{id:guid}/hide")]
    [RequirePermission(Permissions.CatalogManage)]
    [RequestSizeLimit(2_000)]
    public async Task<IActionResult> HideBrand(Guid id, [FromBody] TaxonomyVersionRequest request, CancellationToken ct) =>
        Ok(new { data = await brands.SetHiddenAsync(id, true, request, ct) });

    [HttpPost("brands/{id:guid}/show")]
    [RequirePermission(Permissions.CatalogManage)]
    [RequestSizeLimit(2_000)]
    public async Task<IActionResult> ShowBrand(Guid id, [FromBody] TaxonomyVersionRequest request, CancellationToken ct) =>
        Ok(new { data = await brands.SetHiddenAsync(id, false, request, ct) });

    /// <summary>Only a brand no live product and no margin floor uses can be deleted.</summary>
    [HttpDelete("brands/{id:guid}")]
    [RequirePermission(Permissions.CatalogManage)]
    public async Task<IActionResult> DeleteBrand(Guid id, [FromQuery] long? expectedVersion, CancellationToken ct)
    {
        await brands.DeleteAsync(id, expectedVersion, ct);
        return NoContent();
    }
}
