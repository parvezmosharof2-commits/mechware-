import type { TimelineYear } from '../../lib/company-profile-cases';
import { formatCount } from '../../lib/company-profile';
import styles from './company-profile.module.css';

export type TimelineLabels = { projectsIn: (year: string, count: number) => string; goTo: (name: string) => string };

/**
 * Timeline drawn on scroll: the line draws itself, the year markers pop in one after another, then each project dot
 * (a link to its card). Server-rendered; the reveal is CSS driven by the page's RevealOnScroll (data-reveal / data-shown),
 * so without JavaScript or with reduced motion everything is simply there.
 */
export function CaseTimeline({ years, names, locale, labels }: { years: TimelineYear[]; names: Record<string, string>; locale: string; labels: TimelineLabels }) {
  if (years.length === 0) return null;
  return (
    <div data-reveal className={styles.tl}>
      <span aria-hidden className={styles.tlLine} />
      <ol className={styles.tlList} style={{ '--n': years.length } as React.CSSProperties}>
        {years.map((y, i) => (
          <li key={y.year} className={styles.tlYear} style={{ '--i': i } as React.CSSProperties}>
            <span aria-hidden className={styles.tlMarker}>
              {formatCount(y.year, locale).replace(/[,،]/g, '')}
            </span>
            <p className="mt-1 text-sm font-semibold text-text">{labels.projectsIn(formatCount(y.year, locale).replace(/[,،]/g, ''), y.keys.length)}</p>
            <ul className={styles.tlDots}>
              {y.keys.map((k, j) => (
                <li key={k} style={{ '--j': j } as React.CSSProperties}>
                  <a href={`#case-${k}`} className={styles.tlDot} aria-label={labels.goTo(names[k] ?? k)} title={names[k]}>
                    <span aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}
