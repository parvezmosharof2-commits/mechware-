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


/** A photo of a staff-managed project. The first photo is the cover. */
export interface CompanyProfileProjectPhoto {
  id: string;
  captionEn: string;
  captionBn: string | null;
  width: number;
  height: number;
  sortOrder: number;
  url: string;
  thumbUrl: string;
}

/** A staff-managed project (`/api/v1/admin/company-profile/projects`, needs content.manage). */
export interface CompanyProfileProject {
  id: string;
  key: string;
  sortOrder: number;
  isPublished: boolean;
  isFeatured: boolean;
  featuredOrder: number | null;
  year: number | null;
  tech: string;
  sector: string | null;
  madeInBd: boolean;
  titleEn: string;
  titleBn: string | null;
  summaryEn: string;
  summaryBn: string | null;
  clientEn: string | null;
  clientBn: string | null;
  industryEn: string;
  industryBn: string | null;
  technologyEn: string;
  technologyBn: string | null;
  storyEn: string;
  storyBn: string | null;
  didEn: string;
  didBn: string | null;
  photos: CompanyProfileProjectPhoto[];
  video: { url: string; bytes: number } | null;
  createdAtUtc: string;
  updatedAtUtc: string;
}

/** The body of create and replace. Empty optional texts go as null. */
export interface CompanyProfileProjectInput {
  key: string;
  isPublished: boolean;
  year: number | null;
  tech: string;
  sector: string | null;
  madeInBd: boolean;
  titleEn: string; titleBn: string | null;
  summaryEn: string; summaryBn: string | null;
  clientEn: string | null; clientBn: string | null;
  industryEn: string; industryBn: string | null;
  technologyEn: string; technologyBn: string | null;
  storyEn: string; storyBn: string | null;
  didEn: string; didBn: string | null;
}

export interface CompanyProfileClient {
  id: string;
  name: string;
  sortOrder: number;
  isPublished: boolean;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export const PROJECT_TECHS: readonly string[] = ['siemens', 'mitsubishi', 'delta', 'yaskawa', 'omron', 'schneider', 'other'];
export const PROJECT_SECTORS: readonly string[] = ['textile', 'food', 'pharma', 'paper', 'electronics', 'chemicals', 'steel', 'water'];
export const MAX_PROJECT_PHOTOS = 12;
export const MAX_FEATURED_PROJECTS = 12;
export const MAX_PROJECT_VIDEO_BYTES = 12 * 1024 * 1024;
export const MAX_CLIENTS = 200;
export const MAX_CLIENT_NAME = 100;

/** Text fields: [form field, label, max length, English required]. Same limits as the server. */
export const PROJECT_TEXT_LIMITS = {
  title: { label: 'Title', max: 120, required: true },
  summary: { label: 'Short summary', max: 300, required: true },
  client: { label: 'Client', max: 150, required: false },
  industry: { label: 'Industry', max: 80, required: true },
  technology: { label: 'Technology', max: 120, required: true },
  story: { label: 'What it is', max: 1500, required: true },
  did: { label: 'What we did', max: 1500, required: true }
} as const;
export type ProjectTextField = keyof typeof PROJECT_TEXT_LIMITS;

/** The editor's raw form values (strings and booleans). */
export interface ProjectForm {
  key: string; year: string; tech: string; sector: string; madeInBd: boolean; isPublished: boolean;
  texts: Record<`${ProjectTextField}${'En' | 'Bn'}`, string>;
}

export function projectToForm(p: CompanyProfileProject | null): ProjectForm {
  const texts = {} as ProjectForm['texts'];
  for (const f of Object.keys(PROJECT_TEXT_LIMITS) as ProjectTextField[]) {
    const rec = p as unknown as Record<string, string | null> | null;
    texts[`${f}En`] = rec?.[`${f}En`] ?? '';
    texts[`${f}Bn`] = rec?.[`${f}Bn`] ?? '';
  }
  return { key: p?.key ?? '', year: p?.year ? String(p.year) : '', tech: p?.tech ?? 'siemens', sector: p?.sector ?? '', madeInBd: p?.madeInBd ?? true, isPublished: p?.isPublished ?? false, texts };
}

/** Field errors in plain words keyed by server field names (`titleEn`, `key`, `year`...), and the body when there are none. */
export function validateProject(form: ProjectForm, creating: boolean): { errors: Record<string, string>; input: CompanyProfileProjectInput | null } {
  const errors: Record<string, string> = {};
  if (creating && !/^[a-z0-9-]{2,40}$/.test(form.key)) errors.key = 'Use 2 to 40 small letters, numbers or dashes, for example "pharma-mixing-line".';
  let year: number | null = null;
  if (form.year.trim()) {
    year = Number(form.year.trim());
    if (!Number.isInteger(year) || year < 2000 || year > 2100) errors.year = 'Enter a year between 2000 and 2100, or leave it empty.';
  }
  if (!PROJECT_TECHS.includes(form.tech)) errors.tech = 'Choose a technology brand.';
  for (const [f, rule] of Object.entries(PROJECT_TEXT_LIMITS)) {
    for (const lang of ['En', 'Bn'] as const) {
      const v = form.texts[`${f as ProjectTextField}${lang}`].trim();
      if (lang === 'En' && rule.required && v.length === 0) errors[`${f}En`] = `${rule.label} is required in English.`;
      else if (v.length > rule.max) errors[`${f}${lang}`] = `Keep this under ${rule.max} characters. It is ${v.length}.`;
    }
  }
  if (Object.keys(errors).length) return { errors, input: null };
  const t = (k: keyof ProjectForm['texts']) => form.texts[k].trim();
  const opt = (k: keyof ProjectForm['texts']) => t(k) || null;
  return {
    errors,
    input: {
      key: form.key, isPublished: form.isPublished, year, tech: form.tech, sector: form.sector || null, madeInBd: form.madeInBd,
      titleEn: t('titleEn'), titleBn: opt('titleBn'), summaryEn: t('summaryEn'), summaryBn: opt('summaryBn'),
      clientEn: opt('clientEn'), clientBn: opt('clientBn'), industryEn: t('industryEn'), industryBn: opt('industryBn'),
      technologyEn: t('technologyEn'), technologyBn: opt('technologyBn'), storyEn: t('storyEn'), storyBn: opt('storyBn'),
      didEn: t('didEn'), didBn: opt('didBn')
    }
  };
}

export function validateProjectPhoto(fileName: string, sizeBytes: number, captionEn: string, captionBn: string, existingCount = 0): string | null {
  if (existingCount >= MAX_PROJECT_PHOTOS) return `A project can have up to ${MAX_PROJECT_PHOTOS} photos. Remove one first.`;
  const ext = fileName.includes('.') ? fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase() : '';
  if (!EXTENSIONS.includes(ext)) return 'Choose a JPG, PNG or WebP photo.';
  if (sizeBytes <= 0) return 'The file is empty.';
  if (sizeBytes > MAX_BYTES) return `The photo is ${(sizeBytes / (1024 * 1024)).toFixed(1)} MB. The limit is 5 MB.`;
  return validateProfileAlt(captionEn, captionBn)?.replace('Describe the photo in a few words', 'Write a short caption') ?? null;
}

export function validateProjectVideo(fileName: string, sizeBytes: number): string | null {
  if (!fileName.toLowerCase().endsWith('.mp4')) return 'Choose an MP4 video.';
  if (sizeBytes <= 0) return 'The file is empty.';
  if (sizeBytes > MAX_PROJECT_VIDEO_BYTES) return `The video is ${(sizeBytes / (1024 * 1024)).toFixed(1)} MB. The limit is 12 MB.`;
  return null;
}

export function validateClientName(name: string, others: readonly string[] = []): string | null {
  const n = name.trim();
  if (!n) return 'Enter the client name.';
  if (n.length > MAX_CLIENT_NAME) return `Keep the name under ${MAX_CLIENT_NAME} characters.`;
  if (others.some((o) => o.trim().toLowerCase() === n.toLowerCase())) return 'This client is already in the list.';
  return null;
}

type ProblemParts = { status: number | null; code: string | null; message: string; fields: Record<string, string> };

/** Plain words for a failed project call (including photos and video). */
export function projectErrorText(e: ProblemParts): string {
  if (e.status === 401) return 'Your session has ended. Sign in again.';
  if (e.status === 403) return 'Your role cannot change company profile projects.';
  if (e.status === 404) return 'This project or file no longer exists. Reload the page.';
  if (e.status === 409 && e.code === 'PROJECT_KEY_EXISTS') return 'Another project already uses this key. Choose a different one.';
  if (e.status === 409 && e.code === 'IMAGE_EXISTS') return 'This photo is already on the project.';
  if (e.status === 413 || e.code === 'FILE_TOO_LARGE') return 'The file is too large. Photos can be 5 MB, the video 12 MB.';
  if (e.status === 503 || e.code === 'SCAN_UNAVAILABLE') return 'The file could not be checked for viruses, so it was not saved. Try again in a few minutes.';
  if (e.status === 400) return Object.values(e.fields)[0] || e.message || 'The server did not accept this.';
  if (e.status !== null && e.status >= 500) return 'Something went wrong on the server. Nothing was changed. Try again in a moment.';
  return e.status === null ? 'Could not reach the server. Check your connection and try again.' : e.message || 'The request failed.';
}

/** Plain words for a failed client call. */
export function clientErrorText(e: ProblemParts): string {
  if (e.status === 409 && e.code === 'CLIENT_EXISTS') return 'This client is already in the list.';
  if (e.status === 403) return 'Your role cannot change the client list.';
  if (e.status === 404) return 'This client no longer exists. Reload the page.';
  if (e.status === 400) return Object.values(e.fields)[0] || e.message || 'The server did not accept this name.';
  return projectErrorText(e);
}
