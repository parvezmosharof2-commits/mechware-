import type { MechWareApiClient } from './index';
import type { BrandBody, BrandPage, BrandRow, AdminCategoryNode, CreateCategoryBody, ReorderBody, UpdateCategoryBody } from './catalog-taxonomy-model';

type Data<T> = { data: T };

/** Staff categories and brands (`/api/v1/admin/catalog/...`, needs catalog.manage). Edits send the `rowVersion` last read. */
export function createCatalogTaxonomyApi(client: MechWareApiClient) {
  const cat = (tail = '') => `/api/v1/admin/catalog/categories${tail}`;
  const brand = (tail = '') => `/api/v1/admin/catalog/brands${tail}`;
  const id = (v: string) => `/${encodeURIComponent(v)}`;
  const send = <T>(path: string, method: string, body?: unknown) =>
    client.fetch<Data<T>>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }).then((r) => r.data);
  const version = (v: number) => ({ expectedVersion: v });
  return {
    categoryTree: () => send<AdminCategoryNode[]>(cat(), 'GET'),
    createCategory: (body: CreateCategoryBody) => send<AdminCategoryNode>(cat(), 'POST', body),
    updateCategory: (categoryId: string, body: UpdateCategoryBody) => send<AdminCategoryNode>(cat(id(categoryId)), 'PUT', body),
    moveCategory: (categoryId: string, parentId: string | null, rowVersion: number) => send<AdminCategoryNode>(cat(`${id(categoryId)}/move`), 'POST', { parentId, ...version(rowVersion) }),
    reorderCategories: (body: ReorderBody) => send<AdminCategoryNode[]>(cat('/reorder'), 'POST', body),
    setCategoryHidden: (categoryId: string, hidden: boolean, rowVersion: number) => send<AdminCategoryNode>(cat(`${id(categoryId)}/${hidden ? 'hide' : 'show'}`), 'POST', version(rowVersion)),
    deleteCategory: (categoryId: string, rowVersion: number) => client.fetch<unknown>(cat(`${id(categoryId)}?expectedVersion=${rowVersion}`), { method: 'DELETE' }).then(() => undefined),

    brands: (q: string, page = 1) => send<BrandPage>(brand(`?${new URLSearchParams({ q: q.trim(), page: String(page), pageSize: '50' })}`), 'GET'),
    createBrand: (body: BrandBody) => send<BrandRow>(brand(), 'POST', body),
    updateBrand: (brandId: string, body: BrandBody) => send<BrandRow>(brand(id(brandId)), 'PUT', body),
    setBrandHidden: (brandId: string, hidden: boolean, rowVersion: number) => send<BrandRow>(brand(`${id(brandId)}/${hidden ? 'hide' : 'show'}`), 'POST', version(rowVersion)),
    deleteBrand: (brandId: string, rowVersion: number) => client.fetch<unknown>(brand(`${id(brandId)}?expectedVersion=${rowVersion}`), { method: 'DELETE' }).then(() => undefined)
  };
}
