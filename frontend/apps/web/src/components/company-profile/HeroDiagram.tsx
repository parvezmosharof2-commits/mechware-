import styles from './company-profile.module.css';

type Labels = { title: string; desc: string; sensor: string; plc: string; scada: string; cloud: string };

type Layout = { id: string; width: number; height: number; x: number[]; y: number; node: { w: number; h: number; r: number }; font: number; className: string };

// Wide layout from 640px up; a tighter one on phones so the labels stay readable (about 13px on a 360px screen).
const LAYOUTS: Layout[] = [
  { id: 'w', width: 540, height: 180, x: [60, 200, 340, 480], y: 92, node: { w: 84, h: 76, r: 14 }, font: 15, className: 'hidden sm:block' },
  { id: 'n', width: 348, height: 150, x: [36, 128, 220, 312], y: 72, node: { w: 64, h: 62, r: 12 }, font: 14, className: 'block sm:hidden' }
];

/**
 * Animated plant diagram, pure SVG + CSS (no JavaScript): data dots run along the lane from sensor to dashboard, each
 * node pulses as data arrives, and the dashboard bars move. Reduced motion shows the same picture standing still.
 */
export function HeroDiagram({ labels }: { labels: Labels }) {
  return (
    <>
      {LAYOUTS.map((l) => (
        <Diagram key={l.id} layout={l} labels={labels} />
      ))}
    </>
  );
}

function Diagram({ layout, labels }: { layout: Layout; labels: Labels }) {
  const names = [labels.sensor, labels.plc, labels.scada, labels.cloud];
  const { x: X, y: Y, node: NODE } = layout;
  const lane = { '--lane': `${X[3]! - X[0]!}px` } as React.CSSProperties;
  const iconScale = NODE.h < 70 ? 0.85 : 1;
  return (
    <svg
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      className={`${styles.diagram} ${layout.className}`}
      role="img"
      aria-labelledby={`cp-diagram-title-${layout.id} cp-diagram-desc-${layout.id}`}
    >
      <title id={`cp-diagram-title-${layout.id}`}>{labels.title}</title>
      <desc id={`cp-diagram-desc-${layout.id}`}>{labels.desc}</desc>

      {/* lane and data dots: drawn first so the nodes cover them as they pass through */}
      <line x1={X[0]} y1={Y} x2={X[3]} y2={Y} stroke="rgba(255,255,255,0.28)" strokeWidth="2" strokeDasharray="4 6" />
      {[0, 1, 2, 3].map((d) => (
        <circle key={d} cx={X[0]} cy={Y} r="5" fill="#7FD6DD" className={styles.dot} style={{ ...lane, '--d': d } as React.CSSProperties} />
      ))}

      {X.map((cx, i) => (
        <g key={cx}>
          <rect
            x={cx - NODE.w / 2}
            y={Y - NODE.h / 2}
            width={NODE.w}
            height={NODE.h}
            rx={NODE.r}
            fill="none"
            stroke={i === 1 ? '#E0743A' : '#7FD6DD'}
            strokeWidth="2"
            className={styles.ring}
            style={{ '--d': i } as React.CSSProperties}
          />
          <rect
            x={cx - NODE.w / 2}
            y={Y - NODE.h / 2}
            width={NODE.w}
            height={NODE.h}
            rx={NODE.r}
            fill="#0E2C55"
            stroke={i === 1 ? '#E0743A' : '#3E8F98'}
            strokeWidth="1.5"
          />
          <g transform={`translate(${cx - 18 * iconScale} ${Y - 18 * iconScale}) scale(${iconScale})`} fill="none" stroke="#E8F4F6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {i === 0 && <SensorIcon />}
            {i === 1 && <PlcIcon />}
            {i === 2 && <ScadaIcon />}
            {i === 3 && <DashboardIcon />}
          </g>
          <text x={cx} y={Y + NODE.h / 2 + 24} textAnchor="middle" fill="#FFFFFF" fontSize={layout.font} fontWeight="600">
            {names[i]}
          </text>
        </g>
      ))}
    </svg>
  );
}

function SensorIcon() {
  return (
    <>
      <circle cx="18" cy="22" r="4" />
      <path d="M11 15a10 10 0 0 1 14 0" />
      <path d="M6 10a17 17 0 0 1 24 0" />
      <path d="M18 26v6" />
    </>
  );
}

function PlcIcon() {
  return (
    <>
      <rect x="4" y="6" width="28" height="24" rx="3" />
      <path d="M11 6v24M18 6v24M25 6v24" />
      <circle cx="7.5" cy="11" r="1.2" fill="#E0743A" stroke="none" className={styles.blink} />
    </>
  );
}

function ScadaIcon() {
  return (
    <>
      <rect x="3" y="5" width="30" height="21" rx="3" />
      <path d="M8 20l6-6 5 4 8-8" />
      <path d="M13 31h10M18 26v5" />
    </>
  );
}

function DashboardIcon() {
  const bars = [
    { x: 8, h: 12 },
    { x: 16, h: 20 },
    { x: 24, h: 15 }
  ];
  return (
    <>
      <path d="M4 31h28" />
      {bars.map((b, d) => (
        <rect
          key={b.x}
          x={b.x}
          y={29 - b.h}
          width="5"
          height={b.h}
          rx="1"
          fill="#7FD6DD"
          stroke="none"
          className={styles.bar}
          style={{ '--d': d } as React.CSSProperties}
        />
      ))}
      <circle cx="30" cy="6" r="2.5" fill="#34D399" stroke="none" className={styles.blink} />
    </>
  );
}
