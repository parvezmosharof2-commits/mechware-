'use client';

import * as React from 'react';
import { Badge, Button, Input, Skeleton } from '@mechware/ui';
import { brandBody, type BrandForm, type BrandRow } from '@mechware/api-client';
import { catalogTaxonomyApi, taxonomyError } from '../lib/catalogApi';
import { useAuth } from '../lib/auth';
import { lazyDialog } from '../lib/lazyDialog';
import { useResource } from '../lib/useResource';
import { ConsoleShell } from './ConsoleShell';
import { NoAccess } from './NoAccess';
import type * as Dialogs from './TaxonomyDialogs';

const BrandFormDialog = lazyDialog<React.ComponentProps<typeof Dialogs.BrandFormDialog>>(() => import('./TaxonomyDialogs').then((m) => ({ default: m.BrandFormDialog })));
const ConfirmDialog = lazyDialog(() => import('./ConfirmDialog'));

type Flow = { k: 'add' } | { k: 'edit' | 'hide' | 'show' | 'delete'; brand: BrandRow } | null;

function Brands() {
  const [q, setQ] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [page, setPage] = React.useState(1);
  const list = useResource(() => catalogTaxonomyApi.brands(query, page), `brands:${query}:${page}`);
  const data = list.data;
  const [flow, setFlow] = React.useState<Flow>(null);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [problem, setProblem] = React.useState<string | null>(null);
  const [confirmProblem, setConfirmProblem] = React.useState<string | null>(null);
  const pages = data ? Math.max(1, Math.ceil(data.totalCount / data.pageSize)) : 1;

  const done = (message: string) => { setFlow(null); setNotice(message); setProblem(null); list.reload(); };
  const start = (f: Flow) => {
    setNotice('');
    setConfirmProblem(null);
    if (f?.k === 'delete' && f.brand.productCount > 0) {
      setProblem(`"${f.brand.name}" cannot be deleted: ${f.brand.productCount} ${f.brand.productCount === 1 ? 'product uses' : 'products use'} it. Give them another brand first, or hide the brand instead.`);
      return;
    }
    setProblem(null);
    setFlow(f);
  };

  const save = async (form: BrandForm) => {
    if (flow?.k === 'add') await catalogTaxonomyApi.createBrand(brandBody(form));
    else if (flow?.k === 'edit') await catalogTaxonomyApi.updateBrand(flow.brand.id, brandBody(form, flow.brand));
  };

  const confirmAction = async () => {
    if (!flow || flow.k === 'add' || flow.k === 'edit') return;
    setBusy(true);
    setConfirmProblem(null);
    try {
      if (flow.k === 'delete') await catalogTaxonomyApi.deleteBrand(flow.brand.id, flow.brand.rowVersion);
      else await catalogTaxonomyApi.setBrandHidden(flow.brand.id, flow.k === 'hide', flow.brand.rowVersion);
      done(flow.k === 'delete' ? `"${flow.brand.name}" deleted.` : flow.k === 'hide' ? `"${flow.brand.name}" is hidden from the shop.` : `"${flow.brand.name}" is shown in the shop again.`);
    } catch (err) {
      setConfirmProblem(taxonomyError(err).text);
    } finally {
      setBusy(false);
    }
  };

  const confirming = flow && (flow.k === 'hide' || flow.k === 'show' || flow.k === 'delete') ? flow : null;
  const confirmText = !confirming ? '' : confirming.k === 'hide'
    ? `Customers will no longer see "${confirming.brand.name}" in the shop's brand list or search filter. Its products stay on sale and still show the brand name.`
    : confirming.k === 'show' ? `"${confirming.brand.name}" will appear in the brand list and search filter again.`
      : `"${confirming.brand.name}" will be removed for good. This cannot be undone.`;

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-text-muted">The makers whose products the shop sells. A hidden brand stays on its products but is not offered as a filter.</p>
      <div className="flex flex-wrap items-end gap-2">
        <form className="flex min-w-0 flex-1 basis-72 items-end gap-2" role="search" onSubmit={(e) => { e.preventDefault(); setPage(1); setQuery(q); }}>
          <div className="min-w-0 flex-1"><Input label="Search brands" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or web address name" autoComplete="off" /></div>
          <Button type="submit" variant="outline">Search</Button>
        </form>
        <Button type="button" onClick={() => start({ k: 'add' })}>Add brand</Button>
      </div>
      <p role="status" aria-live="polite" className="text-sm font-medium text-success" data-testid="notice">{notice}</p>
      {problem && <p role="alert" className="rounded-md border border-fault bg-bg-subtle p-3 text-sm font-medium text-fault" data-testid="problem">{problem}</p>}
      {list.error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-fault bg-bg-subtle p-3 text-sm font-medium text-fault">
          <span>{taxonomyError(list.error).text}</span>
          <Button type="button" variant="outline" size="sm" onClick={list.reload}>Try again</Button>
        </div>
      ) : null}
      {list.loading && !data && <div role="status"><span className="sr-only">Loading</span><Skeleton className="h-40 w-full" /></div>}
      {data && (data.items.length === 0 ? (
        <p role="status" className="rounded-md border border-surface-border bg-surface p-4 text-sm text-text-muted">
          {query ? `No brand matches "${query}".` : 'No brands yet. Add the first one with "Add brand".'}
        </p>
      ) : (
        <div className="relative overflow-x-auto rounded-md border border-surface-border">
          <table className="w-full text-left text-sm" data-testid="brand-table">
            <caption className="sr-only">Brands</caption>
            <thead className="bg-bg-subtle text-xs text-text-muted">
              <tr>
                <th scope="col" className="px-3 py-2">Brand</th>
                <th scope="col" className="px-3 py-2">Website</th>
                <th scope="col" className="px-3 py-2 text-right">Products</th>
                <th scope="col" className="px-3 py-2">In the shop</th>
                <th scope="col" className="px-3 py-2"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((b) => (
                <tr key={b.id} className={`border-t border-surface-border ${b.isHidden ? 'bg-bg-subtle' : ''}`} data-testid={`brand-${b.slug}`}>
                  <td className="px-3 py-2">
                    <p className="font-semibold">{b.name}</p>
                    <p className="font-mono text-xs text-text-muted">/{b.slug}</p>
                  </td>
                  <td className="max-w-56 break-words px-3 py-2">
                    {b.websiteUrl ? <a href={b.websiteUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-brand-accent underline">{b.websiteUrl.replace(/^https:\/\//, '')}</a> : <span className="text-text-muted">None</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">{b.productCount}</td>
                  <td className="px-3 py-2"><Badge variant={b.isHidden ? 'outline' : 'success'}>{b.isHidden ? 'Hidden' : 'Shown'}</Badge></td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Button type="button" size="sm" variant="outline" onClick={() => start({ k: 'edit', brand: b })} aria-label={`Edit ${b.name}`}>Edit</Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => start({ k: b.isHidden ? 'show' : 'hide', brand: b })} aria-label={`${b.isHidden ? 'Show' : 'Hide'} ${b.name}`}>{b.isHidden ? 'Show' : 'Hide'}</Button>
                      <Button type="button" size="sm" variant="outline" className="text-fault" onClick={() => start({ k: 'delete', brand: b })} aria-label={`Delete ${b.name}`}>Delete</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {data && pages > 1 && (
        <nav aria-label="Brand pages" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span>Page {page} of {pages} ({data.totalCount} brands)</span>
          <Button type="button" variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </nav>
      )}

      <BrandFormDialog open={flow?.k === 'add' || flow?.k === 'edit'} brand={flow?.k === 'edit' ? flow.brand : null} onClose={() => setFlow(null)} onSave={save} onSaved={done} />
      <ConfirmDialog open={confirming !== null} testId="brand-confirm"
        title={!confirming ? '' : confirming.k === 'hide' ? 'Hide this brand?' : confirming.k === 'show' ? 'Show this brand?' : 'Delete this brand?'}
        body={<>{confirmText}{confirmProblem && <span role="alert" className="mt-2 block font-medium text-fault">{confirmProblem}</span>}</>}
        confirmLabel={confirming?.k === 'hide' ? 'Hide' : confirming?.k === 'show' ? 'Show' : 'Delete'} busy={busy}
        onConfirm={() => void confirmAction()} onCancel={() => { setFlow(null); setConfirmProblem(null); }} />
    </div>
  );
}

export function BrandsView() {
  const { user } = useAuth();
  const held = new Set((user?.permissions ?? []).map((p) => p.toLowerCase()));
  return (
    <ConsoleShell activeItemId="catalog-brands" title="Brands">
      {held.has('catalog.manage') ? <Brands /> : <NoAccess permission="catalog.manage" />}
    </ConsoleShell>
  );
}
