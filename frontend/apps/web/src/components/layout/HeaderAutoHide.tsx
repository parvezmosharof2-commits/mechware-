'use client';

import { useEffect } from 'react';

/**
 * On phones the header has three rows (name, search, menu) and takes about a fifth of the screen. While the visitor scrolls
 * down it slides away (data-hidden on the header; the CSS only acts below the md breakpoint); any scroll up brings it back.
 * It never hides near the top of the page, while focus is inside it (keyboard users, the search box) or while a menu in it
 * is open. A transform only, so nothing below moves.
 */
const TOP = 160; // px from the top where the header always shows
const STEP = 8; // ignore scroll jitter smaller than this

export function HeaderAutoHide() {
  useEffect(() => {
    const header = document.querySelector<HTMLElement>('header[data-site-header]');
    if (!header) return;
    let last = window.scrollY;
    let raf = 0;

    const pinned = () => header.contains(document.activeElement) || header.querySelector('details[open]') !== null;
    const show = () => header.removeAttribute('data-hidden');

    const update = () => {
      raf = 0;
      const y = window.scrollY;
      if (y < TOP || pinned()) {
        show();
      } else if (y > last + STEP) {
        header.setAttribute('data-hidden', '');
      } else if (y < last - STEP) {
        show();
      } else {
        return; // small move: keep the reference point
      }
      last = y;
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    header.addEventListener('focusin', show);
    return () => {
      window.removeEventListener('scroll', onScroll);
      header.removeEventListener('focusin', show);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}
