'use client';

import { type RefObject, createContext, useContext, useEffect, useRef, useState } from 'react';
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

/** The chosen technology and industry, shared with the project cards so they can limit the list. */
const ProjectFilterContext = createContext({ filter: 'all', sector: 'all' });
export const useProjectFilterState = () => useContext(ProjectFilterContext);

/** One chip; `count` is already formatted in the page language. The first chip is "all". */
export type FilterOption = { key: string; label: string; count: string };

/**
 * Technology and industry chips for the project grid. The cards are server-rendered children; the two chosen values are
 * written to data attributes and CSS hides the cards that do not match both, so filtering costs almost no JavaScript.
 * `showing` is keyed `<technology>|<industry>` (every combination, precomputed on the server).
 */
export function ProjectFilter({
  chips,
  sectorChips,
  groupLabel,
  sectorGroupLabel,
  techTitle,
  sectorTitle,
  clearLabel,
  showing,
  children
}: {
  chips: FilterOption[];
  sectorChips: FilterOption[];
  groupLabel: string;
  sectorGroupLabel: string;
  techTitle: string;
  sectorTitle: string;
  clearLabel: string;
  showing: Record<string, string>;
  children: React.ReactNode;
}) {
  const [filter, setFilter] = useState('all');
  const [sector, setSector] = useState('all');
  const [pass, setPass] = useState<'' | 'a' | 'b'>('');

  const root = useRef<HTMLDivElement>(null);
  const flip = () => setPass((p) => (p === 'a' ? 'b' : 'a'));
  const choose = (key: string) => {
    if (key === filter) return;
    setFilter(key);
    flip();
  };
  const chooseSector = (key: string) => {
    if (key === sector) return;
    setSector(key);
    flip();
  };
  const clear = () => {
    setFilter('all');
    setSector('all');
    flip();
  };

  // A link to a card (the timeline dots use #case-<key>) must never land on a card the filters hide: show all, then go there.
  useEffect(() => {
    const reveal = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const target = document.getElementById(id);
      if (!target || !root.current?.contains(target) || target.offsetParent !== null) return;
      setFilter('all');
      setSector('all');
      flip();
      requestAnimationFrame(() => requestAnimationFrame(() => target.scrollIntoView({ block: 'start' })));
    };
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, []);

  const chipClass = (active: boolean) =>
    `inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors duration-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring ${
      active ? 'border-primary bg-primary text-primary-fg' : 'border-surface-border bg-surface text-text hover:border-primary'
    }`;
  const row = (label: string, title: string, list: FilterOption[], current: string, pick: (k: string) => void) => (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      <span aria-hidden className="w-24 text-sm font-semibold text-text-muted">{title}</span>
      {list.map((c) => {
        const active = c.key === current;
        return (
          <button key={c.key} type="button" aria-pressed={active} onClick={() => pick(c.key)} className={chipClass(active)}>
            {c.label}
            <span className={`rounded-full px-2 py-0.5 text-xs ${active ? 'bg-white/20' : 'bg-bg-muted text-text-muted'}`}>{c.count}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div ref={root} className={styles.filterRoot} data-filter={filter} data-sector-filter={sector} data-pass={pass || undefined}>
      <div className="grid gap-3">
        {row(groupLabel, techTitle, chips, filter, choose)}
        {row(sectorGroupLabel, sectorTitle, sectorChips, sector, chooseSector)}
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 text-sm text-text-muted">
        <span aria-live="polite">{showing[`${filter}|${sector}`]}</span>
        {(filter !== 'all' || sector !== 'all') && (
          <button type="button" onClick={clear} className="min-h-11 font-semibold text-primary underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring">
            {clearLabel}
          </button>
        )}
      </p>
      <ProjectFilterContext.Provider value={{ filter, sector }}>{children}</ProjectFilterContext.Provider>
    </div>
  );
}
