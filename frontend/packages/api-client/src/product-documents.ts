import type { MechWareApiClient } from './index';
import type { DocumentKind, ProductDocument } from './product-documents-model';

type Data<T> = { data: T };

/** Staff product documents (`/api/v1/admin/products/{id}/documents`, needs catalog.manage). Multipart fields `kind` and `file`. */
export function createProductDocumentsApi(client: MechWareApiClient) {
  const base = (productId: string) => `/api/v1/admin/products/${encodeURIComponent(productId)}/documents`;
  return {
    list: (productId: string) => client.fetch<Data<ProductDocument[]>>(base(productId)).then((r) => r.data),
    /** `onProgress` gets 0..1. */
    upload: (productId: string, kind: DocumentKind, file: File, onProgress?: (fraction: number) => void) => {
      const form = new FormData();
      form.append('kind', kind);
      form.append('file', file);
      return client.upload<Data<ProductDocument>>(base(productId), form, onProgress).then((r) => r.data);
    },
    remove: (productId: string, documentId: string) => client.fetch<unknown>(`${base(productId)}/${encodeURIComponent(documentId)}`, { method: 'DELETE' }).then(() => undefined)
  };
}
export type ProductDocumentsApi = ReturnType<typeof createProductDocumentsApi>;
