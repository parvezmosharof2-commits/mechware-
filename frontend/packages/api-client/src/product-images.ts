import type { MechWareApiClient } from './index';
import type { ProductImage } from './product-images-model';

type Data<T> = { data: T };

/** Staff product pictures (`/api/v1/admin/products/{id}/images`, needs catalog.manage). Multipart field `file`. */
export function createProductImagesApi(client: MechWareApiClient) {
  const base = (productId: string) => `/api/v1/admin/products/${encodeURIComponent(productId)}/images`;
  const one = (productId: string, imageId: string) => `${base(productId)}/${encodeURIComponent(imageId)}`;
  const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
  return {
    list: (productId: string) => client.fetch<Data<ProductImage[]>>(base(productId)).then((r) => r.data),
    /** `onProgress` gets 0..1. */
    upload: (productId: string, file: File, onProgress?: (fraction: number) => void) => {
      const form = new FormData();
      form.append('file', file);
      return client.upload<Data<ProductImage>>(base(productId), form, onProgress).then((r) => r.data);
    },
    reorder: (productId: string, order: string[]) =>
      client.fetch<Data<ProductImage[]>>(`${base(productId)}/order`, json('PUT', { order })).then((r) => r.data),
    setMain: (productId: string, imageId: string) =>
      client.fetch<Data<ProductImage[]>>(`${one(productId, imageId)}/main`, { method: 'POST' }).then((r) => r.data),
    setAlt: (productId: string, imageId: string, altEn: string, altBn: string) =>
      client.fetch<Data<ProductImage>>(`${one(productId, imageId)}/alt`, json('PUT', { altEn, altBn: altBn.trim() || null })).then((r) => r.data),
    remove: (productId: string, imageId: string) => client.fetch<unknown>(one(productId, imageId), { method: 'DELETE' }).then(() => undefined),
    /** The stored picture (small copy) with the staff sign-in, for a preview of drafts too. */
    previewBytes: (productId: string, imageId: string) => client.fetchBytes(`${one(productId, imageId)}/file?thumb=true`)
  };
}
export type ProductImagesApi = ReturnType<typeof createProductImagesApi>;
