import Link from 'next/link';
import { cookies, headers } from 'next/headers';
import { getLocale, getTranslations } from 'next-intl/server';
import { topCategories } from '../../lib/storefront-server';
import { LanguageSwitch } from './LanguageSwitch';
import { HeaderAccount } from './HeaderAccount';
import { HeaderCart } from './HeaderCart';
import { BrandLockup } from './BrandLockup';
import { DismissibleDetails } from './DismissibleDetails';
import { HeaderTone } from './HeaderTone';
import { HeaderAutoHide } from './HeaderAutoHide';

export function SearchForm({ locale, placeholder, label, button, id, large }: {
  locale: 'en' | 'bn';
  placeholder: string;
  label: string;
  button: string;
  id: string;
  large?: boolean;
}) {
  // A plain GET form: it works before (and without) JavaScript.
  return (
    <form action={locale === 'bn' ? '/bn/search' : '/search'} method="get" role="search" aria-label={label} className="flex w-full">
      <label htmlFor={id} className="sr-only">{label}</label>
      <input
        id={id}
        name="q"
        type="search"
        autoComplete="off"
        placeholder={placeholder}
        className={`min-w-0 flex-1 rounded-l-full border-2 border-r-0 border-accent bg-surface px-4 text-text placeholder:text-text-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent ${large ? 'h-14 text-base' : 'h-10 text-sm'}`}
      />
      <button
        type="submit"
        className={`rounded-r-full bg-accent px-5 font-semibold text-accent-fg transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg ${large ? 'h-14 px-6 text-base' : 'h-10 text-sm'}`}
      >
        {button}
      </button>
    </form>
  );
}

/** Server component: only the account menu is a client island. */
export async function SiteHeader() {
  const [locale, t, categories] = await Promise.all([getLocale(), getTranslations('Layout'), topCategories()]);
  const loc: 'en' | 'bn' = locale === 'bn' ? 'bn' : 'en';
  const prefix = loc === 'bn' ? '/bn' : '';
  const current = (await headers()).get('x-mw-url') ?? '/';
  // UX hint only (no credential): hides the "Sign In" placeholder for a visitor who is signed in until the menu loads.
  const signedIn = (await cookies()).has('mw_session');

  return (
    <header
      data-site-header
      className="group/hdr sticky top-0 z-30 bg-surface/95 backdrop-blur transition-transform duration-300 ease-out motion-reduce:transition-none max-md:data-[hidden]:-translate-y-full"
    >
      <HeaderTone />
      <HeaderAutoHide />
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-accent-fg">
        {t('skipToContent')}
      </a>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-1 md:gap-y-2 md:py-1.5">
        <Link prefetch={false} href={prefix || '/'} className="order-1 shrink-0">
          <BrandLockup size="text" />
        </Link>

        <div className="order-3 w-full md:order-2 md:max-w-xl md:flex-1">
          <SearchForm locale={loc} id="header-search" placeholder={t('searchPlaceholder')} label={t('searchLabelHeader')} button={t('searchButton')} />
        </div>

        <div className="order-4 flex w-full items-center gap-2 md:order-3 md:w-auto">
          <DismissibleDetails className="group relative">
            <summary className="flex h-9 md:h-10 cursor-pointer list-none items-center gap-1 rounded-md border border-surface-border bg-bg-subtle px-3 text-sm font-semibold text-text hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
              {t('categories')}
              <span aria-hidden className="text-xs text-text-muted transition-transform group-open:rotate-180">▾</span>
            </summary>
            <nav aria-label={t('categories')} className="absolute right-0 z-40 mt-2 max-h-[70vh] w-72 overflow-y-auto rounded-md border border-surface-border bg-bg-subtle p-2 shadow-lg md:left-0 md:right-auto">
              <ul>
                {categories.map((c) => (
                  <li key={c.id}>
                    <Link prefetch={false} href={`${prefix}/search?category=${encodeURIComponent(c.slug)}`} className="block rounded-sm px-3 py-2 text-sm text-text hover:bg-surface">
                      {loc === 'bn' && c.nameBn.trim() ? c.nameBn : c.nameEn}
                    </Link>
                  </li>
                ))}
                {categories.length === 0 && <li className="px-3 py-2 text-sm text-text-muted">{t('categoriesUnavailable')}</li>}
              </ul>
            </nav>
          </DismissibleDetails>
          <Link prefetch={false} href={`${prefix}/quick-order`} className="flex h-9 md:h-10 items-center rounded-md border border-surface-border bg-bg-subtle px-3 text-sm font-semibold text-text hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            {t('quickOrder')}
          </Link>
          <div className="ml-auto md:ml-0">
            <LanguageSwitch locale={loc} label={t('language')} current={current} />
          </div>
        </div>

        <div className="order-2 ml-auto flex min-w-0 flex-1 items-center justify-end gap-1.5 md:order-4 md:ml-0 md:flex-none md:gap-2">
          <HeaderCart locale={loc} />
          <HeaderAccount locale={loc} initialSignedIn={signedIn} />
        </div>
      </div>
      <div aria-hidden className="h-0.5 bg-[#0B2545]" />
      <div aria-hidden className="mt-0.5 h-px bg-[#1F6F78]" />
    </header>
  );
}
