import { PHOTO_H, PHOTO_W, type RibbonItem } from '../../lib/company-profile-media';
import styles from './company-profile.module.css';

/**
 * Two kinds of endless ribbon. Both render their items twice side by side and slide the pair by exactly one copy, so the
 * loop has no jump; the second copy is hidden from assistive technology. The movement is CSS only (transform), and the
 * pause button lives in MarqueeGroup.
 */
export function PhotoRibbon({ photos, label, reverse = false, seconds = 70 }: { photos: RibbonItem[]; label: string; reverse?: boolean; seconds?: number }) {
  const copy = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined} className={styles.ribbonList}>
      {photos.map((p) => (
        <li key={p.key} className={styles.ribbonItem}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={p.src}
            alt={hidden ? '' : p.alt}
            width={PHOTO_W.sm}
            height={PHOTO_H.sm}
            loading="lazy"
            decoding="async"
            draggable={false}
            style={p.pos ? { objectPosition: p.pos } : undefined}
          />
        </li>
      ))}
    </ul>
  );
  return (
    <div role="group" aria-label={label} tabIndex={0} className={styles.ribbon} data-reverse={reverse || undefined} style={{ '--ribbon-s': `${seconds}s` } as React.CSSProperties}>
      <div className={styles.ribbonTrack}>
        {copy(false)}
        {copy(true)}
      </div>
    </div>
  );
}

export function TextRibbon({ items, label }: { items: { name: string; strong?: boolean }[]; label: string }) {
  const copy = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined} className={styles.ribbonList}>
      {items.map((it) => (
        <li key={it.name} className={styles.wordItem}>
          <span className={it.strong ? 'font-display text-xl font-extrabold tracking-tight text-primary md:text-2xl' : 'text-base font-semibold text-text-muted md:text-lg'}>{it.name}</span>
          <span aria-hidden className={styles.wordDot} />
        </li>
      ))}
    </ul>
  );
  return (
    <div role="group" aria-label={label} tabIndex={0} className={styles.ribbon} style={{ '--ribbon-s': '40s' } as React.CSSProperties}>
      <div className={styles.ribbonTrack}>
        {copy(false)}
        {copy(true)}
      </div>
    </div>
  );
}
