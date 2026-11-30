using System.Text.Json.Serialization;

namespace Mechware.Application.Payments;

/// <summary>
/// <c>Payments:BankTransfer:*</c> (E5.6). The account details live only in configuration (never in the repository); until all five are
/// set, bank transfer is unavailable (409 <c>BANK_TRANSFER_UNAVAILABLE</c>). <see cref="PayWithinWorkingDays"/>: owner decision, default 3.
/// </summary>
public sealed class BankTransferOptions
{
    public const string SectionName = "Payments:BankTransfer";

    public string? AccountName { get; set; }
    public string? AccountNumber { get; set; }
    public string? BankName { get; set; }
    public string? Branch { get; set; }
    public string? RoutingNumber { get; set; }

    /// <summary>Whole Dhaka working days (Sunday-Thursday, minus <see cref="Holidays"/>) after the day the window starts (1-10).</summary>
    public int PayWithinWorkingDays { get; set; } = 3;

    public List<DateOnly> Holidays { get; set; } = [];

    public bool Available => new[] { AccountName, AccountNumber, BankName, Branch, RoutingNumber }.All(v => !string.IsNullOrWhiteSpace(v));

    /// <summary>The end (Dhaka midnight) of the <see cref="PayWithinWorkingDays"/>-th working day after the Dhaka day of <paramref name="startUtc"/>.</summary>
    public DateTime DueAtUtc(DateTime startUtc)
    {
        var day = DateOnly.FromDateTime(DateTime.SpecifyKind(startUtc, DateTimeKind.Utc).AddHours(6));
        for (var left = PayWithinWorkingDays; left > 0;)
        {
            day = day.AddDays(1);
            if (day.DayOfWeek is not (DayOfWeek.Friday or DayOfWeek.Saturday) && !Holidays.Contains(day)) left--;
        }
        return DateTime.SpecifyKind(day.AddDays(1).ToDateTime(TimeOnly.MinValue).AddHours(-6), DateTimeKind.Utc);
    }

    public static BankTransferOptions Validated(BankTransferOptions? o)
    {
        o ??= new BankTransferOptions();
        if (o.PayWithinWorkingDays is < 1 or > 10) throw new InvalidOperationException($"{SectionName}:PayWithinWorkingDays must be 1 to 10.");
        return o;
    }
}

/// <summary>
/// What the buyer needs to pay by bank transfer: <paramref name="Status"/> = <c>awaiting_bank_transfer</c>, <c>checking_transfer</c> (staff
/// recorded money, a second person is checking it), <c>paid</c> or <c>cancelled</c>. The payment reference is the order number.
/// </summary>
public sealed record BankTransferInstructionsDto(string Status, string OrderNumber, long AmountMinor, string Currency, string PaymentReference,
    DateTime? PayByUtc, string? PurchaseOrderNumber, string AccountName, string AccountNumber, string BankName, string Branch, string RoutingNumber);

/// <summary><c>POST admin/orders/{orderId}/bank-transfers</c>: strict JSON integers; the amount must be the order total.</summary>
[JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record RecordBankTransferRequest(long AmountMinor, string? Reference, DateOnly? ReceivedOn, string? Note = null);

public sealed record RejectBankTransferRequest(string? Reason);

/// <summary>Staff view of one recorded transfer (never sent to a buyer).</summary>
public sealed record BankTransferDto(Guid Id, Guid OrderId, string OrderNumber, long AmountMinor, string Currency, string Reference,
    DateOnly ReceivedOn, string? Note, string Status, Guid RecordedBy, DateTime RecordedAtUtc, Guid? VerifiedBy, DateTime? VerifiedAtUtc,
    Guid? PaymentId, Guid? RejectedBy, DateTime? RejectedAtUtc, string? DecisionReason);

/// <summary><paramref name="Replayed"/>: the same reference was already recorded for this order with the same amount and day; nothing new.</summary>
public sealed record RecordedBankTransfer(BankTransferDto Transfer, bool Replayed);

/// <summary>An order awaiting a bank transfer, oldest due first, with its open recorded transfer (if any).</summary>
public sealed record BankTransferQueueItem(Guid OrderId, string OrderNumber, long GrandTotalMinor, string Currency, DateTime PlacedAtUtc,
    DateTime? PaymentDueAtUtc, Guid? CompanyId, string? PurchaseOrderNumber, BankTransferDto? Recorded);

/// <summary>
/// Bank transfer / PO payment (E5.6). The buyer chooses it; Finance records the money; someone else verifies it with step-up, which
/// captures the payment, confirms the order and commits its held stock in ONE transaction. The actor is the signed-in user.
/// </summary>
public interface IBankTransferService
{
    /// <summary>409 <c>BANK_TRANSFER_UNAVAILABLE</c> until the account details are configured.</summary>
    void EnsureAvailable();

    /// <summary>The buyer's own unpaid order (404 otherwise). Idempotent; extends the time to pay and the stock hold to the bank window.</summary>
    Task<BankTransferInstructionsDto> ChooseAsync(Guid userId, Guid orderId, CancellationToken ct = default);

    /// <summary>The buyer's own bank-transfer order (404 otherwise, also for an order paid another way).</summary>
    Task<BankTransferInstructionsDto> InstructionsAsync(Guid userId, Guid orderId, CancellationToken ct = default);

    Task<IReadOnlyList<BankTransferQueueItem>> QueueAsync(CancellationToken ct = default);

    Task<RecordedBankTransfer> RecordAsync(Guid orderId, RecordBankTransferRequest request, CancellationToken ct = default);

    /// <summary>A verified transfer verified again returns it unchanged (never a second capture); 409 for the recorder.</summary>
    Task<BankTransferDto> VerifyAsync(Guid transferId, CancellationToken ct = default);

    Task<BankTransferDto> RejectAsync(Guid transferId, RejectBankTransferRequest request, CancellationToken ct = default);
}
