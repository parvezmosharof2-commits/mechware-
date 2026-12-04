'use client';

import { useEffect, useRef, useState } from 'react';
import { Maximize2, Pause, Play, X } from 'lucide-react';
import styles from './company-profile.module.css';

type Labels = { tag: string; videoLabel: string; pause: string; play: string; larger: string; close: string };
type Src = { poster: string; mp4: string; webm: string; narrow: { mp4: string; webm: string } };

/** Wide sources first, then the phone ones (a browser that ignores `media` on <source> keeps the full clip). */
const WIDE = '(min-width: 641px)';
const NARROW = '(max-width: 640px)';

function Sources({ src }: { src: Src }) {
  return (
    <>
      <source src={src.webm} type="video/webm" media={WIDE} />
      <source src={src.mp4} type="video/mp4" media={WIDE} />
      <source src={src.narrow.webm} type="video/webm" media={NARROW} />
      <source src={src.narrow.mp4} type="video/mp4" media={NARROW} />
    </>
  );
}

const btn =
  'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 text-sm font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

/**
 * The solar SCADA screen recording in a control-room monitor frame. The poster is a plain <img> (painted first); the muted
 * loop fades in over it only when the visitor has not asked for reduced motion or Save-Data, loads nothing until the frame
 * is near the viewport, and plays only while it is on screen. A Pause/Play button (WCAG 2.2.2) and a "Watch larger" button
 * (native modal <dialog>: focus trap, Esc, focus returns to the button) sit on the frame's top bar.
 */
export function SolarScadaFrame({ src, labels }: { src: Src; labels: Labels }) {
  const video = useRef<HTMLVideoElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const dlg = useRef<HTMLDialogElement>(null);
  const [enabled, setEnabled] = useState(false); // the inline <video> exists
  const [wantPlay, setWantPlay] = useState(true);
  const [inView, setInView] = useState(false);
  const [near, setNear] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [big, setBig] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    if (reduced || saveData) setWantPlay(false);
    else setEnabled(true);
  }, []);

  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setInView(!!e?.isIntersecting), { threshold: 0.2 });
    const ioNear = new IntersectionObserver(([e]) => e?.isIntersecting && setNear(true), { rootMargin: '400px' });
    io.observe(el);
    ioNear.observe(el);
    return () => {
      io.disconnect();
      ioNear.disconnect();
    };
  }, []);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    el.muted = true;
    if (enabled && wantPlay && inView && !big) void el.play().catch(() => undefined);
    else el.pause();
  }, [enabled, wantPlay, inView, big, near]);

  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (big && !d.open) d.showModal();
    if (!big && d.open) d.close();
  }, [big]);

  const toggle = () => {
    if (!enabled) setEnabled(true);
    setWantPlay((p) => !p);
  };
  const running = enabled && wantPlay;

  return (
    <figure ref={wrap} className={`${styles.monitor} m-0 p-2 md:p-3`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-1">
        <p className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#CFE9ED] [&:lang(bn)]:tracking-normal md:text-xs">
          <span aria-hidden className="h-2 w-2 rounded-full bg-[#4ADE80] shadow-[0_0_8px_#4ADE80]" />
          {labels.tag}
          <span aria-hidden className="rounded border border-[#4ADE80]/50 px-1 text-[10px] text-[#4ADE80]">
            RUN
          </span>
        </p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={toggle} aria-label={running ? labels.pause : labels.play} className={btn}>
            {running ? <Pause aria-hidden className="h-4 w-4" /> : <Play aria-hidden className="h-4 w-4" />}
          </button>
          <button type="button" onClick={() => setBig(true)} className={btn}>
            <Maximize2 aria-hidden className="h-4 w-4" />
            <span>{labels.larger}</span>
          </button>
        </div>
      </div>

      <div className={styles.screen}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src.poster} alt="" width={1280} height={608} loading="lazy" decoding="async" />
        {enabled && (
          <video
            ref={video}
            aria-label={labels.videoLabel}
            data-playing={playing || undefined}
            muted
            loop
            playsInline
            preload={near ? 'metadata' : 'none'}
            tabIndex={-1}
            onPlaying={() => setPlaying(true)}
          >
            <Sources src={src} />
          </video>
        )}
      </div>

      <dialog
        ref={dlg}
        aria-label={labels.tag}
        onClose={() => setBig(false)}
        onClick={(e) => e.target === e.currentTarget && setBig(false)}
        className="m-auto w-[min(96vw,1500px)] max-w-none overflow-hidden rounded-xl border border-white/20 bg-[#050f1c] p-0 text-white backdrop:bg-black/85"
      >
        {big && (
          <div>
            <div className="flex items-center justify-between gap-3 px-3 py-2">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-[#CFE9ED] [&:lang(bn)]:tracking-normal">{labels.tag}</p>
              <button type="button" autoFocus onClick={() => setBig(false)} aria-label={labels.close} className={btn}>
                <X aria-hidden className="h-5 w-5" />
              </button>
            </div>
            <video aria-label={labels.videoLabel} controls autoPlay muted loop playsInline poster={src.poster} className="block aspect-[1280/608] w-full bg-black">
              <Sources src={src} />
            </video>
          </div>
        )}
      </dialog>
    </figure>
  );
}
