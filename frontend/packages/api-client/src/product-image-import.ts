import type { MechWareApiClient } from './index';
import type { ImageImportReport } from './product-image-import-model';

type Data<T> = { data: T };

/** Bulk pictures from a zip named by SKU (`/api/v1/admin/catalog/images/import`, needs catalog.manage). Multipart field `file`. */
export function createProductImageImportApi(client: MechWareApiClient) {
  const form = (file: File) => {
    const body = new FormData();
    body.append('file', file);
    return body;
  };
  return {
    dryRun: (file: File) => client.fetch<Data<ImageImportReport>>('/api/v1/admin/catalog/images/import/dry-run', { method: 'POST', body: form(file) }).then((r) => r.data),
    commit: (file: File, idempotencyKey: string) =>
      client.fetch<Data<ImageImportReport>>('/api/v1/admin/catalog/images/import/commit', { method: 'POST', body: form(file), headers: { 'Idempotency-Key': idempotencyKey } }).then((r) => r.data)
  };
}
export type ProductImageImportApi = ReturnType<typeof createProductImageImportApi>;
