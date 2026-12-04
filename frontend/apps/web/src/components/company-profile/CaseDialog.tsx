'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BadgeCheck, ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import { caseSrc, caseVideoSrc } from '../../lib/company-profile-cases';
import { stepIndex } from '../../lib/company-profile-media';
import styles from './company-profile.module.css';

export type CasePhoto = { id: string; alt: string; pos?: string };
export type CaseView = {
  key: string;
  number: string;
  title: string;
  summary: string;
  client?: string;
  industry: string;
  technology: string;
  tech: string;
  sector: string;
  madeInBd: boolean;
  year?: string;
  story: string;
  did: string;
  hasVideo: boolean;
  cover: CasePhoto;
  photos: CasePhoto[];
};
export type CaseDialogLabels = {
  label: string;
  close: string;
  prev: string;
  next: string;
  counter: string;
  whatItIs: string;
  whatWeDid: string;
  photos: string;
  showPhoto: string;
  video: string;
  pause: string;
  play: string;
  year: string;
  madeInBd: string;
  client: string;
  industry: string;
  technology: string;
};

const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

const motionAllowed = () =>
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches && (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData !== true;

/**
 * Case study dialog. Esc closes, Left/Right arrows step between projects (wrapping), Tab stays inside, and focus returns
 * to the card that opened it. The loop video plays on open (unless reduced motion or Save-Data is on) and is removed
 * from the page, so stopped, when the dialog closes or the project changes. Loaded on demand (next/dynamic).
 */
export default function CaseDialog({ cases, index, onIndex, onClose, labels }: { cases: CaseView[]; index: number; onIndex: (i: number) => void; onClose: () => void; labels: CaseDialogLabels }) {
  const dialog = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const state = useRef({ index, length: cases.length });
  state.current = { index, length: cases.length };

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const scrollY = window.scrollY;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtn.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const rtl = document.documentElement.dir === 'rtl';
        const forward = (e.key === 'ArrowRight') !== rtl;
        e.preventDefault();
        onIndex(stepIndex(state.current.index, forward ? 1 : -1, state.current.length));
      } else if (e.key === 'Tab' && dialog.current) {
        const nodes = Array.from(dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE));
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (!first || !last) return;
        const active = document.activeElement;
        if (!dialog.current.contains(active)) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      window.scrollTo(0, scrollY);
      opener?.focus?.({ preventScroll: true });
    };
  }, [onClose, onIndex]);

  const c = cases[index];
  if (!c || typeof document === 'undefined') return null;
  const counter = labels.counter.replace('{n}', String(index + 1)).replace('{total}', String(cases.length));
  const round =
    'inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition-colors duration-base hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

  return createPortal(
    <div className={styles.dialogBackdrop} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="case-dialog-title" aria-describedby="case-dialog-story" className={styles.dialogPanel}>
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2 md:px-5">
          <div className="flex items-center gap-1">
            <button type="button" aria-label={labels.prev} onClick={() => onIndex(stepIndex(index, -1, cases.length))} className={round}>
              <ChevronLeft aria-hidden className="h-5 w-5 rtl:rotate-180" />
            </button>
            <button type="button" aria-label={labels.next} onClick={() => onIndex(stepIndex(index, 1, cases.length))} className={round}>
              <ChevronRight aria-hidden className="h-5 w-5 rtl:rotate-180" />
            </button>
            <span aria-live="polite" className="ms-2 text-sm text-white/75">{counter}</span>
          </div>
          <button ref={closeBtn} type="button" aria-label={labels.close} onClick={onClose} className={round}>
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>
        <CaseBody key={c.key} c={c} labels={labels} />
      </div>
    </div>,
    document.body
  );
}

function CaseBody({ c, labels }: { c: CaseView; labels: CaseDialogLabels }) {
  // 0 is the video when there is one; otherwise the photos start at 0.
  const [sel, setSel] = useState(0);
  const [playing, setPlaying] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const showVideo = c.hasVideo && sel === 0;
  const photoAt = c.hasVideo ? sel - 1 : sel;
  const photo = c.photos[Math.max(0, photoAt)] ?? c.cover;

  useEffect(() => {
    const el = video.current;
    if (!showVideo || !el) return;
    el.muted = true;
    if (motionAllowed()) void el.play().catch(() => undefined);
  }, [showVideo]);

  const toggle = () => {
    const el = video.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => undefined);
    else el.pause();
  };

  const thumbs: { label: string; src: string; alt: string }[] = [
    ...(c.hasVideo ? [{ label: labels.video, src: caseSrc(c.cover.id, 'sm'), alt: '' }] : []),
    ...c.photos.map((p, i) => ({ label: labels.showPhoto.replace('{n}', String(i + 1)), src: caseSrc(p.id, 'sm'), alt: '' }))
  ];

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-5 overflow-y-auto p-4 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:gap-8 md:p-6">
      <div>
        <div className={styles.dialogStage}>
          {showVideo ? (
            <>
              <video
                ref={video}
                src={caseVideoSrc(c.key)}
                poster={caseSrc(c.cover.id, 'lg')}
                aria-label={labels.video}
                muted
                loop
                playsInline
                preload="metadata"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                className="h-full w-full object-cover"
              />
              <button type="button" onClick={toggle} aria-label={playing ? labels.pause : labels.play} className={`${styles.videoToggle} inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/65 text-white hover:bg-black/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white`}>
                {playing ? <Pause aria-hidden className="h-5 w-5" /> : <Play aria-hidden className="h-5 w-5 fill-current" />}
              </button>
            </>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={photo.id} src={caseSrc(photo.id, 'lg')} alt={photo.alt} width={1200} height={750} decoding="async" className={`${styles.dialogPhoto} h-full w-full object-cover`} style={photo.pos ? { objectPosition: photo.pos } : undefined} />
          )}
        </div>
        {thumbs.length > 1 && (
          <ul aria-label={labels.photos} className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {thumbs.map((t, i) => (
              <li key={i} className="shrink-0">
                <button
                  type="button"
                  aria-label={t.label}
                  aria-pressed={sel === i}
                  onClick={() => setSel(i)}
                  className={`relative block h-14 w-[5.5rem] overflow-hidden rounded-md border-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${sel === i ? 'border-[#F4B48C]' : 'border-transparent opacity-75 hover:opacity-100'}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={t.src} alt={t.alt} width={640} height={400} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  {c.hasVideo && i === 0 && (
                    <span aria-hidden className="absolute inset-0 flex items-center justify-center bg-black/45">
                      <Play className="h-5 w-5 fill-white text-white" />
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="text-white">
        <div className="flex flex-wrap items-center gap-2">
          {c.year && <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold">{labels.year.replace('{year}', c.year)}</span>}
          {c.madeInBd && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#0F7B4F] px-2.5 py-1 text-xs font-semibold text-white">
              <BadgeCheck aria-hidden className="h-3.5 w-3.5" />
              {labels.madeInBd}
            </span>
          )}
        </div>
        <h2 id="case-dialog-title" className="mt-3 font-display text-2xl font-extrabold leading-snug md:text-3xl">{c.title}</h2>
        <h3 className="mt-5 text-sm font-bold uppercase tracking-wider text-[#9FDDE2]">{labels.whatItIs}</h3>
        <p id="case-dialog-story" className="mt-1 leading-relaxed text-white/90">{c.story}</p>
        <h3 className="mt-4 text-sm font-bold uppercase tracking-wider text-[#9FDDE2]">{labels.whatWeDid}</h3>
        <p className="mt-1 leading-relaxed text-white/90">{c.did}</p>
        <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-white/15 pt-3 text-sm">
          {c.client && (
            <>
              <dt className="text-white/70">{labels.client}</dt>
              <dd className="font-semibold">{c.client}</dd>
            </>
          )}
          <dt className="text-white/70">{labels.industry}</dt>
          <dd>{c.industry}</dd>
          <dt className="text-white/70">{labels.technology}</dt>
          <dd>{c.technology}</dd>
        </dl>
      </div>
    </div>
  );
}
