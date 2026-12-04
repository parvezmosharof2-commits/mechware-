'use client';

import { useEffect } from 'react';

/**
 * The header is glass (see-through with blur), so the navy MECHWARE name disappears when a dark block scrolls under it.
 * This watches a 1 px box at the centre of the name and sets data-tone="dark" on the header while any element marked
 * data-surface="dark" is behind it; the name then turns white. No scroll listener: one IntersectionObserver, rebuilt on resize.
 */
export function HeaderTone() {
  useEffect(() => {
    const header = document.querySelector<HTMLElement>('header[data-site-header]');
    const mark = header?.querySelector<HTMLElement>('[data-brand-mark]');
    if (!header || !mark) return;
    let io: IntersectionObserver | null = null;
    const under = new Set<Element>();

    const build = () => {
      io?.disconnect();
      under.clear();
      header.removeAttribute('data-tone');
      const r = mark.getBoundingClientRect();
      // The phone header can be slid away (HeaderAutoHide), so take the height inside the header, not on screen.
      const y = Math.round(r.top - header.getBoundingClientRect().top + r.height / 2);
      const x = Math.round(r.left + r.width / 2);
      const margin = `${-y}px ${-(window.innerWidth - x - 1)}px ${-(window.innerHeight - y - 1)}px ${-x}px`;
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting) under.add(e.target);
            else under.delete(e.target);
          }
          if (under.size > 0) header.setAttribute('data-tone', 'dark');
          else header.removeAttribute('data-tone');
        },
        { rootMargin: margin, threshold: 0 }
      );
      document.querySelectorAll('[data-surface="dark"]').forEach((el) => io?.observe(el));
    };

    build();
    let t = 0;
    const onResize = () => {
      window.clearTimeout(t);
      t = window.setTimeout(build, 150);
    };
    window.addEventListener('resize', onResize);
    return () => {
      io?.disconnect();
      window.clearTimeout(t);
      window.removeEventListener('resize', onResize);
    };
  }, []);
  return null;
}
