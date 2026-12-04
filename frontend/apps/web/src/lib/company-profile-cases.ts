/**
 * Case studies for the Company profile page: which photos, short loop and year belong to which project. Pure data and
 * helpers (no React, no DOM), unit-tested with node --test. Text (titles, stories, captions) lives in the
 * CompanyProfile.cases messages; the first 18 cases are the projects from the PowerPoint (messages `projects.items`,
 * same order), the rest are machines and plants that only have media. Years are the dates of the project media files.
 */
import type { ProjectTech } from './company-profile.ts';
import { PROJECT_PHOTO_IDS } from './company-profile-media.ts';

export type CaseMeta = {
  key: string;
  /** index into the CompanyProfile.projects.items messages; absent for machine-only cases */
  project?: number;
  /** technology for machine-only cases (projects take theirs from the messages) */
  tech?: ProjectTech;
  year?: number;
  /** ids of photos: a plain id is one of the shared gallery photos, `p04-1` / `n01-2` live in cases/ */
  photos: string[];
  video: boolean;
};

const ids = (key: string, ...n: number[]) => n.map((i) => `${key}-${i}`);
const project = (i: number, extra: string[] = [], opts: { year?: number; video?: boolean } = {}): CaseMeta => ({
  key: `p${String(i + 1).padStart(2, '0')}`,
  project: i,
  year: opts.year,
  photos: [PROJECT_PHOTO_IDS[i]!, ...extra],
  video: opts.video ?? false
});

export const CASES: CaseMeta[] = [
  project(0, ['p01-1', 'p01-2', 'n01-5', 'n01-3', 'n01-1']),
  project(1, ids('p02', 1, 2, 3, 4)),
  project(2),
  project(3, ids('p04', 1, 2, 3, 4), { year: 2026, video: true }),
  project(4, ids('p05', 1, 2, 3, 4)),
  project(5),
  project(6, ids('p07', 1, 2, 3, 4, 5), { year: 2024 }),
  project(7),
  project(8, ids('p09', 1, 2, 3, 4), { year: 2025 }),
  project(9, ids('p10', 2, 3, 4), { year: 2024 }),
  project(10),
  project(11, ids('p12', 1, 2, 3, 4)),
  project(12, ids('p13', 1, 2, 3, 4, 5, 6, 7, 8), { year: 2026, video: true }),
  project(13),
  project(14),
  project(15),
  project(16, ids('p17', 1, 2, 3)),
  project(17),
  { key: 'n01', tech: 'other', year: 2026, photos: ids('n01', 1, 2, 3, 4, 5), video: true },
  { key: 'n02', tech: 'other', year: 2023, photos: ['12_line_5d_emboss', ...ids('n02', 1, 2, 3, 4)], video: true },
  { key: 'n03', tech: 'other', year: 2023, photos: ids('n03', 1, 2, 3), video: true },
  { key: 'n04', tech: 'other', year: 2023, photos: ids('n04', 1, 2, 3), video: true },
  { key: 'n05', tech: 'other', year: 2023, photos: ['42_line_beverage_plant', ...ids('n05', 1, 2, 3, 4)], video: true },
  { key: 'n06', tech: 'other', year: 2023, photos: ['45_line_steel_slitting', ...ids('n06', 1, 2, 3, 4, 5)], video: true },
  { key: 'n07', tech: 'other', year: 2023, photos: ids('n07', 1, 2, 3), video: true },
  { key: 'n08', tech: 'other', year: 2024, photos: ['20_line_7color_press', ...ids('n08', 1, 2, 4)], video: true },
  { key: 'n09', tech: 'other', year: 2023, photos: ids('n09', 1, 2, 3), video: true },
  { key: 'n10', tech: 'other', year: 2024, photos: ['17_mach_needle_fixture', ...ids('n10', 1, 2, 4)], video: true },
  { key: 'n11', tech: 'other', year: 2023, photos: ['43_mach_pipe_facing', ...ids('n11', 1, 2, 3)], video: true },
  { key: 'n12', tech: 'other', year: 2024, photos: ['44_line_wire_drawing', ...ids('n12', 1, 2, 3, 4)], video: false },
  { key: 'n13', tech: 'other', year: 2024, photos: ids('n13', 1, 2, 3, 4), video: false },
  { key: 'n14', tech: 'other', year: 2024, photos: ['16_mach_rapid_test_cutter'], video: false },
  // 2026-12-04: phone photo folders (04_BY PROJECT, dated folders) with clear control work and no client name shown.
  // The owner cancelled the roller conveyor (n19, client unknown) and dry-food packing / dehumidifier (n22) cases; keys not reused.
  { key: 'n15', tech: 'other', year: 2026, photos: ids('n15', 1, 2, 3, 4), video: false },
  { key: 'n16', tech: 'other', year: 2026, photos: ids('n16', 1, 2, 3, 4), video: true },
  { key: 'n17', tech: 'other', year: 2026, photos: ids('n17', 1, 2, 3), video: false },
  { key: 'n18', tech: 'mitsubishi', year: 2024, photos: ids('n18', 1, 2, 3, 4), video: false },
  { key: 'n20', tech: 'other', year: 2025, photos: ids('n20', 1, 2, 3, 4), video: false },
  { key: 'n21', tech: 'other', year: 2024, photos: ids('n21', 1, 2, 3, 4), video: true },
  { key: 'n23', tech: 'siemens', year: 2025, photos: ids('n23', 1, 2, 3, 4), video: false }
];

const CASE_PHOTO = /^[pn]\d\d-\d$/;

/** True for photos that live in public/company-profile/cases (their alt text is in the case's captions). */
export const isCasePhoto = (id: string): boolean => CASE_PHOTO.test(id);

export const caseKeys = (cases: CaseMeta[] = CASES): string[] => cases.map((c) => c.key);

/** URL of a photo: shared gallery photos in /company-profile/{lg,sm}, case photos in /company-profile/cases/{lg,sm}. */
export function caseSrc(id: string, size: 'lg' | 'sm'): string {
  return `/company-profile/${isCasePhoto(id) ? 'cases/' : ''}${size}/${id}.webp`;
}

export const caseVideoSrc = (key: string): string => `/company-profile/cases/loop/${key}.mp4`;

/** Photo for a card: always the first one. */
export const coverPhoto = (c: CaseMeta): string => c.photos[0]!;

/** Which caption belongs to a photo: the position among the case's own photos; shared photos have none. */
export function captionIndex(c: CaseMeta, photoId: string): number {
  return c.photos.filter(isCasePhoto).indexOf(photoId);
}

export type TimelineYear = { year: number; keys: string[]; /** 0..100, position along the line */ at: number };

/**
 * The timeline: one entry per year from the earliest dated case to the latest (empty years too, so spacing is honest).
 * Cases without a year are left out.
 */
export function buildTimeline(cases: { key: string; year?: number }[] = CASES): TimelineYear[] {
  const dated = cases.filter((c): c is { key: string; year: number } => typeof c.year === 'number');
  if (dated.length === 0) return [];
  const min = Math.min(...dated.map((c) => c.year));
  const max = Math.max(...dated.map((c) => c.year));
  const out: TimelineYear[] = [];
  for (let year = min; year <= max; year += 1) {
    out.push({ year, keys: dated.filter((c) => c.year === year).map((c) => c.key), at: max === min ? 50 : ((year - min) / (max - min)) * 100 });
  }
  return out;
}

/** Cases that have a loop video, in order: the dialog preloads nothing, but the section can say how many there are. */
export const videoCount = (cases: CaseMeta[] = CASES): number => cases.filter((c) => c.video).length;

/** Industry chips on the project grid. Cases in other industries (foam, moulding, building services...) have no chip. */
export type SectorKey = 'textile' | 'food' | 'pharma' | 'paper' | 'electronics' | 'chemicals' | 'steel' | 'water';
export const SECTOR_KEYS: SectorKey[] = ['textile', 'food', 'pharma', 'paper', 'electronics', 'chemicals', 'steel', 'water'];

const SECTOR_BY_KEY: Record<string, SectorKey> = {
  p01: 'water', p02: 'electronics', p03: 'electronics', p04: 'paper', p05: 'textile', p06: 'steel', p07: 'chemicals', p08: 'electronics',
  p10: 'chemicals', p11: 'textile', p13: 'food', p14: 'food', p15: 'water', p16: 'paper', p17: 'pharma',
  n01: 'water', n02: 'paper', n05: 'food', n06: 'steel', n07: 'paper', n08: 'paper', n11: 'steel', n12: 'steel', n14: 'pharma',
  n15: 'paper', n16: 'paper', n17: 'textile', n21: 'paper'
};

export const sectorOf = (c: CaseMeta): SectorKey | 'other' => SECTOR_BY_KEY[c.key] ?? 'other';

/** How many cases each industry chip covers, in chip order; chips with no case are left out. */
export function countBySector(cases: CaseMeta[] = CASES): { key: SectorKey; count: number }[] {
  return SECTOR_KEYS.map((key) => ({ key, count: cases.filter((c) => sectorOf(c) === key).length })).filter((s) => s.count > 0);
}

/**
 * The cases in the "Featured project" section, in order: the ones with the best media. 2026-12-04 (owner: "add the TOP VIDEO
 * projects here"): p01 (ETP SCADA), n23 (EXCELTECH winding machine) and n21 (film lamination) are the projects whose footage is
 * in the TOP VIDEO folder; the other TOP VIDEO clips have no project name yet.
 */
export const FEATURED_KEYS = ['p01', 'n23', 'n21', 'p04', 'p05', 'p12', 'p13'];
