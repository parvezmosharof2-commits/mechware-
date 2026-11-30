// Bank transfer / PO payment (E5.6 backend, E3.5 screens): wire types and pure helpers. The server decides every amount and status;
// nothing here computes what is owed. Bank details come from the API (server configuration), never from this repository.

// Pure and self-contained (model files do not import each other at run time, so node --test can load them).
const sameId = (a: string | null | undefined, b: string | null | undefined): boolean => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const formatBdt = (minor: number): string => `${Math.floor(minor / 100).toLocaleString('en-US')}.${String(minor % 100).padStart(2, '0')}`;
/** BDT text to poisha without floats ("5,000.5" is 500050); anything else gives null. */
const bdtToPoisha = (text: string): number | null => {
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text.trim().replace(/,/g, ''));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0') : null;
};
const isIsoDay = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
/** Today in Dhaka (UTC+6, no DST), the day the server uses. */
const dhakaToday = (now: number = Date.now()): string => new Date(now + 6 * 3_600_000).toISOString().slice(0, 10);

export const BANK_TRANSFER_PERMISSIONS = { record: 'payments.record_transfer', verify: 'payments.verify_transfer' } as const;

/** Value of `paymentMethod` in `POST /orders`. */
export const BANK_TRANSFER_METHOD = 'bank_transfer';

export type BuyerTransferStatus = 'awaiting_approval' | 'awaiting_bank_transfer' | 'checking_transfer' | 'paid' | 'cancelled';
export type TransferReceiptStatus = 'recorded' | 'verified' | 'rejected';

/** `GET /orders/{id}/payment/bank-transfer`. The bank fields are empty when the owner has not configured them. */
export interface BankTransferInstructions {
  status: BuyerTransferStatus;
  orderNumber: string;
  amountMinor: number;
  currency: string;
  /** What the buyer writes on the transfer: the order number. */
  paymentReference: string;
  payByUtc: string | null;
  purchaseOrderNumber?: string | null;
  accountName?: string | null;
  accountNumber?: string | null;
  bankName?: string | null;
  branch?: string | null;
  routingNumber?: string | null;
}

export interface BankTransferReceipt {
  id: string;
  orderId: string;
  orderNumber: string;
  amountMinor: number;
  currency: string;
  reference: string;
  receivedOn: string;
  note: string | null;
  status: TransferReceiptStatus;
  recordedBy: string;
  recordedAtUtc: string;
  verifiedBy: string | null;
  verifiedAtUtc: string | null;
  paymentId: string | null;
  rejectedBy: string | null;
  rejectedAtUtc: string | null;
  decisionReason: string | null;
}

export interface BankTransferQueueItem {
  orderId: string;
  orderNumber: string;
  grandTotalMinor: number;
  currency: string;
  placedAtUtc: string;
  paymentDueAtUtc: string | null;
  companyId: string | null;
  purchaseOrderNumber: string | null;
  recorded: BankTransferReceipt | null;
}

export interface RecordTransferBody { amountMinor: number; reference: string; receivedOn: string; note?: string }

type BankKey = 'accountName' | 'accountNumber' | 'bankName' | 'branch' | 'routingNumber';

/** The bank fields in the order a buyer reads them, empty ones left out. */
export function bankDetailRows(i: BankTransferInstructions): Array<{ key: BankKey; value: string }> {
  const keys: BankKey[] = ['accountName', 'accountNumber', 'bankName', 'branch', 'routingNumber'];
  return keys.flatMap((key) => {
    const v = i[key]?.trim();
    return v ? [{ key, value: v }] : [];
  });
}

/** True while the buyer still has to send money (so the instructions matter). */
export const isTransferPayable = (s: BuyerTransferStatus): boolean => s === 'awaiting_bank_transfer';

/** Queue split: orders without a live receipt, and receipts waiting for a second person. Earliest pay-by first. */
export function splitQueue(items: readonly BankTransferQueueItem[]): { awaitingRecord: BankTransferQueueItem[]; awaitingVerify: BankTransferQueueItem[] } {
  const byDue = (a: BankTransferQueueItem, b: BankTransferQueueItem) => (a.paymentDueAtUtc ?? '9').localeCompare(b.paymentDueAtUtc ?? '9');
  return {
    awaitingRecord: items.filter((i) => !i.recorded || i.recorded.status === 'rejected').sort(byDue),
    awaitingVerify: items.filter((i) => i.recorded?.status === 'recorded').sort(byDue)
  };
}

export interface TransferForm { amount: string; reference: string; receivedOn: string; note: string }
export const emptyTransferForm = (today: string = dhakaToday()): TransferForm => ({ amount: '', reference: '', receivedOn: today, note: '' });

/** Field messages, empty when fine. The amount is checked against the order total only to stop a sure refusal: the server decides. */
export function transferFormProblems(f: TransferForm, order: Pick<BankTransferQueueItem, 'grandTotalMinor'>, today: string = dhakaToday()): Record<string, string> {
  const p: Record<string, string> = {};
  const minor = bdtToPoisha(f.amount);
  if (minor === null || minor <= 0) p.amount = 'Enter the amount received, for example 12500.50.';
  else if (minor !== order.grandTotalMinor) p.amount = `The amount must equal the order total, BDT ${formatBdt(order.grandTotalMinor)}.`;
  const ref = f.reference.trim();
  if (ref.length < 3 || ref.length > 100) p.reference = 'Enter the bank reference (3 to 100 characters).';
  if (!isIsoDay(f.receivedOn) || f.receivedOn > today) p.receivedOn = 'Give the day the money arrived (not in the future).';
  if (f.note.length > 500) p.note = 'The note can be at most 500 characters.';
  return p;
}

export function buildRecordTransferBody(f: TransferForm): RecordTransferBody {
  const note = f.note.trim();
  return { amountMinor: bdtToPoisha(f.amount) ?? 0, reference: f.reference.trim(), receivedOn: f.receivedOn, ...(note ? { note } : {}) };
}

export interface TransferHint { allowed: boolean; reason: string }

/** Hints only (the server decides). The person who recorded a receipt cannot verify or reject it. */
export function transferDecisionHint(receipt: Pick<BankTransferReceipt, 'status' | 'recordedBy'>, me: { id: string; permissions: readonly string[] }): TransferHint {
  if (!canVerifyTransfer(me.permissions)) return { allowed: false, reason: 'Your role may not verify bank transfers.' };
  if (receipt.status !== 'recorded') return { allowed: false, reason: 'This receipt was already decided.' };
  if (sameId(receipt.recordedBy, me.id)) return { allowed: false, reason: 'You recorded this receipt, so a different staff member must verify or reject it.' };
  return { allowed: true, reason: '' };
}

const holds = (permissions: readonly string[], perm: string) => permissions.some((p) => p.toLowerCase() === perm);
export const canRecordTransfer = (permissions: readonly string[]): boolean => holds(permissions, BANK_TRANSFER_PERMISSIONS.record);
export const canVerifyTransfer = (permissions: readonly string[]): boolean => holds(permissions, BANK_TRANSFER_PERMISSIONS.verify);

export const BANK_TRANSFER_ERROR_TEXT: Record<string, string> = {
  BANK_TRANSFER_UNAVAILABLE: 'Bank transfer is not set up yet.',
  BANK_TRANSFER_FOUR_EYES: 'You recorded this receipt, so you cannot verify or reject it. Someone else must.',
  BANK_TRANSFER_AMOUNT_MISMATCH: 'The amount is not the order total, so it was refused. Check the bank statement; the order stays unpaid.',
  BANK_TRANSFER_DUPLICATE_REFERENCE: 'This bank reference was already recorded for another payment.',
  BANK_TRANSFER_ALREADY_RECORDED: 'A receipt is already recorded for this order. The queue was reloaded.',
  STOCK_HOLD_LOST: 'The stock reserved for this order is gone, so it cannot be confirmed. Nothing changed; refund the money by hand.',
  ORDER_PAYMENT_EXPIRED: 'The pay-by day has passed. Reject this receipt and refund the money by hand.',
  ORDER_NOT_PAYABLE: 'This order was cancelled, so it cannot take a payment.',
  STEP_UP_REQUIRED: 'This action needs the 6-digit code from your authenticator app.',
  STEP_UP_FAILED: 'The code was not accepted. Codes work once: wait for the next code (up to 30 seconds) and enter that one.'
};

/** After these the screen showed old data, so it reloads. */
export const BANK_TRANSFER_RELOAD_CODES: ReadonlySet<string> = new Set([
  'BANK_TRANSFER_ALREADY_RECORDED', 'ORDER_NOT_PAYABLE', 'ORDER_PAYMENT_EXPIRED', 'STOCK_HOLD_LOST', 'BANK_TRANSFER_FOUR_EYES'
]);
export const shouldReloadTransfer = (code: string | null | undefined): boolean => !!code && BANK_TRANSFER_RELOAD_CODES.has(code);
export const isTransferStepUpFailure = (code: string | null | undefined): boolean => code === 'STEP_UP_FAILED' || code === 'STEP_UP_REQUIRED';

export function bankTransferErrorText(e: { status: number | null; code: string | null; message: string; fields: Record<string, string> }): string {
  if (e.code && BANK_TRANSFER_ERROR_TEXT[e.code]) return BANK_TRANSFER_ERROR_TEXT[e.code];
  const first = Object.values(e.fields)[0];
  if (e.status === 400 && first) return first;
  if (e.status === null) return 'The server cannot be reached. Check your connection and try again.';
  if (e.status === 401) return 'Your session ended. Sign in again.';
  if (e.status === 403) return 'You do not have permission for this action.';
  if (e.status === 404) return 'This order or receipt was not found.';
  if (e.status === 429) return 'Too many requests. Wait a moment and try again.';
  if (e.status >= 500) return 'The server had a problem. Try again in a moment.';
  return e.message || 'The request was refused.';
}
