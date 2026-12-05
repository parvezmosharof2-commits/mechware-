import { trimChars } from './text.ts';
/**
 * Staff categories and brands, C1.8. Mirrors `TaxonomyAdminContracts.cs` and the server rules (`Category`, `Brand`,
 * `CategoryAdminService`): three levels at most, slugs are small letters a-z, digits and single hyphens, a slug left empty
 * is made from the English name by the server.
 */
export interface AdminCategoryNode {
  id: string; parentId: string | null; nameEn: string; nameBn: string; slug: string; path: string; depth: number; sortOrder: number;
  descriptionEn: string | null; descriptionBn: string | null; isHidden: boolean; hiddenByParent: boolean;
  productCount: number; totalProductCount: number; rowVersion: number; children: AdminCategoryNode[];
}
export interface BrandRow {
  id: string; name: string; slug: string; websiteUrl: string | null; descriptionEn: string | null; descriptionBn: string | null;
  isHidden: boolean; productCount: number; rowVersion: number;
}
export interface BrandPage { items: BrandRow[]; page: number; pageSize: number; totalCount: number }

export interface CategoryForm { nameEn: string; nameBn: string; slug: string; descriptionEn: string; descriptionBn: string }
export interface CreateCategoryBody { nameEn: string; nameBn: string; slug: string | null; parentId: string | null; descriptionEn: string | null; descriptionBn: string | null }
export interface UpdateCategoryBody { nameEn: string; nameBn: string; slug: string | null; descriptionEn: string | null; descriptionBn: string | null; expectedVersion: number }
export interface BrandForm { name: string; slug: string; websiteUrl: string; descriptionEn: string; descriptionBn: string }
export interface BrandBody { name: string; slug: string | null; websiteUrl: string | null; descriptionEn: string | null; descriptionBn: string | null; expectedVersion?: number }
export interface ReorderBody { parentId: string | null; orderedIds: string[] }

/** Deepest level index (0-based): three levels in all. */
export const MAX_CATEGORY_DEPTH = 2;
export const CATEGORY_NAME_MAX = 150;
export const CATEGORY_SLUG_MAX = 150;
export const CATEGORY_DESCRIPTION_MAX = 2000;
export const BRAND_NAME_MAX = 100;
export const BRAND_SLUG_MAX = 100;
export const BRAND_WEBSITE_MAX = 500;
export const BRAND_DESCRIPTION_MAX = 1000;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The slug the server would make from a name (accents dropped, everything else not a-z/0-9 becomes one hyphen). */
export function slugFromName(name: string): string {
  return trimChars(name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-'), '-');
}

const blankToNull = (s: string) => (s.trim() ? s.trim() : null);

function slugProblem(slug: string, max: number): string | null {
  const s = slug.trim();
  if (!s) return null;
  if (s.length > max) return `At most ${max} characters.`;
  return SLUG.test(s) ? null : 'Use only small letters a-z, digits and single hyphens, like ball-valves.';
}

export function validateCategoryForm(f: CategoryForm): Record<string, string> {
  const out: Record<string, string> = {};
  if (!f.nameEn.trim()) out.nameEn = 'Enter the English name.';
  else if (f.nameEn.trim().length > CATEGORY_NAME_MAX) out.nameEn = `At most ${CATEGORY_NAME_MAX} characters.`;
  if (!f.nameBn.trim()) out.nameBn = 'Enter the Bangla name.';
  else if (f.nameBn.trim().length > CATEGORY_NAME_MAX) out.nameBn = `At most ${CATEGORY_NAME_MAX} characters.`;
  const slug = slugProblem(f.slug, CATEGORY_SLUG_MAX);
  if (slug) out.slug = slug;
  else if (!f.slug.trim() && f.nameEn.trim() && !slugFromName(f.nameEn)) out.slug = 'The English name has no letters a-z or digits; type a web address name.';
  if (f.descriptionEn.trim().length > CATEGORY_DESCRIPTION_MAX) out.descriptionEn = `At most ${CATEGORY_DESCRIPTION_MAX} characters.`;
  if (f.descriptionBn.trim().length > CATEGORY_DESCRIPTION_MAX) out.descriptionBn = `At most ${CATEGORY_DESCRIPTION_MAX} characters.`;
  return out;
}

export function createCategoryBody(f: CategoryForm, parentId: string | null): CreateCategoryBody {
  return { nameEn: f.nameEn.trim(), nameBn: f.nameBn.trim(), slug: blankToNull(f.slug), parentId, descriptionEn: blankToNull(f.descriptionEn), descriptionBn: blankToNull(f.descriptionBn) };
}

/** A slug equal to the current one (or left empty) is sent as null: unchanged, no redirect row. */
export function updateCategoryBody(f: CategoryForm, node: AdminCategoryNode): UpdateCategoryBody {
  const slug = f.slug.trim();
  return {
    nameEn: f.nameEn.trim(), nameBn: f.nameBn.trim(), slug: slug && slug !== node.slug ? slug : null,
    descriptionEn: blankToNull(f.descriptionEn), descriptionBn: blankToNull(f.descriptionBn), expectedVersion: node.rowVersion
  };
}

export const categoryFormFrom = (n: AdminCategoryNode | null): CategoryForm =>
  ({ nameEn: n?.nameEn ?? '', nameBn: n?.nameBn ?? '', slug: n?.slug ?? '', descriptionEn: n?.descriptionEn ?? '', descriptionBn: n?.descriptionBn ?? '' });

/** "siemens.com" is sent as "https://siemens.com"; blank is null. */
export function normaliseWebsite(raw: string): string | null {
  const w = raw.trim();
  if (!w) return null;
  return w.includes('://') ? w : `https://${w}`;
}

export function validateBrandForm(f: BrandForm): Record<string, string> {
  const out: Record<string, string> = {};
  if (!f.name.trim()) out.name = 'Enter the brand name.';
  else if (f.name.trim().length > BRAND_NAME_MAX) out.name = `At most ${BRAND_NAME_MAX} characters.`;
  const slug = slugProblem(f.slug, BRAND_SLUG_MAX);
  if (slug) out.slug = slug;
  const web = normaliseWebsite(f.websiteUrl);
  if (web !== null) {
    if (web.length > BRAND_WEBSITE_MAX) out.websiteUrl = `At most ${BRAND_WEBSITE_MAX} characters.`;
    else if (!/^https:\/\/[^\s/]+\.[^\s]+$/i.test(web)) out.websiteUrl = 'Enter the website address, like www.siemens.com (https only).';
  }
  if (f.descriptionEn.trim().length > BRAND_DESCRIPTION_MAX) out.descriptionEn = `At most ${BRAND_DESCRIPTION_MAX} characters.`;
  if (f.descriptionBn.trim().length > BRAND_DESCRIPTION_MAX) out.descriptionBn = `At most ${BRAND_DESCRIPTION_MAX} characters.`;
  return out;
}

export function brandBody(f: BrandForm, existing?: BrandRow): BrandBody {
  const slug = f.slug.trim();
  const body: BrandBody = {
    name: f.name.trim(), slug: slug && slug !== existing?.slug ? slug : null, websiteUrl: normaliseWebsite(f.websiteUrl),
    descriptionEn: blankToNull(f.descriptionEn), descriptionBn: blankToNull(f.descriptionBn)
  };
  if (existing) body.expectedVersion = existing.rowVersion;
  return body;
}

export const brandFormFrom = (b: BrandRow | null): BrandForm =>
  ({ name: b?.name ?? '', slug: b?.slug ?? '', websiteUrl: b?.websiteUrl ?? '', descriptionEn: b?.descriptionEn ?? '', descriptionBn: b?.descriptionBn ?? '' });

// ----- the tree -----

export function findCategory(nodes: AdminCategoryNode[], id: string): AdminCategoryNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const hit = findCategory(n.children, id);
    if (hit) return hit;
  }
  return null;
}

/** Levels below a node (0 for a leaf). */
export function subtreeHeight(n: AdminCategoryNode): number {
  return n.children.length === 0 ? 0 : 1 + Math.max(...n.children.map(subtreeHeight));
}

/** Every node, parents before children, in screen order. */
export function flattenCategoryTree(nodes: AdminCategoryNode[]): AdminCategoryNode[] {
  return nodes.flatMap((n) => [n, ...flattenCategoryTree(n.children)]);
}

export interface MoveTarget { id: string | null; label: string }

/** Where a node may go: the top level or any other node that is not itself, below it, its current parent, or too deep. */
export function moveTargets(tree: AdminCategoryNode[], nodeId: string): MoveTarget[] {
  const node = findCategory(tree, nodeId);
  if (!node) return [];
  const height = subtreeHeight(node);
  const below = new Set(flattenCategoryTree([node]).map((n) => n.id));
  const out: MoveTarget[] = node.parentId === null ? [] : [{ id: null, label: 'Top level (no parent)' }];
  const walk = (nodes: AdminCategoryNode[], trail: string[]) => {
    for (const n of nodes) {
      const names = [...trail, n.nameEn];
      if (!below.has(n.id) && n.id !== node.parentId && n.depth + 1 + height <= MAX_CATEGORY_DEPTH) out.push({ id: n.id, label: names.join(' / ') });
      walk(n.children, names);
    }
  };
  walk(tree, []);
  return out;
}

/** The sibling order after moving a node one place up or down; null at the edge (or when the node is unknown). */
export function reorderSiblings(tree: AdminCategoryNode[], nodeId: string, direction: 'up' | 'down'): ReorderBody | null {
  const node = findCategory(tree, nodeId);
  if (!node) return null;
  const siblings = node.parentId === null ? tree : findCategory(tree, node.parentId)?.children ?? [];
  const ids = siblings.map((s) => s.id);
  const i = ids.indexOf(nodeId);
  const j = direction === 'up' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return { parentId: node.parentId, orderedIds: ids };
}

/** Why a node cannot be deleted, in plain words (null = it can be). The server checks again (margin floors, removed products). */
export function deleteBlocker(n: AdminCategoryNode): string | null {
  if (n.children.length > 0) return 'It has subcategories. Move or delete them first.';
  if (n.productCount > 0) return `It has ${n.productCount} ${n.productCount === 1 ? 'product' : 'products'}. Move them to another category first, or hide it instead.`;
  return null;
}

const STALE = new Set(['CATEGORY_STALE', 'BRAND_STALE', 'CONCURRENT_MODIFICATION']);

/** Plain-words text for a failed category or brand call. */
export function taxonomyErrorText(e: { status: number | null; code: string | null; message: string; fields: Record<string, string> }): string {
  if (e.status === 401) return 'Your session has ended. Sign in again.';
  if (e.status === 403) return 'Your role cannot change categories and brands (catalog.manage is needed).';
  if (e.status === 404) return 'It no longer exists. Reload the list.';
  if (e.status === 409) {
    if (e.code && STALE.has(e.code)) return 'Someone else changed this since you opened the page. Reload and try again.';
    return e.message || 'Another change got in the way. Reload and try again.';
  }
  if (e.status === 400) return Object.keys(e.fields).length ? 'Fix the highlighted fields.' : e.message || 'The server did not accept these values.';
  if (e.status !== null && e.status >= 500) return 'The server had a problem. Nothing was changed; try again in a moment.';
  return 'Could not reach the server. Check your connection and try again.';
}
