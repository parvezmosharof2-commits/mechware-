/**
 * Staff product attributes editor, C4.4. Mirrors `ProductAdminContracts.cs` (attributes part) and the server's value rules
 * (`AttributeValueResolver`): the value is text, numbers are read in the attribute's own unit, so the unit is shown but never sent.
 */
export type AttributeType = 'string' | 'number' | 'boolean' | 'range';
export interface AttributeDefinition { code: string; nameEn: string; nameBn: string; dataType: string; unit: string | null }
export interface ProductAttribute extends AttributeDefinition { valueEn: string; valueBn: string; numericValue: number | null; numericMax: number | null }
export interface ProductAttributes { rowVersion: number; attributes: ProductAttribute[]; definitions: AttributeDefinition[] }
/** One editable row: `value` is the text, boolean 'true'|'false', and for a range `max` holds the upper end (`value` the lower). */
export interface AttributeRow { key: string; code: string; value: string; max: string }
export interface AttributesBody { expectedVersion: number; attributes: { code: string; value: string }[] }

export const MAX_ATTRIBUTES = 100;
const NUMBER = /^\d+(\.\d+)?$/;
const SIGNED = /^-?\d+(\.\d+)?$/;

export function attributeType(def: AttributeDefinition | undefined): AttributeType {
  const t = def?.dataType.toLowerCase();
  return t === 'number' || t === 'boolean' || t === 'range' ? t : 'string';
}

let counter = 0;
export const newRowKey = () => `row-${++counter}`;
export const emptyRow = (): AttributeRow => ({ key: newRowKey(), code: '', value: '', max: '' });

/** Rows for the current values; a boolean that is not clearly "no" reads as yes. */
export function rowsFromAttributes(attrs: ProductAttribute[]): AttributeRow[] {
  return attrs.map((a) => {
    const t = attributeType(a);
    const num = (n: number | null, fallback: string) => (n === null ? fallback : String(n));
    return {
      key: newRowKey(),
      code: a.code,
      value: t === 'boolean' ? (/^(false|no|0)$/i.test(a.valueEn.trim()) ? 'false' : 'true') : t === 'number' || t === 'range' ? num(a.numericValue, a.valueEn) : a.valueEn,
      max: t === 'range' ? num(a.numericMax, '') : ''
    };
  });
}

/** The text the API takes for a row ("a-b" for a range). */
export function rowValue(row: AttributeRow, def: AttributeDefinition | undefined): string {
  const v = row.value.trim();
  const t = attributeType(def);
  // The server reads a number "in the attribute's unit" from the text and refuses a bare number, so the unit shown next to the field is sent with it.
  const unit = def?.unit ? ` ${def.unit}` : '';
  if (t === 'range') return `${v}-${row.max.trim()}${unit}`;
  return t === 'number' ? `${v}${unit}` : v;
}

function valueProblem(t: AttributeType, r: AttributeRow): string | null {
  const v = r.value.trim();
  if (t === 'boolean') return v === 'true' || v === 'false' ? null : 'Choose yes or no.';
  if (t === 'string') return v ? null : 'Enter a value.';
  if (t === 'number') return !v ? 'Enter a number.' : SIGNED.test(v) ? null : 'Use digits and an optional decimal point, like 0.75.';
  const max = r.max.trim();
  if (!v || !max) return 'Enter both the minimum and the maximum.';
  if (!NUMBER.test(v) || !NUMBER.test(max)) return 'Use plain positive numbers, like 10 and 25.5.';
  return Number(v) > Number(max) ? 'The minimum cannot be above the maximum.' : null;
}

/** Problems keyed `attributes[i].code` / `attributes[i].value`, the same keys the server answers with. */
export function validateAttributeRows(rows: AttributeRow[], defs: AttributeDefinition[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (rows.length > MAX_ATTRIBUTES) out.attributes = `A product can hold at most ${MAX_ATTRIBUTES} attributes.`;
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const def = defs.find((d) => d.code === r.code);
    if (!r.code) { out[`attributes[${i}].code`] = 'Choose an attribute.'; return; }
    if (!def) { out[`attributes[${i}].code`] = 'This attribute is not defined.'; return; }
    if (seen.has(r.code)) out[`attributes[${i}].code`] = 'This attribute is already listed. Each one can appear once.';
    seen.add(r.code);
    const bad = valueProblem(attributeType(def), r);
    if (bad) out[`attributes[${i}].value`] = bad;
  });
  return out;
}

export function attributesBody(rows: AttributeRow[], defs: AttributeDefinition[], expectedVersion: number): AttributesBody {
  return { expectedVersion, attributes: rows.map((r) => ({ code: r.code, value: rowValue(r, defs.find((d) => d.code === r.code)) })) };
}

/** True when the rows differ from the saved ones (order ignored: the server stores a set). */
export function attributesChanged(rows: AttributeRow[], saved: AttributeRow[]): boolean {
  const flat = (rs: AttributeRow[]) => rs.map((r) => `${r.code}|${r.value.trim()}|${r.max.trim()}`).sort().join('\n');
  return flat(rows) !== flat(saved);
}

/** Plain words for a failed attributes call (load or save); row errors come from the field map instead. */
export function attributesErrorText(e: { status: number | null; code: string | null; message: string }): string {
  if (e.status === 401) return 'Your session has ended. Sign in again.';
  if (e.status === 403) return 'Your role cannot manage products (catalog.manage is needed).';
  if (e.status === 404) return 'This product no longer exists. Reload the page.';
  if (e.status === 409 || e.code === 'PRODUCT_STALE') return 'Someone else changed this product. Reload to see their changes; your unsaved edits here will be lost.';
  if (e.status === 400) return e.message || 'Some attributes were not accepted. Fix the rows marked below.';
  if (e.status !== null && e.status >= 500) return 'The server had a problem. Nothing was changed; try again in a moment.';
  return e.status === null ? 'Could not reach the server. Check your connection and try again.' : e.message || 'The request failed.';
}
