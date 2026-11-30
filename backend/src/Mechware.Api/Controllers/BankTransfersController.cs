using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Mechware.Api.Authorization;
using Mechware.Application.Identity;
using Mechware.Application.Payments;
using Mechware.Domain.Identity;

namespace Mechware.Api.Controllers;

/// <summary>
/// The buyer's side of bank transfer / PO payment (E5.6): choose it for an own unpaid order (idempotent; the order stays pending payment
/// for <c>Payments:BankTransfer:PayWithinWorkingDays</c> working days and its stock stays held) and read the instructions. Pay with the
/// order number as the payment reference.
/// </summary>
[ApiController]
[Authorize]
[Route("api/v1/orders/{orderId:guid}/payment/bank-transfer")]
public sealed class OrderBankTransferController(IBankTransferService transfers, ICurrentUserService currentUser) : ControllerBase
{
    private Guid Actor => currentUser.UserId ?? throw new UnauthorizedAccessException("Authentication required.");

    [HttpPost]
    public async Task<IActionResult> Choose(Guid orderId, CancellationToken ct) => Private(Ok(new { data = await transfers.ChooseAsync(Actor, orderId, ct) }));

    [HttpGet]
    public async Task<IActionResult> Get(Guid orderId, CancellationToken ct) => Private(Ok(new { data = await transfers.InstructionsAsync(Actor, orderId, ct) }));

    /// <summary>The instructions carry the bank account: never cached by a browser or proxy.</summary>
    private IActionResult Private(IActionResult result)
    {
        Response.Headers.CacheControl = "private, no-store";
        return result;
    }
}

/// <summary>
/// Finance's side (E5.6): the queue of orders awaiting a transfer, recording money received (<c>payments.record_transfer</c>; the same
/// reference, order, amount and day again is a replay, 200), and a DIFFERENT person verifying it (<c>payments.verify_transfer</c> plus an
/// authenticator code), which captures the payment, confirms the order and commits its stock in one transaction. A wrong entry is
/// rejected (four eyes, no code: nothing is confirmed) and recorded again.
/// </summary>
[ApiController]
[Route("api/v1/admin")]
public sealed class AdminBankTransfersController(IBankTransferService transfers) : ControllerBase
{
    public const string VerifyStepUpAction = "payment.bank_transfer.verify";

    [HttpGet("bank-transfers")]
    [RequirePermission(Permissions.PaymentsRecordTransfer)]
    public async Task<IActionResult> Queue(CancellationToken ct)
    {
        Response.Headers.CacheControl = "private, no-store";
        return Ok(new { data = new { items = await transfers.QueueAsync(ct) } });
    }

    [HttpPost("orders/{orderId:guid}/bank-transfers")]
    [RequirePermission(Permissions.PaymentsRecordTransfer)]
    public async Task<IActionResult> Record(Guid orderId, [FromBody] RecordBankTransferRequest body, CancellationToken ct)
    {
        var recorded = await transfers.RecordAsync(orderId, body, ct);
        return recorded.Replayed
            ? Ok(new { data = recorded.Transfer })
            : Created($"/api/v1/admin/bank-transfers/{recorded.Transfer.Id}", new { data = recorded.Transfer });
    }

    [HttpPost("bank-transfers/{transferId:guid}/verify")]
    [RequirePermission(Permissions.PaymentsVerifyTransfer)]
    [RequireStepUp(VerifyStepUpAction)]
    public async Task<IActionResult> Verify(Guid transferId, CancellationToken ct) => Ok(new { data = await transfers.VerifyAsync(transferId, ct) });

    [HttpPost("bank-transfers/{transferId:guid}/reject")]
    [RequirePermission(Permissions.PaymentsVerifyTransfer)]
    public async Task<IActionResult> Reject(Guid transferId, [FromBody] RejectBankTransferRequest body, CancellationToken ct) =>
        Ok(new { data = await transfers.RejectAsync(transferId, body, ct) });
}
