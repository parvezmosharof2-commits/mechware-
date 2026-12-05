/** How long each address text may be. The server's columns are this size (label 50, names 150, lines 255, postal code 20). */
export const ADDRESS_LIMITS = { label: 50, recipientName: 150, phone: 20, line1: 255, line2: 255, postalCode: 20, upazila: 100 } as const;

export type AddressTextField = keyof typeof ADDRESS_LIMITS;

const bn = (n: number) => n.toLocaleString('bn-BD');

/** "12 of 50 characters" shown under a field so people see the limit before they hit it. */
export function counterText(locale: string, count: number, max: number): string {
  return locale === 'bn' ? `${bn(count)}/${bn(max)} অক্ষর` : `${count} of ${max} characters`;
}

/** The message under a field that is too long, or null. Counts what will be sent (trimmed). */
export function lengthProblem(locale: string, value: string, max: number): string | null {
  const n = value.trim().length;
  if (n <= max) return null;
  return locale === 'bn' ? `বেশি লম্বা হয়ে গেছে: ${bn(n)} অক্ষর, সর্বোচ্চ ${bn(max)}।` : `Too long: ${n} characters, the limit is ${max}.`;
}

/** The line above the form that says the address was not saved and why. */
export function saveSummaryTitle(locale: string): string {
  return locale === 'bn' ? 'ঠিকানাটা সেভ হয়নি। এগুলো ঠিক করুন:' : "The address wasn't saved. Please fix this:";
}
