/**
 * Staff product documents, C4.3. Mirrors `DocumentContracts.cs` and `DocumentFileRules` (kinds, extensions, size limits).
 * The server reads the file's first bytes and scans it; the checks here only save a round trip. The upload is scanned before
 * it is stored, so a listed document is always clean: the API has no scan-status or language field.
 */
export type DocumentKind = 'datasheet' | 'cad' | 'certificate';
export interface ProductDocument { id: string; kind: string; fileName: string; contentType: string; sizeBytes: number; sha256: string; createdAtUtc: string }

const MB = 1024 * 1024;
/** Limits are the server defaults (`Documents:Max*Bytes`); an owner who changes them still gets the server's own refusal. */
export const DOCUMENT_KINDS: readonly { value: DocumentKind; label: string; extensions: readonly string[]; maxBytes: number }[] = [
  { value: 'datasheet', label: 'Datasheet (PDF)', extensions: ['pdf'], maxBytes: 25 * MB },
  { value: 'cad', label: 'CAD model (STEP)', extensions: ['step', 'stp'], maxBytes: 50 * MB },
  { value: 'certificate', label: 'Certificate (PDF, PNG or JPG)', extensions: ['pdf', 'png', 'jpg', 'jpeg'], maxBytes: 10 * MB }
];
export const MAX_PRODUCT_DOCUMENTS = 20;

export function documentKindLabel(kind: string): string {
  return DOCUMENT_KINDS.find((k) => k.value === kind.toLowerCase())?.label.split(' (')[0] ?? kind;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}

/** Returns a plain-words problem, or null when the file can be sent. */
export function validateDocumentFile(kind: DocumentKind, fileName: string, sizeBytes: number, existingCount = 0): string | null {
  const rule = DOCUMENT_KINDS.find((k) => k.value === kind);
  if (!rule) return 'Choose what kind of document this is.';
  if (existingCount >= MAX_PRODUCT_DOCUMENTS) return `A product can hold at most ${MAX_PRODUCT_DOCUMENTS} documents. Delete one first.`;
  const ext = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase() : '';
  if (!rule.extensions.includes(ext)) return `A ${rule.label.split(' (')[0].toLowerCase()} must be a file ending in ${rule.extensions.map((e) => '.' + e).join(', ')}.`;
  if (sizeBytes <= 0) return 'The file is empty.';
  if (sizeBytes > rule.maxBytes) return `The file is ${formatFileSize(sizeBytes)}; the limit for this kind is ${rule.maxBytes / MB} MB.`;
  return null;
}

/** Plain words for a failed document call (list, upload or delete). */
export function documentErrorText(e: { status: number | null; code: string | null; message: string; fields: Record<string, string> }): string {
  if (e.status === 401) return 'Your session has ended. Sign in again.';
  if (e.status === 403) return 'Your role cannot manage documents (catalog.manage is needed).';
  if (e.status === 404) return 'This product or document no longer exists. Reload the page.';
  if (e.status === 409 && e.code === 'DOCUMENT_EXISTS') return 'This exact file is already attached to the product.';
  if (e.status === 413 || e.code === 'FILE_TOO_LARGE') return e.message || 'The file is larger than the limit for this kind of document.';
  if (e.status === 503 || e.code === 'SCAN_UNAVAILABLE') return 'The file could not be scanned, so it was not accepted. Try again later.';
  if (e.status === 400) return e.fields.file || e.fields.kind || e.message || 'The server did not accept this file.';
  if (e.status !== null && e.status >= 500) return 'The server had a problem. Nothing was changed; try again in a moment.';
  return e.status === null ? 'Could not reach the server. Check your connection and try again.' : e.message || 'The request failed.';
}
