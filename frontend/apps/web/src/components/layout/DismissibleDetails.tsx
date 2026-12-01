'use client';

import * as React from 'react';

/** A <details> menu that also closes on a click outside, on Escape (focus returns to its button) and after a link inside it is chosen. */
export function DismissibleDetails({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = React.useRef<HTMLDetailsElement>(null);

  React.useEffect(() => {
    const close = () => { if (ref.current) ref.current.open = false; };
    const onPointer = (e: PointerEvent) => {
      if (ref.current?.open && e.target instanceof Node && !ref.current.contains(e.target)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ref.current?.open) { close(); ref.current.querySelector('summary')?.focus(); }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, []);

  return (
    <details ref={ref} className={className} onClick={(e) => { if (e.target instanceof Element && e.target.closest('a')) { const d = ref.current; if (d) d.open = false; } }}>
      {children}
    </details>
  );
}
