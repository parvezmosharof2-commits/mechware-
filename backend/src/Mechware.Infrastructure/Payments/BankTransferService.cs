using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Mechware.Application.Identity;
using Mechware.Application.Inventory;
using Mechware.Application.Orders;
using Mechware.Application.Payments;
using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Credit;
using Mechware.Domain.Identity;
using Mechware.Domain.Orders;
using Mechware.Domain.Payments;
using Mechware.Infrastructure.Persistence;
using Mechware.Infrastructure.Persistence.Outbox;

namespace Mechware.Infrastructure.Payments;

/// <summary>
/// E5.6. Lock order of a verification: the receipt row, then the order row, then (inside the inventory service) the inventory rows and
/// the holds: the global payments → orders → … → inventory order, so it cannot deadlock a cancel, a webhook or the sweeper. The stock
/// stays held for the whole bank window (extended at choice or approval), and the verification commits that hold in its own transaction:
/// if the hold is gone, nothing is captured or confirmed (409 <c>STOCK_HOLD_LOST</c>), so a paid order can never miss its deduction.
/// </summary>
public sealed class BankTransferService(
    MechwareDbContext db, ICurrentUserService user, IInventoryService inventory, IDeliveryDeadlineCalculator deadlines,
    BankTransferOptions options, TimeProvider clock) : IBankTransferService
{
    public const string ChosenAction = "payment.bank_transfer_chosen";
    public const string VerifiedAction = "payment.bank_transfer_verified";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private Guid Actor => user.UserId ?? throw new UnauthorizedAccessException("Authentication required.");
    private DateTime Now => clock.GetUtcNow().UtcDateTime;

    public void EnsureAvailable()
    {
        if (!options.Available) throw new ConflictException("BANK_TRANSFER_UNAVAILABLE", "Payment by bank transfer is not available yet.");
    }

    public async Task<BankTransferInstructionsDto> ChooseAsync(Guid userId, Guid orderId, CancellationToken ct = default)
    {
        EnsureAvailable();
        var now = Now;
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var order = await LockOrderAsync(orderId, ct);
        if (order is null || order.UserId != userId) throw new KeyNotFoundException("Order not found.");
        if (order.PaymentMethod == OrderPaymentMethod.BankTransfer) return await InstructionsOfAsync(order, ct);   // a replay changes nothing

        order.ChooseBankTransfer(options.DueAtUtc(now), now);
        // An order waiting for approval keeps its approval hold; the approval moves both clocks to the bank window (OrderService).
        if (order.Status == OrderStatus.PendingPayment && !await inventory.ExtendHoldAsync(order.Id, order.PaymentDueAtUtc!.Value, ct))
            throw new ConflictException("STOCK_HOLD_LOST", "The items of this order are no longer held for you. Place the order again.");
        db.AuditLogs.Add(Audit(ChosenAction, "orders", order.Id, new { OrderId = order.Id, order.OrderNumber, order.PaymentDueAtUtc }, now, userId));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await InstructionsOfAsync(order, ct);
    }

    public async Task<BankTransferInstructionsDto> InstructionsAsync(Guid userId, Guid orderId, CancellationToken ct = default)
    {
        EnsureAvailable();
        var order = await db.Orders.AsNoTracking()
                        .FirstOrDefaultAsync(o => o.Id == orderId && o.UserId == userId && o.PaymentMethod == OrderPaymentMethod.BankTransfer, ct)
                    ?? throw new KeyNotFoundException("Order not found.");
        return await InstructionsOfAsync(order, ct);
    }

    private async Task<BankTransferInstructionsDto> InstructionsOfAsync(Order order, CancellationToken ct)
    {
        var status = order.Status switch
        {
            OrderStatus.PendingApproval => "awaiting_approval",
            OrderStatus.PendingPayment => await db.BankTransferReceipts.AnyAsync(r => r.OrderId == order.Id && r.Status == BankTransferStatus.Recorded, ct)
                ? "checking_transfer" : "awaiting_bank_transfer",
            OrderStatus.Cancelled => "cancelled",
            _ => "paid"
        };
        return new BankTransferInstructionsDto(status, order.OrderNumber, order.GrandTotalMinor, order.Currency, order.OrderNumber,
            order.Status == OrderStatus.PendingPayment ? order.PaymentDueAtUtc : null, order.PurchaseOrderNumber,
            options.AccountName!, options.AccountNumber!, options.BankName!, options.Branch!, options.RoutingNumber!);
    }

    public async Task<IReadOnlyList<BankTransferQueueItem>> QueueAsync(CancellationToken ct = default)
    {
        var orders = await db.Orders.AsNoTracking()
            .Where(o => o.Status == OrderStatus.PendingPayment && o.PaymentMethod == OrderPaymentMethod.BankTransfer)
            .OrderBy(o => o.PaymentDueAtUtc).Take(200).ToListAsync(ct);
        var ids = orders.Select(o => o.Id).ToList();
        // The open receipt waiting for a second person; failing that, the last rejected one, so Finance sees the order was tried before.
        var receipts = await db.BankTransferReceipts.AsNoTracking()
            .Where(r => ids.Contains(r.OrderId) && r.Status != BankTransferStatus.Verified).ToListAsync(ct);
        var recorded = receipts.GroupBy(r => r.OrderId).ToDictionary(g => g.Key, g =>
            g.FirstOrDefault(r => r.Status == BankTransferStatus.Recorded) ?? g.OrderByDescending(r => r.RejectedAtUtc).First());
        return [.. orders.Select(o => new BankTransferQueueItem(o.Id, o.OrderNumber, o.GrandTotalMinor, o.Currency, o.PlacedAtUtc, o.PaymentDueAtUtc,
            o.CompanyId, o.PurchaseOrderNumber, recorded.TryGetValue(o.Id, out var r) ? ToDto(r, o.OrderNumber) : null))];
    }

    public async Task<RecordedBankTransfer> RecordAsync(Guid orderId, RecordBankTransferRequest request, CancellationToken ct = default)
    {
        var (actor, now) = (Actor, Now);
        var reference = CreditPayment.Normalise(request.Reference, "reference", CreditPayment.MinReferenceLength, CreditPayment.MaxReferenceLength);
        var receivedOn = request.ReceivedOn ?? throw new ValidationException("receivedOn", "Give the day the money was received.");
        if (await ReplayAsync(orderId, reference, request.AmountMinor, receivedOn, ct) is { } replay) return replay;
        // The same bank transaction id recorded as a credit payment would count one transfer twice.
        if (await db.CreditPayments.AnyAsync(p => p.Reference == reference && p.Status != CreditPaymentStatus.Rejected, ct))
            throw Duplicate();

        var order = await db.Orders.AsNoTracking().FirstOrDefaultAsync(o => o.Id == orderId, ct) ?? throw new KeyNotFoundException("Order not found.");
        if (order.PaymentMethod != OrderPaymentMethod.BankTransfer)
            throw new ConflictException("ORDER_NOT_BANK_TRANSFER", "The buyer has not chosen to pay this order by bank transfer.");
        if (order.Status != OrderStatus.PendingPayment) throw new ConflictException("ORDER_NOT_PAYABLE", $"An order that is {order.Status} cannot be paid.");

        var receipt = BankTransferReceipt.Record(order.Id, order.GrandTotalMinor, request.AmountMinor, reference, receivedOn,
            CreditCalendar.DhakaDate(order.PlacedAtUtc), request.Note, actor, now);
        db.BankTransferReceipts.Add(receipt);
        db.AuditLogs.Add(Audit("payment.bank_transfer_recorded", "bank_transfer_receipts", receipt.Id,
            new { receipt.OrderId, order.OrderNumber, receipt.AmountMinor, receipt.ReceivedOn }, now));
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation } pg)
        {
            db.ChangeTracker.Clear();
            if (await ReplayAsync(orderId, reference, request.AmountMinor, receivedOn, ct) is { } raced) return raced;
            if (pg.ConstraintName == "ux_bank_transfer_receipts_live_order")
                throw new ConflictException("BANK_TRANSFER_ALREADY_RECORDED", "A transfer is already recorded for this order. Reject it first if it is wrong.");
            throw Duplicate();
        }
        return new RecordedBankTransfer(ToDto(receipt, order.OrderNumber), false);
    }

    public async Task<BankTransferDto> VerifyAsync(Guid transferId, CancellationToken ct = default)
    {
        var (actor, now) = (Actor, Now);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        // A second verifier waits on this lock, then finds the receipt verified and gets it back unchanged: never a second capture.
        var receipt = await LockReceiptAsync(transferId, ct);
        var order = (await LockOrderAsync(receipt.OrderId, ct))!;
        var payment = new Payment(Guid.NewGuid(), order.Id, BankTransferReceipt.ProviderName, receipt.Reference, receipt.AmountMinor, receipt.Currency);
        if (!receipt.Verify(actor, payment.Id, now)) return ToDto(receipt, order.OrderNumber);   // four eyes first, then the replay

        if (order.Status != OrderStatus.PendingPayment) throw new ConflictException("ORDER_NOT_PAYABLE", $"An order that is {order.Status} cannot be paid.");
        if (order.PaymentDueAtUtc <= now) throw new ConflictException("ORDER_PAYMENT_EXPIRED", "The time to pay this order ran out before the transfer was verified.");
        if (receipt.AmountMinor != order.GrandTotalMinor || receipt.Currency != order.Currency)
            throw new ConflictException("BANK_TRANSFER_AMOUNT_MISMATCH", "The recorded amount is not the order total.");

        payment.MarkCaptured(now);
        db.Payments.Add(payment);
        var sellerIds = order.SubOrders.Select(s => s.SellerId).Distinct().ToList();
        order.Confirm(await deadlines.ForConfirmationAsync(order.ShipToJson, sellerIds, now, ct), actor, "Bank transfer verified", now);
        db.AuditLogs.Add(Audit(VerifiedAction, "bank_transfer_receipts", receipt.Id,
            new { receipt.OrderId, order.OrderNumber, receipt.AmountMinor, PaymentId = payment.Id, receipt.RecordedBy }, now));
        db.OutboxMessages.Add(new OutboxMessage
        {
            Id = Guid.NewGuid(),
            EventType = VerifiedAction,
            AggregateType = nameof(Order),
            AggregateId = order.Id,
            OccurredAtUtc = now,
            Payload = JsonSerializer.Serialize(new { OrderId = order.Id, PaymentId = payment.Id, receipt.AmountMinor }, Json)
        });
        await db.SaveChangesAsync(ct);

        // The held stock becomes a deduction in THIS transaction. No hold left means nothing is held for the buyer any more: roll back.
        if (await inventory.CommitAsync(order.Id, ct) == 0)
            throw new ConflictException("STOCK_HOLD_LOST", "The order's stock is no longer held, so it cannot be confirmed. Nothing was captured.");
        await tx.CommitAsync(ct);
        return ToDto(receipt, order.OrderNumber);
    }

    public async Task<BankTransferDto> RejectAsync(Guid transferId, RejectBankTransferRequest request, CancellationToken ct = default)
    {
        var (actor, now) = (Actor, Now);
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var receipt = await LockReceiptAsync(transferId, ct);
        receipt.Reject(actor, request.Reason, now);
        var number = await db.Orders.Where(o => o.Id == receipt.OrderId).Select(o => o.OrderNumber).SingleAsync(ct);
        db.AuditLogs.Add(Audit("payment.bank_transfer_rejected", "bank_transfer_receipts", receipt.Id,
            new { receipt.OrderId, OrderNumber = number, receipt.AmountMinor, Reason = receipt.DecisionReason }, now));
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(receipt, number);
    }

    private async Task<RecordedBankTransfer?> ReplayAsync(Guid orderId, string reference, long amountMinor, DateOnly receivedOn, CancellationToken ct)
    {
        var existing = await db.BankTransferReceipts.AsNoTracking()
            .FirstOrDefaultAsync(r => r.Reference == reference && r.Status != BankTransferStatus.Rejected, ct);
        if (existing is null) return null;
        if (existing.OrderId != orderId || existing.AmountMinor != amountMinor || existing.ReceivedOn != receivedOn) throw Duplicate();
        var number = await db.Orders.AsNoTracking().Where(o => o.Id == orderId).Select(o => o.OrderNumber).SingleAsync(ct);
        return new RecordedBankTransfer(ToDto(existing, number), true);
    }

    private static ConflictException Duplicate() => new("BANK_TRANSFER_DUPLICATE_REFERENCE",
        "This bank reference is already recorded (for this or another order, or as a credit payment). Reject the wrong entry first.");

    private async Task<Order?> LockOrderAsync(Guid orderId, CancellationToken ct) =>
        (await db.Orders.FromSqlInterpolated($"SELECT o.*, o.xmin FROM orders o WHERE o.id = {orderId} FOR UPDATE")
            .Include(o => o.SubOrders).ToListAsync(ct)).SingleOrDefault();

    private async Task<BankTransferReceipt> LockReceiptAsync(Guid id, CancellationToken ct) =>
        (await db.BankTransferReceipts.FromSqlInterpolated($"SELECT r.*, r.xmin FROM bank_transfer_receipts r WHERE r.id = {id} FOR UPDATE").ToListAsync(ct))
        .SingleOrDefault() ?? throw new KeyNotFoundException("Transfer not found.");

    private AuditLog Audit(string action, string entity, Guid id, object after, DateTime now, Guid? actor = null) =>
        new(Guid.NewGuid(), actor ?? Actor, user.IpAddress, action, entity, id.ToString(), null, JsonSerializer.Serialize(after, Json), user.CorrelationId, now);

    private static BankTransferDto ToDto(BankTransferReceipt r, string orderNumber) => new(r.Id, r.OrderId, orderNumber, r.AmountMinor, r.Currency,
        r.Reference, r.ReceivedOn, r.Note, r.Status.ToString().ToLowerInvariant(), r.RecordedBy, r.CreatedAtUtc, r.VerifiedBy, r.VerifiedAtUtc,
        r.PaymentId, r.RejectedBy, r.RejectedAtUtc, r.DecisionReason);
}
