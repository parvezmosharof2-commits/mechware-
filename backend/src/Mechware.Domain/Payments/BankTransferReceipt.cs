using Mechware.Domain.Common.Exceptions;
using Mechware.Domain.Credit;

namespace Mechware.Domain.Payments;

public enum BankTransferStatus
{
    Recorded = 1,
    Verified = 2,
    Rejected = 3
}

/// <summary>
/// A bank transfer (or PO payment) Finance saw arrive for one order (E5.6). Recording confirms nothing; only a verification by a
/// different person (with step-up) captures a <see cref="Payment"/> and confirms the order. The amount must be the order's total:
/// a short or over payment is refused, never held, because there is no partial confirmation and no offline refund flow yet.
/// The reference is the bank's transaction id, normalised like a credit payment's (one key for "ab-123" and "AB 123").
/// </summary>
public sealed class BankTransferReceipt : Common.Primitives.Entity<Guid>
{
    public const string ProviderName = "bank_transfer";
    public const int MaxTextLength = 500;

    public Guid OrderId { get; private set; }
    public long AmountMinor { get; private set; }
    public string Currency { get; private set; } = "BDT";
    public string Reference { get; private set; } = string.Empty;
    public DateOnly ReceivedOn { get; private set; }
    public string? Note { get; private set; }
    public BankTransferStatus Status { get; private set; } = BankTransferStatus.Recorded;
    public Guid RecordedBy { get; private set; }
    public Guid? VerifiedBy { get; private set; }
    public DateTime? VerifiedAtUtc { get; private set; }
    public Guid? PaymentId { get; private set; }
    public Guid? RejectedBy { get; private set; }
    public DateTime? RejectedAtUtc { get; private set; }
    public string? DecisionReason { get; private set; }

    private BankTransferReceipt() { }

    /// <param name="orderTotalMinor">The order's own grand total; any other amount is refused (409 <c>BANK_TRANSFER_AMOUNT_MISMATCH</c>).</param>
    public static BankTransferReceipt Record(Guid orderId, long orderTotalMinor, long amountMinor, string? reference, DateOnly receivedOn,
        DateOnly placedOn, string? note, Guid recordedBy, DateTime nowUtc)
    {
        if (amountMinor <= 0) throw new ValidationException("amountMinor", "The amount must be positive.");
        if (amountMinor != orderTotalMinor)
            throw new ConflictException("BANK_TRANSFER_AMOUNT_MISMATCH",
                $"The order total is {orderTotalMinor} poisha; {amountMinor} was given. A short or over payment cannot confirm an order.");
        if (receivedOn > CreditCalendar.DhakaDate(nowUtc) || receivedOn < placedOn)
            throw new ValidationException("receivedOn", "The day received cannot be in the future or before the order was placed.");
        note = string.IsNullOrWhiteSpace(note) ? null : note.Trim();
        if (note?.Length > MaxTextLength) throw new ValidationException("note", $"At most {MaxTextLength} characters.");
        return new BankTransferReceipt
        {
            Id = Guid.NewGuid(),
            OrderId = orderId,
            AmountMinor = amountMinor,
            Reference = CreditPayment.Normalise(reference, "reference", CreditPayment.MinReferenceLength, CreditPayment.MaxReferenceLength),
            ReceivedOn = receivedOn,
            Note = note,
            RecordedBy = recordedBy,
            CreatedAtUtc = nowUtc
        };
    }

    private void RequireOtherPerson(Guid actor)
    {
        if (actor == RecordedBy)
            throw new ConflictException("BANK_TRANSFER_FOUR_EYES", "The person who recorded a transfer cannot verify or reject it. Someone else must.");
    }

    /// <returns>False when it was already verified (a replay: nothing changes, nothing is captured again).</returns>
    public bool Verify(Guid actor, Guid paymentId, DateTime nowUtc)
    {
        RequireOtherPerson(actor);
        if (Status == BankTransferStatus.Verified) return false;
        if (Status != BankTransferStatus.Recorded) throw new ConflictException("BANK_TRANSFER_NOT_RECORDED", $"A {Status} transfer cannot be verified.");
        (Status, VerifiedBy, VerifiedAtUtc, PaymentId, UpdatedAtUtc) = (BankTransferStatus.Verified, actor, nowUtc, paymentId, nowUtc);
        return true;
    }

    /// <summary>Four eyes too; frees the reference and the order for a corrected entry. Confirms and releases nothing.</summary>
    public void Reject(Guid actor, string? reason, DateTime nowUtc)
    {
        RequireOtherPerson(actor);
        if (Status != BankTransferStatus.Recorded) throw new ConflictException("BANK_TRANSFER_NOT_RECORDED", $"A {Status} transfer cannot be rejected.");
        reason = reason?.Trim();
        if (reason is not { Length: >= 5 and <= MaxTextLength }) throw new ValidationException("reason", $"Give a reason of 5 to {MaxTextLength} characters.");
        (Status, RejectedBy, RejectedAtUtc, DecisionReason, UpdatedAtUtc) = (BankTransferStatus.Rejected, actor, nowUtc, reason, nowUtc);
    }
}
