import { LINE, flashDelay, passTime, productDelay } from '../../lib/company-profile-media';
import styles from './company-profile.module.css';
import { LineCounters, LineStatus } from './LineCounters';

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
  /** top of the station glyphs and their scale (glyphs are drawn in a 48 x 48 box) */
  gy: number;
  s: number;
  /** baselines of the mono tag and of the station name (tagY 0 = no tag) */
  tagY: number;
  nameY: number;
  /** extra drop of the name of every second station (phones: Bangla names are too wide to share a row) */
  stagger: number;
  font: number;
  tagFont: number;
  /** product scale */
  k: number;
  className: string;
};

const LAYOUTS: Layout[] = [
  { id: 'w', w: 560, h: 308, S: 8, E: 552, beltY: 206, gy: 44, s: 1.5, tagY: 14, nameY: 32, stagger: 0, font: 14, tagFont: 11, k: 1.4, className: 'hidden sm:block' },
  { id: 'n', w: 320, h: 232, S: 6, E: 314, beltY: 156, gy: 38, s: 1, tagY: 0, nameY: 14, stagger: 14, font: 11, tagFont: 9, k: 1, className: 'block sm:hidden' }
];

/** Equipment tags, as on a real P&ID: technical, so they are not translated. */
const TAGS = ['S-101', 'PLC-01', 'Y-201', 'QC-01', 'SCADA'];

const INK = '#CFE9ED';
const CYAN = '#9FDDE2';
const ORANGE = '#E2642A';
const GREEN = '#4ADE80';
const FILL = '#0B2A52';

const css = (v: Record<string, string | number>) => v as unknown as React.CSSProperties;

/**
 * The hero's animated production line, drawn as a SCADA mimic in thin SVG line-art: six products ride a conveyor past a
 * photo-eye, a PLC rack, a pneumatic pusher, a vision camera and the SCADA screen. A signal pulse runs along the control
 * wire as each product breaks the beam, the camera scans, and one product in every cycle is pushed into the reject chute.
 * Only transform and opacity move. Reduced motion shows the same picture standing still.
 */
export function ProductionLine({ labels }: { labels: Labels }) {
  return (
    <div className={styles.hmi}>
      <LineStatus />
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
  const glBottom = L.gy + 42 * L.s; // lowest drawn point of any glyph
  const wireY = glBottom + 8;
  const productTop = 36 * L.k;
  const reach = L.beltY - productTop - 4 - glBottom; // how far a pusher head can travel below the glyph
  const retract = Math.round(reach * 0.75);
  const gateDelay = passTime(LINE.stations[LINE.rejectStation]!, productDelay(LINE.rejectProduct)) - 0.25;
  const fd0 = flashDelay(LINE.stations[0]);
  const sw = 1.2 / L.s; // glyph stroke, so every line is ~1.2 px on screen
  const rollerR = L.k > 1 ? 6 : 5;
  const rev = (2 * Math.PI * rollerR) / beltSpeed;
  const beltH = rollerR * 2 + 4;
  const rollers = Math.floor(lane / (rollerR * 2 + 10));
  const stationFd = (i: number) => (i === 0 ? fd0 : (fd0 + 0.5 * i - 0.05) % spacing);
  const lensY = [0, 0, 0, L.gy + 25 * L.s, 0];
  const cx3 = xs[3]!;

  return (
    <svg
      viewBox={`0 0 ${L.w} ${L.h}`}
      className={`${styles.line} ${L.className}`}
      role="img"
      aria-labelledby={`cp-line-title-${L.id} cp-line-desc-${L.id}`}
      style={css({ '--lane': `${lane}px`, '--cycle': `${LINE.cycle}s`, '--spacing': `${spacing}s`, '--belt': `${dash / beltSpeed}s`, '--rev': `${rev.toFixed(2)}s`, '--retract': `${-retract}px` })}
    >
      <title id={`cp-line-title-${L.id}`}>{labels.title}</title>
      <desc id={`cp-line-desc-${L.id}`}>{labels.desc}</desc>
      <defs>
        <clipPath id={`cp-belt-${L.id}`}>
          <rect x={L.S} y={L.beltY} width={lane} height={beltH} rx={beltH / 2} />
        </clipPath>
        <clipPath id={`cp-cone-${L.id}`}>
          <path d={`M${cx3 - 3} ${lensY[3]} L${cx3 + 3} ${lensY[3]} L${cx3 + 22 * L.k} ${L.beltY} L${cx3 - 22 * L.k} ${L.beltY} Z`} />
        </clipPath>
        <clipPath id={`cp-screen-${L.id}`}>
          <rect x="6" y="8" width="36" height="24" />
        </clipPath>
      </defs>

      {/* control wire under the stations, with a node at each one */}
      <g fill="none" stroke={CYAN} strokeOpacity="0.4" strokeWidth="1">
        <line x1={xs[0]} y1={wireY} x2={xs[4]} y2={wireY} />
        {xs.map((cx) => (
          <g key={cx}>
            <line x1={cx} y1={glBottom} x2={cx} y2={wireY} strokeOpacity="0.3" />
            <circle cx={cx} cy={wireY} r="2.5" fill={FILL} strokeOpacity="0.7" />
          </g>
        ))}
      </g>
      {xs.slice(0, 4).map((cx, i) => (
        <circle key={cx} cx={cx} cy={wireY} r="2.6" fill={CYAN} className={styles.pulse} style={css({ '--seg': `${xs[i + 1]! - cx}px`, '--fd': `${((fd0 + 0.5 * i) % spacing).toFixed(3)}s` })} />
      ))}

      {/* conveyor: legs, belt loop with turning rollers and a moving tick texture */}
      <g stroke={CYAN} strokeOpacity="0.3" strokeWidth="1">
        {[0.05, 0.3, 0.55, 0.8, 0.95].map((f) => (
          <line key={f} x1={L.S + lane * f} y1={L.beltY + beltH} x2={L.S + lane * f} y2={L.beltY + beltH + 14 * L.k} />
        ))}
      </g>
      <rect x={L.S} y={L.beltY} width={lane} height={beltH} rx={beltH / 2} fill="#0A2447" stroke={CYAN} strokeOpacity="0.55" />
      <g clipPath={`url(#cp-belt-${L.id})`}>
        <line x1={L.S - dash * 2} y1={L.beltY + 2.5} x2={L.E + dash * 2} y2={L.beltY + 2.5} stroke={CYAN} strokeOpacity="0.7" strokeWidth="2" strokeDasharray={`2 ${dash - 2}`} className={styles.beltDash} />
        {Array.from({ length: rollers }, (_, i) => {
          const rx = L.S + rollerR + 6 + i * ((lane - 2 * rollerR - 12) / Math.max(1, rollers - 1));
          const ry = L.beltY + beltH / 2 + 1;
          return (
            <g key={i} fill="none" stroke={CYAN} strokeOpacity="0.5" strokeWidth="1">
              <circle cx={rx} cy={ry} r={rollerR - 1.5} />
              <line className={styles.roller} x1={rx} y1={ry} x2={rx} y2={ry - rollerR + 1.5} />
            </g>
          );
        })}
      </g>

      {/* reject chute and bin under the quality station */}
      <path
        d={`M${cx3 - 24 * L.k} ${L.beltY + beltH + 4} h${48 * L.k} l${-6 * L.k} ${34 * L.k} h${-36 * L.k} z`}
        fill="rgba(226,100,42,0.08)"
        stroke={ORANGE}
        strokeOpacity="0.85"
        strokeWidth="1.2"
      />

      {/* stations: tag, name, schematic glyph */}
      {xs.map((cx, i) => {
        const fd = stationFd(i);
        return (
          <g key={cx}>
            {L.tagY > 0 && (
              <text x={cx} y={L.tagY} textAnchor="middle" fill={CYAN} fillOpacity="0.85" fontSize={L.tagFont} letterSpacing="0.08em" className={styles.mono}>
                {TAGS[i]}
              </text>
            )}
            <text x={cx} y={L.nameY + (i % 2 === 1 ? L.stagger : 0)} textAnchor="middle" fill="#FFFFFF" fontSize={L.font} fontWeight="600">
              {names[i]}
            </text>

            {/* sensor beam, broken while a product crosses it */}
            {i === 0 && (
              <>
                <line x1={cx} y1={L.gy + 20 * L.s} x2={cx} y2={L.beltY} stroke={CYAN} strokeWidth="1.2" strokeDasharray="3 4" className={styles.beam} style={css({ '--fd': `${(fd - 0.35).toFixed(3)}s` })} />
                <circle cx={cx} cy={L.beltY} r="2" fill={CYAN} />
              </>
            )}

            {/* pushers: the actuator presses on every product, the quality gate only on the bad one (drawn behind the glyph) */}
            {i === 2 && <Pusher cx={cx} top={L.gy + 12 * L.s} y1={glBottom + reach} color={CYAN} className={styles.actuator} delay={flashDelay(LINE.stations[2]!) - 0.2} />}
            {i === 3 && <Pusher cx={cx} top={L.gy + 14 * L.s} y1={glBottom + reach} color={ORANGE} className={styles.gate} delay={gateDelay} />}

            {/* camera cone and its scan line */}
            {i === 3 && (
              <>
                <path d={`M${cx - 3} ${lensY[3]} L${cx + 3} ${lensY[3]} L${cx + 22 * L.k} ${L.beltY} L${cx - 22 * L.k} ${L.beltY} Z`} fill={CYAN} fillOpacity="0.07" stroke={CYAN} strokeOpacity="0.35" strokeDasharray="2 3" />
                <g clipPath={`url(#cp-cone-${L.id})`}>
                  <line
                    x1={cx - 24 * L.k}
                    x2={cx + 24 * L.k}
                    y1={lensY[3]}
                    y2={lensY[3]}
                    stroke={GREEN}
                    strokeWidth="1.5"
                    className={styles.scan}
                    style={css({ '--fd': `${flashDelay(LINE.stations[3]).toFixed(3)}s`, '--scan-h': `${(L.beltY - lensY[3]!).toFixed(0)}px` })}
                  />
                </g>
              </>
            )}

            <g transform={`translate(${cx - 24 * L.s} ${L.gy}) scale(${L.s})`} fill={FILL} stroke={INK} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
              {i === 0 && <SensorGlyph fd={fd} />}
              {i === 1 && <PlcGlyph fd={fd} />}
              {i === 2 && <ActuatorGlyph />}
              {i === 3 && <CameraGlyph />}
              {i === 4 && <ScadaGlyph fd={fd} clip={`cp-screen-${L.id}`} />}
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
      <text x={cx3} y={L.beltY + beltH + 4 + 34 * L.k + 15} textAnchor="middle" fill="#F5A27C" fontSize={L.font - 2} fontWeight="600" letterSpacing="0.04em">
        {labels.bin}
      </text>
    </svg>
  );
}

/** The rod slides inside a static clip that starts under the glyph body, so a retracted rod never shows above it (or through the label). */
function Pusher({ cx, top, y1, color, className, delay }: { cx: number; top: number; y1: number; color: string; className: string; delay: number }) {
  const id = `cp-push-${className}-${Math.round(cx)}`;
  return (
    <g clipPath={`url(#${id})`}>
      <clipPath id={id}>
        <rect x={cx - 14} y={top} width="28" height={y1 - top + 2} />
      </clipPath>
      <g className={className} style={css({ '--pd': `${delay.toFixed(3)}s` })}>
        <line x1={cx} y1={top} x2={cx} y2={y1 - 4} stroke="#9FB6CC" strokeWidth="2.2" />
        <rect x={cx - 12} y={y1 - 5} width="24" height="5" rx="1" fill={FILL} stroke={color} strokeWidth="1.3" />
      </g>
    </g>
  );
}

/** Minimal silhouettes: carton, bottle, can. Line-art on a dark fill, so they read on the belt without cartoon colour. */
function Shape({ kind, bad }: { kind: number; bad: boolean }) {
  const common = { fill: '#0F3260', stroke: '#E8F4F6', strokeWidth: 1.3, vectorEffect: 'non-scaling-stroke' as const };
  return (
    <>
      {kind === 0 && (
        <>
          <rect x="-13" y="-22" width="26" height="22" rx="1" {...common} />
          <path d="M-13 -14h26M-3 -22v8h6v-8" fill="none" stroke="#E8F4F6" strokeOpacity="0.55" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </>
      )}
      {kind === 1 && (
        <path d="M-8 0v-20q0-4 3-6v-6h10v6q3 2 3 6v20z" {...common} strokeLinejoin="round" />
      )}
      {kind === 2 && (
        <>
          <path d="M-10 -24v22a10 3 0 0 0 20 0v-22" {...common} />
          <ellipse cx="0" cy="-24" rx="10" ry="3" {...common} />
        </>
      )}
      {bad && <rect x="-14" y="-33" width="28" height="34" rx="2" fill="rgba(226,100,42,0.42)" stroke={ORANGE} strokeWidth="1.6" vectorEffect="non-scaling-stroke" className={styles.bad} />}
    </>
  );
}

/* Glyphs: drawn in a 48 x 48 box, thin lines, as on a control-system schematic. */

function SensorGlyph({ fd }: { fd: number }) {
  return (
    <>
      <path d="M14 9H8V2" fill="none" />
      <rect x="14" y="3" width="20" height="17" rx="2" />
      <circle cx="24" cy="12" r="5" />
      <circle cx="24" cy="12" r="1.6" fill={CYAN} stroke="none" />
      <circle cx="30" cy="6.5" r="1.3" fill={GREEN} stroke="none" className={styles.led} style={css({ '--fd': `${fd.toFixed(3)}s` })} />
    </>
  );
}

function PlcGlyph({ fd }: { fd: number }) {
  const dim = [
    [24, 21],
    [24, 27],
    [24, 33],
    [36, 15],
    [36, 21],
    [36, 27],
    [36, 33]
  ];
  return (
    <>
      <rect x="4" y="5" width="40" height="36" rx="2" />
      <rect x="7" y="8" width="10" height="30" rx="1" />
      <rect x="19" y="8" width="10" height="30" rx="1" />
      <rect x="31" y="8" width="10" height="30" rx="1" />
      <rect x="9" y="22" width="6" height="5" fill="none" strokeOpacity="0.6" />
      <circle cx="12" cy="13" r="1.3" fill={GREEN} stroke="none" className={styles.blink} />
      <circle cx="24" cy="15" r="1.4" fill={GREEN} stroke="none" className={styles.led} style={css({ '--fd': `${fd.toFixed(3)}s` })} />
      {dim.map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.3" fill={CYAN} fillOpacity="0.4" stroke="none" />
      ))}
    </>
  );
}

function ActuatorGlyph() {
  return (
    <>
      <rect x="14" y="4" width="20" height="17" rx="1.5" />
      <path d="M12 4h24M14 12h20" fill="none" />
      <path d="M34 8h6V3" fill="none" />
      <path d="M14 16h-5v6" fill="none" />
    </>
  );
}

function CameraGlyph() {
  return (
    <>
      <rect x="8" y="5" width="32" height="15" rx="2" />
      <rect x="18" y="20" width="12" height="5" rx="1" />
      <circle cx="16" cy="12" r="3" fill="none" />
      <circle cx="33" cy="9" r="1.4" fill={GREEN} stroke="none" className={styles.blink} />
      <path d="M26 12h8" fill="none" strokeOpacity="0.6" />
    </>
  );
}

function ScadaGlyph({ fd, clip }: { fd: number; clip: string }) {
  const curve = 'M0 16 6 11 12 14 18 6 24 10 30 4 36 16 42 11 48 14 54 6 60 10 66 4 72 16';
  return (
    <>
      <rect x="4" y="5" width="40" height="29" rx="2" />
      <rect x="6" y="8" width="36" height="24" fill="#071a33" strokeOpacity="0.5" />
      <g clipPath={`url(#${clip})`}>
        <g transform="translate(6 12)">
          <path d={curve} fill="none" stroke={CYAN} strokeWidth="1.2" className={styles.trend} />
        </g>
      </g>
      <path d="M24 34v5M15 40h18" fill="none" />
      <circle cx="39" cy="11" r="1.3" fill={GREEN} stroke="none" className={styles.led} style={css({ '--fd': `${fd.toFixed(3)}s` })} />
    </>
  );
}
