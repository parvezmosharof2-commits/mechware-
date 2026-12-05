import test from 'node:test';
import assert from 'node:assert/strict';
import {
  brandBody, createCategoryBody, deleteBlocker, flattenCategoryTree, moveTargets, normaliseWebsite, reorderSiblings, slugFromName,
  subtreeHeight, taxonomyErrorText, updateCategoryBody, validateBrandForm, validateCategoryForm, type BrandRow, type AdminCategoryNode
} from '../src/catalog-taxonomy-model.ts';

function node(id: string, parentId: string | null, depth: number, children: AdminCategoryNode[] = [], productCount = 0): AdminCategoryNode {
  return {
    id, parentId, nameEn: id.toUpperCase(), nameBn: id, slug: id, path: id, depth, sortOrder: 10, descriptionEn: null, descriptionBn: null,
    isHidden: false, hiddenByParent: false, productCount, totalProductCount: productCount, rowVersion: 7, children
  };
}

// motors > ac > threephase ; drives > vfd ; tools
const threephase = node('threephase', 'ac', 2);
const ac = node('ac', 'motors', 1, [threephase]);
const motors = node('motors', null, 0, [ac]);
const vfd = node('vfd', 'drives', 1, [], 3);
const drives = node('drives', null, 0, [vfd]);
const tools = node('tools', null, 0);
const tree = [motors, drives, tools];

test('slugFromName mirrors the server: lower case, accents dropped, other characters become single hyphens', () => {
  assert.equal(slugFromName('  Ball Valves & Fittings '), 'ball-valves-fittings');
  assert.equal(slugFromName('Café Pumps 3-Phase'), 'cafe-pumps-3-phase');
  assert.equal(slugFromName('পাম্প'), '');
});

test('category form: names required, slug rules, description limit, a name with no latin letters needs a slug', () => {
  const ok = { nameEn: 'Pumps', nameBn: 'পাম্প', slug: '', descriptionEn: '', descriptionBn: '' };
  assert.deepEqual(validateCategoryForm(ok), {});
  const e = validateCategoryForm({ nameEn: ' ', nameBn: '', slug: 'Bad Slug', descriptionEn: 'x'.repeat(2001), descriptionBn: '' });
  assert.match(e.nameEn, /English/);
  assert.match(e.nameBn, /Bangla/);
  assert.match(e.slug, /small letters/);
  assert.match(e.descriptionEn, /2000/);
  assert.match(validateCategoryForm({ ...ok, nameEn: '৩৪৫' }).slug, /no letters/);
  assert.equal(validateCategoryForm({ ...ok, slug: 'pumps--x' }).slug !== undefined, true);
});

test('bodies trim, send blank as null, and an unchanged slug as null', () => {
  const f = { nameEn: ' Pumps ', nameBn: ' পাম্প ', slug: ' ', descriptionEn: ' ', descriptionBn: 'বর্ণনা' };
  assert.deepEqual(createCategoryBody(f, 'p1'), { nameEn: 'Pumps', nameBn: 'পাম্প', slug: null, parentId: 'p1', descriptionEn: null, descriptionBn: 'বর্ণনা' });
  assert.equal(updateCategoryBody({ ...f, slug: 'tools' }, tools).slug, null);
  const changed = updateCategoryBody({ ...f, slug: 'hand-tools' }, tools);
  assert.equal(changed.slug, 'hand-tools');
  assert.equal(changed.expectedVersion, 7);
});

test('tree helpers: height, flatten order', () => {
  assert.equal(subtreeHeight(motors), 2);
  assert.equal(subtreeHeight(tools), 0);
  assert.deepEqual(flattenCategoryTree(tree).map((n) => n.id), ['motors', 'ac', 'threephase', 'drives', 'vfd', 'tools']);
});

test('move targets leave out the node, its subtree, its current parent and places that would make the tree too deep', () => {
  // ac (height 1) may go to the top level or under a root (depth 0 + 1 + 1 = 2), not under vfd (1 + 1 + 1 = 3).
  assert.deepEqual(moveTargets(tree, 'ac').map((t) => t.id), [null, 'drives', 'tools']);
  // motors (height 2) cannot go anywhere: already top level and any parent would make level 4.
  assert.deepEqual(moveTargets(tree, 'motors'), []);
  // a leaf can go under any node of depth 0 or 1 except its parent.
  assert.deepEqual(moveTargets(tree, 'vfd').map((t) => t.id), [null, 'motors', 'ac', 'tools']);
  assert.equal(moveTargets(tree, 'vfd').find((t) => t.id === 'ac')?.label, 'MOTORS / AC');
});

test('reorder swaps with the neighbour and refuses the edges', () => {
  assert.deepEqual(reorderSiblings(tree, 'drives', 'up'), { parentId: null, orderedIds: ['drives', 'motors', 'tools'] });
  assert.deepEqual(reorderSiblings(tree, 'drives', 'down'), { parentId: null, orderedIds: ['motors', 'tools', 'drives'] });
  assert.equal(reorderSiblings(tree, 'motors', 'up'), null);
  assert.equal(reorderSiblings(tree, 'vfd', 'down'), null);
  assert.equal(reorderSiblings(tree, 'nope', 'up'), null);
});

test('delete blockers in plain words', () => {
  assert.match(deleteBlocker(motors)!, /subcategories/);
  assert.match(deleteBlocker(vfd)!, /3 products/);
  assert.equal(deleteBlocker(tools), null);
});

test('brand form: website gets https://, http and junk are refused, an unchanged slug is null', () => {
  assert.equal(normaliseWebsite(' siemens.com '), 'https://siemens.com');
  assert.equal(normaliseWebsite(''), null);
  const ok = { name: 'Siemens', slug: '', websiteUrl: 'www.siemens.com', descriptionEn: '', descriptionBn: '' };
  assert.deepEqual(validateBrandForm(ok), {});
  assert.match(validateBrandForm({ ...ok, websiteUrl: 'http://siemens.com' }).websiteUrl, /https/);
  assert.match(validateBrandForm({ ...ok, websiteUrl: 'not a site' }).websiteUrl, /https/);
  assert.match(validateBrandForm({ ...ok, name: '' }).name, /brand name/);
  const existing: BrandRow = { id: 'b', name: 'Siemens', slug: 'siemens', websiteUrl: null, descriptionEn: null, descriptionBn: null, isHidden: false, productCount: 0, rowVersion: 9 };
  assert.deepEqual(brandBody({ ...ok, slug: 'siemens' }, existing), { name: 'Siemens', slug: null, websiteUrl: 'https://www.siemens.com', descriptionEn: null, descriptionBn: null, expectedVersion: 9 });
  assert.equal(brandBody(ok).expectedVersion, undefined);
});

test('error text: stale, refusal message, fields, server and network', () => {
  const base = { message: '', fields: {} as Record<string, string> };
  assert.match(taxonomyErrorText({ ...base, status: 409, code: 'CATEGORY_STALE' }), /Someone else/);
  assert.match(taxonomyErrorText({ ...base, status: 409, code: 'BRAND_STALE' }), /Reload/);
  assert.equal(taxonomyErrorText({ ...base, status: 409, code: 'CATEGORY_HAS_PRODUCTS', message: 'This category still has 2 products.' }), 'This category still has 2 products.');
  assert.match(taxonomyErrorText({ ...base, status: 400, code: null, fields: { slug: 'x' } }), /highlighted/);
  assert.match(taxonomyErrorText({ ...base, status: 403, code: null }), /catalog.manage/);
  assert.match(taxonomyErrorText({ ...base, status: 503, code: null }), /Nothing was changed/);
  assert.match(taxonomyErrorText({ ...base, status: null, code: null }), /connection/);
});
