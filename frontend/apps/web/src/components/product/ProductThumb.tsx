'use client';

import * as React from 'react';

/** A neutral grey box with a simple picture outline, shown when a product has no picture or its picture fails to load. */
export function ImagePlaceholder({ className = '', label }: { className?: string; label?: string }) {
  return (
    <div
      className={`flex items-center justify-center bg-bg-muted text-text-subtle ${className}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <svg viewBox="0 0 24 24" className="h-1/3 max-h-16 w-1/3 max-w-16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <circle cx="9" cy="10" r="1.75" />
        <path d="m21 16-5-5-9 9" />
      </svg>
    </div>
  );
}

/**
 * A listing picture in a fixed square (no layout shift), lazy unless it is near the top. The card's link already names the product,
 * so the picture is decorative (empty alt). A missing or broken picture becomes the neutral placeholder.
 */
export function ProductThumb({ src, eager = false, className = 'h-16 w-16' }: { src: string | null | undefined; eager?: boolean; className?: string }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => setFailed(false), [src]);
  const box = `shrink-0 overflow-hidden rounded-md border border-surface-border ${className}`;
  if (!src || failed) return <ImagePlaceholder className={box} />;
  return (
    <span className={`block bg-surface ${box}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a plain lazy img with an error fallback; the API serves a sized JPEG */}
      <img src={src} alt="" width={96} height={96} loading={eager ? 'eager' : 'lazy'} decoding="async"
        className="h-full w-full object-contain" onError={() => setFailed(true)} />
    </span>
  );
}
