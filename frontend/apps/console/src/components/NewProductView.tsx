'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, Input } from '@mechware/ui';
import {
  SUPPLY_STATUSES, autoProductSlug, createProductErrorText, emptyNewProduct, newProductHeadline, newProductSummary, nextCreateKey, validateNewProduct,
  type FieldErrors, type NewProductForm, type SupplyStatus
} from '@mechware/api-client';
import { catalogError, productCreateApi } from '../lib/catalogApi';
import { useAuth } from '../lib/auth';
import { BrandLookupPicker, CategoryLookupPicker, type Picked } from './LookupPicker';
import { ConsoleShell } from './ConsoleShell';
import { NoAccess } from './NoAccess';
import { SellerPicker } from './SellerPicker';

const SECTION = 'space-y-4 rounded-xl border border-surface-border bg-surface p-5';
const freshKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `np-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

/** Moves the keyboard to the box a summary line is about. */
function focusField(field: string) {
  const root = document.querySelector(`[data-field="${field}"]`);
  (root?.querySelector('input, select, button') as HTMLElement | null)?.focus();
}

function NewProduct() {
  const router = useRouter();
  const [form, setForm] = React.useState<NewProductForm>(emptyNewProduct);
  const [slugEdited, setSlugEdited] = React.useState(false);
  const [category, setCategory] = React.useState<Picked | null>(null);
  const [brand, setBrand] = React.useState<Picked | null>(null);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [problem, setProblem] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const key = React.useRef<{ key: string; fingerprint: string } | null>(null);
  const summaryRef = React.useRef<HTMLDivElement>(null);

  const text = (name: keyof NewProductForm) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [name]: e.target.value }));
  const autoSlug = autoProductSlug(form.titleEn);
  const summary = newProductSummary(errors);
  const shown = summary.length + (problem ? 1 : 0);
  React.useEffect(() => { if (shown > 0) summaryRef.current?.focus(); }, [errors, problem]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setProblem('');
    const { body, errors: found } = validateNewProduct({ ...form, slug: slugEdited ? form.slug : '' });
    setErrors(found);
    if (!body) return;
    setBusy(true);
    key.current = nextCreateKey(key.current, body, freshKey);
    try {
      const created = await productCreateApi.createProduct(body, key.current.key);
      router.push(`/catalog/products/${encodeURIComponent(created.id)}?created=1`);
    } catch (err) {
      const c = catalogError(err);
      setErrors(c.fields);
      setProblem(createProductErrorText({ status: c.status, code: c.code, message: '', fields: c.fields }));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="max-w-3xl space-y-5" aria-label="New product" data-testid="new-product-form">
      <Link href="/catalog/products" className="inline-block text-sm font-semibold text-brand-accent underline">All products</Link>
      <p className="text-sm text-text-muted">Adds one product as a draft with its first SKU. Customers cannot see it until you publish it. You add pictures, specs and documents on the next screen. For many products at once, use Import.</p>

      <div ref={summaryRef} tabIndex={-1} role={shown > 0 ? 'alert' : undefined} className="outline-none" data-testid="summary">
        {summary.length > 0 && (
          <div className="rounded-md border border-fault bg-bg-subtle p-3 text-sm text-fault">
            <p className="font-semibold">{newProductHeadline(summary.length)}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {summary.map((s) => (
                <li key={s.field}>
                  <button type="button" className="text-left underline" onClick={() => focusField(s.field)}>{s.label}</button>: {s.message}
                </li>
              ))}
            </ul>
          </div>
        )}
        {problem && <p className="rounded-md border border-fault bg-bg-subtle p-3 text-sm font-medium text-fault">{problem}</p>}
      </div>

      <section aria-labelledby="np-names" className={SECTION}>
        <h2 id="np-names" className="font-display text-lg font-bold">Name</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div data-field="titleEn"><Input id="np-titleEn" label="English title" required value={form.titleEn} disabled={busy} onChange={text('titleEn')} error={errors.titleEn} autoComplete="off" /></div>
          <div data-field="titleBn"><Input id="np-titleBn" label="Bangla title" required lang="bn" value={form.titleBn} disabled={busy} onChange={text('titleBn')} error={errors.titleBn} autoComplete="off" /></div>
        </div>
        <div data-field="slug">
          <Input id="np-slug" label="Web address name" value={slugEdited ? form.slug : autoSlug} disabled={busy} error={errors.slug} autoComplete="off" spellCheck={false}
            onChange={(e) => { setSlugEdited(true); setForm((f) => ({ ...f, slug: e.target.value.toLowerCase() })); }}
            helperText={slugEdited ? 'Small letters, digits and single hyphens.' : 'Made from the English title. If another product already has it, a number is added. Change it only if you need a special address.'} />
          {slugEdited && <Button type="button" size="sm" variant="outline" className="mt-2" disabled={busy} onClick={() => { setSlugEdited(false); setForm((f) => ({ ...f, slug: '' })); }}>Use the automatic one</Button>}
        </div>
      </section>

      <section aria-labelledby="np-where" className={SECTION}>
        <h2 id="np-where" className="font-display text-lg font-bold">Where it belongs</h2>
        <div data-field="categoryId">
          <CategoryLookupPicker idPrefix="np" label="Category" value={category} error={errors.categoryId} disabled={busy}
            onChange={(v) => { setCategory(v); setForm((f) => ({ ...f, categoryId: v?.id ?? null })); }} />
        </div>
        <div data-field="brandId">
          <BrandLookupPicker idPrefix="np" label="Brand (optional)" value={brand} error={errors.brandId} disabled={busy}
            onChange={(v) => { setBrand(v); setForm((f) => ({ ...f, brandId: v?.id ?? null })); }} />
        </div>
        <div data-field="sellerId">
          <SellerPicker error={errors.sellerId} onChange={(id) => setForm((f) => ({ ...f, sellerId: id || null }))} />
        </div>
      </section>

      <section aria-labelledby="np-sku" className={SECTION}>
        <h2 id="np-sku" className="font-display text-lg font-bold">First SKU and price</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div data-field="sku"><Input id="np-sku-input" label="SKU" required value={form.sku} disabled={busy} onChange={text('sku')} error={errors.sku} autoComplete="off" spellCheck={false} helperText="Your own code for this item. Kept in capitals. No spaces." /></div>
          <div data-field="manufacturerPartNumber"><Input id="np-pn" label="Manufacturer part number" required value={form.manufacturerPartNumber} disabled={busy} onChange={text('manufacturerPartNumber')} error={errors.manufacturerPartNumber} autoComplete="off" spellCheck={false} helperText="As printed by the maker. Searched with spaces and dashes ignored." /></div>
          <div data-field="priceBdt"><Input id="np-price" label="Price in taka, VAT included" required inputMode="decimal" value={form.price} disabled={busy} onChange={text('price')} error={errors.priceBdt} autoComplete="off" helperText="For example 1250.50" /></div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div data-field="minOrderQty"><Input id="np-moq" label="Minimum order quantity" inputMode="numeric" value={form.minOrderQty} disabled={busy} onChange={text('minOrderQty')} error={errors.minOrderQty} autoComplete="off" helperText="Blank means 1. Must be a whole number of packs." /></div>
          <div data-field="packSize"><Input id="np-pack" label="Pack size" inputMode="numeric" value={form.packSize} disabled={busy} onChange={text('packSize')} error={errors.packSize} autoComplete="off" helperText="Blank means 1 (sold one at a time)." /></div>
        </div>
        <div data-field="supplyStatus" className="max-w-sm">
          <label htmlFor="np-supply" className="mb-1 block text-sm font-medium">Supply status</label>
          <select id="np-supply" value={form.supplyStatus} disabled={busy} aria-invalid={errors.supplyStatus ? true : undefined} aria-describedby="np-supply-help"
            onChange={(e) => setForm((f) => ({ ...f, supplyStatus: e.target.value as SupplyStatus }))}
            className="min-h-[44px] w-full rounded-md border border-surface-border bg-bg-subtle px-3 py-2 text-sm text-text">
            {SUPPLY_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <p id="np-supply-help" className="mt-1 text-xs text-text-muted">Leave it on Active unless the maker is phasing the item out. You can change it later.</p>
          {errors.supplyStatus && <p role="alert" className="mt-1 text-xs font-medium text-fault">{errors.supplyStatus}</p>}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" isLoading={busy} disabled={busy}>Save product</Button>
        <Link href="/catalog/products" className="inline-flex min-h-[44px] items-center rounded-md border border-surface-border px-4 py-2 text-sm font-semibold text-brand-accent hover:bg-bg-subtle">Cancel</Link>
      </div>
    </form>
  );
}

export function NewProductView() {
  const { user } = useAuth();
  const held = new Set((user?.permissions ?? []).map((p) => p.toLowerCase()));
  return (
    <ConsoleShell activeItemId="catalog-products" title="New product">
      {held.has('catalog.manage') ? <NewProduct /> : <NoAccess permission="catalog.manage" />}
    </ConsoleShell>
  );
}
