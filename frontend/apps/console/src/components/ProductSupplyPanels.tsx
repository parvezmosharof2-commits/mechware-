'use client';

import * as React from 'react';
import { Button, Input } from '@mechware/ui';
import {
  MAX_ALTERNATIVES, SUPPLY_STATUSES, addAlternative, groupVariantsByProduct, moveItem, supplyBody, supplyToForm,
  type FieldErrors, type ProductPim, type SupplyForm, type SupplyStatus
} from '@mechware/api-client';
import { catalogAdminApi, catalogError } from '../lib/catalogApi';
import { lookupsApi } from '../lib/api';
import { FieldError, SECTION, SaveBar, useSaver } from './ProductPanels';

const SELECT = 'block w-full rounded-md border border-surface-border bg-surface p-2 text-sm';

/** Finds products by title, SKU or part number through the SKU lookup; one result per product. */
function ProductPicker({ label, excludeId, onPick, testId }: { label: string; excludeId: string; onPick: (id: string, title: string) => void; testId: string }) {
  const [q, setQ] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [found, setFound] = React.useState<{ productId: string; title: string; skus: string[] }[] | null>(null);
  const search = async () => {
    if (!q.trim()) { setProblem('Type a title, SKU or part number.'); return; }
    setBusy(true);
    setProblem(null);
    try {
      const page = await lookupsApi.variants({ q: q.trim(), pageSize: 20 });
      setFound(groupVariantsByProduct(page.data.items).filter((r) => r.productId !== excludeId));
    } catch (err) {
      setProblem(catalogError(err).text);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2" data-testid={testId}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <Input label={label} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} autoComplete="off" error={problem ?? undefined} />
        </div>
        <Button type="button" variant="outline" onClick={() => void search()} isLoading={busy} disabled={busy}>Find</Button>
      </div>
      {found && found.length === 0 && <p role="status" className="text-sm text-text-muted">No other product matches.</p>}
      {found && found.length > 0 && (
        <ul className="divide-y divide-surface-border rounded-md border border-surface-border">
          {found.map((r) => (
            <li key={r.productId} className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm">
              <span>{r.title} <span className="font-mono text-xs text-text-muted">{r.skus.slice(0, 2).join(', ')}</span></span>
              <Button type="button" size="sm" variant="outline" onClick={() => { onPick(r.productId, r.title); setFound(null); }}>Use</Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SupplySection({ pim, onSaved, onReload }: { pim: ProductPim; onSaved: (p: ProductPim) => void; onReload: () => void }) {
  const [form, setForm] = React.useState<SupplyForm>(() => supplyToForm(pim));
  const [successorTitle, setSuccessorTitle] = React.useState(pim.successor?.titleEn ?? '');
  const [local, setLocal] = React.useState<FieldErrors>({});
  const saver = useSaver();
  const errors = { ...saver.state.fields, ...local };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const { body, errors: bad } = supplyBody(form, pim);
    setLocal(bad);
    if (!body) return saver.fail(bad);
    void saver.run(async () => (await catalogAdminApi.setSupply(pim.id, body)).data, (p) => { onSaved(p); setForm(supplyToForm(p)); setSuccessorTitle(p.successor?.titleEn ?? ''); });
  };
  return (
    <form onSubmit={submit} aria-labelledby="supply" className={SECTION} noValidate>
      <h2 id="supply" className="font-display text-lg font-bold">Supply status and successor</h2>
      <div>
        <label htmlFor="supply-status" className="mb-1 block text-sm font-medium">Supply status</label>
        <select id="supply-status" className={SELECT} value={form.supplyStatus} disabled={saver.state.busy} onChange={(e) => setForm({ ...form, supplyStatus: e.target.value as SupplyStatus })}>
          {SUPPLY_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <FieldError text={errors.supplyStatus} />
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Successor</p>
        {form.successorId ? (
          <p className="flex flex-wrap items-center gap-3 text-sm" data-testid="successor-chosen">
            <span className="font-semibold">{successorTitle || 'Selected product'}</span>
            <Button type="button" size="sm" variant="outline" disabled={saver.state.busy} onClick={() => { setForm({ ...form, successorId: null, isDropIn: false, note: '' }); setSuccessorTitle(''); }}>Remove successor</Button>
          </p>
        ) : <p className="text-sm text-text-muted">No successor. Only a phased-out product can name one; it must be published and in supply.</p>}
        <ProductPicker label="Find a successor (title, SKU or part number)" excludeId={pim.id} testId="successor-picker" onPick={(id, title) => { setForm({ ...form, successorId: id }); setSuccessorTitle(title); }} />
        <FieldError text={errors.successorProductId} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.isDropIn} disabled={saver.state.busy || !form.successorId} onChange={(e) => setForm({ ...form, isDropIn: e.target.checked })} />
          The successor is a drop-in replacement
        </label>
        <Input label="Compatibility note" value={form.note} disabled={saver.state.busy || !form.successorId} onChange={(e) => setForm({ ...form, note: e.target.value })} error={errors.successorNote} maxLength={500} />
      </div>
      <SaveBar state={saver.state} label="Save supply status" onReload={onReload} testId="supply" />
    </form>
  );
}

function AlternativesSection({ pim, onSaved, onReload }: { pim: ProductPim; onSaved: (p: ProductPim) => void; onReload: () => void }) {
  const toItems = (p: ProductPim) => p.alternatives.map((a) => ({ id: a.productId, title: a.titleEn, listed: a.listed }));
  const [items, setItems] = React.useState(() => toItems(pim));
  const [problem, setProblem] = React.useState<string | null>(null);
  const saver = useSaver();
  const add = (id: string, title: string) => {
    const r = addAlternative(items.map((i) => i.id), id, pim.id);
    if (r.error) return setProblem(r.error);
    setProblem(null);
    setItems([...items, { id, title, listed: true }]);
  };
  const move = (from: number, to: number) => setItems(moveItem(items, from, to));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void saver.run(async () => (await catalogAdminApi.setAlternatives(pim.id, items.map((i) => i.id))).data, (p) => { onSaved(p); setItems(toItems(p)); });
  };
  return (
    <form onSubmit={submit} aria-labelledby="alts" className={SECTION}>
      <h2 id="alts" className="font-display text-lg font-bold">Alternatives ({items.length} of {MAX_ALTERNATIVES})</h2>
      {items.length === 0 ? <p className="text-sm text-text-muted" data-testid="alts-empty">No alternatives listed.</p> : (
        <ol className="divide-y divide-surface-border rounded-md border border-surface-border" data-testid="alts-list">
          {items.map((a, i) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm">
              <span>{i + 1}. {a.title}{!a.listed && <span className="ml-2 font-medium text-fault">Not listed for buyers: replace it</span>}</span>
              <span className="flex gap-1">
                <Button type="button" size="sm" variant="outline" aria-label={`Move ${a.title} up`} disabled={i === 0 || saver.state.busy} onClick={() => move(i, i - 1)}>Up</Button>
                <Button type="button" size="sm" variant="outline" aria-label={`Move ${a.title} down`} disabled={i === items.length - 1 || saver.state.busy} onClick={() => move(i, i + 1)}>Down</Button>
                <Button type="button" size="sm" variant="outline" aria-label={`Remove ${a.title}`} disabled={saver.state.busy} onClick={() => setItems(items.filter((x) => x.id !== a.id))}>Remove</Button>
              </span>
            </li>
          ))}
        </ol>
      )}
      <ProductPicker label="Add an alternative (title, SKU or part number)" excludeId={pim.id} testId="alt-picker" onPick={add} />
      <FieldError text={problem ?? saver.state.fields.alternativeProductIds} />
      <SaveBar state={saver.state} label="Save alternatives" onReload={onReload} testId="alts" />
    </form>
  );
}

/** Supply status and alternatives of one product; loaded lazily so the product page's first load stays under budget. */
export default function ProductSupplyPanels(props: { pim: ProductPim; onSaved: (p: ProductPim) => void; onReload: () => void }) {
  return (
    <>
      <SupplySection {...props} />
      <AlternativesSection {...props} />
    </>
  );
}
