import { LINE, flashDelay, passTime, productDelay } from '../../lib/company-profile-media';
import styles from './company-profile.module.css';
import { LineCounters } from './LineCounters';

type Labels = {
  title: string;
  desc: string;
  stations: { sensor: string; plc: string; robot: string; quality: string; scada: string };
  produced: string;
  rejected: string;
  yield: string;
  bin: string;
};

type Layout = {
  id: string;
  w: number;
  h: number;
  /** belt runs from S to E; stations stand at fixed fractions of that length */
  S: number;
  E: number;
  beltY: number;
  boxW: number;
  boxH: number;
  boxY: number;
  labelY: number;
  font: number;
  /** product scale */
  k: number;
  className: string;
};

const LAYOUTS: Layout[] = [
  { id: 'w', w: 640, h: 318, S: 10, E: 630, beltY: 212, boxW: 100, boxH: 78, boxY: 36, labelY: 22, font: 15, k: 1.4, className: 'hidden sm:block' },
  { id: 'n', w: 360, h: 266, S: 6, E: 354, beltY: 180, boxW: 56, boxH: 56, boxY: 34, labelY: 20, font: 12, k: 1, className: 'block sm:hidden' }
];

const css = (v: Record<string, string | number>) => v as unknown as React.CSSProperties;

/**
 * The hero's animated production line, pure SVG + CSS: six products ride a conveyor past a sensor, a PLC, an actuator, a
 * quality gate and the SCADA station. Sensors flash as a product passes, the actuator presses, and one product in every
 * cycle is knocked into the reject bin. Only transform and opacity move. Reduced motion shows the same picture standing still.
 */
export function ProductionLine({ labels }: { labels: Labels }) {
  return (
    <div>
      {LAYOUTS.map((l) => (
        <Line key={l.id} layout={l} labels={labels} />
      ))}
      <LineCounters labels={{ produced: labels.produced, rejected: labels.rejected, yield: labels.yield }} />
    </div>
  );
}

function Line({ layout: L, labels }: { layout: Layout; labels: Labels }) {
  const lane = L.E - L.S;
  const xs = LINE.stations.map((f) => L.S + lane * f);
  const names = [labels.stations.sensor, labels.stations.plc, labels.stations.robot, labels.stations.quality, labels.stations.scada];
  const spacing = LINE.cycle / LINE.count;
  const beltSpeed = lane / LINE.cycle; // px per second
  const dash = 40;
  const boxBottom = L.boxY + L.boxH;
  const productTop = 36 * L.k;
  const reach = L.beltY - productTop - 4 - boxBottom; // how far a pusher head can travel below the box
  const retract = Math.round(reach * 0.75);
  const gateDelay = passTime(LINE.stations[LINE.rejectStation]!, productDelay(LINE.rejectProduct)) - 0.25;
  const iconScale = L.w < 400 ? 0.8 : 1;

  return (
    <svg
      viewBox={`0 0 ${L.w} ${L.h}`}
      className={`${styles.line} ${L.className}`}
      role="img"
      aria-labelledby={`cp-line-title-${L.id} cp-line-desc-${L.id}`}
      style={css({ '--lane': `${lane}px`, '--cycle': `${LINE.cycle}s`, '--spacing': `${spacing}s`, '--belt': `${dash / beltSpeed}s`, '--retract': `${-retract}px` })}
    >
      <title id={`cp-line-title-${L.id}`}>{labels.title}</title>
      <desc id={`cp-line-desc-${L.id}`}>{labels.desc}</desc>
      <defs>
        <clipPath id={`cp-belt-${L.id}`}>
          <rect x={L.S - 4} y={L.beltY} width={lane + 8} height="12" rx="6" />
        </clipPath>
      </defs>

      {/* belt: legs, body, and a moving dash pattern that makes the belt look like it is running */}
      {[0.05, 0.3, 0.55, 0.8, 0.98].map((f) => (
        <rect key={f} x={L.S + lane * f - 3} y={L.beltY + 12} width="6" height={L.h - L.beltY - 40 * L.k - 8} fill="#12335c" />
      ))}
      <rect x={L.S - 4} y={L.beltY} width={lane + 8} height="12" rx="6" fill="#16406e" stroke="#3E8F98" strokeOpacity="0.6" />
      <g clipPath={`url(#cp-belt-${L.id})`}>
        <line x1={L.S - dash * 2} y1={L.beltY + 6} x2={L.E + dash * 2} y2={L.beltY + 6} stroke="#9FDDE2" strokeOpacity="0.55" strokeWidth="2" strokeDasharray={`${dash * 0.35} ${dash * 0.65}`} className={styles.beltDash} />
      </g>

      {/* reject bin under the quality station */}
      <g>
        <path
          d={`M${xs[3]! - 26 * L.k} ${L.beltY + 22} h${52 * L.k} l${-5 * L.k} ${38 * L.k} h${-42 * L.k} z`}
          fill="#3b1d2b"
          stroke="#F87171"
          strokeOpacity="0.7"
          strokeWidth="1.5"
        />
      </g>

      {/* stations */}
      {xs.map((cx, i) => {
        const key = i;
        const hot = i === 1 || i === 3;
        return (
          <g key={key}>
            <text x={cx} y={L.labelY} textAnchor="middle" fill="#FFFFFF" fontSize={L.font} fontWeight="600">
              {names[i]}
            </text>
            {/* beam from the station down to the belt: flashes when a product crosses it */}
            {(i === 0 || i === 3) && (
              <line
                x1={cx}
                y1={boxBottom}
                x2={cx}
                y2={L.beltY}
                stroke={i === 0 ? '#7FD6DD' : '#34D399'}
                strokeWidth="2"
                strokeDasharray="3 5"
                className={styles.beam}
                style={css({ '--fd': `${flashDelay(LINE.stations[i]!).toFixed(3)}s` })}
              />
            )}
            {/* pushers: the actuator presses on every product, the quality gate only on the bad one */}
            {i === 2 && <Pusher cx={cx} y0={L.boxY + L.boxH / 2} y1={boxBottom + reach} color="#E0743A" className={styles.actuator} delay={flashDelay(LINE.stations[2]!) - 0.2} />}
            {i === 3 && <Pusher cx={cx} y0={L.boxY + L.boxH / 2} y1={boxBottom + reach} color="#F87171" className={styles.gate} delay={gateDelay} />}
            <rect x={cx - L.boxW / 2} y={L.boxY} width={L.boxW} height={L.boxH} rx={L.w < 400 ? 10 : 14} fill="none" stroke={hot ? '#E0743A' : '#7FD6DD'} strokeWidth="2" className={styles.ring} style={css({ '--fd': `${flashDelay(LINE.stations[i]!).toFixed(3)}s` })} />
            <rect x={cx - L.boxW / 2} y={L.boxY} width={L.boxW} height={L.boxH} rx={L.w < 400 ? 10 : 14} fill="#0E2C55" stroke={hot ? '#E0743A' : '#3E8F98'} strokeWidth="1.5" />
            <g transform={`translate(${cx - 18 * iconScale} ${L.boxY + L.boxH / 2 - 18 * iconScale}) scale(${iconScale})`} fill="none" stroke="#E8F4F6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {i === 0 && <SensorIcon />}
              {i === 1 && <PlcIcon />}
              {i === 2 && <ActuatorIcon />}
              {i === 3 && <CameraIcon />}
              {i === 4 && <DashboardIcon />}
            </g>
          </g>
        );
      })}

      {/* products */}
      <g transform={`translate(${L.S} ${L.beltY})`}>
        {Array.from({ length: LINE.count }, (_, i) => {
          const rejected = i === LINE.rejectProduct;
          return (
            <g
              key={i}
              className={rejected ? styles.reject : styles.prod}
              style={css({ '--d': `${productDelay(i)}s`, '--sx': `${Math.round(lane * (0.06 + i * 0.17))}px` })}
            >
              <g transform={`scale(${L.k})`}>
                <Shape kind={i % 3} bad={rejected} />
              </g>
            </g>
          );
        })}
      </g>
      <text x={xs[3]!} y={L.beltY + 22 + 38 * L.k + 15} textAnchor="middle" fill="#F4A3A3" fontSize={L.font - 3} fontWeight="600">
        {labels.bin}
      </text>
    </svg>
  );
}


function Pusher({ cx, y0, y1, color, className, delay }: { cx: number; y0: number; y1: number; color: string; className: string; delay: number }) {
  return (
    <g className={className} style={css({ '--pd': `${delay.toFixed(3)}s` })}>
      <rect x={cx - 3} y={y0} width="6" height={y1 - y0} fill="#9FB6CC" />
      <rect x={cx - 13} y={y1 - 6} width="26" height="7" rx="3" fill={color} />
    </g>
  );
}

function Shape({ kind, bad }: { kind: number; bad: boolean }) {
  return (
    <>
      {kind === 0 && (
        <>
          <rect x="-14" y="-24" width="28" height="24" rx="2" fill="#F4B48C" />
          <rect x="-14" y="-15" width="28" height="4" fill="#C9825A" />
        </>
      )}
      {kind === 1 && (
        <>
          <rect x="-9" y="-26" width="18" height="26" rx="4" fill="#7FD6DD" />
          <rect x="-4" y="-33" width="8" height="8" rx="1.5" fill="#7FD6DD" />
          <rect x="-5" y="-36" width="10" height="4" rx="1" fill="#E8F4F6" />
        </>
      )}
      {kind === 2 && (
        <>
          <circle cx="0" cy="-13" r="13" fill="#E8F4F6" />
          <circle cx="0" cy="-13" r="5" fill="#0E2C55" />
        </>
      )}
      {bad && <rect x="-15" y="-27" width="30" height="27" rx="3" fill="#EF4444" className={styles.bad} />}
    </>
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

function ActuatorIcon() {
  return (
    <>
      <rect x="10" y="4" width="16" height="13" rx="2" />
      <path d="M18 17v10" />
      <path d="M11 31h14" />
      <path d="M14 21l4 4 4-4" />
    </>
  );
}

function CameraIcon() {
  return (
    <>
      <rect x="4" y="10" width="28" height="20" rx="3" />
      <circle cx="18" cy="20" r="6" />
      <path d="M12 10l2-4h8l2 4" />
      <circle cx="18" cy="20" r="1.8" fill="#34D399" stroke="none" className={styles.blink} />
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
        <rect key={b.x} x={b.x} y={29 - b.h} width="5" height={b.h} rx="1" fill="#7FD6DD" stroke="none" className={styles.bar} style={css({ '--d': d })} />
      ))}
      <circle cx="30" cy="6" r="2.5" fill="#34D399" stroke="none" className={styles.blink} />
    </>
  );
}
