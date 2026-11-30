import { catalogAdminErrorText, createCatalogAdminApi, problemCode, problemFieldErrors, problemMessage, problemStatus } from '@mechware/api-client';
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
