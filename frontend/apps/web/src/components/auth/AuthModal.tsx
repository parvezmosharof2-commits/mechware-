'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import type { AuthTokenEnvelope } from '@mechware/api-client';
import { api, problemCode, problemFieldErrors, problemMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { credentialFrom, googleClientId, googleErrorKey, googleText } from '../../lib/google-signin';
import { GoogleSignInButton } from './GoogleSignInButton';

export type AuthViewMode = 'signin' | 'signup' | 'otp' | 'forgot' | 'reset';

export interface AuthTranslations {
  signInTitle: string;
  signInSubtitle: string;
  signUpTitle: string;
  signUpSubtitle: string;
  otpTitle: string;
  otpSubtitle: string;
  forgotTitle: string;
  forgotSubtitle: string;
  emailOrPhoneLabel: string;
  emailLabel: string;
  phoneLabel: string;
  fullNameLabel: string;
  passwordLabel: string;
  totpCodeLabel: string;
  otpCodeLabel: string;
  signInButton: string;
  signUpButton: string;
  verifyOtpButton: string;
  googleSignInButton: string;
  forgotPasswordLink: string;
  switchToSignUp: string;
  switchToSignIn: string;
  inMemoryTokenNotice: string;
}

export const AUTH_COPY_BY_LOCALE: Record<'en' | 'bn', AuthTranslations> = {
  en: {
    signInTitle: 'Sign in',
    signInSubtitle: 'See your orders, quotes and saved addresses.',
    signUpTitle: 'Create an account',
    signUpSubtitle: 'We will send a code to your phone or email to confirm it is you.',
    otpTitle: 'Enter the code',
    otpSubtitle: 'We sent a 6-digit code to your phone or email.',
    forgotTitle: 'Reset your password',
    forgotSubtitle: 'Enter your email or phone and we will send you a 6-digit code.',
    emailOrPhoneLabel: 'Email or phone',
    emailLabel: 'Email',
    phoneLabel: 'Mobile number (+8801XXXXXXXXX)',
    fullNameLabel: 'Your name',
    passwordLabel: 'Password',
    totpCodeLabel: 'Authenticator code or recovery code',
    otpCodeLabel: '6-digit code',
    signInButton: 'Sign in',
    signUpButton: 'Create account and send code',
    verifyOtpButton: 'Confirm code',
    googleSignInButton: 'Sign in with Google',
    forgotPasswordLink: 'Forgot password?',
    switchToSignUp: 'New here? Create an account',
    switchToSignIn: 'Already have an account? Sign in',
    inMemoryTokenNotice:
      'You stay signed in until you sign out or close this tab.'
  },
  bn: {
    signInTitle: 'সাইন ইন',
    signInSubtitle: 'আপনার অর্ডার, কোটেশন আর সেভ করা ঠিকানা দেখুন।',
    signUpTitle: 'অ্যাকাউন্ট খুলুন',
    signUpSubtitle: 'আপনার ফোন বা ইমেইলে একটি কোড পাঠাব, সেটা দিয়ে নিশ্চিত করবেন।',
    otpTitle: 'কোডটি লিখুন',
    otpSubtitle: 'আপনার ফোন বা ইমেইলে ৬ সংখ্যার একটি কোড পাঠিয়েছি।',
    forgotTitle: 'পাসওয়ার্ড বদলান',
    forgotSubtitle: 'ইমেইল বা ফোন নম্বর দিন, আমরা ৬ সংখ্যার একটি কোড পাঠাব।',
    emailOrPhoneLabel: 'ইমেইল বা ফোন নম্বর',
    emailLabel: 'ইমেইল',
    phoneLabel: 'মোবাইল নম্বর (+8801XXXXXXXXX)',
    fullNameLabel: 'আপনার নাম',
    passwordLabel: 'পাসওয়ার্ড',
    totpCodeLabel: 'অথেন্টিকেটর কোড বা রিকভারি কোড',
    otpCodeLabel: '৬ সংখ্যার কোড',
    signInButton: 'সাইন ইন',
    signUpButton: 'অ্যাকাউন্ট খুলুন ও কোড পাঠান',
    verifyOtpButton: 'কোড নিশ্চিত করুন',
    googleSignInButton: 'Google দিয়ে সাইন ইন',
    forgotPasswordLink: 'পাসওয়ার্ড ভুলে গেছেন?',
    switchToSignUp: 'নতুন? অ্যাকাউন্ট খুলুন',
    switchToSignIn: 'আগেই অ্যাকাউন্ট আছে? সাইন ইন করুন',
    inMemoryTokenNotice:
      'সাইন আউট না করা বা এই ট্যাব বন্ধ না করা পর্যন্ত আপনি সাইন ইন থাকবেন।'
  }
};

export interface AuthSurfaceProps {
  locale?: 'en' | 'bn';
  initialMode?: AuthViewMode;
  returnTo?: string;
  isModal?: boolean;
  onClose?: () => void;
  onAuthenticated?: (payload: {
    accessToken: string;
    email: string;
    fullName: string;
    roles: string[];
    returnTo: string;
  }) => void;
}

export function AuthFlowSurface({
  locale = 'en',
  initialMode = 'signin',
  returnTo = '/',
  isModal = false,
  onClose,
  onAuthenticated
}: AuthSurfaceProps) {
  const copy = AUTH_COPY_BY_LOCALE[locale];
  const [mode, setMode] = React.useState<AuthViewMode>(initialMode);
  const [identifier, setIdentifier] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [phone, setPhone] = React.useState('+880');
  const [fullName, setFullName] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [otpCode, setOtpCode] = React.useState('');
  const [totpCode, setTotpCode] = React.useState('');
  const [requiresTwoFactor, setRequiresTwoFactor] = React.useState(false);
  const [referenceId, setReferenceId] = React.useState('');
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const router = useRouter();
  const auth = useAuth();
  const [submitting, setSubmitting] = React.useState(false);
  const [otpTarget, setOtpTarget] = React.useState<{ recipient: string; type: 'PhoneVerify' | 'EmailVerify' }>({
    recipient: '',
    type: 'PhoneVerify'
  });

  const t = (en: string, bn: string) => (locale === 'bn' ? bn : en);

  // As a dialog it closes on Escape and on a click on the dimmed area around the card.
  React.useEffect(() => {
    if (!isModal || !onClose) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isModal, onClose]);
  const homePath = locale === 'bn' ? '/bn' : '/';

  /** Shows the API's own message (already safe and localised-neutral) or a generic fallback. */
  const showApiError = (err: unknown) => {
    const fields = Object.values(problemFieldErrors(err));
    const base = problemMessage(
      err,
      t('Something went wrong. Try again.', 'কিছু একটা গোলমাল হয়েছে। আবার চেষ্টা করুন।')
    );
    setErrorMessage(fields.length > 0 ? `${base} ${fields.join(' ')}` : base);
  };

  /** Finishes a successful authentication: shares the session with the app, then leaves the auth screen. */
  const completeAuthentication = (envelope: AuthTokenEnvelope) => {
    const user = envelope.user;
    if (user) auth.establishSession(user);
    const target = returnTo === '/' ? homePath : returnTo;
    if (onAuthenticated) {
      onAuthenticated({
        accessToken: envelope.accessToken,
        email: user?.email ?? '',
        fullName: user?.fullName ?? '',
        roles: user?.roles ?? [],
        returnTo: target
      });
    } else {
      router.replace(target);
    }
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!identifier.trim() || password.length < 8) {
      setErrorMessage(
        t(
          'Enter your email or phone, and a password of at least 8 characters.',
          'আপনার ইমেইল বা ফোন নম্বর দিন, আর কমপক্ষে ৮ অক্ষরের পাসওয়ার্ড দিন।'
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.login({
        identifier: identifier.trim(),
        password,
        totpCode: requiresTwoFactor ? totpCode.trim() : undefined
      });
      if (res.data.requiresTwoFactorEnrollment) {
        // A staff account without an authenticator: enrolment (with an administrator's setup code) is on the console.
        setPassword('');
        setErrorMessage(
          t(
            'Staff accounts must set up an authenticator first. Use your setup code to sign in on the operations console.',
            'স্টাফ অ্যাকাউন্টে আগে অথেন্টিকেটর চালু করতে হবে। সেটআপ কোড দিয়ে অপারেশনস কনসোলে সাইন ইন করুন।'
          )
        );
        return;
      }
      if (res.data.requiresTwoFactor) {
        setRequiresTwoFactor(true);
        setStatusMessage(
          t(
            'This account needs a second step. Enter the 6-digit code from your authenticator app, or a recovery code.',
            'এই অ্যাকাউন্টে দ্বিতীয় ধাপ লাগবে। অথেন্টিকেটর অ্যাপের ৬ সংখ্যার কোড বা রিকভারি কোড দিন।'
          )
        );
        return;
      }
      setPassword('');
      completeAuthentication(res.data);
    } catch (err) {
      if (problemCode(err) === 'PASSWORD_AND_2FA_REQUIRED') {
        // The code was right and the contact is verified, but this account signs in with its password and authenticator.
        setOtpCode('');
        setMode('signin');
        setStatusMessage(
          t(
            'Code confirmed. This account signs in with a password and an authenticator code.',
            'কোড মিলেছে। এই অ্যাকাউন্টে পাসওয়ার্ড আর অথেন্টিকেটর কোড দিয়ে সাইন ইন করতে হয়।'
          )
        );
        return;
      }
      showApiError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const hasUpper = /[A-Z]/.test(password);
    const hasLower = /[a-z]/.test(password);
    const hasDigit = /\d/.test(password);
    const hasSpecial = /[^A-Za-z0-9]/.test(password);

    if (password.length < 8 || !hasUpper || !hasLower || !hasDigit || !hasSpecial) {
      setErrorMessage(
        t(
          'Use at least 8 characters, with a capital letter, a small letter, a number and a symbol.',
          'পাসওয়ার্ডে কমপক্ষে ৮ অক্ষর থাকতে হবে। এর মধ্যে একটি বড় হাতের অক্ষর, একটি ছোট হাতের অক্ষর, একটি সংখ্যা ও একটি চিহ্ন (যেমন @ বা #) রাখুন।'
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.register({
        email: email.trim(),
        phone: phone.trim() || undefined,
        password,
        fullName: fullName.trim(),
        locale
      });
      const viaPhone = res.data.verificationChannel === 'phone_otp';
      setOtpTarget({ recipient: viaPhone ? phone.trim() : email.trim(), type: viaPhone ? 'PhoneVerify' : 'EmailVerify' });
      setReferenceId(res.data.referenceId);
      setOtpCode('');
      setMode('otp');
      setStatusMessage(
        t(
          `We sent a 6-digit code to ${viaPhone ? phone.trim() : email.trim()}.`,
          `${viaPhone ? phone.trim() : email.trim()}-এ ৬ সংখ্যার একটি কোড পাঠিয়েছি।`
        )
      );
    } catch (err) {
      showApiError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!/^\d{6}$/.test(otpCode.trim())) {
      setErrorMessage(t('Enter the 6-digit code we sent you.', 'যে ৬ সংখ্যার কোড পাঠিয়েছি, সেটি লিখুন।'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.verifyOtp({
        recipient: otpTarget.recipient,
        code: otpCode.trim(),
        type: otpTarget.type,
        referenceId
      });
      setPassword('');
      completeAuthentication(res.data);
    } catch (err) {
      if (problemCode(err) === 'PASSWORD_AND_2FA_REQUIRED') {
        // The code was right and the contact is verified, but this account signs in with its password and authenticator.
        setOtpCode('');
        setMode('signin');
        setStatusMessage(
          t(
            'Code confirmed. This account signs in with a password and an authenticator code.',
            'কোড মিলেছে। এই অ্যাকাউন্টে পাসওয়ার্ড আর অথেন্টিকেটর কোড দিয়ে সাইন ইন করতে হয়।'
          )
        );
        return;
      }
      showApiError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setSubmitting(true);
    try {
      if (mode === 'forgot') {
        const res = await api.forgotPassword(identifier.trim());
        setReferenceId(res.data.referenceId);
        setOtpCode('');
        setPassword('');
        setMode('reset');
        setStatusMessage(
          t('If we find that account, we have sent you a code.', 'অ্যাকাউন্টটি পেলে আমরা একটি কোড পাঠিয়েছি।')
        );
      } else {
        await api.resetPassword(identifier.trim(), referenceId, otpCode.trim(), password);
        setPassword('');
        setOtpCode('');
        setMode('signin');
        setStatusMessage(
          t(
            'Password changed. You were signed out of your other devices. Sign in with the new password.',
            'পাসওয়ার্ড বদলানো হয়েছে। অন্য সব ডিভাইস থেকে আপনি সাইন আউট হয়ে গেছেন। নতুন পাসওয়ার্ড দিয়ে সাইন ইন করুন।'
          )
        );
      }
    } catch (err) {
      showApiError(err);
    } finally {
      setSubmitting(false);
    }
  };

  /**
   * Google sign-in needs a configured OAuth client; without one the button stays disabled instead of faking a session.
   * The ID token Google hands back goes only to our API (POST /auth/google) and is not kept, logged or shown.
   */
  const googleClient = googleClientId(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID);
  const googleBusy = React.useRef(false);
  const handleGoogleCredential = async (response: unknown) => {
    if (googleBusy.current) return;
    setErrorMessage(null);
    setStatusMessage(null);
    const credential = credentialFrom(response);
    if (!credential) {
      setErrorMessage(googleText('rejected', locale));
      return;
    }
    googleBusy.current = true;
    setSubmitting(true);
    setStatusMessage(googleText('signingIn', locale));
    try {
      const res = await api.googleLogin(credential);
      if (!res.data.accessToken) {
        // The API never asks a Google sign-in for a second factor (it refuses such accounts), so this is unexpected.
        setStatusMessage(null);
        setErrorMessage(googleText('generic', locale));
        return;
      }
      setStatusMessage(null);
      completeAuthentication(res.data);
    } catch (err) {
      const key = googleErrorKey(err);
      setStatusMessage(null);
      if (key === 'passwordAndTotp') {
        // Staff and other accounts with an authenticator: the password form is the way in, so point there.
        setStatusMessage(googleText(key, locale));
      } else {
        setErrorMessage(googleText(key, locale));
      }
    } finally {
      googleBusy.current = false;
      setSubmitting(false);
    }
  };

  // A full-page auth screen owns the page's level-one heading; inside a dialog it is a sub-heading.
  const TitleTag = isModal ? 'h2' : 'h1';

  const containerContent = (
    <div className="w-full max-w-md rounded-lg border border-border-subtle bg-bg-surface p-6 text-fg-primary shadow-md">
      <div className="flex items-start justify-between gap-4 border-b border-border-subtle pb-4">
        <div>
          <TitleTag className="font-display text-xl font-bold tracking-tight text-fg-primary">
            {mode === 'signin' && copy.signInTitle}
            {mode === 'signup' && copy.signUpTitle}
            {mode === 'otp' && copy.otpTitle}
            {(mode === 'forgot' || mode === 'reset') && copy.forgotTitle}
          </TitleTag>
          <p className="mt-1 text-xs text-fg-secondary">
            {mode === 'signin' && copy.signInSubtitle}
            {mode === 'signup' && copy.signUpSubtitle}
            {mode === 'otp' && copy.otpSubtitle}
            {(mode === 'forgot' || mode === 'reset') && copy.forgotSubtitle}
          </p>
        </div>
        {isModal && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close', 'বন্ধ করুন')}
            className="rounded-sm border border-border-subtle bg-bg-elevated px-2.5 py-1 text-xs font-semibold text-fg-secondary hover:text-fg-primary"
          >
            ✕
          </button>
        )}
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="mt-4 rounded-md border border-state-danger bg-bg-elevated p-3 text-xs font-medium text-state-danger"
        >
          {errorMessage}
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="mt-4 rounded-md border border-state-success bg-bg-elevated p-3 text-xs font-medium text-state-success"
        >
          {statusMessage}
        </div>
      )}

      {mode === 'signin' && (
        <form onSubmit={handleSignInSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="auth-1" className="block text-xs font-semibold text-fg-secondary">
              {copy.emailOrPhoneLabel}
            </label>
            <input id="auth-1"
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="mt-1 w-full rounded-md border border-border-subtle bg-bg-canvas px-3 py-2 text-sm text-fg-primary focus:border-brand-primary focus:outline-none"
            />
          </div>
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="auth-pw" className="block text-xs font-semibold text-fg-secondary">
                {copy.passwordLabel}
              </label>
              <button
                type="button"
                onClick={() => setMode('forgot')}
                className="text-xs font-semibold text-brand-primary hover:underline"
              >
                {copy.forgotPasswordLink}
              </button>
            </div>
            <input
              id="auth-pw"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder="••••••••••••"
              className="mt-1 w-full rounded-md border border-border-subtle bg-bg-canvas px-3 py-2 text-sm text-fg-primary focus:border-brand-primary focus:outline-none"
            />
          </div>

          {requiresTwoFactor && (
            <div>
              <label htmlFor="auth-2" className="block text-xs font-semibold text-brand-accent">
                {copy.totpCodeLabel}
              </label>
              <input id="auth-2"
                type="text"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="123456 or ABCDE-12345"
                className="mt-1 w-full rounded-md border border-brand-accent bg-bg-canvas px-3 py-2 font-mono text-sm text-fg-primary"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-brand-primary px-4 py-2.5 text-sm font-semibold text-fg-on-accent transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {copy.signInButton}
          </button>

          <GoogleSignInButton
            clientId={googleClient}
            locale={locale}
            label={copy.googleSignInButton}
            onCredential={handleGoogleCredential}
          />

          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => setMode('signup')}
              className="text-xs font-semibold text-brand-primary hover:underline"
            >
              {copy.switchToSignUp}
            </button>
          </div>
        </form>
      )}

      {mode === 'signup' && (
        <form onSubmit={handleSignUpSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="auth-3" className="block text-xs font-semibold text-fg-secondary">
              {copy.fullNameLabel}
            </label>
            <input id="auth-3"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Engr. Tanvir Ahmed"
              className="mt-1 w-full rounded-md border border-border-subtle bg-bg-canvas px-3 py-2 text-sm text-fg-primary"
            />
          </div>
          <div>
            <label htmlFor="auth-4" className="block text-xs font-semibold text-fg-secondary">
              {copy.emailLabel}
            </label>
            <input id="auth-4"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              className="mt-1 w-full rounded-md border border-border-subtle bg-bg-canvas px-3 py-2 text-sm text-fg-primary"
            />
          </div>
          <div>
            <label htmlFor="auth-5" className="block text-xs font-semibold text-fg-secondary">
              {copy.phoneLabel}
            </label>
            <input id="auth-5"
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+8801711000000"
              className="mt-1 w-full rounded-md border border-border-subtle bg-bg-canvas px-3 py-2 font-mono text-sm text-fg-primary"
            />
          </div>
          <div>
            <label htmlFor="auth-6" className="block text-xs font-semibold text-fg-secondary">
              {copy.passwordLabel}
            </label>
            <input id="auth-6"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('At least 8 characters', 'কমপক্ষে ৮ অক্ষর')}
              className="mt-1 w-full rounded-md border border-border-subtle bg-bg-canvas px-3 py-2 text-sm text-fg-primary"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-brand-primary px-4 py-2.5 text-sm font-semibold text-fg-on-accent transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {copy.signUpButton}
          </button>

          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => setMode('signin')}
              className="text-xs font-semibold text-brand-primary hover:underline"
            >
              {copy.switchToSignIn}
            </button>
          </div>
        </form>
      )}

      {mode === 'otp' && (
        <form onSubmit={handleVerifyOtpSubmit} className="mt-5 space-y-4">
          <div className="rounded-md border border-border-subtle bg-bg-elevated p-3 font-mono text-xs text-fg-secondary">
            {t('Reference', 'রেফারেন্স')}: <span className="font-bold text-fg-primary">{referenceId}</span>
          </div>
          <div>
            <label htmlFor="auth-7" className="block text-xs font-semibold text-fg-secondary">
              {copy.otpCodeLabel}
            </label>
            <input id="auth-7"
              type="text"
              required
              maxLength={6}
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              placeholder="654321"
              className="mt-1 w-full rounded-md border border-border-subtle bg-bg-canvas px-3 py-2 text-center font-mono text-lg tracking-widest text-fg-primary"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-brand-primary px-4 py-2.5 text-sm font-semibold text-fg-on-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            {copy.verifyOtpButton}
          </button>
        </form>
      )}

      {(mode === 'forgot' || mode === 'reset') && (
        <form
          onSubmit={handleRecoverySubmit}
          className="mt-5 space-y-4"
        >
          <div>
            <label htmlFor="auth-8" className="block text-xs font-semibold text-fg-secondary">
              {copy.emailOrPhoneLabel}
            </label>
            <input id="auth-8"
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="mt-1 w-full rounded-md border border-border-subtle bg-bg-canvas px-3 py-2 text-sm text-fg-primary"
            />
          </div>
          {mode === 'reset' && (
            <>
              <div>
                <label htmlFor="auth-9" className="block text-xs font-semibold text-fg-secondary">
                  {copy.otpCodeLabel}
                </label>
                <input id="auth-9"
                  type="text"
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder={t('6-digit code', '৬ সংখ্যার কোড')}
                  className="mt-1 w-full rounded-md border border-border-subtle bg-bg-canvas px-3 py-2 font-mono text-sm text-fg-primary"
                />
              </div>
              <div>
                <label htmlFor="auth-10" className="block text-xs font-semibold text-fg-secondary">
                  {t('New password', 'নতুন পাসওয়ার্ড')}
                </label>
                <input id="auth-10"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 w-full rounded-md border border-border-subtle bg-bg-canvas px-3 py-2 text-sm text-fg-primary"
                />
              </div>
            </>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-brand-primary px-4 py-2.5 text-sm font-semibold text-fg-on-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            {mode === 'forgot' ? t('Send code', 'কোড পাঠান') : t('Change password', 'পাসওয়ার্ড বদলান')}
          </button>
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => setMode('signin')}
              className="text-xs font-semibold text-brand-primary hover:underline"
            >
              {copy.switchToSignIn}
            </button>
          </div>
        </form>
      )}

      <div className="mt-5 rounded-md border border-border-subtle bg-bg-elevated p-3 text-xs text-fg-muted">
        {copy.inMemoryTokenNotice}
      </div>
    </div>
  );

  if (!isModal) {
    return containerContent;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={copy.signInTitle}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-bg-inverse/75 p-4 backdrop-blur-xs"
    >
      {containerContent}
    </div>
  );
}
