'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@mechware/ui/src/components/Button';
import { Skeleton } from '@mechware/ui/src/components/Skeleton';
import { bankDetailRows, formatPriceMinor, isTransferPayable, type BuyerTransferStatus } from '@mechware/api-client';
import { bankTransferApi } from '../../lib/checkout-client';
import { formatOrderDate } from '../../lib/orders-ui';
import { useResource } from '../../lib/useResource';

const STATUS_KEY: Partial<Record<BuyerTransferStatus, string>> = {
  awaiting_approval: 'btAwaitingApproval', checking_transfer: 'btChecking', paid: 'btPaid', cancelled: 'btCancelled'
};

/**
 * Bank-transfer instructions for an order paid that way (E3.5): the order number to quote, the amount and the pay-by date.
 * The bank details come from the server (its configuration); this file holds none.
 */
export function BankTransferPanel({ orderId, locale }: { orderId: string; locale: 'en' | 'bn' }) {
  const t = useTranslations('Orders');
  const res = useResource(() => bankTransferApi.instructions(orderId), orderId);
  const i = res.data;
  if (res.loading && !i) return <Skeleton aria-hidden="true" className="h-40 w-full" />;
  if (!i) {
    return (
      <section data-testid="bank-transfer" className="space-y-2 rounded-lg border border-surface-border p-4">
        <p role="status" className="text-sm text-text">{t('btLoadError')}</p>
        <Button type="button" variant="secondary" size="sm" onClick={res.reload}>{t('btRetry')}</Button>
      </section>
    );
  }
  const rows = bankDetailRows(i);
  const payable = isTransferPayable(i.status);
  const stateKey = STATUS_KEY[i.status];
  const payBy = formatOrderDate(i.payByUtc, locale);
  return (
    <section aria-labelledby="bt-title" data-testid="bank-transfer" className="space-y-3 rounded-lg border border-surface-border p-4">
      <h2 id="bt-title" className="font-display text-lg font-bold text-text">{t('btTitle')}</h2>
      {stateKey && <p role="status" className="text-sm font-semibold text-text">{t(stateKey)}</p>}
      {i.status === 'awaiting_approval' || payable ? (
        <>
          {payable && <p className="text-sm text-text-muted">{t('btIntro')}</p>}
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <div><dt className="text-text-muted">{t('btReference')}</dt><dd data-testid="bt-reference" className="break-all font-mono text-base font-bold text-text">{i.paymentReference}</dd></div>
            <div><dt className="text-text-muted">{t('btAmount')}</dt><dd data-testid="bt-amount" className="font-semibold text-text">{formatPriceMinor(i.amountMinor, i.currency, locale)}</dd></div>
            {payable && payBy && <div><dt className="text-text-muted">{t('btPayBy')}</dt><dd data-testid="bt-pay-by" className="font-semibold text-text">{payBy}</dd></div>}
            {payable && rows.map((r) => (
              <div key={r.key}><dt className="text-text-muted">{t(`bt${r.key[0].toUpperCase()}${r.key.slice(1)}`)}</dt><dd className="break-all font-mono text-text">{r.value}</dd></div>
            ))}
          </dl>
          {payable && rows.length === 0 && <p role="alert" className="text-sm text-text">{t('btNoDetails')}</p>}
          {payable && <p className="text-xs text-text-muted">{t('btLate')}</p>}
        </>
      ) : null}
    </section>
  );
}
