'use client';

import * as React from 'react';
import { Button, Skeleton } from '@mechware/ui';
import {
  MAX_ATTRIBUTES, attributeType, attributesBody, attributesChanged, attributesErrorText, emptyRow, problemCode, problemFieldErrors, problemMessage, problemStatus, rowsFromAttributes, validateAttributeRows,
  type AttributeDefinition, type AttributeRow, type ProductAttributes
} from '@mechware/api-client';
import { createProductAttributesApi } from '@mechware/api-client';
import { api } from '../lib/api';

import { SECTION } from './ProductPanels';

// Created here, not in lib/api, so this panel's API code stays in the lazy chunk and out of every route's first load.
const productAttributesApi = createProductAttributesApi(api);

const FIELD = 'block w-full rounded-md border border-surface-border bg-surface p-2 text-sm';
const label = (d: AttributeDefinition) => (d.unit ? `${d.nameEn} (${d.unit})` : d.nameEn);
const errorText = (err: unknown) => attributesErrorText({ status: problemStatus(err), code: problemCode(err), message: problemMessage(err, '') });

/** Type-ahead attribute picker: a text box with the matching definitions in a list; typing a listed name sets the code. */
function AttributePicker({ id, defs, code, disabled, error, onPick }: { id: string; defs: AttributeDefinition[]; code: string; disabled: boolean; error?: string; onPick: (code: string) => void }) {
  const chosen = defs.find((d) => d.code === code);
  const [text, setText] = React.useState(chosen ? label(chosen) : '');
  return (
    <div>
      <input id={id} list={`${id}-list`} className={FIELD} value={text} disabled={disabled} placeholder="Search attributes" aria-label="Attribute" aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} autoComplete="off"
        onChange={(e) => {
          setText(e.target.value);
          const hit = defs.find((d) => label(d).toLowerCase() === e.target.value.trim().toLowerCase())?.code ?? '';
          if (hit !== code) onPick(hit);
        }} />
      <datalist id={`${id}-list`}>{defs.map((d) => <option key={d.code} value={label(d)} />)}</datalist>
      {error && <p id={`${id}-err`} role="alert" className="mt-1 text-xs font-medium text-fault">{error}</p>}
    </div>
  );
}

function ValueInput({ id, row, def, disabled, error, onChange }: { id: string; row: AttributeRow; def: AttributeDefinition | undefined; disabled: boolean; error?: string; onChange: (patch: Partial<AttributeRow>) => void }) {
  const t = attributeType(def);
  const unit = def?.unit ? <span className="shrink-0 text-sm text-text-muted">{def.unit}</span> : null;
  const common = { disabled: disabled || !def, 'aria-invalid': !!error, 'aria-describedby': error ? `${id}-err` : undefined };
  return (
    <div>
      <div className="flex items-center gap-2">
        {t === 'boolean' ? (
          <select id={id} aria-label="Value" className={FIELD} {...common} value={row.value} onChange={(e) => onChange({ value: e.target.value })}>
            <option value="">Choose</option><option value="true">Yes</option><option value="false">No</option>
          </select>
        ) : t === 'range' ? (
          <>
            <input id={id} aria-label="Minimum" inputMode="decimal" className={FIELD} {...common} value={row.value} placeholder="Min" onChange={(e) => onChange({ value: e.target.value })} />
            <span aria-hidden="true">to</span>
            <input aria-label="Maximum" inputMode="decimal" className={FIELD} {...common} value={row.max} placeholder="Max" onChange={(e) => onChange({ max: e.target.value })} />
          </>
        ) : (
          <input id={id} aria-label="Value" inputMode={t === 'number' ? 'decimal' : undefined} className={FIELD} {...common} value={row.value} placeholder={def ? '' : 'Choose an attribute first'} onChange={(e) => onChange({ value: e.target.value })} />
        )}
        {unit}
      </div>
      {error && <p id={`${id}-err`} role="alert" className="mt-1 text-xs font-medium text-fault">{error}</p>}
    </div>
  );
}

function Editor({ productId, loaded, onSaved, onReload }: { productId: string; loaded: ProductAttributes; onSaved: (next: ProductAttributes) => void; onReload: () => void }) {
  const [saved, setSaved] = React.useState(loaded);
  const savedRows = React.useMemo(() => rowsFromAttributes(saved.attributes), [saved]);
  const [rows, setRows] = React.useState<AttributeRow[]>(savedRows);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [stale, setStale] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const dirty = attributesChanged(rows, savedRows);
  const defs = saved.definitions;

  React.useEffect(() => {
    if (!dirty) return;
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);

  const change = (next: React.SetStateAction<AttributeRow[]>) => { setRows(next); setErrors({}); setDone(false); };
  const edit = (key: string, patch: Partial<AttributeRow>) => change((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone(false);
    setProblem(null);
    const found = validateAttributeRows(rows, defs);
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      const next = await productAttributesApi.set(productId, attributesBody(rows, defs, saved.rowVersion));
      setSaved(next);
      setRows(rowsFromAttributes(next.attributes));
      setDone(true);
      onSaved(next);
    } catch (err) {
      const fields = problemFieldErrors(err);
      if (problemStatus(err) === 409) setStale(true);
      else if (problemStatus(err) === 400 && Object.keys(fields).length) { setErrors(fields); setProblem('Some attributes were not accepted. Fix the rows marked below.'); }
      else setProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} noValidate className="space-y-3" data-testid="attributes-form">
      {rows.length === 0 && <p role="status" className="text-sm text-text-muted" data-testid="attributes-empty">No attributes yet. Saving with no rows clears them all.</p>}
      {rows.length > 0 && (
        <ul className="space-y-3">
          {rows.map((r, i) => {
            const def = defs.find((d) => d.code === r.code);
            const id = `attr-${r.key}`;
            return (
              <li key={r.key} className="grid items-start gap-2 border-t border-surface-border pt-3 first:border-t-0 first:pt-0 sm:grid-cols-[1fr_1fr_auto]" data-testid="attribute-row">
                <AttributePicker id={`${id}-code`} defs={defs} code={r.code} disabled={busy} error={errors[`attributes[${i}].code`]} onPick={(c) => edit(r.key, { code: c, value: '', max: '' })} />
                <ValueInput id={`${id}-value`} row={r} def={def} disabled={busy} error={errors[`attributes[${i}].value`]} onChange={(p) => edit(r.key, p)} />
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => change((rs) => rs.filter((x) => x.key !== r.key))} aria-label={`Remove attribute row ${i + 1}`}>Remove</Button>
              </li>
            );
          })}
        </ul>
      )}
      {errors.attributes && <p role="alert" className="text-sm font-medium text-fault">{errors.attributes}</p>}
      {stale && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm font-medium text-fault" data-testid="attributes-stale">
          <span>{attributesErrorText({ status: 409, code: 'PRODUCT_STALE', message: '' })}</span>
          <Button type="button" variant="outline" size="sm" onClick={onReload}>Reload</Button>
        </div>
      )}
      {problem && <p role="alert" className="text-sm font-medium text-fault" data-testid="attributes-problem">{problem}</p>}
      {done && <p role="status" className="text-sm font-medium text-text-muted" data-testid="attributes-done">Attributes saved.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" disabled={busy || rows.length >= MAX_ATTRIBUTES} onClick={() => change((rs) => [...rs, emptyRow()])}>Add attribute</Button>
        <Button type="submit" isLoading={busy} disabled={busy || !dirty || stale}>Save attributes</Button>
        {dirty && <span className="text-xs text-text-muted" data-testid="attributes-unsaved">Unsaved changes</span>}
      </div>
    </form>
  );
}

/** Technical attributes of one product (`catalog.manage`, which the whole page already needs). Saving replaces the whole set. */
export default function ProductAttributesPanel({ productId, onSaved, onReload }: { productId: string; onSaved: () => void; onReload: () => void }) {
  const [state, setState] = React.useState<{ data: ProductAttributes | null; error: unknown; loading: boolean }>({ data: null, error: null, loading: true });
  const [epoch, setEpoch] = React.useState(0);
  const load = React.useCallback(() => {
    setState((s) => ({ ...s, error: null, loading: true }));
    productAttributesApi.get(productId).then((data) => { setState({ data, error: null, loading: false }); setEpoch((n) => n + 1); }, (error) => setState({ data: null, error, loading: false }));
  }, [productId]);
  React.useEffect(load, [load]);
  return (
    <section aria-labelledby="attributes" className={SECTION} data-testid="attributes-panel">
      <h2 id="attributes" className="font-display text-lg font-bold">Attributes{state.data ? ` (${state.data.attributes.length})` : ''}</h2>
      <p className="text-xs text-text-muted">Technical specifications buyers filter by. Numbers are in the unit shown next to the field. Saving replaces the whole list; up to {MAX_ATTRIBUTES} attributes, each once.</p>
      {state.error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm font-medium text-fault">
          <span>{errorText(state.error)}</span>
          <Button type="button" variant="outline" size="sm" onClick={load}>Try again</Button>
        </div>
      ) : state.loading && !state.data ? (
        <div role="status"><span className="sr-only">Loading</span><Skeleton className="h-16 w-full" /></div>
      ) : state.data ? (
        <Editor key={epoch} productId={productId} loaded={state.data} onSaved={(next) => { setState((s) => ({ ...s, data: next })); onSaved(); }} onReload={() => { load(); onReload(); }} />
      ) : null}
    </section>
  );
}
