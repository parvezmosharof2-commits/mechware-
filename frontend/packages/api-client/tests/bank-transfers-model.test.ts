import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bankDetailRows, bankTransferErrorText, buildRecordTransferBody, canRecordTransfer, canVerifyTransfer, emptyTransferForm, isTransferPayable,
  shouldReloadTransfer, splitQueue, transferDecisionHint, transferFormProblems, type BankTransferInstructions, type BankTransferQueueItem, type BankTransferReceipt
} from '../src/bank-transfers-model.ts';
import { createBankTransferBuyerApi, createBankTransfersStaffApi } from '../src/bank-transfers.ts';
import { attemptFingerprint, buildOrderBody } from '../src/checkout-model.ts';

const TODAY = '2026-12-01';
const receipt = (o: Partial<BankTransferReceipt> = {}): BankTransferReceipt => ({
  id: 'r1', orderId: 'o1', orderNumber: 'MW-1', amountMinor: 125000, currency: 'BDT', reference: 'TRX-9', receivedOn: TODAY, note: null, status: 'recorded',
  recordedBy: 'U-A', recordedAtUtc: '2026-12-01T05:00:00Z', verifiedBy: null, verifiedAtUtc: null, paymentId: null, rejectedBy: null, rejectedAtUtc: null, decisionReason: null, ...o
});
const item = (o: Partial<BankTransferQueueItem> = {}): BankTransferQueueItem => ({
  orderId: 'o1', orderNumber: 'MW-1', grandTotalMinor: 125000, currency: 'BDT', placedAtUtc: '2026-12-01T00:00:00Z', paymentDueAtUtc: '2026-12-04T17:59:59Z',
  companyId: null, purchaseOrderNumber: null, recorded: null, ...o
});

test('bank details: empty fields are left out and order is stable', () => {
  const i = { status: 'awaiting_bank_transfer', orderNumber: 'MW-1', amountMinor: 1, currency: 'BDT', paymentReference: 'MW-1', payByUtc: null, accountName: ' Acme ', accountNumber: '', bankName: 'B', branch: null } as BankTransferInstructions;
  assert.deepEqual(bankDetailRows(i), [{ key: 'accountName', value: 'Acme' }, { key: 'bankName', value: 'B' }]);
  assert.equal(isTransferPayable('awaiting_bank_transfer'), true);
  assert.equal(isTransferPayable('checking_transfer'), false);
});

test('queue split: no receipt or rejected awaits recording, recorded awaits verification, earliest due first', () => {
  const q = splitQueue([
    item({ orderId: 'a', paymentDueAtUtc: '2026-12-05T00:00:00Z' }),
    item({ orderId: 'b', paymentDueAtUtc: '2026-12-03T00:00:00Z', recorded: receipt({ status: 'rejected' }) }),
    item({ orderId: 'c', recorded: receipt() }),
    item({ orderId: 'd', paymentDueAtUtc: null })
  ]);
  assert.deepEqual(q.awaitingRecord.map((i) => i.orderId), ['b', 'a', 'd']);
  assert.deepEqual(q.awaitingVerify.map((i) => i.orderId), ['c']);
});

test('record form: amount must equal the order total, reference and day are checked, body uses integer poisha', () => {
  const order = { grandTotalMinor: 125000 };
  const ok = { ...emptyTransferForm(TODAY), amount: '1,250.00', reference: ' TRX-9 ', note: '  ' };
  assert.deepEqual(transferFormProblems(ok, order, TODAY), {});
  assert.deepEqual(buildRecordTransferBody(ok), { amountMinor: 125000, reference: 'TRX-9', receivedOn: TODAY });
  assert.ok(transferFormProblems({ ...ok, amount: '1000' }, order, TODAY).amount?.includes('1,250.00'));
  assert.ok(transferFormProblems({ ...ok, amount: 'abc' }, order, TODAY).amount);
  assert.ok(transferFormProblems({ ...ok, reference: 'a' }, order, TODAY).reference);
  assert.ok(transferFormProblems({ ...ok, receivedOn: '2026-12-02' }, order, TODAY).receivedOn);
  assert.ok(transferFormProblems({ ...ok, receivedOn: 'x' }, order, TODAY).receivedOn);
  assert.equal(buildRecordTransferBody({ ...ok, note: ' hi ' }).note, 'hi');
});

test('decision hint: needs the permission, a recorded receipt, and a different person than the recorder', () => {
  const me = { id: 'u-b', permissions: ['Payments.Verify_Transfer'] };
  assert.equal(transferDecisionHint(receipt(), me).allowed, true);
  assert.match(transferDecisionHint(receipt(), { id: 'u-a', permissions: me.permissions }).reason, /different staff member/);
  assert.match(transferDecisionHint(receipt(), { id: 'u-b', permissions: ['payments.record_transfer'] }).reason, /may not verify/);
  assert.match(transferDecisionHint(receipt({ status: 'verified' }), me).reason, /already decided/);
  assert.equal(canRecordTransfer(['payments.record_transfer']), true);
  assert.equal(canVerifyTransfer(['payments.record_transfer']), false);
});

test('error text: known codes, field message, status fallbacks; reload codes', () => {
  const e = (o: Partial<{ status: number | null; code: string | null; message: string; fields: Record<string, string> }>) => ({ status: 409, code: null, message: '', fields: {}, ...o });
  assert.match(bankTransferErrorText(e({ code: 'BANK_TRANSFER_FOUR_EYES' })), /Someone else/);
  assert.equal(bankTransferErrorText(e({ status: 400, fields: { amount: 'Too big' } })), 'Too big');
  assert.match(bankTransferErrorText(e({ status: null })), /cannot be reached/);
  assert.match(bankTransferErrorText(e({ status: 403 })), /permission/);
  assert.equal(shouldReloadTransfer('ORDER_PAYMENT_EXPIRED'), true);
  assert.equal(shouldReloadTransfer('STEP_UP_FAILED'), false);
});

test('order body carries paymentMethod only when chosen, and a different method needs a different attempt key', () => {
  const lines = [{ variantId: 'v', quantity: 1 }];
  assert.equal('paymentMethod' in buildOrderBody(lines, { addressId: 'a' }), false);
  assert.equal(buildOrderBody(lines, { addressId: 'a' }, 'bank_transfer').paymentMethod, 'bank_transfer');
  assert.equal(buildOrderBody(lines, { companyId: 'c', siteId: 's' }, 'bank_transfer').paymentMethod, 'bank_transfer');
  assert.notEqual(attemptFingerprint(lines, { addressId: 'a' }), attemptFingerprint(lines, { addressId: 'a' }, 'bank_transfer'));
});

test('api wrappers: routes, methods, step-up header, unwrapped data', async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const client = { fetch: async (path: string, init?: RequestInit) => { calls.push({ path, init }); return { data: path.endsWith('/admin/bank-transfers') ? { items: [item()] } : { id: 'x' } }; } } as never;
  const buyer = createBankTransferBuyerApi(client);
  await buyer.instructions('o/1');
  await buyer.choose('o1');
  assert.equal(calls[0].path, '/api/v1/orders/o%2F1/payment/bank-transfer');
  assert.equal(calls[1].init?.method, 'POST');
  const staff = createBankTransfersStaffApi(client);
  assert.equal((await staff.list()).length, 1);
  await staff.record('o1', { amountMinor: 1, reference: 'abc', receivedOn: TODAY });
  await staff.verify('r1', ' 123456 ');
  await staff.reject('r1', 'wrong order');
  assert.equal(calls[3].path, '/api/v1/admin/orders/o1/bank-transfers');
  assert.equal((calls[4].init?.headers as Record<string, string>)['X-Step-Up-Code'], '123456');
  assert.equal(calls[5].init?.body, JSON.stringify({ reason: 'wrong order' }));
});
