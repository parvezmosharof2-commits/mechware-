'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { BadgeCheck, Play } from 'lucide-react';
import type { CaseDialogLabels, CaseView } from './CaseDialog';
import { formatCount } from '../../lib/company-profile';
import { useProjectFilterState } from './motion';
import { type Limits, ShowMoreButton, type ShowMoreLabels, extraClass, firstRevealedRank } from './ShowMore';
import styles from './company-profile.module.css';

/** Cards shown before "show all": 6 on phones, 9 (3 rows of 3) from 640 px. */
const LIMITS: Limits = { narrow: 6, wide: 9 };
const LIST_ID = 'case-list';

const CaseDialog = dynamic(() => import('./CaseDialog'), { ssr: false });

export type CaseCardLabels = { madeInBd: string; video: string; client: string; industry: string; technology: string; open: string };

/**
 * The project cards. Each card is one button (the title) stretched over the whole card; it opens the case study dialog,
 * which is loaded on first use (next/dynamic), so the page does not pay for it until someone asks.
 */
export function CaseCards({ cases, labels, dialog, more, locale, scrollToId }: { cases: CaseView[]; labels: CaseCardLabels; dialog: CaseDialogLabels; more: ShowMoreLabels; locale: string; scrollToId: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const { filter, sector } = useProjectFilterState();
  // Any filter change collapses the list again (state reset during render, so there is no flash of the old list).
  const filterKey = `${filter}|${sector}`;
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  const [seenKey, setSeenKey] = useState(filterKey);
  if (seenKey !== filterKey) {
    setSeenKey(filterKey);
    setExpandedFor(null);
  }
  const expanded = expandedFor === filterKey;
  const ranks = new Map<string, number>();
  for (const c of cases) if ((filter === 'all' || c.tech === filter) && (sector === 'all' || c.sector === sector)) ranks.set(c.key, ranks.size);
  const total = ranks.size;

  // A link to a card the limit hides (the timeline dots) opens the whole list first.
  useEffect(() => {
    const reveal = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const target = id.startsWith('case-') ? document.getElementById(id) : null;
      if (target && document.getElementById(LIST_ID)?.contains(target) && target.offsetParent === null) setExpandedFor('all|all');
    };
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, []);

  const toggle = () => {
    if (expanded) {
      setExpandedFor(null);
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.getElementById(scrollToId)?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      return;
    }
    setExpandedFor(filterKey);
    const rank = firstRevealedRank(LIMITS);
    // Wait for the revealed cards to be laid out, then move focus to the first new one.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`#${LIST_ID} [data-rank="${rank}"] button`)?.focus());
  };

  return (
    <>
      <ul id={LIST_ID} className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cases.map((c, i) => (
          <li
            key={c.key}
            id={`case-${c.key}`}
            data-rank={ranks.get(c.key)}
            data-tech={c.tech}
            data-sector={c.sector}
            className={`${styles.lift} ${styles.caseCard} ${extraClass(ranks.get(c.key) ?? 0, LIMITS, expanded)} relative flex scroll-mt-28 flex-col overflow-hidden rounded-xl border border-surface-border bg-surface shadow-sm hover:shadow-md`}
          >
            <div className={styles.cardMedia}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={c.cover.sm} alt={c.cover.alt} width={640} height={400} loading="lazy" decoding="async" className={styles.zoomIn} style={c.cover.pos ? { objectPosition: c.cover.pos } : undefined} />
              {c.video && (
                <span className="absolute bottom-2 end-2 inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-xs font-semibold text-white">
                  <Play aria-hidden className="h-3 w-3 fill-current" />
                  {labels.video}
                </span>
              )}
            </div>
            <div className="flex flex-1 flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <span className="font-mono text-xs font-semibold text-text-muted">
                  {c.number}
                  {c.year ? ` · ${c.year}` : ''}
                </span>
                {c.madeInBd && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-mw-green/10 px-2.5 py-1 text-xs font-semibold text-mw-green-dark">
                    <BadgeCheck aria-hidden className="h-3.5 w-3.5" />
                    {labels.madeInBd}
                  </span>
                )}
              </div>
              <h3 className="mt-3 font-display text-lg font-bold leading-snug text-text">
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={labels.open.replace('{name}', c.title)}
                  onClick={() => setOpen(i)}
                  className="text-start after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus-ring"
                >
                  {c.title}
                </button>
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-text-muted">{c.summary}</p>
              <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-surface-border pt-3 text-sm">
                {c.client && (
                  <>
                    <dt className="text-text-muted">{labels.client}</dt>
                    <dd className="font-semibold text-text">{c.client}</dd>
                  </>
                )}
                <dt className="text-text-muted">{labels.industry}</dt>
                <dd className="text-text">{c.industry}</dd>
                <dt className="text-text-muted">{labels.technology}</dt>
                <dd className="text-text">{c.technology}</dd>
              </dl>
            </div>
          </li>
        ))}
      </ul>
      <ShowMoreButton total={total} limits={LIMITS} expanded={expanded} onToggle={toggle} controls={LIST_ID} label={more} countText={formatCount(total, locale)} />
      {open !== null && <CaseDialog cases={cases} index={Math.min(open, cases.length - 1)} onIndex={setOpen} onClose={close} labels={dialog} />}
    </>
  );
}
