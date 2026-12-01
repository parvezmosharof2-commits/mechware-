/**
 * "Continue with Google" (A1): pure rules for the storefront's Google sign-in. Google Identity Services (GIS) gives the
 * browser a signed ID token (the "credential"); it is sent once to POST /api/v1/auth/google, which verifies it and answers
 * like a password login. The credential is never logged, stored or sent anywhere else.
 *
 * No imports, so the E2E script can read the same texts the page shows.
 */

/** The only script loaded for Google sign-in, and only on the sign-in screen when a client id is configured. */
export const GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

/** Google's own limits for a rendered button's width, in CSS pixels. */
export const GSI_BUTTON_MIN_WIDTH = 200;
export const GSI_BUTTON_MAX_WIDTH = 400;

/** Same cap the API applies (GoogleIdTokenVerifier.MaxTokenLength). */
export const MAX_CREDENTIAL_LENGTH = 8 * 1024;

type Locale = 'en' | 'bn';
type Text = Record<Locale, string>;

/** The configured OAuth client id, or null when Google sign-in is off (the button is then shown disabled). */
export function googleClientId(raw: string | undefined | null): string | null {
  const id = (raw ?? '').trim();
  return id.length > 0 ? id : null;
}

/** The width to ask GIS for: the space the button has, kept inside Google's 200-400 px range. */
export function gsiButtonWidth(available: number): number {
  if (!Number.isFinite(available) || available <= 0) return GSI_BUTTON_MAX_WIDTH;
  return Math.round(Math.min(GSI_BUTTON_MAX_WIDTH, Math.max(GSI_BUTTON_MIN_WIDTH, available)));
}

/**
 * The ID token from a GIS callback, or null when the callback carried nothing usable. Only the shape is checked here;
 * the API verifies the signature, issuer, audience and expiry.
 */
export function credentialFrom(response: unknown): string | null {
  if (typeof response !== 'object' || response === null) return null;
  const credential = (response as { credential?: unknown }).credential;
  if (typeof credential !== 'string') return null;
  const token = credential.trim();
  if (token.length === 0 || token.length > MAX_CREDENTIAL_LENGTH) return null;
  return token.split('.').length === 3 ? token : null;
}

export const GOOGLE_TEXT = {
  notConfigured: { en: 'Not configured', bn: 'কনফিগার করা নেই' },
  loading: { en: 'Loading Google sign-in…', bn: 'Google সাইন-ইন লোড হচ্ছে…' },
  scriptFailed: {
    en: 'Google sign-in could not load. Check your connection, or sign in with your password.',
    bn: 'Google সাইন-ইন লোড হয়নি। ইন্টারনেট সংযোগ দেখুন, অথবা পাসওয়ার্ড দিয়ে সাইন ইন করুন।'
  },
  signingIn: { en: 'Signing you in with Google…', bn: 'Google দিয়ে সাইন ইন করা হচ্ছে…' },
  disabled: {
    en: 'Google sign-in is not available right now. Please sign in with your password.',
    bn: 'এই মুহূর্তে Google সাইন-ইন চালু নেই। অনুগ্রহ করে পাসওয়ার্ড দিয়ে সাইন ইন করুন।'
  },
  mismatch: {
    en: 'This e-mail is already linked to a different Google account. Sign in with your password or with that Google account.',
    bn: 'এই ইমেইলটি অন্য একটি Google অ্যাকাউন্টের সাথে যুক্ত। পাসওয়ার্ড দিয়ে বা সেই Google অ্যাকাউন্ট দিয়ে সাইন ইন করুন।'
  },
  inProgress: {
    en: 'Your account is still being set up. Please wait a moment and try again.',
    bn: 'আপনার অ্যাকাউন্ট এখনও তৈরি হচ্ছে। একটু অপেক্ষা করে আবার চেষ্টা করুন।'
  },
  passwordAndTotp: {
    en: 'This account signs in with its password and authenticator code, not with Google.',
    bn: 'এই অ্যাকাউন্টে Google নয়, পাসওয়ার্ড ও অথেন্টিকেটর কোড দিয়ে সাইন ইন করতে হয়।'
  },
  emailNotVerified: {
    en: 'An account with this e-mail exists but its e-mail is not verified yet. Sign in with your password and verify your e-mail first.',
    bn: 'এই ইমেইলে একটি অ্যাকাউন্ট আছে, কিন্তু ইমেইলটি এখনও যাচাই হয়নি। আগে পাসওয়ার্ড দিয়ে সাইন ইন করে ইমেইল যাচাই করুন।'
  },
  accountDisabled: {
    en: 'This account is not active. Please contact MECHWARE support.',
    bn: 'এই অ্যাকাউন্টটি সক্রিয় নেই। অনুগ্রহ করে মেকওয়্যার সাপোর্টে যোগাযোগ করুন।'
  },
  rejected: {
    en: 'Google sign-in did not work. Please try again, or sign in with your password.',
    bn: 'Google সাইন-ইন সফল হয়নি। আবার চেষ্টা করুন, অথবা পাসওয়ার্ড দিয়ে সাইন ইন করুন।'
  },
  tooMany: {
    en: 'Too many sign-in attempts. Please wait a minute and try again.',
    bn: 'অনেকবার সাইন-ইনের চেষ্টা হয়েছে। এক মিনিট অপেক্ষা করে আবার চেষ্টা করুন।'
  },
  network: {
    en: 'Could not reach MECHWARE. Check your connection and try again.',
    bn: 'মেকওয়্যারের সাথে সংযোগ করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।'
  },
  generic: {
    en: 'Something went wrong with Google sign-in. Please try again.',
    bn: 'Google সাইন-ইনে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
  }
} satisfies Record<string, Text>;

export type GoogleTextKey = keyof typeof GOOGLE_TEXT;

/**
 * Which plain message a failed POST /auth/google shows. Never the raw code or the server's wording: the API's messages
 * are English only and some name internals. A thrown value without an HTTP status is a network failure.
 */
export function googleErrorKey(error: unknown): GoogleTextKey {
  if (typeof error !== 'object' || error === null || !('status' in error)) return 'network';
  const problem = error as { status?: unknown; error?: { code?: unknown } };
  const code = typeof problem.error?.code === 'string' ? problem.error.code : null;
  switch (code) {
    case 'GOOGLE_SIGNIN_DISABLED': return 'disabled';
    case 'GOOGLE_ACCOUNT_MISMATCH': return 'mismatch';
    case 'GOOGLE_SIGNIN_IN_PROGRESS': return 'inProgress';
    case 'PASSWORD_AND_2FA_REQUIRED': return 'passwordAndTotp';
    case 'EMAIL_NOT_VERIFIED': return 'emailNotVerified';
    case 'ACCOUNT_DISABLED': return 'accountDisabled';
  }
  const status = typeof problem.status === 'number' ? problem.status : 0;
  if (status === 429) return 'tooMany';
  // 400: the token was refused (bad signature, wrong audience, unverified Google e-mail); 401: expired or account locked.
  if (status === 400 || status === 401) return 'rejected';
  if (status === 0) return 'network';
  return 'generic';
}

export function googleText(key: GoogleTextKey, locale: Locale): string {
  return GOOGLE_TEXT[key][locale];
}
