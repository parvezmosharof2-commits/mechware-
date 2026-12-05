/**
 * Small string helpers without backtracking regular expressions. `/^-+|-+$/` looks harmless but is quadratic on a long run
 * of dashes not at the end (each start position re-scans the run): these loops are linear.
 */

/** `s` without any of `chars` at its start and end ("--a-b--" -> "a-b" for chars "-"). */
export function trimChars(s: string, chars: string): string {
  let start = 0;
  let end = s.length;
  while (start < end && chars.includes(s[start]!)) start++;
  while (end > start && chars.includes(s[end - 1]!)) end--;
  return s.slice(start, end);
}

const isSpace = (c: string | undefined): boolean => c !== undefined && /\s/.test(c);

/**
 * Reads `label` (case-insensitive), optional white space and a bracketed list, starting the search at `from`.
 * Returns the text inside the brackets and the index after `]`, or null.
 */
export function bracketAfter(text: string, label: string, from = 0): { inner: string; end: number } | null {
  const at = text.toLowerCase().indexOf(label.toLowerCase(), from);
  if (at < 0) return null;
  let i = at + label.length;
  while (isSpace(text[i])) i++;
  if (text[i] !== '[') return null;
  const close = text.indexOf(']', i + 1);
  if (close < 0) return null;
  return { inner: text.slice(i + 1, close), end: close + 1 };
}
