/** Shapes and pure helpers for the bulk catalogue import (docs/catalog/IMPORT_FORMAT.md). */

export const IMPORT_MAX_BYTES = 10 * 1024 * 1024;

export interface ImportError {
  /** Spreadsheet row (header = 1); 0 means the whole file or the header. */
  row: number;
  column: string | null;
  code: string;
  message: string;
}

export interface ImportReport {
  rows: number;
  validRows: number;
  invalidRows: number;
  newProducts: number;
  existingProducts: number;
  newVariants: number;
  existingVariants: number;
  errorCount: number;
  errorsTruncated: boolean;
  errors: ImportError[];
}

export interface ImportCommitResult {
  sha256: string;
  rows: number;
  createdProducts: number;
  createdVariants: number;
  updatedProducts: number;
  updatedVariants: number;
  unchangedProducts: number;
  unchangedVariants: number;
  /** C10.4c: picture URLs queued for download by this import (0 = none, or all already queued/added). */
  importId?: string;
  imagesQueued?: number;
}

/** C10.4c: one picture URL of an import and where it stands. `reason` is plain English for a refusal. */
export type PictureDownloadState = 'queued' | 'downloading' | 'added' | 'refused';
export interface PictureDownloadItem {
  row: number;
  sku: string;
  productId: string;
  url: string;
  status: PictureDownloadState;
  reasonCode: string | null;
  reason: string | null;
  imageId: string | null;
  updatedAtUtc: string;
}

export interface PictureDownloadStatus {
  importId: string;
  total: number;
  queued: number;
  downloading: number;
  added: number;
  refused: number;
  page: number;
  pageSize: number;
  items: PictureDownloadItem[];
}

export const PICTURE_DOWNLOAD_PAGE_SIZE = 50;

/** Query string of `GET /api/v1/admin/catalog/images/downloads`; `refused` shows only the pictures that were not added. */
export function pictureDownloadQuery(importId: string, page = 1, onlyRefused = false): string {
  const p = new URLSearchParams({ importId, page: String(Math.max(1, Math.floor(page))), pageSize: String(PICTURE_DOWNLOAD_PAGE_SIZE) });
  if (onlyRefused) p.set('status', 'refused');
  return p.toString();
}

/** True once nothing waits or runs: polling can stop. */
export function picturesFinished(s: Pick<PictureDownloadStatus, 'queued' | 'downloading'>): boolean {
  return s.queued + s.downloading === 0;
}

/** One-line summary for the live region (read out when it changes). */
export function pictureDownloadSummary(s: Pick<PictureDownloadStatus, 'total' | 'queued' | 'downloading' | 'added' | 'refused'>): string {
  const n = (count: number, word: string) => `${count.toLocaleString('en')} ${word}${count === 1 ? '' : 's'}`;
  if (!picturesFinished(s)) return `Downloading pictures: ${s.added + s.refused} of ${s.total} done (${n(s.added, 'picture')} added, ${s.refused} not added).`;
  if (s.refused === 0) return `All ${n(s.total, 'picture')} added.`;
  return `Finished: ${n(s.added, 'picture')} added, ${s.refused} not added. See the reasons below.`;
}

export const PICTURE_STATE_LABEL: Record<PictureDownloadState, string> = {
  queued: 'Waiting',
  downloading: 'Downloading',
  added: 'Added',
  refused: 'Not added'
};

export type ImportFileProblem = 'file.missing' | 'file.notCsv' | 'file.empty' | 'file.tooLarge';

/** Client-side pre-checks; the API repeats them. */
export function checkImportFile(file: { name: string; size: number } | null | undefined): ImportFileProblem | null {
  if (!file) return 'file.missing';
  if (!/\.csv$/i.test(file.name)) return 'file.notCsv';
  if (file.size === 0) return 'file.empty';
  if (file.size > IMPORT_MAX_BYTES) return 'file.tooLarge';
  return null;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isGuid(value: string): boolean {
  return GUID.test(value.trim());
}

/** Cells a spreadsheet would run as a formula get a leading single quote. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The error list as CSV (header row, CRLF line ends, formula-safe cells). */
export function errorsToCsv(errors: readonly ImportError[]): string {
  const lines = [['row', 'column', 'code', 'message'].join(',')];
  for (const e of errors) lines.push([e.row, e.column ?? '', e.code, e.message].map(csvCell).join(','));
  return lines.join('\r\n') + '\r\n';
}

/** One row of the seller picker (`GET /api/v1/admin/sellers`): no owner or contact data is ever returned. */
export interface SellerPick {
  id: string;
  storeName: string;
  status: string;
}

export const SELLER_PICK_PAGE_SIZE = 50;

/** Query string for the seller picker: approved sellers only, search by part of the store name, page size capped at 50. */
export function sellerPickQuery(q: string, page = 1, pageSize = SELLER_PICK_PAGE_SIZE): string {
  const p = new URLSearchParams({ status: 'approved' });
  const term = q.trim();
  if (term) p.set('q', term);
  p.set('page', String(Math.max(1, Math.floor(page))));
  p.set('pageSize', String(Math.min(SELLER_PICK_PAGE_SIZE, Math.max(1, Math.floor(pageSize)))));
  return p.toString();
}
