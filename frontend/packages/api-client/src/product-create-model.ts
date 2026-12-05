import { MAX_TITLE, SUPPLY_STATUSES, priceTextProblem, priceTextToMinor, validateOrderUnits, validatePartNumber, type FieldErrors, type SupplyStatus } from './catalog-admin-model.ts';
import { trimChars } from './text.ts';

/**
 * "New product" form, C1.9. Mirrors `CreateProductRequest` and the import rules the server applies (`CatalogProductRules`): the
 * server checks every value again and answers with the field names used here.
 */
export interface NewProductForm {
  titleEn: string; titleBn: string;
  /** Empty means "use the automatic one". */
  slug: string;
  categoryId: string | null; brandId: string | null; sellerId: string | null;
  sku: string; manufacturerPartNumber: string;
  /** Taka, VAT included. */
  price: string; minOrderQty: string; packSize: string;
  /** Active unless the product is being phased out. */
  supplyStatus: SupplyStatus;
}

export interface CreateProductBody {
  titleEn: string; titleBn: string; slug: string | null;
  categoryId: string; brandId: string | null; sellerId: string;
  sku: string; manufacturerPartNumber: string; priceBdt: number; minOrderQty: number | null; packSize: number | null;
  supplyStatus: SupplyStatus;
}

export interface CreatedProduct { id: string; slug: string; variantId: string; replayed: boolean }

export const SKU_MAX = 100;
export const SLUG_MAX = 255;

export const emptyNewProduct = (): NewProductForm =>
  ({ titleEn: '', titleBn: '', slug: '', categoryId: null, brandId: null, sellerId: null, sku: '', manufacturerPartNumber: '', price: '', minOrderQty: '', packSize: '', supplyStatus: 'active' });

/** Form box order, with the words a person uses for each (also the summary at the top). */
export const NEW_PRODUCT_FIELDS: readonly { field: string; label: string }[] = [
  { field: 'titleEn', label: 'English title' }, { field: 'titleBn', label: 'Bangla title' }, { field: 'categoryId', label: 'Category' },
  { field: 'brandId', label: 'Brand' }, { field: 'sellerId', label: 'Seller' }, { field: 'sku', label: 'SKU' },
  { field: 'manufacturerPartNumber', label: 'Manufacturer part number' }, { field: 'priceBdt', label: 'Price' },
  { field: 'minOrderQty', label: 'Minimum order quantity' }, { field: 'packSize', label: 'Pack size' }, { field: 'slug', label: 'Web address name' },
  { field: 'supplyStatus', label: 'Supply status' }
];

/** The slug the server would make from the English title (blank when the title has no letters a-z or digits). */
export function autoProductSlug(titleEn: string): string {
  const s = trimChars(titleEn.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-'), '-');   // as slugFromName (catalog-taxonomy-model)
  return trimChars(s.length > SLUG_MAX - 6 ? s.slice(0, SLUG_MAX - 6) : s, '-');
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FORMULA = /^[=+\-@\t\r]/;

function titleProblem(text: string, what: string): string | null {
  const t = text.trim();
  if (!t) return `Enter the ${what} title.`;
  if (t.length > MAX_TITLE) return `The ${what} title is at most ${MAX_TITLE} characters.`;
  if (FORMULA.test(t)) return 'A title cannot start with = + - or @ (it would be read as a formula in a spreadsheet).';
  return null;
}

/** Checks what the server checks without a database; `body` is set only when nothing is wrong. */
export function validateNewProduct(f: NewProductForm): { body: CreateProductBody | null; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const titleEn = titleProblem(f.titleEn, 'English');
  if (titleEn) errors.titleEn = titleEn;
  const titleBn = titleProblem(f.titleBn, 'Bangla');
  if (titleBn) errors.titleBn = titleBn;
  if (!f.categoryId) errors.categoryId = 'Choose a category.';
  if (!f.sellerId) errors.sellerId = 'Choose the seller this product belongs to.';

  const sku = f.sku.trim().toUpperCase();
  if (!sku) errors.sku = 'Enter the SKU, your own code for this item.';
  else if (sku.length > SKU_MAX || /[\s\p{Cc}]/u.test(sku)) errors.sku = `A SKU is at most ${SKU_MAX} characters, without spaces.`;
  else if (FORMULA.test(sku)) errors.sku = 'A SKU cannot start with = + - or @.';

  const part = validatePartNumber(f.manufacturerPartNumber);
  if (!f.manufacturerPartNumber.trim()) errors.manufacturerPartNumber = 'Enter the manufacturer part number.';
  else if (part.error) errors.manufacturerPartNumber = part.error;
  else if (FORMULA.test(f.manufacturerPartNumber.trim())) errors.manufacturerPartNumber = 'A part number cannot start with = + - or @.';

  const priceProblem = f.price.trim() ? priceTextProblem(f.price) : 'Enter the price in taka, VAT included.';
  if (priceProblem) errors.priceBdt = priceProblem;

  const units = validateOrderUnits(f.minOrderQty.trim() || '1', f.packSize.trim() || '1');
  Object.assign(errors, units.errors);

  if (!SUPPLY_STATUSES.some((s) => s.value === f.supplyStatus)) errors.supplyStatus = 'Choose Active, NRND or Obsolete.';

  const slug = f.slug.trim();
  if (slug) {
    if (slug.length > SLUG_MAX || !SLUG.test(slug)) errors.slug = 'Use only small letters a-z, digits and single hyphens, like contactor-9a.';
  } else if (!errors.titleEn && !autoProductSlug(f.titleEn)) {
    errors.slug = 'The English title has no letters a-z or digits; type a web address name.';
  }

  if (Object.keys(errors).length) return { body: null, errors };
  const minor = priceTextToMinor(f.price) as number;
  return {
    errors,
    body: {
      titleEn: f.titleEn.trim(), titleBn: f.titleBn.trim(), slug: slug || null,
      categoryId: f.categoryId as string, brandId: f.brandId, sellerId: f.sellerId as string,
      sku, manufacturerPartNumber: f.manufacturerPartNumber.trim(), priceBdt: minor / 100,
      minOrderQty: f.minOrderQty.trim() ? (units.value as { minOrderQty: number }).minOrderQty : null,
      packSize: f.packSize.trim() ? (units.value as { packSize: number }).packSize : null,
      supplyStatus: f.supplyStatus
    }
  };
}

/** Lines for the summary at the top of the form: each refused field with its reason, in form order (unknown fields last). */
export function newProductSummary(errors: FieldErrors): { field: string; label: string; message: string }[] {
  const known = NEW_PRODUCT_FIELDS.filter((f) => errors[f.field]).map((f) => ({ ...f, message: errors[f.field] }));
  const rest = Object.keys(errors).filter((k) => !NEW_PRODUCT_FIELDS.some((f) => f.field === k)).map((k) => ({ field: k, label: k, message: errors[k] }));
  return [...known, ...rest];
}

/** The headline of the summary, and what to do next. */
export function newProductHeadline(count: number): string {
  return count === 1 ? 'The product was not saved. One thing needs fixing:' : `The product was not saved. ${count} things need fixing:`;
}

/** Text for a failed create that is not a field problem. Field problems (400) are shown next to their boxes and in the summary. */
export function createProductErrorText(e: { status: number | null; code: string | null; message: string; fields: FieldErrors }): string {
  if (e.status === 401) return 'Your session has ended. Sign in again.';
  if (e.status === 403) return 'Your role cannot add products (catalog.manage is needed).';
  if (e.status === 409 && e.code === 'IDEMPOTENCY_KEY_REUSED') return 'This form was already sent with different values. Reload the page and enter the product again.';
  if (e.status === 409) return 'The catalogue changed while saving. Nothing was saved; press Save again.';
  if (e.status === 400) return Object.keys(e.fields).length ? '' : e.message || 'The server did not accept these values.';
  if (e.status !== null && e.status >= 500) return 'The server had a problem. Nothing was saved; try again in a moment.';
  return 'Could not reach the server. Check your connection and try again; if the product was saved, the same press will not add it twice.';
}

/** Idempotency keys: one per distinct body, so pressing Save twice sends one product but a changed form is a new request. */
export function nextCreateKey(previous: { key: string; fingerprint: string } | null, body: CreateProductBody, fresh: () => string): { key: string; fingerprint: string } {
  const fingerprint = JSON.stringify(body);
  return previous && previous.fingerprint === fingerprint ? previous : { key: fresh(), fingerprint };
}

