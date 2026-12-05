'use client';

import { ChevronDown } from 'lucide-react';

export type ShowMoreLabels = { showAll: string; showFewer: string };

/**
 * How many items are visible before "show all": `narrow` below 640 px, `wide` from 640 px up.
 * Every item is rendered; the extra ones are hidden with CSS until the list is expanded.
 */
export type Limits = { narrow: number; wide: number };

/** Class for the item at `rank` (0-based, among the items that match the filters). Hidden only while collapsed. */
export function extraClass(rank: number, limits: Limits, expanded: boolean): string {
  if (expanded) return '';
  if (rank >= limits.wide) return 'hidden';
  if (rank >= limits.narrow) return 'max-sm:hidden';
  return '';
}

/** Index of the first item that "show all" reveals on this screen width. */
export function firstRevealedRank(limits: Limits): number {
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches ? limits.wide : limits.narrow;
}

/**
 * The expand / collapse button. Not rendered when everything already fits; hidden from 640 px up when only the phone
 * layout has extra items.
 */
export function ShowMoreButton({
  total,
  limits,
  expanded,
  onToggle,
  controls,
  label,
  countText
}: {
  total: number;
  limits: Limits;
  expanded: boolean;
  onToggle: () => void;
  controls: string;
  label: ShowMoreLabels;
  countText: string;
}) {
  if (total <= limits.narrow) return null;
  const wideFits = total <= limits.wide;
  return (
    <div className={`mt-6 flex justify-center ${wideFits ? 'sm:hidden' : ''}`}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={controls}
        onClick={onToggle}
        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-primary bg-surface px-6 text-sm font-semibold text-primary transition-colors duration-base hover:bg-primary hover:text-primary-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      >
        {expanded ? label.showFewer : label.showAll.replace('{count}', countText)}
        <ChevronDown aria-hidden className={`h-4 w-4 transition-transform duration-base ${expanded ? 'rotate-180' : ''}`} />
      </button>
    </div>
  );
}
