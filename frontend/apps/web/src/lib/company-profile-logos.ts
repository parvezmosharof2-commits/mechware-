/**
 * Client logos for the "Companies we have worked with" grid, keyed by the client name (case, spaces and punctuation ignored,
 * so the console's client names still match). Files live in public/company-profile/clients/ as 96 px tall WebP on white.
 * Sources (2026-12-05): each company's own website header logo; Singer Bangladesh from its Wikipedia/Commons file.
 * Incepta and Kallol publish white-only logos, so their shapes are painted navy. A client without an entry shows initials.
 */
export type ClientLogo = { src: string; width: number; height: number };

const FILES: [name: string, slug: string, width: number, height: number][] = [
  ['PRAN-RFL Group', 'pran-rfl', 288, 54],
  ['Singer / Beko', 'singer', 288, 90],
  ['Jamuna Group', 'jamuna', 192, 96],
  ['Naturub Accessories', 'naturub', 132, 96],
  ['Bombay Sweets', 'bombay-sweets', 270, 96],
  ['HAMKO Group', 'hamko', 263, 96],
  ['Bengal Group', 'bengal', 77, 96],
  ['Square Food & Beverage', 'square-food', 288, 66],
  ['Kallol Chemicals', 'kallol', 288, 48],
  ['Incepta', 'incepta', 196, 96],
  ['New Zealand Dairy', 'nz-dairy', 184, 96],
  ['Mainetti Packaging Bangladesh', 'mainetti', 288, 38],
  ['Kiam Metal', 'kiam', 218, 96],
  ['Ziska Pharma', 'ziska', 206, 96]
];

export const logoKey = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');

const BY_KEY = new Map<string, ClientLogo>(
  FILES.map(([name, slug, width, height]) => [logoKey(name), { src: `/company-profile/clients/${slug}.webp`, width, height }])
);

export function clientLogo(name: string): ClientLogo | undefined {
  return BY_KEY.get(logoKey(name));
}

/** Up to two initials for a client without a logo ("Mamun Group" → "MG", "MH Group" → "MH", "Total Food" → "TF"). */
export function clientInitials(name: string): string {
  const words = name.replace(/&/g, ' ').split(/[\s/-]+/).filter((w) => /[A-Za-z0-9]/.test(w));
  const first = words[0] ?? '';
  if (/^[A-Z]{2,4}$/.test(first)) return first.slice(0, 2);
  return words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
}
