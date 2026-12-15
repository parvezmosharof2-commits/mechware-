/**
 * Pure helpers for the Company profile page and the footer contact block. No React, no DOM: unit-tested with node --test.
 */

/** Number in the page's language: Bengali digits for bn, Western digits otherwise. Never negative, never a fraction. */
export function formatCount(value: number, locale: string): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return new Intl.NumberFormat(locale === 'bn' ? 'bn-BD' : 'en-US', { maximumFractionDigits: 0 }).format(safe);
}

/** Ease-out cubic: fast start, gentle stop. Input is clamped to 0..1. */
export function easeOutCubic(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  return 1 - (1 - p) ** 3;
}

/** The value a count-up shows after `elapsedMs` of a `durationMs` animation towards `target`. */
export function countAt(target: number, elapsedMs: number, durationMs: number): number {
  if (durationMs <= 0) return target;
  return Math.round(target * easeOutCubic(elapsedMs / durationMs));
}

export type ContactEnv = {
  phone?: string;
  email?: string;
  addressEn?: string;
  addressBn?: string;
  linkedin?: string;
};

export type ContactLine = { kind: 'phone' | 'email' | 'address' | 'linkedin'; text: string; href?: string };

const clean = (v: string | undefined) => (v ?? '').trim();

/** "+88 01700-000000" -> "tel:+8801700000000". Null when no digits are left. */
export function telHref(phone: string): string | null {
  const plus = phone.trim().startsWith('+') ? '+' : '';
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 5 ? `tel:${plus}${digits}` : null;
}

/** Only a plain address with one "@" and a dot in the domain becomes a mailto link. */
export function mailHref(email: string): string | null {
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email) ? `mailto:${email}` : null;
}

/** Only https/http links (a bare "linkedin.com/company/x" gets https://); anything else, e.g. javascript:, is refused. */
export function webHref(url: string): string | null {
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Short label for a link: the URL without scheme, "www." and trailing slash. */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '');
}

/**
 * The contact lines to show, in a fixed order. Empty values are left out; the address is the page language's one, falling
 * back to the other language when only one is set.
 */
export function contactLines(env: ContactEnv, locale: string): ContactLine[] {
  const lines: ContactLine[] = [];
  const phone = clean(env.phone);
  const email = clean(env.email);
  const address = locale === 'bn' ? clean(env.addressBn) || clean(env.addressEn) : clean(env.addressEn) || clean(env.addressBn);
  const linkedin = clean(env.linkedin);
  if (phone) lines.push({ kind: 'phone', text: phone, href: telHref(phone) ?? undefined });
  if (email) lines.push({ kind: 'email', text: email, href: mailHref(email) ?? undefined });
  if (address) lines.push({ kind: 'address', text: address });
  if (linkedin) {
    const href = webHref(linkedin);
    if (href) lines.push({ kind: 'linkedin', text: displayUrl(href), href });
  }
  return lines;
}

/**
 * Contact details come from the environment, never from the repository. The names are written out in full so Next.js
 * inlines the NEXT_PUBLIC_* values at build time.
 */
export function contactEnv(): ContactEnv {
  return {
    phone: process.env.NEXT_PUBLIC_CONTACT_PHONE,
    email: process.env.NEXT_PUBLIC_CONTACT_EMAIL,
    addressEn: process.env.NEXT_PUBLIC_CONTACT_ADDRESS_EN,
    addressBn: process.env.NEXT_PUBLIC_CONTACT_ADDRESS_BN,
    linkedin: process.env.NEXT_PUBLIC_CONTACT_LINKEDIN
  };
}

export type ProjectTech = 'siemens' | 'mitsubishi' | 'delta' | 'yaskawa' | 'omron' | 'schneider' | 'other';

/** How many projects use each technology, in the order the filter chips show them. */
export function countByTech(projects: { techKey: ProjectTech }[]): { key: ProjectTech; count: number }[] {
  const order: ProjectTech[] = ['siemens', 'mitsubishi', 'delta', 'yaskawa', 'omron', 'schneider', 'other'];
  return order
    .map((key) => ({ key, count: projects.filter((p) => p.techKey === key).length }))
    .filter((t) => t.count > 0);
}

/**
 * Companies shown on the "Companies we have worked with" grid (logos: company-profile-logos.ts, added at the owner's request
 * on 2026-12-05).
 * Source: the owner's COMPANY_LIST.md, main table, only rows with a project in the profile, a PLC/HMI program backup or
 * machine work. Left out: quotation-only companies, workshops and individuals, "?" lines, suppliers and machine brands.
 * 2026-12-04, owner said "update as you see fit": also left out the names whose only evidence is one program folder or
 * an abbreviation (RPLM, AMCL, PBL, BPIL, Homa, Dysin, Vista, AK Trade, Rancon, Paradise Washing Plant). Add one back
 * when the owner confirms it. 2026-12-04: the owner confirmed these names and that the companies agree to be named, and
 * confirmed the two-station winding machine (case n23) was done for EXCELTECH, so EXCELTECH is listed too.
 * 2026-12-05: the owner took Getwell, TK Group, Meghna Group, Abul Khair, Walton and EXCELTECH off this grid.
 */
export const COMPANIES: string[] = [
  'PRAN-RFL Group',
  'Singer / Beko',
  'Jamuna Group',
  'Naturub Accessories',
  'Bombay Sweets',
  'Mamun Group',
  'HAMKO Group',
  'Bengal Group',
  'Chaity Group',
  'Square Food & Beverage',
  'MH Group',
  'Fair Electronics',
  'Rangs Electronics',
  'Bangladesh Blade Factory',
  'Kallol Chemicals',
  'Mondol Group',
  'Incepta',
  'New Zealand Dairy',
  'Total Food',
  'Abed Textile',
  'Modina Group',
  'Mahabub Group',
  'Bangladesh Foil Pack',
  'Mainetti Packaging Bangladesh',
  'Kiam Metal',
  'Ziska Pharma'
];

/** True for /company-profile in either language (a path, optionally with a query): that page gets the corporate header and footer. */
export function isProfilePath(current: string): boolean {
  const pathname = current.split(/[?#]/, 1)[0] ?? '/';
  return /^(\/(bn|en))?\/company-profile\/?$/.test(pathname);
}
