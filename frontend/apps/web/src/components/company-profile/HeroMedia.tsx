'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './company-profile.module.css';

/**
 * Hero background: the poster image is always there (and is what the browser paints first, so it is the largest
 * contentful element, not the video). The muted clip fades in over it only when the visitor has not asked for reduced
 * motion or Save-Data, it is paused while the hero is off screen, and it never loads more than its metadata until then.
 * Phones only ever see the centre strip of the clip (cover in a tall box), so `narrow` sources carry just that strip at
 * about 40% of the bytes. Wide sources come first: a browser that ignores `media` on <source> keeps the full clip.
 */
const WIDE = '(min-width: 641px)';
const NARROW = '(max-width: 640px)';

export function HeroMedia({
  poster,
  mp4,
  webm,
  narrow,
}: {
  poster: string;
  mp4: string;
  webm: string;
  narrow?: { mp4: string; webm: string };
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [allowed, setAllowed] = useState(false);
  const [playing, setPlaying] = useState(false);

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

  return (
    <div aria-hidden className={styles.heroMedia}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={poster} alt="" width={1280} height={720} fetchPriority="high" decoding="async" className={styles.heroPoster} />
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
          <source src={webm} type="video/webm" media={narrow && WIDE} />
          <source src={mp4} type="video/mp4" media={narrow && WIDE} />
          {narrow && <source src={narrow.webm} type="video/webm" media={NARROW} />}
          {narrow && <source src={narrow.mp4} type="video/mp4" media={NARROW} />}
        </video>
      )}
    </div>
  );
}
