/** One uploaded hero file (`/api/v1/admin/company-profile/hero`, needs content.manage). `url` is a path on the API origin with `?v=`, or null. */
export interface HeroMediaSlot {
  hasFile: boolean;
  bytes: number;
  uploadedAt: string | null;
  url: string | null;
}

export interface CompanyProfileHero {
  eyebrowEn: string | null; eyebrowBn: string | null;
  taglineEn: string | null; taglineBn: string | null;
  leadEn: string | null; leadBn: string | null;
  ctaProjectsEn: string | null; ctaProjectsBn: string | null;
  ctaContactEn: string | null; ctaContactBn: string | null;
  poster: HeroMediaSlot;
  video: HeroMediaSlot;
  videoMobile: HeroMediaSlot;
  version: number;
  updatedAtUtc: string | null;
}

/** The body of PUT /texts: all 10 fields, null means "use the built-in text". */
export type HeroTextsInput = Pick<CompanyProfileHero,
  'eyebrowEn' | 'eyebrowBn' | 'taglineEn' | 'taglineBn' | 'leadEn' | 'leadBn' | 'ctaProjectsEn' | 'ctaProjectsBn' | 'ctaContactEn' | 'ctaContactBn'>;

export type HeroTextRow = 'eyebrow' | 'tagline' | 'lead' | 'ctaProjects' | 'ctaContact';

/** Rows in page order. Same limits as the server. */
export const HERO_TEXT_ROWS: readonly { row: HeroTextRow; label: string; max: number; long: boolean }[] = [
  { row: 'eyebrow', label: 'Top line', max: 120, long: false },
  { row: 'tagline', label: 'Tagline', max: 120, long: false },
  { row: 'lead', label: 'Paragraph', max: 400, long: true },
  { row: 'ctaProjects', label: 'First button', max: 40, long: false },
  { row: 'ctaContact', label: 'Second button', max: 40, long: false }
];

export type HeroTextsForm = Record<`${HeroTextRow}${'En' | 'Bn'}`, string>;

export function heroToForm(h: CompanyProfileHero | null): HeroTextsForm {
  const rec = (h ?? {}) as unknown as Record<string, string | null | undefined>;
  const out = {} as HeroTextsForm;
  for (const { row } of HERO_TEXT_ROWS) {
    out[`${row}En`] = rec[`${row}En`] ?? '';
    out[`${row}Bn`] = rec[`${row}Bn`] ?? '';
  }
  return out;
}

/** Field errors keyed by server field names (`eyebrowEn`...), and the body when there are none. Blank goes as null. */
export function validateHeroTexts(form: HeroTextsForm): { errors: Record<string, string>; input: HeroTextsInput | null } {
  const errors: Record<string, string> = {};
  const input: Record<string, string | null> = {};
  for (const { row, max } of HERO_TEXT_ROWS) {
    for (const lang of ['En', 'Bn'] as const) {
      const k = `${row}${lang}` as const;
      const v = form[k].trim();
      if (v.length > max) errors[k] = `Keep this under ${max} characters. It is ${v.length}.`;
      input[k] = v || null;
    }
  }
  if (Object.keys(errors).length) return { errors, input: null };
  return { errors, input: input as unknown as HeroTextsInput };
}

const MB = 1024 * 1024;
const PICTURE_EXTENSIONS: readonly string[] = ['jpg', 'jpeg', 'png', 'webp'];
export const HERO_POSTER_MAX_BYTES = 5 * MB;
export const HERO_VIDEO_MAX_BYTES = 25 * MB;
export const HERO_VIDEO_MOBILE_MAX_BYTES = 10 * MB;
export type HeroVideoSlot = 'video' | 'videoMobile';
export const HERO_VIDEO_LIMITS: Record<HeroVideoSlot, number> = { video: HERO_VIDEO_MAX_BYTES, videoMobile: HERO_VIDEO_MOBILE_MAX_BYTES };

export const formatMb = (bytes: number) => `${(bytes / MB).toFixed(1)} MB`;
const extOf = (name: string) => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '');

/** Plain words for the picture form, or null when it can be sent. */
export function validateHeroPoster(fileName: string, sizeBytes: number): string | null {
  if (!PICTURE_EXTENSIONS.includes(extOf(fileName))) return 'Choose a JPG, PNG or WebP picture.';
  if (sizeBytes <= 0) return 'The file is empty.';
  if (sizeBytes > HERO_POSTER_MAX_BYTES) return `The picture is ${formatMb(sizeBytes)}. The limit is 5 MB.`;
  return null;
}

export function validateHeroVideo(fileName: string, sizeBytes: number, slot: HeroVideoSlot): string | null {
  if (extOf(fileName) !== 'mp4') return 'Choose an MP4 video.';
  if (sizeBytes <= 0) return 'The file is empty.';
  const limit = HERO_VIDEO_LIMITS[slot];
  if (sizeBytes > limit) return `The video is ${formatMb(sizeBytes)}. The limit is ${limit / MB} MB.`;
  return null;
}

type ProblemParts = { status: number | null; code: string | null; message: string; fields: Record<string, string> };

/** Plain words for a failed hero call. `limitMb` is the limit of the slot being uploaded. */
export function heroErrorText(e: ProblemParts, limitMb?: number): string {
  if (e.status === 401) return 'Your session has ended. Sign in again.';
  if (e.status === 403) return 'Your role cannot change the company profile hero.';
  if (e.status === 404) return 'There is nothing to remove here. Reload the page.';
  if (e.status === 503 || e.code === 'SCAN_UNAVAILABLE') return 'The virus scanner is not running, so uploads are paused. Try again later.';
  if (e.status === 413 || e.code === 'FILE_TOO_LARGE') return limitMb ? `The file is too large. The limit is ${limitMb} MB.` : 'The file is too large.';
  if (e.status === 400) return Object.values(e.fields)[0] || e.message || 'The server did not accept this.';
  if (e.status !== null && e.status >= 500) return 'Something went wrong on the server. Nothing was changed. Try again in a moment.';
  return e.status === null ? 'Could not reach the server. Check your connection and try again.' : e.message || 'The request failed.';
}
