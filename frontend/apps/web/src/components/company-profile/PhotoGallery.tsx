'use client';

import { useCallback, useState } from 'react';
import dynamic from 'next/dynamic';
import { Maximize2 } from 'lucide-react';
import { PHOTO_H, PHOTO_W, type Photo, type PhotoGroup, photoSrc } from '../../lib/company-profile-media';
import { formatCount } from '../../lib/company-profile';
import type { LightboxLabels } from './PhotoLightbox';
import { type Limits, ShowMoreButton, type ShowMoreLabels, extraClass, firstRevealedRank } from './ShowMore';
import styles from './company-profile.module.css';

/** Thumbnails shown before "show all": 8 on phones, 12 from 640 px. */
const LIMITS: Limits = { narrow: 8, wide: 12 };
const LIST_ID = 'gallery-list';

const PhotoLightbox = dynamic(() => import('./PhotoLightbox'), { ssr: false });

export type GalleryLabels = {
  filterLabel: string;
  chips: { key: PhotoGroup | 'all'; label: string; count: string }[];
  showing: Record<string, string>;
  open: string;
  lightbox: LightboxLabels;
  more: ShowMoreLabels;
};

/** Filterable photo grid. Clicking a photo opens the (lazy-loaded) lightbox on the filtered list. */
export function PhotoGallery({ photos, alts, labels, locale, scrollToId }: { photos: Photo[]; alts: Record<string, string>; labels: GalleryLabels; locale: string; scrollToId: string }) {
  const [filter, setFilter] = useState<PhotoGroup | 'all'>('all');
  const [open, setOpen] = useState<number | null>(null);
  const [pass, setPass] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const shown = filter === 'all' ? photos : photos.filter((p) => p.group === filter);
  const close = useCallback(() => setOpen(null), []);
  const items = shown.map((p) => ({ id: p.id, alt: alts[p.id] ?? '' }));

  const toggle = () => {
    if (expanded) {
      setExpanded(false);
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.getElementById(scrollToId)?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      return;
    }
    setExpanded(true);
    const rank = firstRevealedRank(LIMITS);
    // Wait for the revealed thumbnails to be laid out, then move focus to the first new one.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`#${LIST_ID} [data-rank="${rank}"] button`)?.focus());
  };

  return (
    <div>
      <div role="group" aria-label={labels.filterLabel} className="flex flex-wrap gap-2">
        {labels.chips.map((c) => {
          const active = c.key === filter;
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={active}
              onClick={() => {
                if (c.key === filter) return;
                setFilter(c.key);
                setExpanded(false);
                setPass((n) => n + 1);
              }}
              className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors duration-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring ${
                active ? 'border-primary bg-primary text-primary-fg' : 'border-surface-border bg-surface text-text hover:border-primary'
              }`}
            >
              {c.label}
              <span className={`rounded-full px-2 py-0.5 text-xs ${active ? 'bg-white/20' : 'bg-bg-muted text-text-muted'}`}>{c.count}</span>
            </button>
          );
        })}
      </div>
      <p aria-live="polite" className="mt-3 text-sm text-text-muted">{labels.showing[filter]}</p>

      <ul key={pass} id={LIST_ID} className={`${styles.galleryGrid} mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4`}>
        {shown.map((p, i) => {
          const alt = alts[p.id] ?? '';
          return (
            <li key={p.id} data-rank={i} className={`${styles.galleryItem} ${extraClass(i, LIMITS, expanded)}`} style={{ '--i': i % 8 } as React.CSSProperties}>
              <button type="button" aria-label={labels.open.replace('{name}', alt)} onClick={() => setOpen(i)} className={`${styles.thumb} group relative block w-full overflow-hidden rounded-xl border border-surface-border bg-bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photoSrc(p.id, 'sm')} alt="" width={PHOTO_W.sm} height={PHOTO_H.sm} loading="lazy" decoding="async" className="aspect-[8/5] w-full object-cover" style={p.pos ? { objectPosition: p.pos } : undefined} />
                <span aria-hidden className={styles.thumbCaption}>
                  <span className="line-clamp-2 text-start text-xs font-semibold leading-snug text-white md:text-sm">{alt}</span>
                  <Maximize2 className="h-4 w-4 shrink-0 text-white" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <ShowMoreButton total={shown.length} limits={LIMITS} expanded={expanded} onToggle={toggle} controls={LIST_ID} label={labels.more} countText={formatCount(shown.length, locale)} />

      {open !== null && <PhotoLightbox items={items} index={Math.min(open, items.length - 1)} onIndex={setOpen} onClose={close} labels={labels.lightbox} />}
    </div>
  );
}
