/**
 * Bulk product pictures from a zip, C10.4b. Mirrors `ProductImageImportContracts.cs`. The server opens the zip itself and checks
 * every picture exactly as a single upload; the checks here only save a round trip.
 */

const MB = 1024 * 1024;
export const IMAGE_ZIP_MAX_BYTES = 50 * MB;
export const IMAGE_ZIP_MAX_FILES = 200;

export type ImageImportResult = 'add' | 'refused' | 'ignored';

export interface ImageImportEntry {
  file: string;
  sku: string | null;
  productId: string | null;
  productTitle: string | null;
  /** The number in the file name (1 = the main picture of a product that has none). */
  order: number | null;
  result: ImageImportResult;
  code: string | null;
  message: string;
}

export interface ImageImportReport {
  committed: boolean;
  replayed: boolean;
  toAdd: number;
  refused: number;
  ignored: number;
  productsChanged: number;
  entries: ImageImportEntry[];
}

export type ZipFileProblem = 'zip.missing' | 'zip.notZip' | 'zip.empty' | 'zip.tooLarge';

export function checkZipFile(file: { name: string; size: number } | null): ZipFileProblem | null {
  if (!file) return 'zip.missing';
  if (!file.name.toLowerCase().endsWith('.zip')) return 'zip.notZip';
  if (file.size <= 0) return 'zip.empty';
  if (file.size > IMAGE_ZIP_MAX_BYTES) return 'zip.tooLarge';
  return null;
}

export const ZIP_PROBLEM_TEXT: Record<ZipFileProblem, string> = {
  'zip.missing': 'Choose a .zip file first.',
  'zip.notZip': 'Only .zip files are accepted.',
  'zip.empty': 'The file is empty.',
  'zip.tooLarge': 'The zip is larger than 50 MB. Split it into smaller zips.'
};

/** What to show for one entry: a short status word, its tone, and the sentence. */
export function entryStatus(e: ImageImportEntry, committed: boolean): { label: string; tone: 'success' | 'fault' | 'muted'; text: string } {
  if (e.result === 'add') {
    const word = committed ? 'Added' : 'Will be added';
    return { label: word, tone: 'success', text: `${word} (file number ${e.order ?? 1}).` };
  }
  if (e.result === 'ignored') return { label: 'Ignored', tone: 'muted', text: e.message };
  return { label: 'Not added', tone: 'fault', text: e.message };
}

/** One sentence about the whole report. */
export function importSummary(r: ImageImportReport): string {
  const pictures = `${r.toAdd} picture${r.toAdd === 1 ? '' : 's'} for ${r.productsChanged} product${r.productsChanged === 1 ? '' : 's'}`;
  const tail = [r.refused ? `${r.refused} not added` : '', r.ignored ? `${r.ignored} ignored` : ''].filter(Boolean).join(', ');
  const head = r.committed ? `Added ${pictures}.` : `Ready to add ${pictures}.`;
  return tail ? `${head} ${tail[0].toUpperCase()}${tail.slice(1)}.` : head;
}

/** The import button is useful only when the check found something to add. */
export const canImportPictures = (r: ImageImportReport | null): boolean => !!r && !r.committed && r.toAdd > 0;

/** Entries as CSV (for a spreadsheet), formula-safe. */
export function reportToCsv(entries: readonly ImageImportEntry[]): string {
  const cell = (v: string | number | null) => {
    let s = v === null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return ['file,sku,product,picture,result,code,message', ...entries.map((e) => [e.file, e.sku, e.productTitle, e.order, e.result, e.code, e.message].map(cell).join(','))].join('\r\n');
}

/** One Idempotency-Key per distinct file, so a double click or a retry sends one import. */
export function nextZipKey(previous: { key: string; fingerprint: string } | null, file: { name: string; size: number; lastModified?: number }, fresh: () => string): { key: string; fingerprint: string } {
  const fingerprint = `${file.name}|${file.size}|${file.lastModified ?? 0}`;
  return previous && previous.fingerprint === fingerprint ? previous : { key: fresh(), fingerprint };
}

export function zipImportErrorText(e: { status: number | null; code: string | null; message: string }): string {
  if (e.status === 401) return 'Your session has ended. Sign in again.';
  if (e.status === 403) return 'Your role cannot add product pictures (catalog.manage is needed).';
  if (e.status === 413) return e.code === 'ZIP_TOO_LARGE'
    ? 'The pictures in this zip add up to more than 250 MB once unpacked. Split it into smaller zips.'
    : 'The zip is larger than 50 MB. Split it into smaller zips.';
  if (e.status === 409) return 'This zip was already sent under another request. Check it again and retry.';
  if (e.status === 400) return e.message || 'The server did not accept this zip.';
  if (e.status === 503) return e.message || 'The pictures could not be checked for viruses, so nothing was added. Try again in a few minutes.';
  if (e.status !== null && e.status >= 500) return 'The server had a problem. Pictures of some products may already have been added; check again to see what is left.';
  return 'Could not reach the server. Check your connection and try again; pressing Import again with the same zip will not add anything twice.';
}
