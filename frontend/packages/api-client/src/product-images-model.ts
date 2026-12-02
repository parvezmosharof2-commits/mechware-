/**
 * Staff product pictures, C10.4a. Mirrors `ProductImageContracts.cs` and `ProductImageRules` (types, 5 MB, 200-6000 px, 12 per
 * product). The server reads the first bytes, checks the pixels, scans the file and stores its own JPEG copy; the checks here only
 * save a round trip.
 */
export interface ProductImage {
  id: string;
  position: number;
  isMain: boolean;
  url: string;
  thumbUrl: string | null;
  altEn: string;
  altBn: string | null;
  width: number;
  height: number;
  sizeBytes: number | null;
  /** False for a picture that only has a web address (demo data or an import): it can be moved, described and removed. */
  uploaded: boolean;
  createdAtUtc: string;
}

const MB = 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * MB;
export const MAX_PRODUCT_IMAGES = 12;
export const MAX_ALT_LENGTH = 255;
export const IMAGE_EXTENSIONS: readonly string[] = ['jpg', 'jpeg', 'png', 'webp'];
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';

/** Returns a plain-words problem, or null when the file can be sent. */
export function validateImageFile(fileName: string, sizeBytes: number, existingCount = 0): string | null {
  if (existingCount >= MAX_PRODUCT_IMAGES) return `A product can have up to ${MAX_PRODUCT_IMAGES} pictures. Remove one first.`;
  const ext = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase() : '';
  if (!IMAGE_EXTENSIONS.includes(ext)) return 'Choose a JPG, PNG or WebP picture.';
  if (sizeBytes <= 0) return 'The file is empty.';
  if (sizeBytes > MAX_IMAGE_BYTES) return `The picture is ${(sizeBytes / MB).toFixed(1)} MB. The limit is 5 MB.`;
  return null;
}

/** The new order after moving one picture up (-1) or down (+1); the same order when it cannot move. */
export function moveImage(ids: readonly string[], id: string, step: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= ids.length) return [...ids];
  const next = [...ids];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

/** Plain words for the alt text form, or null when it can be saved. */
export function validateAlt(altEn: string, altBn: string): string | null {
  if (altEn.trim().length === 0) return 'Describe the picture in a few words (English).';
  if (altEn.trim().length > MAX_ALT_LENGTH || altBn.trim().length > MAX_ALT_LENGTH) return `Keep each description under ${MAX_ALT_LENGTH} characters.`;
  return null;
}

/** Plain words for a failed picture call (list, upload, order, description or delete). */
export function imageErrorText(e: { status: number | null; code: string | null; message: string; fields: Record<string, string> }): string {
  if (e.status === 401) return 'Your session has ended. Sign in again.';
  if (e.status === 403) return 'Your role cannot change product pictures.';
  if (e.status === 404) return 'This product or picture no longer exists. Reload the page.';
  if (e.status === 409 && e.code === 'IMAGE_EXISTS') return 'This picture is already on the product.';
  if (e.status === 409 && e.code === 'LAST_IMAGE') return 'A published product needs at least one picture. Add another one first.';
  if (e.status === 413 || e.code === 'FILE_TOO_LARGE') return 'The picture is too large. The limit is 5 MB.';
  if (e.status === 503 || e.code === 'SCAN_UNAVAILABLE') return 'The picture could not be checked for viruses, so it was not saved. Try again in a few minutes.';
  if (e.status === 400) return e.fields.file || e.fields.altEn || e.fields.order || e.message || 'The server did not accept this picture.';
  if (e.status !== null && e.status >= 500) return 'Something went wrong on the server. Nothing was changed. Try again in a moment.';
  return e.status === null ? 'Could not reach the server. Check your connection and try again.' : e.message || 'The request failed.';
}
