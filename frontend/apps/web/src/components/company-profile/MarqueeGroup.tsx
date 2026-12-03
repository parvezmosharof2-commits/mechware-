'use client';

import { useState } from 'react';
import { Pause, Play } from 'lucide-react';
import styles from './company-profile.module.css';

/**
 * Wraps one or more moving ribbons (server-rendered children) with the pause button WCAG 2.2.2 asks for. The ribbons
 * also stop while hovered or when anything inside has keyboard focus (pure CSS). Under reduced motion the ribbons do
 * not move at all, so the button is hidden.
 */
export function MarqueeGroup({ pauseLabel, playLabel, children }: { pauseLabel: string; playLabel: string; children: React.ReactNode }) {
  const [paused, setPaused] = useState(false);
  return (
    <div className={styles.marqueeGroup} data-paused={paused || undefined}>
      {children}
      <button
        type="button"
        onClick={() => setPaused((p) => !p)}
        className={`${styles.pauseButton} inline-flex min-h-11 items-center gap-2 rounded-full border border-surface-border bg-surface px-4 text-sm font-semibold text-text shadow-sm transition-colors duration-base hover:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring`}
      >
        {paused ? <Play aria-hidden className="h-4 w-4" /> : <Pause aria-hidden className="h-4 w-4" />}
        {paused ? playLabel : pauseLabel}
      </button>
    </div>
  );
}
