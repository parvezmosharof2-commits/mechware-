'use client';

import * as React from 'react';

/** A <details> menu that also closes on a click outside, on Escape (focus returns to its button) and after a link inside it is chosen. */
export function DismissibleDetails({ className, children, focusOnOpen }: { className?: string; children: React.ReactNode; focusOnOpen?: string }) {
  const ref = React.useRef<HTMLDetailsElement>(null);
  // e.g. the phone search panel: opening it puts the cursor straight into the search box.
  const onToggle = focusOnOpen ? () => { if (ref.current?.open) ref.current.querySelector<HTMLElement>(focusOnOpen)?.focus(); } : undefined;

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
    <details ref={ref} className={className} onToggle={onToggle} onClick={(e) => { if (e.target instanceof Element && e.target.closest('a')) { const d = ref.current; if (d) d.open = false; } }}>
      {children}
    </details>
  );
}
