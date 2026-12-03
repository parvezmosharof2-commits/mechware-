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
 * The SCADA tiles under the production line. Every product spacing the "produced" counter ticks up, and once per belt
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
    { label: labels.produced, value: formatCount(produced, locale), tone: 'text-[#7FD6DD]' },
    { label: labels.rejected, value: formatCount(rejected, locale), tone: 'text-[#F4A3A3]' },
    { label: labels.yield, value: yieldText, tone: 'text-[#8FE3B5]' }
  ];

  return (
    <div ref={ref} aria-hidden className={`${styles.counters} mt-3 grid grid-cols-3 gap-2`}>
      {tiles.map((t) => (
        <div key={t.label} className="rounded-lg border border-white/15 bg-white/5 px-3 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-white/70">{t.label}</p>
          <p className={`font-display text-xl font-extrabold tabular-nums md:text-2xl ${t.tone}`}>{t.value}</p>
        </div>
      ))}
    </div>
  );
}
