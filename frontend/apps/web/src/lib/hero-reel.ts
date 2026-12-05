/**
 * Shot list and timing of the company profile hero reel (public/company-profile/video/hero-reel*.{mp4,webm}).
 * The reel has no text burned in: the page draws each shot's tag, the counter and a progress line as HTML, so they stay
 * sharp at any width and never hide behind the hero card. Must match the reel build: every shot is REEL_SHOT seconds
 * and the next one cross-fades in over the last REEL_FADE seconds.
 */
export const REEL_SHOT = 2.4;
export const REEL_FADE = 0.5;

export const REEL_TAGS: readonly string[] = [
  'Production line',
  'Machine automation',
  'SCADA',
  'Steel processing',
  'Printing & converting',
  'HMI & drives',
  'PLC & I/O',
  'Assembly line',
  'Film lamination',
  'Textile machinery',
  'Energy monitoring',
  'Process plant',
  'Machine automation',
  'CNC motion',
  'Production line',
  'Control panels',
  'Test instruments',
  'Material handling',
  'Drives & motors',
  'Textile machinery',
  'Robotics',
  'Packaging',
  'HMI',
  'Bag making',
  'Moulding',
  'Panel building',
  'Printing',
  'SCADA',
  'Factory floor',
  'Finishing'
];

const STEP = REEL_SHOT - REEL_FADE;

/** Length of a reel with `count` shots, in seconds. */
export const reelLength = (count: number): number => (count - 1) * STEP + REEL_SHOT;

/**
 * The shot shown at time `t` (seconds) and how far its progress line has run (0..1). The tag changes halfway through
 * each cross-fade, and the line fills from one change to the next, so it is full exactly when the tag changes.
 */
export function shotAt(t: number, count: number = REEL_TAGS.length): { index: number; progress: number } {
  if (count <= 0) return { index: 0, progress: 0 };
  const index = Math.min(count - 1, Math.max(0, Math.floor((t - REEL_FADE / 2) / STEP)));
  const from = index === 0 ? 0 : index * STEP + REEL_FADE / 2;
  const to = index === count - 1 ? reelLength(count) : (index + 1) * STEP + REEL_FADE / 2;
  return { index, progress: Math.min(1, Math.max(0, (t - from) / (to - from))) };
}
