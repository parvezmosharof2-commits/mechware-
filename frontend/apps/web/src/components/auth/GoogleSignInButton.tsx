'use client';

import * as React from 'react';
import { GSI_SCRIPT_SRC, googleText, gsiButtonWidth } from '../../lib/google-signin';

/** The part of Google Identity Services this page uses (https://developers.google.com/identity/gsi/web/reference/js-reference). */
interface GsiId {
  initialize(options: {
    client_id: string;
    callback: (response: unknown) => void;
    ux_mode: 'popup';
    auto_select: boolean;
    cancel_on_tap_outside: boolean;
    context: 'signin';
    itp_support: boolean;
  }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
}

declare global {
  interface Window {
    google?: { accounts?: { id?: GsiId } };
  }
}

const LOAD_TIMEOUT_MS = 15000;
let scriptPromise: Promise<GsiId> | null = null;
let initializedFor: string | null = null;
/** The mounted button's handler. GIS is initialised once per page; its callback forwards here, so an unmounted screen gets nothing. */
let activeHandler: ((response: unknown) => void) | null = null;

/**
 * Loads Google's script once, only when the sign-in screen asks for it. A script added from our own (nonced) code is
 * trusted under the CSP's 'strict-dynamic'; nothing else from Google can run.
 */
function loadGsi(locale: 'en' | 'bn'): Promise<GsiId> {
  const ready = () => window.google?.accounts?.id;
  const existing = ready();
  if (existing) return Promise.resolve(existing);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<GsiId>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      window.clearTimeout(timer);
      script.remove();
      scriptPromise = null; // a later visit may try again
      reject(new Error('Google sign-in script did not load'));
    };
    const timer = window.setTimeout(fail, LOAD_TIMEOUT_MS);
    script.src = `${GSI_SCRIPT_SRC}?hl=${locale}`; // hl: the language of Google's own button and popup
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timer);
      const id = ready();
      if (id) resolve(id);
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export interface GoogleSignInButtonProps {
  /** Null when no OAuth client is configured: the button is shown disabled, as before, and no script is loaded. */
  clientId: string | null;
  locale: 'en' | 'bn';
  label: string;
  /** Receives Google's callback response; the caller extracts and sends the credential. */
  onCredential: (response: unknown) => void;
}

const FALLBACK_CLASS =
  'flex min-h-[44px] w-full items-center justify-center rounded-md border border-border-strong bg-bg-elevated px-4 py-2 text-sm font-semibold text-fg-primary disabled:cursor-not-allowed disabled:opacity-60';

export function GoogleSignInButton({ clientId, locale, label, onCredential }: GoogleSignInButtonProps) {
  const [status, setStatus] = React.useState<'loading' | 'ready' | 'failed'>('loading');
  const boxRef = React.useRef<HTMLDivElement>(null);
  const targetRef = React.useRef<HTMLDivElement>(null);
  const onCredentialRef = React.useRef(onCredential);
  React.useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);
  const failedId = React.useId();

  const pageLocale = React.useRef(locale); // only the first load picks the script language; a language switch is a new page
  React.useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    const handler = (response: unknown) => onCredentialRef.current(response);
    activeHandler = handler;
    loadGsi(pageLocale.current).then(
      (gsi) => {
        if (cancelled) return;
        if (initializedFor !== clientId) {
          gsi.initialize({
            client_id: clientId,
            callback: (response) => activeHandler?.(response),
            ux_mode: 'popup',
            auto_select: false,
            cancel_on_tap_outside: true,
            context: 'signin',
            itp_support: true
          });
          initializedFor = clientId;
        }
        setStatus('ready');
      },
      () => {
        if (!cancelled) setStatus('failed');
      }
    );
    return () => {
      cancelled = true;
      if (activeHandler === handler) activeHandler = null;
    };
  }, [clientId]);

  React.useEffect(() => {
    const target = targetRef.current;
    const gsi = window.google?.accounts?.id;
    if (status !== 'ready' || !target || !gsi) return;
    target.replaceChildren();
    gsi.renderButton(target, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'signin_with',
      shape: 'rectangular',
      logo_alignment: 'left',
      width: gsiButtonWidth(boxRef.current?.clientWidth ?? 0),
      locale
    });
  }, [status, locale]);

  if (!clientId) {
    return (
      <button type="button" disabled title={googleText('notConfigured', locale)} className={FALLBACK_CLASS}>
        {label}
      </button>
    );
  }

  return (
    <div ref={boxRef} className="w-full">
      {status !== 'ready' && (
        <button
          type="button"
          disabled
          aria-busy={status === 'loading'}
          aria-describedby={status === 'failed' ? failedId : undefined}
          title={status === 'loading' ? googleText('loading', locale) : undefined}
          className={FALLBACK_CLASS}
        >
          {label}
        </button>
      )}
      {/* Google renders its own button (an iframe titled by Google) here; the height is reserved so nothing jumps. */}
      <div ref={targetRef} hidden={status !== 'ready'} className="flex min-h-[44px] w-full items-center justify-center" />
      {status === 'failed' && (
        <p id={failedId} className="mt-2 text-xs text-fg-secondary">
          {googleText('scriptFailed', locale)}
        </p>
      )}
    </div>
  );
}
