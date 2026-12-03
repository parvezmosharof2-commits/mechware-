'use client';

import { type RefObject, useEffect, useRef, useState } from 'react';
import { countAt, formatCount } from '../../lib/company-profile';
import styles from './company-profile.module.css';

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 'unknown' until the first observation, then 'out' or 'in'. Latches on 'in' (the observer stops after that). */
function useInView(ref: RefObject<Element | null>, threshold = 0.5): 'unknown' | 'out' | 'in' {
  const [state, setState] = useState<'unknown' | 'out' | 'in'>('unknown');
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((e) => e.isIntersecting);
        setState(visible ? 'in' : 'out');
        if (visible) io.disconnect();
      },
      { threshold }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, threshold]);
  return state;
}

/**
 * A number that counts up from 0 when it scrolls into view. The server renders the final value (no JavaScript, reduced
 * motion and screen readers always get it), and an invisible copy of the final value keeps the width fixed.
 */
export function CountUp({ value, suffix, locale }: { value: number; suffix: string; locale: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const view = useInView(ref, 0.6);
  const [shown, setShown] = useState(value);

  useEffect(() => {
    if (view === 'unknown' || reducedMotion()) return;
    if (view === 'out') {
      setShown(0); // off-screen, so the reset is never seen
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const next = countAt(value, now - start, 1400);
      setShown(next);
      if (next < value) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [view, value]);

  const final = `${formatCount(value, locale)}${suffix}`;
  return (
    <span ref={ref} className="inline-grid tabular-nums">
      <span aria-hidden className="invisible col-start-1 row-start-1">{final}</span>
      <span aria-hidden className="col-start-1 row-start-1">{`${formatCount(shown, locale)}${suffix}`}</span>
      <span className="sr-only">{final}</span>
    </span>
  );
}

/**
 * Fades sections in as they scroll into view. Content is only hidden once this has run, so the page is complete without
 * JavaScript; content already on screen is marked shown first, so nothing blinks on load.
 */
export function RevealOnScroll({ rootId }: { rootId: string }) {
  useEffect(() => {
    const root = document.getElementById(rootId);
    if (!root || reducedMotion() || typeof IntersectionObserver === 'undefined') return;
    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'));
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.setAttribute('data-shown', '');
          io.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
    );
    const fold = window.innerHeight * 0.92;
    for (const el of items) {
      if (el.getBoundingClientRect().top < fold) el.setAttribute('data-shown', '');
      else io.observe(el);
    }
    root.setAttribute('data-reveal-ready', '');
    return () => io.disconnect();
  }, [rootId]);
  return null;
}

/** One chip; `count` is already formatted in the page language. The first chip is "all". */
export type FilterOption = { key: string; label: string; count: string };

/**
 * Technology chips for the project grid. The cards are server-rendered children; the chosen technology is written to a
 * data attribute and CSS hides the other cards, so filtering costs almost no JavaScript.
 */
export function ProjectFilter({
  chips,
  groupLabel,
  showing,
  children
}: {
  chips: FilterOption[];
  groupLabel: string;
  showing: Record<string, string>;
  children: React.ReactNode;
}) {
  const [filter, setFilter] = useState('all');
  const [pass, setPass] = useState<'' | 'a' | 'b'>('');

  const root = useRef<HTMLDivElement>(null);
  const choose = (key: string) => {
    if (key === filter) return;
    setFilter(key);
    setPass((p) => (p === 'a' ? 'b' : 'a'));
  };

  // A link to a card (the timeline dots use #case-<key>) must never land on a card the filter hides: show all, then go there.
  useEffect(() => {
    const reveal = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const target = document.getElementById(id);
      if (!target || !root.current?.contains(target) || target.offsetParent !== null) return;
      setFilter('all');
      setPass((p) => (p === 'a' ? 'b' : 'a'));
      requestAnimationFrame(() => requestAnimationFrame(() => target.scrollIntoView({ block: 'start' })));
    };
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, []);

  return (
    <div ref={root} className={styles.filterRoot} data-filter={filter} data-pass={pass || undefined}>
      <div role="group" aria-label={groupLabel} className="flex flex-wrap gap-2">
        {chips.map((c) => {
          const active = c.key === filter;
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={active}
              onClick={() => choose(c.key)}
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
      <p aria-live="polite" className="mt-3 text-sm text-text-muted">{showing[filter]}</p>
      {children}
    </div>
  );
}
