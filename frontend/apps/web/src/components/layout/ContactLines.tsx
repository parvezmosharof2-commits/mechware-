import { Linkedin, Mail, MapPin, Phone } from 'lucide-react';
import type { ContactLine } from '../../lib/company-profile';

const ICONS = { phone: Phone, email: Mail, address: MapPin, linkedin: Linkedin } as const;

/** Contact lines from the environment (see contactEnv). Labels are visually hidden in the compact footer variant. */
export function ContactLines({
  lines,
  labels,
  variant = 'footer'
}: {
  lines: ContactLine[];
  labels: Record<ContactLine['kind'], string>;
  variant?: 'footer' | 'page';
}) {
  const page = variant === 'page';
  return (
    <ul className={page ? 'space-y-4' : 'space-y-2'}>
      {lines.map((l) => {
        const Icon = ICONS[l.kind];
        const external = l.kind === 'linkedin';
        return (
          <li key={l.kind} className="flex items-start gap-3">
            <Icon aria-hidden className={page ? 'mt-0.5 h-5 w-5 shrink-0 text-mw-teal-glow' : 'mt-0.5 h-4 w-4 shrink-0 text-text-muted'} />
            <span className="min-w-0">
              <span className={page ? 'block text-xs font-semibold uppercase tracking-wider text-white/70' : 'sr-only'}>{labels[l.kind]}</span>
              {l.href ? (
                <a
                  href={l.href}
                  {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  className={
                    page
                      ? 'break-words font-semibold text-white underline-offset-4 hover:underline'
                      : 'break-words text-sm text-text-muted hover:text-text hover:underline'
                  }
                >
                  {l.text}
                </a>
              ) : (
                <span className={page ? 'block whitespace-pre-line font-semibold text-white' : 'block whitespace-pre-line text-sm text-text-muted'}>{l.text}</span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
