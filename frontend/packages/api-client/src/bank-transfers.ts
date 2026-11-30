import type { MechWareApiClient } from './index';
import type { BankTransferInstructions, BankTransferQueueItem, BankTransferReceipt, RecordTransferBody } from './bank-transfers-model';

type Data<T> = { data: T };

/** Buyer side: choose bank transfer for an order and read the instructions (private, no-store). */
export function createBankTransferBuyerApi(client: MechWareApiClient) {
  const path = (orderId: string) => `/api/v1/orders/${encodeURIComponent(orderId)}/payment/bank-transfer`;
  return {
    /** Idempotent: choose bank transfer for an unpaid order that was placed another way. */
    choose: (orderId: string) => client.fetch<Data<BankTransferInstructions>>(path(orderId), { method: 'POST' }).then((r) => r.data),
    instructions: (orderId: string) => client.fetch<Data<BankTransferInstructions>>(path(orderId)).then((r) => r.data)
  };
}

/**
 * Staff side (`/api/v1/admin`). List and record need payments.record_transfer; verify and reject need payments.verify_transfer and a
 * different person than the recorder. Verify needs an authenticator code in `X-Step-Up-Code` (a code is spent even when the call is refused).
 */
export function createBankTransfersStaffApi(client: MechWareApiClient) {
  const base = '/api/v1/admin';
  const id = (v: string) => encodeURIComponent(v);
  return {
    list: () => client.fetch<Data<{ items: BankTransferQueueItem[] }>>(`${base}/bank-transfers`).then((r) => r.data.items),
    /** 201, or 200 for a replay of the same reference, order, amount and day. */
    record: (orderId: string, body: RecordTransferBody) =>
      client.fetch<Data<BankTransferReceipt>>(`${base}/orders/${id(orderId)}/bank-transfers`, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.data),
    verify: (transferId: string, stepUpCode: string) =>
      client.fetch<Data<BankTransferReceipt>>(`${base}/bank-transfers/${id(transferId)}/verify`, { method: 'POST', headers: { 'X-Step-Up-Code': stepUpCode.trim() } }).then((r) => r.data),
    reject: (transferId: string, reason: string) =>
      client.fetch<Data<BankTransferReceipt>>(`${base}/bank-transfers/${id(transferId)}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }).then((r) => r.data)
  };
}

export type BankTransferBuyerApi = ReturnType<typeof createBankTransferBuyerApi>;
export type BankTransfersStaffApi = ReturnType<typeof createBankTransfersStaffApi>;
