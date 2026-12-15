import Link from 'next/link';
import { headers } from 'next/headers';
import { getLocale, getTranslations } from 'next-intl/server';
import { contactEnv, contactLines, isProfilePath } from '../../lib/company-profile';
import { BrandLockup } from './BrandLockup';
import { ContactLines } from './ContactLines';

const LEGAL = [
  ['terms', '/legal/terms'],
  ['privacy', '/legal/privacy'],
  ['cookies', '/legal/cookies'],
  ['returns', '/legal/returns'],
  ['shipping', '/legal/shipping'],
  ['credit', '/legal/credit'],
  ['quoteTerms', '/legal/quote-terms']
] as const;

export async function SiteFooter() {
  const [locale, t, tp] = await Promise.all([getLocale(), getTranslations('Layout'), getTranslations('CompanyProfile')]);
  const prefix = locale === 'bn' ? '/bn' : '';
  // Phone, e-mail and address come from NEXT_PUBLIC_CONTACT_* (kept out of the repository); empty values are hidden.
  const contact = contactLines(contactEnv(), locale);
  const contactLabels = { phone: tp('contact.phone'), email: tp('contact.email'), address: tp('contact.address'), linkedin: tp('contact.linkedin') };
  const link = 'text-sm text-text-muted hover:text-text hover:underline';
  // The company profile ends on its dark contact band; a gap above the footer would leave a stray white strip there.
  const flush = isProfilePath((await headers()).get('x-mw-url') ?? '/');

  return (
    <footer className={`${flush ? '' : 'mt-16 '}border-t border-surface-border bg-bg-subtle`}>
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <BrandLockup size="lg" />
          <p className="mt-2 text-sm text-text-muted">{t('footerTagline')}</p>
        </div>
        <nav aria-label={t('legalNav')}>
          <h2 className="text-sm font-semibold text-text">{t('legalHeading')}</h2>
          <ul className="mt-3 space-y-2">
            {LEGAL.map(([key, href]) => (
              <li key={key}><Link prefetch={false} href={`${prefix}${href}`} className={link}>{t(`legal.${key}`)}</Link></li>
            ))}
          </ul>
        </nav>
        <nav aria-label={t('helpNav')}>
          <h2 className="text-sm font-semibold text-text">{t('helpHeading')}</h2>
          <ul className="mt-3 space-y-2">
            <li><Link prefetch={false} href={`${prefix}/help`} className={link}>{t('helpCentre')}</Link></li>
            <li><Link prefetch={false} href={`${prefix}/search`} className={link}>{t('browseParts')}</Link></li>
          </ul>
        </nav>
        <div>
          <h2 className="text-sm font-semibold text-text">{t('contactHeading')}</h2>
          <div className="mt-3">
            {contact.length > 0 ? (
              <ContactLines lines={contact} labels={contactLabels} />
            ) : (
              <p className="text-sm text-text-muted">{t('contactPlaceholder')}</p>
            )}
          </div>
          <p className="mt-3">
            <Link prefetch={false} href={`${prefix}/company-profile`} className={`${link} font-semibold`}>{tp('footerLink')}</Link>
          </p>
        </div>
      </div>
      <div className="border-t border-surface-border px-4 py-4 text-center text-xs text-text-muted">
        {t('copyright', { year: new Date().getFullYear() })}
      </div>
    </footer>
  );
}
