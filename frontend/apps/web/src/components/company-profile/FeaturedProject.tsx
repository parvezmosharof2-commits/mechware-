'use client';

import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { caseSrc, caseVideoSrc } from '../../lib/company-profile-cases';
import type { CasePhoto } from './CaseDialog';
import styles from './company-profile.module.css';

export type FeaturedItem = {
  key: string;
  title: string;
  did: string;
  client?: string;
  industry: string;
  technology: string;
  year?: string;
  madeInBd: boolean;
  hasVideo: boolean;
  photos: CasePhoto[];
};

export type FeaturedLabels = {
  region: string;
  hint: string;
  prev: string;
  next: string;
  counters: string[];
  playClip: string;
  pauseClip: string;
  showPhoto: string;
  photos: string;
  viewCase: string;
  whatWeDid: string;
  madeInBd: string;
  client: string;
  industry: string;
  technology: string;
  year: string;
};

const canMove = () =>
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches && (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData !== true;

/**
 * One big project at a time: photo (or its loop video) on the left, facts on the right. There is no auto-advance
 * (WCAG 2.2.2): the project changes only with the buttons or the Left/Right arrow keys. The loop video plays only while
 * it is on screen and never under reduced motion or Save-Data; it has a pause button.
 */
export function FeaturedProject({ items, labels }: { items: FeaturedItem[]; labels: FeaturedLabels }) {
  const [index, setIndex] = useState(0);
  const [shot, setShot] = useState(0);
  const [motion, setMotion] = useState(false);
  const [wantPlay, setWantPlay] = useState(true);
  const [visible, setVisible] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);

  const item = items[index]!;
  const photo = item.photos[shot] ?? item.photos[0]!;
  const showVideo = motion && item.hasVideo && shot === 0;
  const playing = showVideo && wantPlay && visible;

  useEffect(() => setMotion(canMove()), []);

  useEffect(() => {
    const el = stage.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => setVisible(entries.some((e) => e.isIntersecting)), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    el.muted = true;
    if (playing) void el.play().catch(() => undefined);
    else el.pause();
  }, [playing, index, showVideo]);

  const go = (step: number) => {
    setIndex((i) => (i + step + items.length) % items.length);
    setShot(0);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const rtl = document.documentElement.dir === 'rtl';
    e.preventDefault();
    go((e.key === 'ArrowRight') !== rtl ? 1 : -1);
  };

  const round =
    'inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition-colors duration-base hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

  return (
    <div role="region" aria-roledescription="carousel" aria-label={labels.region} onKeyDown={onKeyDown} className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-6">
      <div ref={stage} className={`${styles.featStage} relative overflow-hidden rounded-2xl`}>
        {showVideo ? (
          <video
            key={item.key}
            ref={video}
            src={caseVideoSrc(item.key)}
            poster={caseSrc(item.photos[0]!.id, 'lg')}
            aria-label={item.title}
            muted
            loop
            playsInline
            preload="metadata"
            className="h-full w-full object-cover"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${item.key}-${photo.id}`}
            src={caseSrc(photo.id, 'lg')}
            alt={photo.alt}
            width={1200}
            height={750}
            decoding="async"
            className={`${styles.featFade} h-full w-full object-cover`}
            style={photo.pos ? { objectPosition: photo.pos } : undefined}
          />
        )}
        {showVideo && (
          <button
            type="button"
            onClick={() => setWantPlay((v) => !v)}
            className="absolute bottom-3 start-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-black/70 px-4 text-sm font-semibold text-white hover:bg-black/85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {playing ? <Pause aria-hidden className="h-4 w-4" /> : <Play aria-hidden className="h-4 w-4 fill-current" />}
            {playing ? labels.pauseClip : labels.playClip}
          </button>
        )}
      </div>

      <div className="flex flex-col rounded-2xl bg-[#0b2545] p-5 text-white md:p-7">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button type="button" aria-label={labels.prev} onClick={() => go(-1)} className={round}>
              <ChevronLeft aria-hidden className="h-5 w-5 rtl:rotate-180" />
            </button>
            <button type="button" aria-label={labels.next} onClick={() => go(1)} className={round}>
              <ChevronRight aria-hidden className="h-5 w-5 rtl:rotate-180" />
            </button>
          </div>
          <span aria-live="polite" className="text-sm text-white/75">{labels.counters[index]}</span>
        </div>
        <p className="sr-only">{labels.hint}</p>

        <div className="mt-5 flex-1">
          {item.madeInBd && (
            <p className="inline-flex items-center gap-1.5 text-sm font-bold uppercase tracking-[0.12em] text-[#F4B48C]">
              <BadgeCheck aria-hidden className="h-4 w-4" />
              {labels.madeInBd}
            </p>
          )}
          <h3 className="mt-1 font-display text-2xl font-extrabold leading-snug md:text-3xl">{item.title}</h3>
          <p className="mt-3 leading-relaxed text-white/90">
            <span className="font-semibold text-[#9FDDE2]">{labels.whatWeDid}: </span>
            {item.did}
          </p>
          <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-white/15 pt-4 text-sm">
            {item.client && (
              <>
                <dt className="text-white/70">{labels.client}</dt>
                <dd className="font-semibold">{item.client}</dd>
              </>
            )}
            <dt className="text-white/70">{labels.industry}</dt>
            <dd>{item.industry}</dd>
            <dt className="text-white/70">{labels.technology}</dt>
            <dd>{item.technology}</dd>
            {item.year && (
              <>
                <dt className="text-white/70">{labels.year}</dt>
                <dd>{item.year}</dd>
              </>
            )}
          </dl>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          {item.photos.length > 1 && (
            <ul aria-label={labels.photos} className="flex gap-2">
              {item.photos.slice(0, 4).map((p, i) => (
                <li key={p.id}>
                  <button
                    type="button"
                    aria-label={labels.showPhoto.replace('{n}', String(i + 1))}
                    aria-pressed={shot === i}
                    onClick={() => setShot(i)}
                    className={`block h-12 w-[4.5rem] overflow-hidden rounded-md border-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${shot === i ? 'border-[#F4B48C]' : 'border-transparent opacity-75 hover:opacity-100'}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={caseSrc(p.id, 'sm')} alt="" width={640} height={400} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <a
            href={`#case-${item.key}`}
            className="inline-flex min-h-11 items-center text-sm font-semibold text-[#9FDDE2] underline underline-offset-4 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {labels.viewCase}
          </a>
        </div>
      </div>
    </div>
  );
}
