'use client';

import * as React from 'react';
import Link from 'next/link';
import { Button, Input, Skeleton } from '@mechware/ui';
import {
  MAX_PART_NUMBER, validateOrderUnits, validatePartNumber,
  type FieldErrors, type AdminProductDetail, type ProductPim
} from '@mechware/api-client';
import { catalogAdminApi, catalogError } from '../lib/catalogApi';
import { useAuth } from '../lib/auth';
import { useResource } from '../lib/useResource';
import { ConsoleShell } from './ConsoleShell';
import { BasicsPanel, LifecyclePanel, SECTION, SaveBar, VariantCommercial, useSaver } from './ProductPanels';
import { NoAccess } from './NoAccess';

const ProductDocumentsPanel = React.lazy(() => import('./ProductDocumentsPanel'));
const ProductImagesPanel = React.lazy(() => import('./ProductImagesPanel'));
const ProductAttributesPanel = React.lazy(() => import('./ProductAttributesPanel'));
const SupplyAndAlternatives = React.lazy(() => import('./ProductSupplyPanels'));

function VariantRow({ pim, variant, onSaved, onReload }: { pim: ProductPim; variant: ProductPim['variants'][number]; onSaved: (p: ProductPim) => void; onReload: () => void }) {
  const [min, setMin] = React.useState(String(variant.minOrderQty));
  const [pack, setPack] = React.useState(String(variant.packSize));
  const [pn, setPn] = React.useState(variant.manufacturerPartNumber ?? '');
  const [local, setLocal] = React.useState<FieldErrors>({});
  const saver = useSaver();
  const errors = { ...saver.state.fields, ...local };
  const sync = (p: ProductPim) => {
    const v = p.variants.find((x) => x.variantId === variant.variantId);
    if (v) { setMin(String(v.minOrderQty)); setPack(String(v.packSize)); setPn(v.manufacturerPartNumber ?? ''); }
    onSaved(p);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const units = validateOrderUnits(min, pack);
    const part = validatePartNumber(pn);
    const bad: FieldErrors = { ...units.errors, ...(part.error ? { manufacturerPartNumber: part.error } : {}) };
    setLocal(bad);
    if (Object.keys(bad).length) return saver.fail(bad);
    const unitsChanged = !!units.value && (units.value.minOrderQty !== variant.minOrderQty || units.value.packSize !== variant.packSize);
    const partChanged = part.value !== variant.manufacturerPartNumber;
    if (!unitsChanged && !partChanged) return saver.clear();
    void saver.run(async () => {
      let latest: ProductPim | null = null;
      if (unitsChanged && units.value) { latest = (await catalogAdminApi.setOrderUnits(pim.id, variant.variantId, units.value)).data; onSaved(latest); }
      if (partChanged) latest = (await catalogAdminApi.setPartNumber(pim.id, variant.variantId, part.value)).data;
      return latest as ProductPim;
    }, sync);
  };
  return (
    <form onSubmit={submit} className="space-y-3 rounded-md border border-surface-border p-3" data-testid="variant-row" aria-label={`SKU ${variant.sku}`} noValidate>
      <p className="text-sm font-medium">Order units and part number of {variant.sku}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input label="Minimum order quantity" inputMode="numeric" value={min} disabled={saver.state.busy} onChange={(e) => setMin(e.target.value)} error={errors.minOrderQty} />
        <Input label="Pack size" inputMode="numeric" value={pack} disabled={saver.state.busy} onChange={(e) => setPack(e.target.value)} error={errors.packSize} />
        <Input label="Manufacturer part number" value={pn} maxLength={MAX_PART_NUMBER} disabled={saver.state.busy} onChange={(e) => setPn(e.target.value)} error={errors.manufacturerPartNumber} helperText="Blank clears it." />
      </div>
      <SaveBar state={saver.state} label={`Save ${variant.sku}`} onReload={onReload} testId={`variant-${variant.sku}`} />
    </form>
  );
}

function Variants({ detail, pim, onDetail, onPim, onReload }: { detail: AdminProductDetail; pim: ProductPim; onDetail: (d: AdminProductDetail) => void; onPim: (p: ProductPim) => void; onReload: () => void }) {
  return (
    <section aria-labelledby="variants" className={SECTION}>
      <h2 id="variants" className="font-display text-lg font-bold">Variants ({detail.variants.length})</h2>
      <p className="text-xs text-text-muted">Weight, price and status save with the product version. Order units: the minimum must be a whole number of packs. The server checks every value again.</p>
      <div className="space-y-5">
        {detail.variants.map((v) => {
          const units = pim.variants.find((x) => x.variantId === v.id);
          return (
            <div key={v.id} className="space-y-2" data-testid="sku-card">
              <VariantCommercial detail={detail} variant={v} onDetail={onDetail} onReload={onReload} />
              {units && <VariantRow pim={pim} variant={units} onSaved={onPim} onReload={onReload} />}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Editor({ id }: { id: string }) {
  const res = useResource(async () => { const [d, p] = await Promise.all([catalogAdminApi.productGet(id), catalogAdminApi.pim(id)]); return { detail: d.data, pim: p.data }; }, id);
  const [detail, setDetail] = React.useState<AdminProductDetail | null>(null);
  const [pim, setPim] = React.useState<ProductPim | null>(null);
  const [epoch, setEpoch] = React.useState(0);
  React.useEffect(() => { if (res.data) { setDetail(res.data.detail); setPim(res.data.pim); setEpoch((n) => n + 1); } }, [res.data]);
  const reload = () => res.reload();
  /** The supply, alternatives and order-unit saves touch the product row too: pick up its new version without touching the forms. */
  const refreshDetail = () => void catalogAdminApi.productGet(id).then((d) => setDetail(d.data), () => undefined);
  const afterPim = (p: ProductPim) => { setPim(p); void catalogAdminApi.productGet(id).then((d) => setDetail(d.data), () => undefined); };
  const failure = res.error ? catalogError(res.error) : null;
  // Arriving from the New product form (the text is kept here, not in the form model, so that module stays out of this route): say what to do next, once (the mark leaves the address so a reload does not repeat it).
  const [justCreated, setJustCreated] = React.useState(false);
  React.useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('created') !== '1') return;
    setJustCreated(true);
    url.searchParams.delete('created');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }, []);
  return (
    <div className="space-y-5">
      <Link href="/catalog/products" className="inline-block text-sm font-semibold text-brand-accent underline">All products</Link>
      {justCreated && <p role="status" className="rounded-md border border-success bg-bg-subtle p-3 text-sm font-medium text-success" data-testid="created-note">Draft created. Add pictures, specs and documents, then publish.</p>}
      {failure && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-fault bg-bg-subtle p-3 text-sm font-medium text-fault">
          <span>{failure.text}</span>
          {failure.retry && <Button type="button" variant="outline" size="sm" onClick={reload}>Try again</Button>}
        </div>
      )}
      {res.loading && !detail && !failure && <div role="status"><span className="sr-only">Loading</span><Skeleton className="h-48 w-full" /></div>}
      {detail && pim && (
        <div key={epoch} className="space-y-5">
          <h2 className="sr-only">Product</h2>
          <p className="font-display text-xl font-bold" data-testid="product-title">{detail.titleEn}</p>
          <LifecyclePanel detail={detail} onDetail={setDetail} onReload={reload} />
          <BasicsPanel detail={detail} onDetail={setDetail} onReload={reload} />
          <React.Suspense fallback={<Skeleton className="h-24 w-full" />}><SupplyAndAlternatives pim={pim} onSaved={afterPim} onReload={reload} /></React.Suspense>
          <Variants detail={detail} pim={pim} onDetail={setDetail} onPim={afterPim} onReload={reload} />
          <React.Suspense fallback={<Skeleton className="h-24 w-full" />}><ProductAttributesPanel productId={id} onSaved={refreshDetail} onReload={reload} /></React.Suspense>
          <React.Suspense fallback={<Skeleton className="h-24 w-full" />}><ProductImagesPanel productId={id} /></React.Suspense>
          <React.Suspense fallback={<Skeleton className="h-24 w-full" />}><ProductDocumentsPanel productId={id} /></React.Suspense>
        </div>
      )}
    </div>
  );
}

export function ProductEditView({ id }: { id: string }) {
  const { user } = useAuth();
  const held = new Set((user?.permissions ?? []).map((p) => p.toLowerCase()));
  return (
    <ConsoleShell activeItemId="catalog-products" title="Edit product">
      {held.has('catalog.manage') ? <Editor id={id} /> : <NoAccess permission="catalog.manage" />}
    </ConsoleShell>
  );
}
