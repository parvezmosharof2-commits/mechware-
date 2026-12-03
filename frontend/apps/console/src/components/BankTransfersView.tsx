'use client';

import * as React from 'react';
import { Badge } from '@mechware/ui/src/components/Badge';
import { Button } from '@mechware/ui/src/components/Button';
import { Input } from '@mechware/ui/src/components/Input';
import { Skeleton } from '@mechware/ui/src/components/Skeleton';
import { Textarea } from '@mechware/ui/src/components/Textarea';
import {
  buildRecordTransferBody, canRecordTransfer, canVerifyTransfer, creditReasonProblem, dhakaToday, emptyTransferForm, formatBdt, isTransferStepUpFailure,
  shortWhen, splitQueue, transferDecisionHint, transferFormProblems, type BankTransferQueueItem, type TransferForm
} from '@mechware/api-client';
import { createBankTransfersStaffApi } from '@mechware/api-client';
import { api, bankTransferError } from '../lib/api';

import { useAuth } from '../lib/auth';
import { useResource } from '../lib/useResource';
import { ConsoleShell } from './ConsoleShell';
import { Modal, ModalFooter } from './Modal';
import { StepUpDialog } from './StepUpDialog';

const bankTransfersApi = createBankTransfersStaffApi(api);

type Flow =
  | { k: 'record'; item: BankTransferQueueItem; form: TransferForm }
  | { k: 'verify'; item: BankTransferQueueItem }
  | { k: 'reject'; item: BankTransferQueueItem; reason: string }
  | null;

const bdt = (minor: number) => `BDT ${formatBdt(minor)}`;

function Queue({ me }: { me: { id: string; permissions: readonly string[] } }) {
  const list = useResource(() => bankTransfersApi.list(), 'queue');
  const [flow, setFlow] = React.useState<Flow>(null);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [alertText, setAlertText] = React.useState<string | null>(null);
  const [codeError, setCodeError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const canRecord = canRecordTransfer(me.permissions);
  const canVerify = canVerifyTransfer(me.permissions);
  const today = dhakaToday();
  const failure = list.error ? bankTransferError(list.error) : null;
  const { awaitingRecord, awaitingVerify } = splitQueue(list.data ?? []);

  const close = () => { setFlow(null); setCodeError(null); setFieldErrors({}); };
  const failed = (err: unknown, keepCodeOpen = false) => {
    const f = bankTransferError(err);
    if (keepCodeOpen && isTransferStepUpFailure(f.code)) return setCodeError(f.text);
    close();
    setAlertText(f.text);
    if (f.reload) list.reload();
  };
  const done = (text: string) => { close(); setAlertText(null); setNotice(text); list.reload(); };
  const run = async (action: () => Promise<unknown>, okText: string, keepCodeOpen = false) => {
    setBusy(true);
    setCodeError(null);
    try { await action(); done(okText); } catch (err) { failed(err, keepCodeOpen); } finally { setBusy(false); }
  };

  const submitRecord = () => {
    if (flow?.k !== 'record') return;
    const problems = transferFormProblems(flow.form, flow.item, today);
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) return;
    void run(() => bankTransfersApi.record(flow.item.orderId, buildRecordTransferBody(flow.form)), `Recorded for ${flow.item.orderNumber}. A different staff member must now verify it.`);
  };
  const submitReject = () => {
    if (flow?.k !== 'reject') return;
    const problem = creditReasonProblem(flow.reason);
    setFieldErrors(problem ? { reason: problem } : {});
    if (problem) return;
    void run(() => bankTransfersApi.reject(flow.item.recorded!.id, flow.reason.trim()), `Rejected. ${flow.item.orderNumber} is waiting for a correct receipt.`);
  };
  const setForm = (patch: Partial<TransferForm>) => flow?.k === 'record' && setFlow({ ...flow, form: { ...flow.form, ...patch } });
  const start = (next: Flow) => { setNotice(null); setAlertText(null); setFieldErrors({}); setFlow(next); };

  const head = (cols: string[]) => <thead className="bg-bg-subtle text-xs text-text-muted"><tr>{cols.map((c) => <th key={c} scope="col" className="px-3 py-2">{c}</th>)}</tr></thead>;
  const orderCells = (i: BankTransferQueueItem) => (
    <>
      <td className="px-3 py-2"><span className="font-mono font-semibold">{i.orderNumber}</span>{i.purchaseOrderNumber ? <span className="block text-xs text-text-muted">PO {i.purchaseOrderNumber}</span> : null}</td>
      <td className="px-3 py-2 text-right font-mono">{formatBdt(i.grandTotalMinor)}</td>
      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{i.paymentDueAtUtc ? shortWhen(i.paymentDueAtUtc) : 'No date'}</td>
    </>
  );

  return (
    <div className="space-y-6">
      <p className="text-sm text-text-muted">A bank transfer counts only after one staff member records the receipt and a different one verifies it. The earliest pay-by date is first.</p>
      {notice && <div role="status" data-testid="transfer-notice" className="rounded-md border border-surface-border bg-bg-subtle p-3 text-sm font-medium">{notice}</div>}
      {alertText && <div role="alert" data-testid="transfer-alert" className="rounded-md border border-fault bg-bg-subtle p-3 text-sm font-medium text-fault">{alertText}</div>}
      {failure && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-fault bg-bg-subtle p-3 text-sm font-medium text-fault">
          <span>{failure.text}</span>
          {failure.retry && <Button type="button" variant="outline" size="sm" onClick={list.reload}>Try again</Button>}
        </div>
      )}
      {list.loading && !list.data && <div role="status"><span className="sr-only">Loading</span><Skeleton className="h-40 w-full" /></div>}
      {list.data && (
        <>
          <section aria-labelledby="bt-record" className="space-y-2">
            <h2 id="bt-record" className="font-display text-lg font-bold">Waiting for a receipt ({awaitingRecord.length})</h2>
            {awaitingRecord.length === 0 ? <p role="status" data-testid="record-empty" className="rounded-md border border-surface-border bg-surface p-4 text-sm text-text-muted">No order is waiting for a bank transfer.</p> : (
              <div className="relative overflow-x-auto rounded-md border border-surface-border">
                <table className="w-full text-left text-sm" data-testid="record-queue">
                  <caption className="sr-only">Orders waiting for a bank transfer receipt</caption>
                  {head(['Order', 'Total (BDT)', 'Pay by', 'Action'])}
                  <tbody>
                    {awaitingRecord.map((i) => (
                      <tr key={i.orderId} className="border-t border-surface-border align-top" data-testid="record-row">
                        {orderCells(i)}
                        <td className="px-3 py-2">
                          {i.recorded?.status === 'rejected' && <Badge variant="outline">Last receipt rejected</Badge>}{' '}
                          {canRecord ? <Button type="button" size="sm" onClick={() => start({ k: 'record', item: i, form: emptyTransferForm(today) })}>Record receipt</Button> : <span className="text-xs text-text-muted">Your role may not record receipts.</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="bt-verify" className="space-y-2">
            <h2 id="bt-verify" className="font-display text-lg font-bold">Waiting for verification ({awaitingVerify.length})</h2>
            {awaitingVerify.length === 0 ? <p role="status" data-testid="verify-empty" className="rounded-md border border-surface-border bg-surface p-4 text-sm text-text-muted">No receipt is waiting for verification.</p> : (
              <div className="relative overflow-x-auto rounded-md border border-surface-border">
                <table className="w-full text-left text-sm" data-testid="verify-queue">
                  <caption className="sr-only">Bank transfer receipts waiting for a second person</caption>
                  {head(['Order', 'Total (BDT)', 'Pay by', 'Receipt', 'Action'])}
                  <tbody>
                    {awaitingVerify.map((i) => {
                      const r = i.recorded!;
                      const hint = transferDecisionHint(r, me);
                      const hintId = `hint-${r.id}`;
                      return (
                        <tr key={i.orderId} className="border-t border-surface-border align-top" data-testid="verify-row">
                          {orderCells(i)}
                          <td className="px-3 py-2 text-xs"><span className="font-mono">{r.reference}</span><br />{bdt(r.amountMinor)}, received {r.receivedOn}<br />recorded {shortWhen(r.recordedAtUtc)}{r.note ? <><br />{r.note}</> : null}</td>
                          <td className="px-3 py-2">
                            {canVerify ? (
                              <div className="space-y-1">
                                <div className="flex flex-wrap gap-2">
                                  <Button type="button" size="sm" disabled={busy || !hint.allowed} aria-describedby={hint.allowed ? undefined : hintId} onClick={() => start({ k: 'verify', item: i })}>Verify</Button>
                                  <Button type="button" size="sm" variant="outline" disabled={busy || !hint.allowed} aria-describedby={hint.allowed ? undefined : hintId} onClick={() => start({ k: 'reject', item: i, reason: '' })}>Reject</Button>
                                </div>
                                {!hint.allowed && <p id={hintId} data-testid="four-eyes-hint" className="max-w-xs text-xs font-medium text-text-muted">{hint.reason}</p>}
                              </div>
                            ) : <span className="text-xs text-text-muted">Your role may not verify bank transfers.</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <Button type="button" variant="ghost" size="sm" onClick={list.reload}>Refresh</Button>
        </>
      )}

      <Modal open={flow?.k === 'record'} onOpenChange={(next) => { if (!next && !busy) close(); }} title={<>Record the bank receipt</>} description={<>For order {flow?.k === 'record' ? flow.item.orderNumber : ''}. Enter what the bank statement shows. A different staff member must verify it before the order moves on.</>}>
        {flow?.k === 'record' && (
          <div className="space-y-3">
            <Input label={`Amount received (BDT, must equal ${formatBdt(flow.item.grandTotalMinor)})`} inputMode="decimal" value={flow.form.amount} onChange={(e) => setForm({ amount: e.target.value })} error={fieldErrors.amount} />
            <Input label="Bank reference" value={flow.form.reference} onChange={(e) => setForm({ reference: e.target.value })} error={fieldErrors.reference} maxLength={100} />
            <Input label="Day the money arrived" type="date" max={today} value={flow.form.receivedOn} onChange={(e) => setForm({ receivedOn: e.target.value })} error={fieldErrors.receivedOn} />
            <Textarea label="Note (optional)" value={flow.form.note} onChange={(e) => setForm({ note: e.target.value })} error={fieldErrors.note} maxLength={500} rows={2} />
          </div>
        )}
        <ModalFooter>
          <Button type="button" variant="outline" onClick={close} disabled={busy}>Cancel</Button>
          <Button type="button" onClick={submitRecord} isLoading={busy} disabled={busy}>Record receipt</Button>
        </ModalFooter>
      </Modal>

      <Modal open={flow?.k === 'reject'} onOpenChange={(next) => { if (!next && !busy) close(); }} title={<>Reject this receipt?</>} description={<>Use this for a wrong entry. The order stays unpaid and can be recorded again. No authenticator code is needed.</>}>
        <Textarea label="Reason (5 to 500 characters)" value={flow?.k === 'reject' ? flow.reason : ''} onChange={(e) => flow?.k === 'reject' && setFlow({ ...flow, reason: e.target.value })} error={fieldErrors.reason} maxLength={500} rows={3} />
        <ModalFooter>
          <Button type="button" variant="outline" onClick={close} disabled={busy}>Cancel</Button>
          <Button type="button" onClick={submitReject} isLoading={busy} disabled={busy}>Reject receipt</Button>
        </ModalFooter>
      </Modal>

      <StepUpDialog
        open={flow?.k === 'verify'}
        title="Confirm the verification"
        description={flow?.k === 'verify' ? `Verifying ${bdt(flow.item.recorded!.amountMinor)} for order ${flow.item.orderNumber}. The order is confirmed and its stock is committed.` : ''}
        confirmLabel="Verify"
        busy={busy}
        error={codeError}
        onCancel={close}
        onSubmit={async (code) => { if (flow?.k === 'verify') await run(() => bankTransfersApi.verify(flow.item.recorded!.id, code), `Verified. Order ${flow.item.orderNumber} is confirmed.`, true); }}
      />
    </div>
  );
}

export function BankTransfersView() {
  const { user } = useAuth();
  const permissions = user?.permissions ?? [];
  const allowed = canRecordTransfer(permissions) || canVerifyTransfer(permissions);
  return (
    <ConsoleShell activeItemId="bank-transfers" title="Bank transfers">
      {allowed && user ? (
        <Queue me={{ id: user.id, permissions }} />
      ) : (
        <p role="alert" className="rounded-md border border-surface-border bg-surface p-4 text-sm text-text-muted">Your role does not allow this action (payments.record_transfer or payments.verify_transfer).</p>
      )}
    </ConsoleShell>
  );
}
