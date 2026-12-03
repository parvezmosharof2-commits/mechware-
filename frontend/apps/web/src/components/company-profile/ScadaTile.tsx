'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './company-profile.module.css';

type Values = { a: number; b: number; temp: number; press: number; kw: number; flow: number };
const START: Values = { a: 62, b: 38, temp: 41.5, press: 3.2, kw: 11.4, flow: 128 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const walk = (v: number, step: number, lo: number, hi: number) => clamp(v + (Math.random() - 0.5) * step, lo, hi);

/**
 * A live-looking SCADA tile: tank levels, a few readouts and a scrolling trend. The numbers drift at random once a
 * second while the tile is on screen (and the visitor has not asked for reduced motion); the trend scrolls with a CSS
 * transform. Decorative only (the page says so next to it), so it is hidden from assistive technology.
 */
export function ScadaTile() {
  const root = useRef<HTMLDivElement>(null);
  const [v, setV] = useState<Values>(START);

  useEffect(() => {
    const el = root.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches || typeof IntersectionObserver === 'undefined') return;
    let timer = 0;
    const tick = () =>
      setV((p) => ({
        a: walk(p.a, 6, 20, 92),
        b: walk(p.b, 6, 15, 88),
        temp: walk(p.temp, 1.2, 36, 52),
        press: walk(p.press, 0.3, 2.4, 4.4),
        kw: walk(p.kw, 1.1, 8, 15),
        flow: walk(p.flow, 9, 90, 160)
      }));
    const io = new IntersectionObserver(([entry]) => {
      window.clearInterval(timer);
      if (entry?.isIntersecting) timer = window.setInterval(tick, 1100);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      window.clearInterval(timer);
    };
  }, []);

  const read = (label: string, value: string, unit: string) => (
    <div className="rounded-lg bg-black/25 px-3 py-2">
      <p className="font-mono text-[11px] uppercase tracking-wider text-white/60">{label}</p>
      <p className="font-mono text-xl font-bold tabular-nums text-[#9FDDE2]">
        {value}
        <span className="ms-1 text-xs font-medium text-white/60">{unit}</span>
      </p>
    </div>
  );

  return (
    <div ref={root} aria-hidden className={`${styles.scada} rounded-2xl border border-white/15 p-3 md:p-4`}>
      <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-wider text-white/70">
        <span>SCADA / LINE 1</span>
        <span className="inline-flex items-center gap-1.5">
          <span className={styles.liveDot} />
          RUN
        </span>
      </div>
      <div className="mt-3 grid grid-cols-[auto_1fr] gap-3">
        <div className="flex gap-3">
          {[
            ['A', v.a],
            ['B', v.b]
          ].map(([name, level]) => (
            <div key={name as string} className="flex flex-col items-center gap-1">
              <div className={styles.tank}>
                <div className={styles.tankFill} style={{ transform: `scaleY(${(level as number) / 100})` }} />
              </div>
              <span className="font-mono text-[11px] text-white/70">
                {name} {Math.round(level as number)}%
              </span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {read('TEMP', v.temp.toFixed(1), '°C')}
          {read('PRESS', v.press.toFixed(1), 'bar')}
          {read('MOTOR', v.kw.toFixed(1), 'kW')}
          {read('FLOW', String(Math.round(v.flow)), 'm³/h')}
        </div>
      </div>
      <div className={`${styles.trend} mt-3 rounded-lg bg-black/25`}>
        <svg viewBox="0 0 400 60" preserveAspectRatio="none" className={styles.trendSvg}>
          <path d="M0,38 C20,10 40,10 60,30 S100,56 120,34 S160,6 180,28 S200,50 200,38 C220,10 240,10 260,30 S300,56 320,34 S360,6 380,28 S400,50 400,38" fill="none" stroke="#9FDDE2" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          <path d="M0,22 C30,44 50,44 80,24 S120,4 150,22 S190,40 200,22 C230,44 250,44 280,24 S320,4 350,22 S390,40 400,22" fill="none" stroke="#F4B48C" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    </div>
  );
}
