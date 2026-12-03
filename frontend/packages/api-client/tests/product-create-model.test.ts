import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoProductSlug, createProductErrorText, emptyNewProduct, newProductHeadline, newProductSummary, nextCreateKey, validateNewProduct,
  type NewProductForm
} from '../src/product-create-model.ts';

const good = (over: Partial<NewProductForm> = {}): NewProductForm => ({
  ...emptyNewProduct(), titleEn: 'Contactor 9 A', titleBn: 'কন্টাক্টর', categoryId: 'c1', brandId: 'b1', sellerId: 's1',
  sku: 'ab-12', manufacturerPartNumber: 'LC1-D09', price: '1,250.50', minOrderQty: '4', packSize: '2', ...over
});

test('a complete form becomes the request body: SKU in capitals, price in taka, blank slug and units left to the server', () => {
  const { body, errors } = validateNewProduct(good());
  assert.deepEqual(errors, {});
  assert.deepEqual(body, {
    titleEn: 'Contactor 9 A', titleBn: 'কন্টাক্টর', slug: null, categoryId: 'c1', brandId: 'b1', sellerId: 's1', sku: 'AB-12',
    manufacturerPartNumber: 'LC1-D09', priceBdt: 1250.5, minOrderQty: 4, packSize: 2, supplyStatus: 'active'
  });
  const lean = validateNewProduct(good({ brandId: null, slug: ' my-slug ', minOrderQty: '', packSize: '' })).body;
  assert.deepEqual([lean?.brandId, lean?.slug, lean?.minOrderQty, lean?.packSize], [null, 'my-slug', null, null]);
});

test('every missing or bad box is named with its own message', () => {
  const { body, errors } = validateNewProduct(emptyNewProduct());
  assert.equal(body, null);
  assert.deepEqual(Object.keys(errors).sort(), ['categoryId', 'manufacturerPartNumber', 'priceBdt', 'sellerId', 'sku', 'titleBn', 'titleEn']);
  const bad = validateNewProduct(good({
    titleEn: '=SUM(A1)', titleBn: 'ক'.repeat(256), sku: 'has space', manufacturerPartNumber: '#', price: '12.345', minOrderQty: '5', packSize: '2', slug: 'Bad Slug'
  })).errors;
  assert.deepEqual(Object.keys(bad).sort(), ['manufacturerPartNumber', 'minOrderQty', 'priceBdt', 'slug', 'sku', 'titleBn', 'titleEn'].sort());
  assert.match(bad.minOrderQty, /whole number of packs/);
  assert.ok(validateNewProduct(good({ price: '0' })).errors.priceBdt);
  assert.ok(validateNewProduct(good({ packSize: '0' })).errors.packSize);
  assert.ok(validateNewProduct(good({ sku: 'S'.repeat(101) })).errors.sku);
});

test('the automatic slug comes from the English title; a title with no a-z or digits needs a typed slug', () => {
  assert.equal(autoProductSlug('  Contactor 9 A (24 V)! '), 'contactor-9-a-24-v');
  assert.equal(autoProductSlug('কন্টাক্টর'), '');
  assert.ok(validateNewProduct(good({ titleEn: 'কন্টাক্টর' })).errors.slug);
  assert.equal(validateNewProduct(good({ titleEn: 'কন্টাক্টর', slug: 'contactor' })).errors.slug, undefined);
});

test('the summary lists refused fields in form order, with unknown server fields last', () => {
  const lines = newProductSummary({ sku: 'x', Foo: 'y', titleEn: 'z' });
  assert.deepEqual(lines.map((l) => [l.field, l.label]), [['titleEn', 'English title'], ['sku', 'SKU'], ['Foo', 'Foo']]);
  assert.match(newProductHeadline(1), /One thing/);
  assert.match(newProductHeadline(3), /3 things/);
});

test('error texts are plain; a field problem has no extra text because the boxes carry it', () => {
  const e = (status: number | null, code: string | null = null, fields = {}) => createProductErrorText({ status, code, message: 'm', fields });
  assert.equal(e(400, 'VALIDATION_ERROR', { sku: 'taken' }), '');
  assert.match(e(409, 'IDEMPOTENCY_KEY_REUSED'), /different values/);
  assert.match(e(409, 'CONCURRENT_MODIFICATION'), /press Save again/);
  assert.match(e(403), /catalog\.manage/);
  assert.match(e(500), /Nothing was saved/);
  assert.match(e(null), /same press will not add it twice/);
});

test('one key per distinct body: the same body keeps its key, a changed body gets a new one', () => {
  const a = validateNewProduct(good()).body!;
  const b = validateNewProduct(good({ price: '99' })).body!;
  let n = 0;
  const fresh = () => `key-${++n}`;
  const k1 = nextCreateKey(null, a, fresh);
  assert.equal(nextCreateKey(k1, a, fresh).key, k1.key);
  assert.notEqual(nextCreateKey(k1, b, fresh).key, k1.key);
});

test('the supply status defaults to active, can be NRND or obsolete, and anything else is refused', () => {
  assert.equal(emptyNewProduct().supplyStatus, 'active');
  assert.equal(validateNewProduct(good({ supplyStatus: 'nrnd' })).body?.supplyStatus, 'nrnd');
  assert.equal(validateNewProduct(good({ supplyStatus: 'obsolete' })).body?.supplyStatus, 'obsolete');
  const bad = validateNewProduct(good({ supplyStatus: 'gone' as never }));
  assert.equal(bad.body, null);
  assert.deepEqual(Object.keys(bad.errors), ['supplyStatus']);
});
