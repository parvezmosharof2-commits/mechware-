/**
 * Photo catalogue for the Company profile page. Pure data and helpers (no React, no DOM), unit-tested with node --test.
 * Every file lives in public/company-profile/{lg,sm}/<id>.webp; the alt text is in the CompanyProfile.media.alt messages.
 */

export type PhotoGroup = 'scada' | 'machines' | 'lines' | 'hmi';
export type Photo = { id: string; group: PhotoGroup; /** CSS object-position, to keep faces out of tight crops */ pos?: string };

export const PHOTOS: Photo[] = [
  { id: '01_scada_enterprise_oee', group: 'scada' },
  { id: '03_scada_naturub_etp', group: 'scada' },
  { id: '04_scada_rancon_sql', group: 'scada' },
  { id: '05_scada_tk_hotpress', group: 'scada' },
  { id: '06_scada_web_oee_table', group: 'scada' },
  { id: '07_mach_cnc_foam_live', group: 'machines' },
  { id: '08_mach_18chem_tanks', group: 'machines', pos: '50% 30%' },
  { id: '09_mach_robotics_vision', group: 'scada' },
  { id: '10_scada_rel_4axis_robot', group: 'scada' },
  { id: '11_scada_getwell_blister', group: 'scada' },
  { id: '12_line_5d_emboss', group: 'lines' },
  { id: '13_scada_incepta_vision', group: 'scada' },
  { id: '14_scada_pharma_fbd', group: 'scada' },
  { id: '15_mach_needle_curve', group: 'hmi' },
  { id: '16_mach_rapid_test_cutter', group: 'machines' },
  { id: '17_mach_needle_fixture', group: 'machines' },
  { id: '18_scada_pip_confectionery', group: 'scada' },
  { id: '19_scada_motion_450bpm', group: 'scada' },
  { id: '20_line_7color_press', group: 'lines' },
  { id: '22_line_jamuna_paper', group: 'lines', pos: '50% 100%' },
  { id: '23_hmi_flexo_colorcon', group: 'hmi' },
  { id: '25_scada_walton_appliance', group: 'scada' },
  { id: '26_scada_washing_assembly', group: 'scada' },
  { id: '27_line_s71200_panel', group: 'lines' },
  { id: '30_scada_bpil_nodered', group: 'scada' },
  { id: '31_hmi_khs_paramix', group: 'hmi' },
  { id: '32_scada_feed_mill', group: 'scada' },
  { id: '33_scada_dairy_rotary', group: 'scada' },
  { id: '34_hmi_bombay_epc', group: 'hmi' },
  { id: '35_mach_checkweigher_line', group: 'machines' },
  { id: '36_mach_bag_filling', group: 'machines' },
  { id: '37_scada_ho_chiller_main', group: 'scada' },
  { id: '38_scada_rk_chiller', group: 'scada' },
  { id: '39_line_etp_commissioning', group: 'lines' },
  { id: '40_scada_wtp_booster', group: 'scada' },
  { id: '41_scada_boiler_cooling', group: 'scada' },
  { id: '42_line_beverage_plant', group: 'lines' },
  { id: '43_mach_pipe_facing', group: 'machines' },
  { id: '44_line_wire_drawing', group: 'lines', pos: '70% 40%' },
  { id: '45_line_steel_slitting', group: 'lines' },
  { id: '46_scada_ceramic_kiln', group: 'scada' },
  { id: '47_scada_chem_reactor_oven', group: 'scada' },
  { id: 'corp_sensor_stock', group: 'machines' },
  { id: 'hmi_checkweigher_ad4401a', group: 'hmi' }
];

/**
 * The "Real machines, real screens" ribbon (owner, 2026-12-04): stills from the owner's TOP VIDEO folder plus its three photos,
 * only in sm (480x300). Frames with faces, other teams' screen headers or third-party branding were left out or cropped.
 * Staff-uploaded photos (console) are shown before these once that feature is live.
 */
export const RIBBON_PHOTOS: Photo[] = [
  { id: 'tv01', group: 'lines' },
  { id: 'tv04', group: 'machines' },
  { id: 'tv03', group: 'scada' },
  { id: 'tv06', group: 'machines' },
  { id: 'tv11', group: 'machines' },
  { id: 'tv13', group: 'scada' },
  { id: 'tv29', group: 'lines' },
  { id: 'tv08', group: 'machines' },
  { id: 'tv22', group: 'scada' },
  { id: 'tv10', group: 'machines' },
  { id: 'tv20', group: 'machines' },
  { id: 'tv18', group: 'lines' },
  { id: 'tv05', group: 'scada' },
  { id: 'tv28', group: 'hmi' },
  { id: 'tv21', group: 'lines' },
  { id: 'tv07', group: 'machines' },
  { id: 'tv23', group: 'scada' },
  { id: 'tv17', group: 'machines' },
  { id: 'tv30', group: 'machines' },
  { id: 'tv09', group: 'machines' },
  { id: 'tv24', group: 'machines' },
  { id: 'tv19', group: 'lines' },
  { id: 'tv12', group: 'machines' },
  { id: 'tv15', group: 'machines' },
  { id: 'tv02', group: 'hmi' },
  { id: 'tv14', group: 'machines' },
  { id: 'tv16', group: 'machines' },
  { id: 'tv27', group: 'machines' },
  { id: 'tv26', group: 'lines' },
  { id: 'tv25', group: 'lines' }
];

/** Photo for each of the 18 projects, in the order of the CompanyProfile.projects.items messages. */
export const PROJECT_PHOTO_IDS: string[] = [
  '03_scada_naturub_etp', // 01 Web-based ETP SCADA (Naturub)
  '26_scada_washing_assembly', // 02 Washing machine plant
  '16_mach_rapid_test_cutter', // 03 Sheet cutting machine (closest cutter photo)
  '22_line_jamuna_paper', // 04 Jamuna Paper Mills
  '12_line_5d_emboss', // 05 Carpet ageing (patterned textile film)
  '47_scada_chem_reactor_oven', // 06 Ammonia cracker
  '36_mach_bag_filling', // 07 Detergent packaging
  '25_scada_walton_appliance', // 08 Air conditioner line
  '07_mach_cnc_foam_live', // 09 CNC foam cutting
  '08_mach_18chem_tanks', // 10 Chemical dosing
  '40_scada_wtp_booster', // 11 Booster pump
  '37_scada_ho_chiller_main', // 12 Chiller retrofit
  '34_hmi_bombay_epc', // 13 Pouch machine (Bombay Sweets)
  '33_scada_dairy_rotary', // 14 Powder milk packaging
  '39_line_etp_commissioning', // 15 ETP automation
  '23_hmi_flexo_colorcon', // 16 Flexo printing
  '11_scada_getwell_blister', // 17 Getwell blister
  '41_scada_boiler_cooling' // 18 Injection moulding utilities
];

/**
 * Photo for each of the 6 service cards, in message order. 2026-12-04 (owner: "use the good projects, not the weakest"): the best
 * real pictures from the owner's projects / TOP VIDEO instead of messy shots and mock dashboards; cooling keeps the chiller SCADA.
 */
export const SERVICE_PHOTO_IDS: string[] = [
  'tv29', // automation and control: stainless control panels with a SCADA screen
  'tv30', // instrumentation: lab instrument (needle penetration tester)
  '37_scada_ho_chiller_main', // cooling and HVAC: chiller SCADA
  'tv22', // SCADA and IIoT: plant SCADA with tanks, pumps and readings
  'tv14', // custom machines: punching press tooling
  'tv23' // smart manufacturing: solar and energy monitoring dashboard
];

const BY_ID = new Map(PHOTOS.map((p) => [p.id, p]));

export const photoById = (id: string): Photo | undefined => BY_ID.get(id);

export const photoSrc = (id: string, size: 'lg' | 'sm'): string => `/company-profile/${size}/${id}.webp`;

export const PHOTO_W = { lg: 960, sm: 480 } as const;
export const PHOTO_H = { lg: 600, sm: 300 } as const;

export function photosInGroup(group: PhotoGroup | 'all'): Photo[] {
  return group === 'all' ? PHOTOS : PHOTOS.filter((p) => p.group === group);
}

/** One picture of a ribbon, wherever it comes from (built-in file or staff upload). */
export type RibbonItem = { key: string; src: string; alt: string; pos?: string };
/** The part of the public company profile photo list the page uses. */
export type UploadedPhoto = { id: string; altEn: string; altBn?: string | null; thumbUrl: string };

const UPLOAD_PATH = /^\/api\/v1\/storefront\/company-profile\/photos\/[0-9a-f]{32}(\/thumb)?$/i;

/**
 * Ribbon items: staff-uploaded photos first, then the built-in ones. Anything unexpected in the uploaded list (not an array,
 * a missing field, an address that is not our own photo path) is skipped, so a bad answer never breaks the page.
 * Alt text on the Bangla page is the Bangla description when present, else the English one.
 */
export function mergeRibbon(uploaded: unknown, builtIn: Photo[], locale: 'en' | 'bn', alts: Record<string, string>, mediaBase = ''): RibbonItem[] {
  const base = mediaBase.replace(/\/+$/, '');
  const list: RibbonItem[] = [];
  if (Array.isArray(uploaded)) {
    const seen = new Set<string>();
    for (const u of uploaded as Partial<UploadedPhoto>[]) {
      if (!u || typeof u.id !== 'string' || typeof u.thumbUrl !== 'string' || typeof u.altEn !== 'string') continue;
      if (!UPLOAD_PATH.test(u.thumbUrl) || seen.has(u.id)) continue;
      seen.add(u.id);
      const bn = typeof u.altBn === 'string' ? u.altBn.trim() : '';
      list.push({ key: `up-${u.id}`, src: `${base}${u.thumbUrl}`, alt: locale === 'bn' && bn ? bn : u.altEn });
    }
  }
  return [...list, ...builtIn.map((p) => ({ key: p.id, src: photoSrc(p.id, 'sm'), alt: alts[p.id] ?? '', pos: p.pos }))];
}

/** Splits the photos into two rows for the opposite-direction ribbons: alternate photos, so each row mixes the groups. */
export function ribbonRows<T>(photos: T[]): [T[], T[]] {
  return [photos.filter((_, i) => i % 2 === 0), photos.filter((_, i) => i % 2 === 1)];
}

/** Next index when stepping through `length` photos with the arrow keys; wraps around. */
export function stepIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return 0;
  return (((current + delta) % length) + length) % length;
}

/**
 * Timing of the production line animation, in seconds. N products ride the belt; every product takes `cycle` seconds
 * for the whole belt, so one passes any station every cycle / count seconds. The station fractions are fixed so the
 * stylesheet keyframes can name them.
 */
export const LINE = {
  cycle: 12,
  count: 6,
  /** station positions along the belt, as a fraction of its length */
  stations: [0.1, 0.3, 0.5, 0.7, 0.9],
  /** index of the product the quality gate rejects, and of the station it stands at */
  rejectProduct: 3,
  rejectStation: 3
} as const;

/** Delay (negative, so the animation is already running on load) that spaces product `i` evenly along the belt. */
export function productDelay(i: number): number {
  return -(i * LINE.cycle) / LINE.count;
}

/** Seconds into the cycle when a product with `delay` is at belt fraction `fraction`, modulo one cycle. */
export function passTime(fraction: number, delay: number): number {
  const t = fraction * LINE.cycle + delay;
  return ((t % LINE.cycle) + LINE.cycle) % LINE.cycle;
}

/** Delay for a flash that repeats every product spacing, so it fires as the products pass `fraction`. Always >= 0. */
export function flashDelay(fraction: number): number {
  const spacing = LINE.cycle / LINE.count;
  return passTime(fraction, 0) % spacing;
}
