'use client';

// The Variants section of the product editor (price, weight and status per SKU, plus order units and part number). Its own
// file, loaded lazily like the other panels, so the product route's first load stays inside the console's JS budget.
import * as React from 'react';
import { Input } from '@mechware/ui';
import {
  MAX_PART_NUMBER, validateOrderUnits, validatePartNumber,
  type FieldErrors, type AdminProductDetail, type ProductPim
} from '@mechware/api-client';
import { catalogAdminApi } from '../lib/catalogApi';
import { SECTION, SaveBar, VariantCommercial, useSaver } from './ProductPanels';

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

export default function Variants({ detail, pim, onDetail, onPim, onReload }: { detail: AdminProductDetail; pim: ProductPim; onDetail: (d: AdminProductDetail) => void; onPim: (p: ProductPim) => void; onReload: () => void }) {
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
