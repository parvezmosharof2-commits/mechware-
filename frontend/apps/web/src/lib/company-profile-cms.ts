/**
 * Company profile projects and client names managed by staff (API) with the built-in cases as the fallback.
 * Pure helpers (no React, no DOM, no fetch), unit-tested with node --test. The page asks the API server-side; anything that
 * is not exactly what we expect is dropped, and an empty result means "use the built-in data".
 */
import { formatCount, type ProjectTech } from './company-profile.ts';
import { CASES, SECTOR_KEYS, caseSrc, caseVideoSrc, captionIndex, coverPhoto, isCasePhoto, sectorOf, type SectorKey } from './company-profile-cases.ts';
import { photoById } from './company-profile-media.ts';

export type CasePhoto = { key: string; lg: string; sm: string; alt: string; pos?: string };
export type CaseView = {
  key: string;
  number: string;
  title: string;
  summary: string;
  client?: string;
  industry: string;
  technology: string;
  tech: ProjectTech;
  /** a SectorKey or 'other' */
  sector: string;
  madeInBd: boolean;
  /** display text in the page language */
  year?: string;
  /** plain year for the timeline */
  yearNum?: number;
  story: string;
  did: string;
  /** absolute or site-relative URL of the loop video */
  video?: string;
  cover: CasePhoto;
  photos: CasePhoto[];
};

export type Loc = 'en' | 'bn';

const TECHS: ProjectTech[] = ['siemens', 'mitsubishi', 'delta', 'yaskawa', 'omron', 'schneider', 'other'];
const PHOTO_PATH = /^\/api\/v1\/storefront\/company-profile\/projects\/photos\/([0-9a-f]{32})(\/thumb)?$/i;
const VIDEO_PATH = /^\/api\/v1\/storefront\/company-profile\/projects\/videos\/[0-9a-f]{32}$/i;
const KEY = /^[a-z0-9][a-z0-9_-]{0,39}$/i;

export type ApiPhoto = { id: string; captionEn: string | null; captionBn: string | null; url: string; thumbUrl: string };
export type ApiProject = {
  key: string;
  year: number | null;
  tech: ProjectTech;
  sector: SectorKey | null;
  madeInBd: boolean;
  isFeatured: boolean;
  featuredOrder: number | null;
  titleEn: string;
  titleBn: string | null;
  summaryEn: string | null;
  summaryBn: string | null;
  clientEn: string | null;
  clientBn: string | null;
  industryEn: string | null;
  industryBn: string | null;
  technologyEn: string | null;
  technologyBn: string | null;
  storyEn: string | null;
  storyBn: string | null;
  didEn: string | null;
  didBn: string | null;
  photos: ApiPhoto[];
  videoUrl: string | null;
};

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

function parsePhoto(v: unknown): ApiPhoto | null {
  if (!isRec(v)) return null;
  const url = typeof v.url === 'string' ? v.url : '';
  const m = PHOTO_PATH.exec(url);
  if (!m || m[2]) return null;
  const thumb = typeof v.thumbUrl === 'string' && PHOTO_PATH.test(v.thumbUrl) ? v.thumbUrl : url;
  return { id: m[1]!.toLowerCase(), captionEn: str(v.captionEn), captionBn: str(v.captionBn), url, thumbUrl: thumb };
}

function parseProject(v: unknown): ApiProject | null {
  if (!isRec(v)) return null;
  const key = typeof v.key === 'string' ? v.key.trim() : '';
  const titleEn = str(v.titleEn);
  if (!KEY.test(key) || !titleEn) return null;
  const photos = (Array.isArray(v.photos) ? v.photos : []).map(parsePhoto).filter((p): p is ApiPhoto => p !== null);
  if (photos.length === 0) return null; // a card needs a cover picture
  const year = typeof v.year === 'number' && Number.isInteger(v.year) && v.year >= 1990 && v.year <= 2100 ? v.year : null;
  const tech = TECHS.find((t) => t === v.tech) ?? 'other';
  const sector = SECTOR_KEYS.find((s) => s === v.sector) ?? null;
  const order = typeof v.featuredOrder === 'number' && Number.isFinite(v.featuredOrder) ? v.featuredOrder : null;
  const video = typeof v.videoUrl === 'string' && VIDEO_PATH.test(v.videoUrl) ? v.videoUrl : null;
  return {
    key,
    year,
    tech,
    sector,
    madeInBd: v.madeInBd === true,
    isFeatured: v.isFeatured === true,
    featuredOrder: order,
    titleEn,
    titleBn: str(v.titleBn),
    summaryEn: str(v.summaryEn),
    summaryBn: str(v.summaryBn),
    clientEn: str(v.clientEn),
    clientBn: str(v.clientBn),
    industryEn: str(v.industryEn),
    industryBn: str(v.industryBn),
    technologyEn: str(v.technologyEn),
    technologyBn: str(v.technologyBn),
    storyEn: str(v.storyEn),
    storyBn: str(v.storyBn),
    didEn: str(v.didEn),
    didBn: str(v.didBn),
    photos,
    videoUrl: video
  };
}

/** Validates the `data` array of the projects endpoint. Malformed items and repeated keys are dropped; order is kept. */
export function parseApiProjects(raw: unknown): ApiProject[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ApiProject[] = [];
  for (const item of raw) {
    const p = parseProject(item);
    if (!p || seen.has(p.key)) continue;
    seen.add(p.key);
    out.push(p);
  }
  return out;
}

/** Validates the client names: non-empty strings, trimmed, no repeats (case-insensitive), order kept. */
export function parseClients(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const name = typeof item === 'string' ? item.trim() : '';
    if (!name || name.length > 160 || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

const pick = (loc: Loc, en: string | null, bn: string | null): string | null => (loc === 'bn' ? (bn ?? en) : en);
const absolute = (path: string, base: string) => `${base.replace(/\/+$/, '')}${path}`;

/** The two-digit card number: "01" or "০১". */
const cardNumber = (i: number, loc: Loc) => formatCount(i + 1, loc).padStart(2, loc === 'bn' ? '০' : '0');
const yearText = (year: number, loc: Loc) => formatCount(year, loc).replace(/[,،]/g, '');

/** One API project as the page's view model for a language (Bangla falls back to English field by field). */
export function toCaseView(p: ApiProject, index: number, loc: Loc, mediaBase: string): CaseView {
  const title = pick(loc, p.titleEn, p.titleBn) ?? p.titleEn;
  const photos: CasePhoto[] = p.photos.map((ph) => ({
    key: ph.id,
    lg: absolute(ph.url, mediaBase),
    sm: absolute(ph.thumbUrl, mediaBase),
    alt: pick(loc, ph.captionEn, ph.captionBn) ?? title
  }));
  return {
    key: p.key,
    number: cardNumber(index, loc),
    title,
    summary: pick(loc, p.summaryEn, p.summaryBn) ?? '',
    client: pick(loc, p.clientEn, p.clientBn) ?? undefined,
    industry: pick(loc, p.industryEn, p.industryBn) ?? '',
    technology: pick(loc, p.technologyEn, p.technologyBn) ?? '',
    tech: p.tech,
    sector: p.sector ?? 'other',
    madeInBd: p.madeInBd,
    year: p.year !== null ? yearText(p.year, loc) : undefined,
    yearNum: p.year ?? undefined,
    story: pick(loc, p.storyEn, p.storyBn) ?? '',
    did: pick(loc, p.didEn, p.didBn) ?? '',
    video: p.videoUrl ? absolute(p.videoUrl, mediaBase) : undefined,
    cover: photos[0]!,
    photos
  };
}

/** Cases from the API payload; empty when the payload is missing or has nothing usable. */
export function casesFromApi(raw: unknown, loc: Loc, mediaBase: string): CaseView[] {
  return parseApiProjects(raw).map((p, i) => toCaseView(p, i, loc, mediaBase));
}

/**
 * The featured carousel from the API: projects flagged isFeatured, sorted by featuredOrder (no order goes last; list
 * order breaks ties).
 */
export function featuredFromApi(raw: unknown): string[] {
  return parseApiProjects(raw)
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.isFeatured)
    .sort((a, b) => (a.p.featuredOrder ?? Number.MAX_SAFE_INTEGER) - (b.p.featuredOrder ?? Number.MAX_SAFE_INTEGER) || a.i - b.i)
    .map(({ p }) => p.key);
}

export type StaticProjectText = { title: string; summary: string; client: string; industry: string; technology: string; techKey: ProjectTech; madeInBd: boolean };
export type StaticCaseText = { title?: string; summary?: string; client?: string; industry?: string; technology?: string; story: string; did: string; captions?: string[] };

/** Today's built-in cases (CASES + messages) as the same view model, so the page behaves exactly as before without the API. */
export function staticCases(projects: StaticProjectText[], caseText: Record<string, StaticCaseText>, alts: Record<string, string>, loc: Loc): CaseView[] {
  return CASES.map((c, i) => {
    const base = c.project !== undefined ? projects[c.project] : undefined;
    const txt = caseText[c.key]!;
    const title = base?.title ?? txt.title ?? c.key;
    const photoAlt = (id: string) => (isCasePhoto(id) ? txt.captions?.[captionIndex(c, id)] : alts[id]) ?? title;
    const photo = (id: string): CasePhoto => ({ key: id, lg: caseSrc(id, 'lg'), sm: caseSrc(id, 'sm'), alt: photoAlt(id), pos: photoById(id)?.pos });
    return {
      key: c.key,
      number: cardNumber(i, loc),
      title,
      summary: base?.summary ?? txt.summary ?? '',
      client: base?.client ?? txt.client,
      industry: base?.industry ?? txt.industry ?? '',
      technology: base?.technology ?? txt.technology ?? '',
      tech: base?.techKey ?? c.tech ?? 'other',
      sector: sectorOf(c),
      madeInBd: base?.madeInBd ?? false,
      year: c.year ? yearText(c.year, loc) : undefined,
      yearNum: c.year,
      story: txt.story,
      did: txt.did,
      video: c.video ? caseVideoSrc(c.key) : undefined,
      cover: photo(coverPhoto(c)),
      photos: c.photos.map(photo)
    };
  });
}

/** The cases in the carousel, in order, taken from the keys (unknown keys are skipped). */
export function pickFeatured(cases: CaseView[], keys: string[]): CaseView[] {
  return keys.map((k) => cases.find((c) => c.key === k)).filter((c): c is CaseView => c !== undefined);
}

/** How many cases each industry chip covers, in chip order; chips with no case are left out. */
export function sectorCounts(cases: { sector: string }[]): { key: SectorKey; count: number }[] {
  return SECTOR_KEYS.map((key) => ({ key, count: cases.filter((c) => c.sector === key).length })).filter((s) => s.count > 0);
}

/** Photos of a case for the carousel: the cover first, then the rest. */
export const featuredPhotos = (c: CaseView): CasePhoto[] => [c.cover, ...c.photos.filter((p) => p.key !== c.cover.key)];

/* ---- Hero (texts, poster, video) managed by staff, with the built-in hero as the fallback ---- */

export type HeroTextKey = 'eyebrow' | 'tagline' | 'lead' | 'ctaProjects' | 'ctaContact';
export type HeroTexts = Record<HeroTextKey, string>;
export const HERO_TEXT_KEYS: readonly HeroTextKey[] = ['eyebrow', 'tagline', 'lead', 'ctaProjects', 'ctaContact'];

const HERO_LIMITS: Record<HeroTextKey, number> = { eyebrow: 120, tagline: 120, lead: 400, ctaProjects: 40, ctaContact: 40 };
const HERO_MEDIA_PATH = /^\/api\/v1\/storefront\/company-profile\/hero\/(poster|video|video-mobile)(\?v=\d{1,10})?$/;

/** Each text for the page language: the API value when it is a non-blank string within the limit, else the built-in text. */
export function mergeHeroTexts(raw: unknown, loc: Loc, builtIn: HeroTexts): HeroTexts {
  const rec = isRec(raw) ? raw : {};
  const out = { ...builtIn };
  for (const k of HERO_TEXT_KEYS) {
    const v = str(rec[`${k}${loc === 'bn' ? 'Bn' : 'En'}`]);
    if (v !== null && v.length <= HERO_LIMITS[k]) out[k] = v;
  }
  return out;
}

export type HeroMediaBuiltIn = { poster: string; mp4: string; webm: string; narrow: { mp4: string; webm: string } };
export type HeroMediaView = {
  poster: string;
  mp4: string;
  webm?: string;
  narrow?: { mp4: string; webm?: string };
  /** true only for the built-in reel: the HUD shot tags are timed to it, never to an uploaded video */
  builtInReel: boolean;
};

function heroPath(v: unknown, slot: 'poster' | 'video' | 'video-mobile'): string | null {
  if (typeof v !== 'string') return null;
  const m = HERO_MEDIA_PATH.exec(v);
  return m && m[1] === slot ? v : null;
}

/**
 * Hero background. An uploaded video replaces the built-in reel (wide screens, plus the phone video for narrow screens when
 * there is one; without it the wide video serves both). An uploaded picture alone keeps the built-in video. Uploaded
 * files are MP4 only, so no webm.
 */
export function mergeHeroMedia(raw: unknown, mediaBase: string, builtIn: HeroMediaBuiltIn): HeroMediaView {
  const rec = isRec(raw) ? raw : {};
  const posterPath = heroPath(rec.posterUrl, 'poster');
  const videoPath = heroPath(rec.videoUrl, 'video');
  const mobilePath = heroPath(rec.videoMobileUrl, 'video-mobile');
  const poster = posterPath ? absolute(posterPath, mediaBase) : builtIn.poster;
  if (!videoPath) return { poster, mp4: builtIn.mp4, webm: builtIn.webm, narrow: builtIn.narrow, builtInReel: true };
  return { poster, mp4: absolute(videoPath, mediaBase), narrow: mobilePath ? { mp4: absolute(mobilePath, mediaBase) } : undefined, builtInReel: false };
}
