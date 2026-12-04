'use client';

import * as React from 'react';
import { defaultTokenVault } from '@mechware/api-client';

export interface HeaderAccountMenuProps {
  locale?: 'en' | 'bn';
  user?: {
    fullName: string;
    email: string;
    roles: string[];
    twoFactorEnabled: boolean;
  } | null;
  onOpenSignInModal?: () => void;
  onSignOut?: () => void;
}

export function HeaderAccountMenu({
  locale = 'en',
  user,
  onOpenSignInModal,
  onSignOut
}: HeaderAccountMenuProps) {
  const [open, setOpen] = React.useState(false);
  const box = React.useRef<HTMLDivElement>(null);

  // Close on a click outside, on Escape (focus goes back to the button) and when a link in the menu is chosen.
  React.useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (box.current && e.target instanceof Node && !box.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!user) {
    return (
      <button
        type="button"
        onClick={onOpenSignInModal}
        className="shrink-0 whitespace-nowrap rounded-md bg-brand-primary px-2 py-2 min-[350px]:px-2.5 text-xs font-semibold text-fg-on-accent transition-colors hover:bg-brand-primary-hover min-[380px]:px-3 sm:px-4"
      >
        {locale === 'bn' ? 'সাইন ইন' : 'Sign in'}
      </button>
    );
  }

  const handleSignOutClick = () => {
    defaultTokenVault.clear();
    setOpen(false);
    if (onSignOut) {
      onSignOut();
    }
  };

  return (
    <div ref={box} className="relative inline-block min-w-0 max-w-full text-left">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
        className="flex max-w-full items-center gap-2 rounded-md border border-border-subtle bg-bg-surface px-3 py-2 text-xs font-semibold text-fg-primary hover:bg-bg-elevated"
      >
        <span className="inline-block h-2 w-2 rounded-full bg-state-success" />
        <span className="min-w-0 max-w-[6rem] truncate sm:max-w-none">{user.fullName}</span>
        <span className="hidden rounded-sm bg-bg-surface px-1.5 sm:inline py-0.5 font-mono text-xs text-brand-accent">
          {user.roles[0] ?? 'buyer'}
        </span>
      </button>

      {open && (
        <div
          role="menu"
          onClick={(e) => { if (e.target instanceof Element && e.target.closest('a')) setOpen(false); }}
          className="absolute right-0 z-40 mt-2 w-72 rounded-md border border-border-subtle bg-bg-surface p-4 text-xs text-fg-primary shadow-lg"
        >
          <div className="border-b border-border-subtle pb-3">
            <div className="font-semibold text-fg-primary">{user.fullName}</div>
            <div className="font-mono text-fg-muted">{user.email}</div>
            <div className="mt-2 flex flex-wrap gap-1">
              {user.roles.map((r) => (
                <span
                  key={r}
                  className="rounded-sm border border-border-subtle bg-bg-surface px-2 py-0.5 font-mono text-brand-accent"
                >
                  {r}
                </span>
              ))}
              {user.twoFactorEnabled && (
                <span className="rounded-sm border border-state-success bg-bg-elevated px-2 py-0.5 font-mono text-state-success">
                  {locale === 'bn' ? 'দুই ধাপে সাইন ইন চালু' : 'Two-step login is on'}
                </span>
              )}
            </div>
          </div>

          <div className="py-2 space-y-1">
            <a
              href={locale === 'bn' ? '/bn/account/orders' : '/account/orders'}
              className="block rounded-sm px-2 py-1.5 text-fg-secondary hover:bg-bg-elevated hover:text-fg-primary"
            >
              {locale === 'bn' ? 'আমার অর্ডার' : 'My orders'}
            </a>
            <a
              href={locale === 'bn' ? '/bn/account/returns' : '/account/returns'}
              className="block rounded-sm px-2 py-1.5 text-fg-secondary hover:bg-bg-elevated hover:text-fg-primary"
            >
              {locale === 'bn' ? 'আমার রিটার্ন' : 'My returns'}
            </a>
            <a
              href={`/${locale}/account/addresses`}
              className="block rounded-sm px-2 py-1.5 text-fg-secondary hover:bg-bg-elevated hover:text-fg-primary"
            >
              {locale === 'bn' ? 'সেভ করা ঠিকানা' : 'Saved addresses'}
            </a>
            <a
              href={`/${locale}/account/company`}
              className="block rounded-sm px-2 py-1.5 text-fg-secondary hover:bg-bg-elevated hover:text-fg-primary"
            >
              {locale === 'bn' ? 'কোম্পানি অ্যাকাউন্ট' : 'Company account'}
            </a>
            <button
              type="button"
              onClick={handleSignOutClick}
              className="w-full rounded-sm px-2 py-1.5 text-left font-semibold text-state-danger hover:bg-bg-elevated"
            >
              {locale === 'bn' ? 'সাইন আউট' : 'Sign out'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
