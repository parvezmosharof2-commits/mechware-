/** A staff-managed photo of the public company profile ribbon (`/api/v1/admin/company-profile/photos`, needs content.manage). */
export interface CompanyProfilePhoto {
  id: string;
  altEn: string;
  altBn: string | null;
  width: number;
  height: number;
  sortOrder: number;
  url: string;
  thumbUrl: string;
  createdAtUtc: string;
}

/** What the public page gets (anonymous, cached 60 s). */
export interface PublicCompanyProfilePhoto {
  id: string;
  altEn: string;
  altBn: string | null;
  width: number;
  height: number;
  url: string;
  thumbUrl: string;
}

const EXTENSIONS: readonly string[] = ['jpg', 'jpeg', 'png', 'webp'];
const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_PROFILE_PHOTOS = 60;
export const MAX_PROFILE_ALT_LENGTH = 200;

/** Plain words for the upload form, or null when it can be sent. */
export function validateProfilePhoto(fileName: string, sizeBytes: number, altEn: string, altBn: string, existingCount = 0): string | null {
  if (existingCount >= MAX_PROFILE_PHOTOS) return `The ribbon can hold up to ${MAX_PROFILE_PHOTOS} photos. Remove one first.`;
  const ext = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase() : '';
  if (!EXTENSIONS.includes(ext)) return 'Choose a JPG, PNG or WebP photo.';
  if (sizeBytes <= 0) return 'The file is empty.';
  if (sizeBytes > MAX_BYTES) return `The photo is ${(sizeBytes / (1024 * 1024)).toFixed(1)} MB. The limit is 5 MB.`;
  return validateProfileAlt(altEn, altBn);
}

export function validateProfileAlt(altEn: string, altBn: string): string | null {
  if (altEn.trim().length === 0) return 'Describe the photo in a few words (English).';
  if (altEn.trim().length > MAX_PROFILE_ALT_LENGTH || altBn.trim().length > MAX_PROFILE_ALT_LENGTH) return `Keep each description under ${MAX_PROFILE_ALT_LENGTH} characters.`;
  return null;
}

/** Plain words for a failed profile photo call. */
export function profilePhotoErrorText(e: { status: number | null; code: string | null; message: string; fields: Record<string, string> }): string {
  if (e.status === 401) return 'Your session has ended. Sign in again.';
  if (e.status === 403) return 'Your role cannot change the company profile photos.';
  if (e.status === 404) return 'This photo no longer exists. Reload the page.';
  if (e.status === 409 && e.code === 'IMAGE_EXISTS') return 'This photo is already in the ribbon.';
  if (e.status === 413 || e.code === 'FILE_TOO_LARGE') return 'The photo is too large. The limit is 5 MB.';
  if (e.status === 503 || e.code === 'SCAN_UNAVAILABLE') return 'The photo could not be checked for viruses, so it was not saved. Try again in a few minutes.';
  if (e.status === 400) return e.fields.file || e.fields.altEn || e.fields.altBn || e.fields.order || e.message || 'The server did not accept this photo.';
  if (e.status !== null && e.status >= 500) return 'Something went wrong on the server. Nothing was changed. Try again in a moment.';
  return e.status === null ? 'Could not reach the server. Check your connection and try again.' : e.message || 'The request failed.';
}

