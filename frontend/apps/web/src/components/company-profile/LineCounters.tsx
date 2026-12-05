'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale } from 'next-intl';
import { LINE } from '../../lib/company-profile-media';
import { formatCount } from '../../lib/company-profile';
import styles from './company-profile.module.css';

type Labels = { produced: string; rejected: string; yield: string };

const START = { produced: 1284, rejected: 21 };
const SPACING_MS = (LINE.cycle / LINE.count) * 1000;

/**
 * The SCADA instrument strip under the production line. Every product spacing the "produced" counter ticks up, and once per belt
 * cycle the "rejected" counter does too, in step with the reject gate. Counts only while the line is on screen and the
 * visitor has not asked for reduced motion; otherwise the starting numbers stay put.
 */
export function LineCounters({ labels }: { labels: Labels }) {
  const locale = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const io = new IntersectionObserver(([entry]) => {
      clearInterval(timer);
      if (entry?.isIntersecting) timer = setInterval(() => setN((v) => v + 1), SPACING_MS);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      clearInterval(timer);
    };
  }, []);

  const rejected = START.rejected + Math.floor(n / LINE.count);
  const produced = START.produced + n - Math.floor(n / LINE.count);
  const good = produced - rejected;
  const pct = Math.round((good / Math.max(1, produced + rejected)) * 1000) / 10;
  const yieldText = `${new Intl.NumberFormat(locale === 'bn' ? 'bn-BD' : 'en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(pct)}%`;

  const tiles = [
    { label: labels.produced, value: formatCount(produced, locale), tone: 'text-mw-teal-light' },
    { label: labels.rejected, value: formatCount(rejected, locale), tone: 'text-mw-coral' },
    { label: labels.yield, value: yieldText, tone: 'text-mw-mint' }
  ];

  return (
    <div ref={ref} aria-hidden className={styles.strip}>
      {tiles.map((t) => (
        <div key={t.label} className={styles.stat}>
          <span className={styles.statLabel}>{t.label}</span>
          {/* the key restarts the small "tick" animation whenever the value changes */}
          <span key={t.value} className={`${styles.statValue} ${t.tone}`}>
            {t.value}
          </span>
        </div>
      ))}
    </div>
  );
}

const PPM = Math.round(60 / (LINE.cycle / LINE.count));

/** Top status strip of the HMI card: blinking RUN lamp, line id, line speed and a live clock (set after mount, so no hydration mismatch). */
export function LineStatus() {
  const [time, setTime] = useState('--:--:--');

  useEffect(() => {
    const fmt = () => new Date().toLocaleTimeString('en-GB', { hour12: false });
    setTime(fmt());
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => setTime(fmt()), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <div aria-hidden className={styles.hmiBar}>
      <span>
        <i className={styles.lamp} />
        RUN
      </span>
      <span>LINE-01</span>
      <span>{PPM} ppm</span>
      <span>{time}</span>
    </div>
  );
}
