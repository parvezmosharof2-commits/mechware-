'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { PHOTO_H, PHOTO_W, photoSrc, stepIndex } from '../../lib/company-profile-media';
import styles from './company-profile.module.css';

export type LightboxItem = { id: string; alt: string };
export type LightboxLabels = { dialog: string; close: string; prev: string; next: string; counter: string };

const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/**
 * Photo viewer: Esc closes, arrow keys step (wrapping), Tab stays inside the dialog, and focus goes back to the photo
 * that opened it. Loaded on demand (next/dynamic) so the page does not pay for it until the first photo is opened.
 */
export default function PhotoLightbox({ items, index, onIndex, onClose, labels }: { items: LightboxItem[]; index: number; onIndex: (i: number) => void; onClose: () => void; labels: LightboxLabels }) {
  const dialog = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const state = useRef({ index, length: items.length });
  state.current = { index, length: items.length };

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const scrollY = window.scrollY;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtn.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        onIndex(stepIndex(state.current.index, e.key === 'ArrowRight' ? 1 : -1, state.current.length));
      } else if (e.key === 'Tab' && dialog.current) {
        const nodes = Array.from(dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE));
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (!first || !last) return;
        const active = document.activeElement;
        if (!dialog.current.contains(active)) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      window.scrollTo(0, scrollY);
      opener?.focus?.({ preventScroll: true });
    };
  }, [onClose, onIndex]);

  const item = items[index];
  if (!item || typeof document === 'undefined') return null;
  const counter = labels.counter.replace('{n}', String(index + 1)).replace('{total}', String(items.length));
  const btn =
    'inline-flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white transition-colors duration-base hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

  return createPortal(
    <div ref={dialog} role="dialog" aria-modal="true" aria-label={labels.dialog} className={styles.lightbox} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <button ref={closeBtn} type="button" aria-label={labels.close} onClick={onClose} className={`${btn} absolute end-3 top-3 z-10`}>
        <X aria-hidden className="h-6 w-6" />
      </button>
      <button type="button" aria-label={labels.prev} onClick={() => onIndex(stepIndex(index, -1, items.length))} className={`${btn} absolute start-2 top-1/2 z-10 -translate-y-1/2 md:start-6`}>
        <ChevronLeft aria-hidden className="h-6 w-6" />
      </button>
      <button type="button" aria-label={labels.next} onClick={() => onIndex(stepIndex(index, 1, items.length))} className={`${btn} absolute end-2 top-1/2 z-10 -translate-y-1/2 md:end-6`}>
        <ChevronRight aria-hidden className="h-6 w-6" />
      </button>
      <figure className={styles.lightboxFigure} key={item.id}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photoSrc(item.id, 'lg')} alt={item.alt} width={PHOTO_W.lg} height={PHOTO_H.lg} className="max-h-[72vh] w-auto max-w-full rounded-lg bg-black/30 object-contain shadow-2xl" />
        <figcaption className="mt-3 text-center text-white">
          <span className="block text-base font-semibold md:text-lg">{item.alt}</span>
          <span aria-live="polite" className="mt-1 block text-sm text-white/75">{counter}</span>
        </figcaption>
      </figure>
    </div>,
    document.body
  );
}
