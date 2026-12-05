import type { MechWareApiClient } from './index';
import type { ImportCommitResult, ImportReport, PictureDownloadStatus, SellerPick } from './catalog-import-model';
import { pictureDownloadQuery, sellerPickQuery } from './catalog-import-model';
import type { PagedResult } from './companies-model';

type Data<T> = { data: T };

/**
 * Bulk catalogue import (C10). The file goes up as multipart form data; the client sets the multipart boundary
 * itself, so no Content-Type is passed. A rejected commit is a 422 whose body carries `data` = the report.
 */
export function createCatalogImportApi(client: MechWareApiClient) {
  const form = (file: File, sellerId?: string) => {
    const body = new FormData();
    body.append('file', file);
    if (sellerId) body.append('sellerId', sellerId);
    return { method: 'POST', body } satisfies RequestInit;
  };
  return {
    /** Approved sellers by store name (needs catalog.manage). */
    listSellers: (q = '', page = 1) => client.fetch<Data<PagedResult<SellerPick>>>(`/api/v1/admin/sellers?${sellerPickQuery(q, page)}`),
    dryRun: (file: File) => client.fetch<Data<ImportReport>>('/api/v1/admin/catalog/import/dry-run', form(file)),
    commit: (file: File, sellerId: string) =>
      client.fetch<Data<ImportCommitResult>>('/api/v1/admin/catalog/import/commit', form(file, sellerId))
  };
}

export type CatalogImportApi = ReturnType<typeof createCatalogImportApi>;

/** C10.4c: where an import's picture URLs stand (the server downloads them after the commit). Kept apart so only its screen loads it. */
export function createPictureDownloadsApi(client: MechWareApiClient) {
  return {
    get: (importId: string, page = 1, onlyRefused = false) =>
      client.fetch<Data<PictureDownloadStatus>>(`/api/v1/admin/catalog/images/downloads?${pictureDownloadQuery(importId, page, onlyRefused)}`).then((r) => r.data)
  };
}
