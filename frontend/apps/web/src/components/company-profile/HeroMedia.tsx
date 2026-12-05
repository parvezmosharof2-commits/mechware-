'use client';

import { useEffect, useRef, useState } from 'react';
import { shotAt } from '../../lib/hero-reel';
import styles from './company-profile.module.css';

/**
 * Hero background: the poster image is always there (and is what the browser paints first, so it is the largest
 * contentful element, not the video). The muted clip fades in over it only when the visitor has not asked for reduced
 * motion or Save-Data, it is paused while the hero is off screen, and it never loads more than its metadata until then.
 * Phones only ever see the centre strip of the clip (cover in a tall box), so `narrow` sources carry just that strip at
 * about 40% of the bytes. Wide sources come first: a browser that ignores `media` on <source> keeps the full clip.
 * With `tags`, a small HUD (shot tag, counter, progress line) follows the clip from tablet width up; it is drawn in
 * HTML so it stays sharp and sits in the hero's bottom padding, below the hero card.
 */
const WIDE = '(min-width: 641px)';
const NARROW = '(max-width: 640px)';
const two = (n: number) => String(n).padStart(2, '0');

export function HeroMedia({
  poster,
  mp4,
  webm,
  narrow,
  tags
}: {
  poster: string;
  mp4: string;
  webm?: string;
  narrow?: { mp4: string; webm?: string };
  tags?: readonly string[];
}) {
  const video = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const [allowed, setAllowed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [shot, setShot] = useState(0);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
    setAllowed(!reduced && !saveData);
  }, []);

  useEffect(() => {
    const el = video.current;
    if (!allowed || !el) return;
    el.muted = true;
    const io = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) void el.play().catch(() => undefined);
      else el.pause();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [allowed]);

  // HUD: follow the clip's time only while it plays; the tag re-renders only when the shot changes.
  useEffect(() => {
    const el = video.current;
    if (!allowed || !el || !tags?.length) return;
    let raf = 0;
    const tick = () => {
      const { index, progress } = shotAt(el.currentTime, tags.length);
      setShot(index);
      bar.current?.style.setProperty('transform', `scaleX(${progress.toFixed(4)})`);
      raf = requestAnimationFrame(tick);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(tick);
    };
    const stop = () => cancelAnimationFrame(raf);
    el.addEventListener('playing', start);
    el.addEventListener('pause', stop);
    return () => {
      stop();
      el.removeEventListener('playing', start);
      el.removeEventListener('pause', stop);
    };
  }, [allowed, tags]);

  return (
    <>
      <div aria-hidden className={styles.heroMedia}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={poster} alt="" width={1600} height={900} fetchPriority="high" decoding="async" className={styles.heroPoster} />
        {allowed && (
          <video
            ref={video}
            className={styles.heroVideo}
            data-playing={playing || undefined}
            muted
            loop
            playsInline
            preload="metadata"
            tabIndex={-1}
            onPlaying={() => setPlaying(true)}
          >
            {webm && <source src={webm} type="video/webm" media={narrow && WIDE} />}
            <source src={mp4} type="video/mp4" media={narrow && WIDE} />
            {narrow?.webm && <source src={narrow.webm} type="video/webm" media={NARROW} />}
            {narrow && <source src={narrow.mp4} type="video/mp4" media={NARROW} />}
          </video>
        )}
      </div>
      {allowed && tags?.length ? (
        <div aria-hidden className={styles.heroHud} data-playing={playing || undefined}>
          <div className={styles.heroHudInner}>
            <span className={styles.heroHudTag}>
              <span className={styles.heroHudDot} />
              <span key={shot} className={styles.heroHudText}>
                {tags[shot]}
              </span>
              <span className={styles.heroHudCount}>
                {two(shot + 1)} / {two(tags.length)}
              </span>
              <span className={styles.heroHudTrack}>
                <span ref={bar} className={styles.heroHudBar} />
              </span>
            </span>
          </div>
        </div>
      ) : null}
    </>
  );
}
