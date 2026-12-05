'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@mechware/ui/src/components/Button';
import { EmptyState } from '@mechware/ui/src/components/EmptyState';
import { Skeleton } from '@mechware/ui/src/components/Skeleton';
import type { UserAddress } from '@mechware/api-client';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useResource } from '../../lib/useResource';
import { AddressForm } from '../checkout/AddressForm';

const chip = 'rounded-full border border-surface-border bg-surface px-2 py-0.5 text-xs font-medium text-text';

/** The signed-in buyer's address book: list, add, edit, delete (with confirmation) and default shipping / billing. */
export function AddressBookView({ locale }: { locale: 'en' | 'bn' }) {
  const t = useTranslations('Addresses');
  const { status } = useAuth();
  const list = useResource(() => api.getAddresses().then((r) => r.data), 'book', status === 'authenticated');
  /** `new`, an address id being edited, or null. */
  const [editing, setEditing] = React.useState<string | null>(null);
  const [confirmId, setConfirmId] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState(false);

  const done = () => { setEditing(null); list.reload(); };

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setActionError(false);
    try {
      await action();
      setConfirmId(null);
      list.reload();
    } catch {
      setActionError(true);
    } finally {
      setBusy(false);
    }
  };

  const makeDefault = (a: UserAddress, kind: 'shipping' | 'billing') => {
    const { id, ...rest } = a;
    return run(() => api.updateAddress(id, {
      ...rest,
      isDefaultShipping: kind === 'shipping' ? true : a.isDefaultShipping,
      isDefaultBilling: kind === 'billing' ? true : a.isDefaultBilling
    }));
  };

  if (status === 'anonymous') return <p className="text-text-muted">{t('signIn')}</p>;
  if (list.error) {
    return (
      <div role="alert" className="space-y-3 rounded-lg border border-fault/50 bg-fault/10 p-4">
        <p className="text-text">{t('loadError')}</p>
        <Button onClick={list.reload}>{t('retry')}</Button>
      </div>
    );
  }
  if (!list.data) {
    return (
      <div aria-hidden="true" className="space-y-3">
        {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-28 w-full" />)}
      </div>
    );
  }

  const adding = editing === 'new';
  return (
    <div className="space-y-4">
      {actionError && <p role="alert" className="rounded-md border border-fault/50 bg-fault/10 p-3 text-sm text-fault">{t('actionError')}</p>}
      {adding && <AddressForm locale={locale} showDefaults headingLevel={2} onCancel={() => setEditing(null)} onSaved={done} />}
      {list.data.length === 0 && !adding ? (
        <EmptyState headingLevel={2} title={t('empty')} description={t('emptyBody')} action={<Button variant="accent" onClick={() => setEditing('new')}>{t('add')}</Button>} />
      ) : (
        <>
          {!adding && <Button variant="accent" onClick={() => { setEditing('new'); setConfirmId(null); }}>{t('add')}</Button>}
          <ul className="space-y-3">
            {list.data.map((a) => editing === a.id ? (
              <li key={a.id}><AddressForm locale={locale} initial={a} showDefaults headingLevel={2} onCancel={() => setEditing(null)} onSaved={done} /></li>
            ) : (
              <li key={a.id} className="space-y-3 rounded-lg border border-surface-border bg-bg-muted p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="break-words font-display text-base font-bold text-text">{a.label}</h2>
                  {a.isDefaultShipping && <span className={chip}>{t('defaultShipping')}</span>}
                  {a.isDefaultBilling && <span className={chip}>{t('defaultBilling')}</span>}
                </div>
                <p className="break-words text-sm text-text">{a.recipientName}, <span className="font-mono">{a.phone}</span></p>
                <p className="break-words text-sm text-text-muted">{[a.line1, a.line2, a.upazila, a.district, a.division, a.postalCode].filter(Boolean).join(', ')}</p>
                {confirmId === a.id ? (
                  <div role="alertdialog" aria-label={t('confirmTitle')} className="space-y-2 rounded-md border border-fault/50 bg-fault/10 p-3">
                    <p className="text-sm text-text">{t('confirmBody', { label: a.label })}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="destructive" isLoading={busy} disabled={busy} onClick={() => void run(() => api.deleteAddress(a.id))}>{t('confirmDelete')}</Button>
                      <Button variant="ghost" disabled={busy} onClick={() => setConfirmId(null)}>{t('cancel')}</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => { setEditing(a.id); setConfirmId(null); }}>{t('edit')}</Button>
                    {!a.isDefaultShipping && <Button variant="outline" disabled={busy} onClick={() => void makeDefault(a, 'shipping')}>{t('makeShipping')}</Button>}
                    {!a.isDefaultBilling && <Button variant="outline" disabled={busy} onClick={() => void makeDefault(a, 'billing')}>{t('makeBilling')}</Button>}
                    <Button variant="ghost" onClick={() => setConfirmId(a.id)}>{t('delete')}</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
