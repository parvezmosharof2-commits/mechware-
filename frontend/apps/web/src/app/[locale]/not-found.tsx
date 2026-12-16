import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { localePath } from '../../lib/product-ui';

/** Any address the site does not know: shown inside the normal header and footer, in the visitor's language. */
export default async function NotFound() {
  const t = await getTranslations('NotFound');
  const locale = await getLocale();
  const button = 'inline-flex h-11 items-center rounded-md px-5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2';
  return (
    <main id="main" className="mx-auto max-w-2xl px-4 py-16 text-center">
      <p className="font-mono text-sm font-semibold text-accent">404</p>
      <h1 className="mt-2 font-display text-2xl font-bold text-text">{t('title')}</h1>
      <p className="mt-3 text-text-muted">{t('body')}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link href={localePath(locale, '/')} className={`${button} bg-accent text-accent-fg hover:bg-accent-hover`}>
          {t('home')}
        </Link>
        <Link href={localePath(locale, '/search')} className={`${button} border border-surface-border text-text hover:bg-bg-subtle`}>
          {t('search')}
        </Link>
      </div>
    </main>
  );
}
