import Link from 'next/link';
import { ArrowRight, Menu, X } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { BrandLockup } from './BrandLockup';
import { DismissibleDetails } from './DismissibleDetails';
import { HeaderAutoHide } from './HeaderAutoHide';
import { LanguageSwitch } from './LanguageSwitch';

/** The sections of the company profile page the header links to (each is an element id on that page). */
export const PROFILE_SECTIONS = ['about', 'services', 'projects', 'clients', 'scada', 'contact'] as const;

const NAV_LINK =
  'rounded-md px-3 py-2 text-sm font-semibold text-text-muted transition-colors hover:bg-bg-subtle hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
const QUOTE =
  'inline-flex items-center justify-center gap-2 rounded-md bg-accent font-semibold text-accent-fg shadow-sm transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2';

/**
 * The company profile's own header: the MW logo with the name and tagline, the page's sections, the language switch and
 * "Request a quote". No shop search, categories, cart or account here; the parts store stays one link away. Server
 * component; only the phone menu (a <details>) and the slide-away on phones run in the browser.
 */
export async function ProfileHeader({ locale, current }: { locale: 'en' | 'bn'; current: string }) {
  const [t, tl] = await Promise.all([getTranslations('CompanyProfile.nav'), getTranslations('Layout')]);
  const prefix = locale === 'bn' ? '/bn' : '';

  return (
    <header
      data-site-header
      className="group/hdr sticky top-0 z-30 bg-surface shadow-sm transition-transform duration-300 ease-out motion-reduce:transition-none max-md:data-[hidden]:-translate-y-full"
    >
      <HeaderAutoHide />
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-accent-fg">
        {tl('skipToContent')}
      </a>
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 lg:h-[72px]">
        <a href="#main" className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
          <BrandLockup priority />
        </a>

        <nav aria-label={t('label')} className="mx-auto max-lg:hidden">
          <ul className="flex items-center gap-0.5 xl:gap-1">
            {PROFILE_SECTIONS.map((k) => (
              <li key={k}>
                <a href={`#${k}`} className={NAV_LINK}>{t(k)}</a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          <div className="max-sm:hidden">
            <LanguageSwitch locale={locale} label={tl('language')} current={current} />
          </div>
          <Link prefetch={false} href={`${prefix}/search`} className={`${NAV_LINK} max-xl:hidden`}>{t('store')}</Link>
          <Link prefetch={false} href={`${prefix}/request-quote`} className={`${QUOTE} h-10 px-4 text-sm max-sm:hidden`}>
            {t('quote')}
          </Link>
          <DismissibleDetails className="group lg:hidden">
            <summary
              aria-label={t('menu')}
              className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-md border border-surface-border bg-bg-subtle text-text hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden"
            >
              <Menu aria-hidden className="h-5 w-5 group-open:hidden" />
              <X aria-hidden className="hidden h-5 w-5 group-open:block" />
            </summary>
            <div className="absolute inset-x-0 top-full z-40 max-h-[80vh] overflow-y-auto border-b border-surface-border bg-surface p-4 shadow-lg">
              <nav aria-label={t('label')}>
                <ul className="grid grid-cols-2 gap-1">
                  {PROFILE_SECTIONS.map((k) => (
                    <li key={k}>
                      <a href={`#${k}`} className="flex min-h-11 items-center rounded-md px-3 text-base font-semibold text-text hover:bg-bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                        {t(k)}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
              <div className="mt-3 flex items-center justify-between gap-3 border-t border-surface-border pt-3">
                <LanguageSwitch locale={locale} label={tl('language')} current={current} />
                <Link prefetch={false} href={`${prefix}/search`} className="flex min-h-11 items-center px-2 text-sm font-semibold text-text-muted hover:text-text">{t('store')}</Link>
              </div>
              <Link prefetch={false} href={`${prefix}/request-quote`} className={`${QUOTE} mt-3 min-h-12 w-full px-4`}>
                {t('quote')}
                <ArrowRight aria-hidden className="h-4 w-4" />
              </Link>
            </div>
          </DismissibleDetails>
        </div>
      </div>
      <div aria-hidden className="h-0.5 bg-mw-navy" />
      <div aria-hidden className="mt-0.5 h-px bg-mw-teal" />
    </header>
  );
}
