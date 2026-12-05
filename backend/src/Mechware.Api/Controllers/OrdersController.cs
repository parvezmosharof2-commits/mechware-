using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Mechware.Application.Cart;
using Mechware.Application.Identity;
using Mechware.Application.Orders;
using Mechware.Domain.Common.Exceptions;

namespace Mechware.Api.Controllers;

/// <summary>
/// What the buyer asks for: items and quantities, and which saved address or company site to deliver to. Every price,
/// tax, discount, total and the address text itself are the server's own; other JSON members are not bound and are ignored.
/// <c>ExpectedGrandTotalMinor</c>, the total the buyer was shown, can only refuse the order (409 <c>PRICE_CHANGED</c> when the
/// server's total is higher); it never sets a price.
/// </summary>
public sealed record PlaceOrderBody(IReadOnlyList<PlaceOrderLine> Lines, Guid? ShippingAddressId = null, Guid? CompanyId = null, bool PayOnCredit = false, IReadOnlyList<string>? CouponCodes = null, Guid? ShipToSiteId = null, Guid? CostCentreId = null, string? PurchaseOrderNumber = null, long? ExpectedGrandTotalMinor = null, string? PaymentMethod = null);

/// <summary>The lines and destination to price delivery for. Like an order, it carries no money: shipping is the server's own.</summary>
public sealed record ShippingQuoteBody(IReadOnlyList<PlaceOrderLine> Lines, Guid? ShippingAddressId = null, Guid? CompanyId = null, IReadOnlyList<string>? CouponCodes = null, Guid? ShipToSiteId = null);

public sealed record CancelOrderBody(string? Reason);

[ApiController]
[Authorize]
[Route("api/v1/orders")]
public sealed class OrdersController(IOrderService orders, ICurrentUserService currentUser, ICartService cart, ILogger<OrdersController> logger,
    Application.Payments.IBankTransferService bankTransfers) : ControllerBase
{
    private Guid Actor => currentUser.UserId ?? throw new UnauthorizedAccessException("Authentication required.");

    /// <summary>Places an order. The <c>Idempotency-Key</c> header is required: retrying a request with the same key and body returns the first order.</summary>
    [HttpPost]
    [ProducesResponseType(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<IActionResult> Place([FromBody] PlaceOrderBody body, [FromHeader(Name = "Idempotency-Key")] string? idempotencyKey, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(idempotencyKey))
            throw new ValidationException("Idempotency-Key", "The Idempotency-Key header is required.");
        // E5.6: "bank_transfer" (or nothing). Checked before anything is placed, so a refusal never leaves an order behind.
        var byTransfer = body.PaymentMethod switch
        {
            null => false,
            "bank_transfer" when !body.PayOnCredit => true,
            _ => throw new ValidationException("paymentMethod", "Use \"bank_transfer\" (not with credit terms), or leave it out.")
        };
        if (byTransfer) bankTransfers.EnsureAvailable();

        var placed = await orders.PlaceAsync(new PlaceOrderRequest(Actor, idempotencyKey, body.Lines ?? [], body.ShippingAddressId, body.CompanyId, body.PayOnCredit, body.CouponCodes, body.ShipToSiteId, body.CostCentreId, body.PurchaseOrderNumber, body.ExpectedGrandTotalMinor), ct);

        // The order is committed; the ordered lines now leave the buyer's server cart. A cart store that is down must never undo
        // or fail an order that exists, so this only logs. A replay cleans too: the first response may have been lost before it did.
        await RemoveOrderedLinesFromCartAsync(body.Lines, ct);
        // Idempotent, so a replay chooses again harmlessly; the order is committed either way and can be switched later on its own route.
        if (byTransfer) await bankTransfers.ChooseAsync(Actor, placed.OrderId, ct);

        // A replay is not a new resource: 200 with the original order, 201 only for the request that created it.
        return placed.Replayed
            ? Ok(new { data = placed })
            : Created($"/api/v1/orders/{placed.OrderId}", new { data = placed });
    }

    /// <summary>The signed-in buyer's own orders, newest first. <c>pageSize</c> is at most 50.</summary>
    [HttpGet]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<IActionResult> List([FromQuery] int page = 1, [FromQuery] int pageSize = 20, CancellationToken ct = default) =>
        Ok(new { data = await orders.ListAsync(Actor, page, pageSize, ct) });

    /// <summary>
    /// What delivery would cost for these lines and destination, per seller, without placing an order or holding stock (E8.2).
    /// Refused with 422 <c>SHIPPING_NOT_AVAILABLE</c>, <c>SHIPPING_QUOTE_ONLY</c> or <c>VARIANT_WEIGHT_MISSING</c>, as placement would be.
    /// </summary>
    [HttpPost("shipping-quote")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status422UnprocessableEntity)]
    public async Task<IActionResult> QuoteShipping([FromBody] ShippingQuoteBody body, CancellationToken ct) =>
        Ok(new { data = await orders.QuoteShippingAsync(new ShippingQuoteRequest(Actor, body.Lines ?? [], body.ShippingAddressId, body.CompanyId, body.CouponCodes, body.ShipToSiteId), ct) });

    /// <summary>Cancels the caller's own order while it is still pending.</summary>
    [HttpPost("{orderId:guid}/cancel")]
    public async Task<IActionResult> Cancel(Guid orderId, [FromBody] CancelOrderBody body, CancellationToken ct) =>
        Ok(new { data = await orders.CancelAsync(Actor, orderId, body?.Reason ?? string.Empty, ct) });

    [HttpGet("{orderId:guid}")]
    public async Task<IActionResult> Get(Guid orderId, CancellationToken ct) =>
        Ok(new { data = await orders.GetAsync(Actor, orderId, ct) });

    /// <summary>The caller's own order by its number (<c>MW-YYMMDD-XXXXXX</c>); anything else, however malformed, is the same 404.</summary>
    [HttpGet("by-number/{orderNumber}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetByNumber(string orderNumber, CancellationToken ct) =>
        Ok(new { data = await orders.GetByNumberAsync(Actor, orderNumber, ct) });

    /// <summary>Removes exactly the ordered variants from the caller's cart; other lines stay. Best effort: any failure is logged, never raised.</summary>
    private async Task RemoveOrderedLinesFromCartAsync(IReadOnlyList<PlaceOrderLine>? lines, CancellationToken ct)
    {
        try
        {
            var owner = CartOwner.ForUser(Actor);
            foreach (var variantId in (lines ?? []).Select(l => l.VariantId).Distinct())
                await cart.ApplyAsync(owner, new CartOperation.Remove(variantId), ifMatch: null, ct);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "The order was placed but the ordered lines could not be removed from the buyer's cart.");
        }
    }
}
