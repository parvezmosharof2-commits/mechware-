import {
  catalogAdminErrorText, createCatalogAdminApi, createCatalogTaxonomyApi, createPictureDownloadsApi, createProductCreateApi, createProductImageImportApi, problemCode, problemFieldErrors, problemMessage, problemStatus, taxonomyErrorText
} from '@mechware/api-client';
import { api } from './api';

// Kept apart from lib/api so the catalogue API code loads only on the catalogue screens, not in every route's first load.
export const catalogAdminApi = createCatalogAdminApi(api);

/** Plain-words text for a failed product-information call, the server's field errors (by field name) and whether a retry makes sense. */
export function catalogError(err: unknown): { text: string; retry: boolean; status: number | null; code: string | null; conflict: boolean; fields: Record<string, string> } {
  const status = problemStatus(err);
  const code = problemCode(err);
  const fields = problemFieldErrors(err);
  const message = problemMessage(err, '');
  return { text: catalogAdminErrorText({ status, code, message, fields }), retry: status === null || status >= 500, status, code, conflict: status === 409, fields };
}

/** Categories and brands (C1.8). Pure, so the product screens that import this file do not keep it. */
export const catalogTaxonomyApi = /* @__PURE__ */ createCatalogTaxonomyApi(api);

/** Plain-words text for a failed category or brand call, its field errors, and whether the list should be reloaded (stale or gone). */
export function taxonomyError(err: unknown): { text: string; fields: Record<string, string>; reload: boolean } {
  const status = problemStatus(err);
  const code = problemCode(err);
  const fields = problemFieldErrors(err);
  const text = taxonomyErrorText({ status, code, message: problemMessage(err, ''), fields });
  return { text, fields, reload: status === 404 || (status === 409 && !!code && code.endsWith('_STALE')) };
}

/** "New product" (C1.9). Pure, so the product list and edit screens that import this file do not keep it. */
export const productCreateApi = /* @__PURE__ */ createProductCreateApi(api);

/** Pictures from a zip named by SKU (C10.4b). Pure, so only the import screen keeps it. */
export const productImageImportApi = /* @__PURE__ */ createProductImageImportApi(api);

/** Picture downloads of a catalogue import (C10.4c). Pure, so only the lazy downloads panel keeps it. */
export const pictureDownloadsApi = /* @__PURE__ */ createPictureDownloadsApi(api);
