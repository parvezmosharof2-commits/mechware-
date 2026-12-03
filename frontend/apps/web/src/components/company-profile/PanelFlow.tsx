import styles from './company-profile.module.css';

/**
 * Decorative "current flow" through a control panel: inputs (sensor, button, limit switch) feed a PLC, the PLC drives a
 * motor, a valve and an operator screen. Pulses travel along the wires (SVG animation, no script); with reduced motion
 * they are hidden and the wiring stands still. Purely decorative, so it is hidden from assistive technology.
 */
const INPUTS = [
  { y: 66, label: 'I0.0' },
  { y: 150, label: 'I0.1' },
  { y: 234, label: 'I0.2' }
];
const OUTPUTS = [
  { y: 66, label: 'Q0.0' },
  { y: 150, label: 'Q0.1' },
  { y: 234, label: 'Q0.2' }
];
const PLC_Y = [104, 150, 196];

const inPath = (i: number) => `M92,${INPUTS[i]!.y} H160 V${PLC_Y[i]} H250`;
const outPath = (i: number) => `M390,${PLC_Y[i]} H460 V${OUTPUTS[i]!.y} H528`;
const WIRE = ['#3E8FB0', '#E0743A', '#D9B84A'];

export function PanelFlow() {
  return (
    <svg aria-hidden focusable="false" viewBox="0 0 640 300" className={styles.panelSvg}>
      <defs>
        <linearGradient id="pf-plc" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1b4a72" />
          <stop offset="1" stopColor="#0f2f4f" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="638" height="298" rx="14" fill="#0b2545" stroke="#ffffff22" />
      {/* terminal rails */}
      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
        <rect key={i} x={36 + i * 18} y="276" width="12" height="10" rx="2" fill="#ffffff1f" />
      ))}
      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
        <rect key={i} x={430 + i * 18} y="276" width="12" height="10" rx="2" fill="#ffffff1f" />
      ))}

      {/* wires */}
      {INPUTS.map((_, i) => (
        <path key={`wi${i}`} id={`pf-in-${i}`} d={inPath(i)} fill="none" stroke={WIRE[i]} strokeWidth="3" strokeLinejoin="round" opacity="0.85" />
      ))}
      {OUTPUTS.map((_, i) => (
        <path key={`wo${i}`} id={`pf-out-${i}`} d={outPath(i)} fill="none" stroke={WIRE[(i + 1) % 3]} strokeWidth="3" strokeLinejoin="round" opacity="0.85" />
      ))}

      {/* inputs: sensor, push button, limit switch */}
      {INPUTS.map((p, i) => (
        <g key={`in${i}`}>
          <rect x="28" y={p.y - 22} width="64" height="44" rx="8" fill="#12385e" stroke="#ffffff33" />
 {i === 0 && <circle cx="46" cy={p.y} r="9" fill="none" stroke="#9FDDE2" strokeWidth="3" />}
          {i === 1 && <circle cx="46" cy={p.y} r="9" fill="#9FDDE2" />}
          {i === 2 && <path d={`M37,${p.y + 8} L46,${p.y - 8} L55,${p.y + 8}`} fill="none" stroke="#9FDDE2" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}
          <text x="75" y={p.y + 4} fill="#ffffffb3" fontSize="11" textAnchor="middle" fontFamily="ui-monospace, monospace">{p.label}</text>
        </g>
      ))}

      {/* PLC */}
      <rect x="250" y="56" width="140" height="190" rx="10" fill="url(#pf-plc)" stroke="#ffffff44" />
      <text x="320" y="84" fill="#fff" fontSize="18" fontWeight="700" textAnchor="middle" fontFamily="ui-sans-serif, system-ui, sans-serif">PLC</text>
      {[0, 1, 2, 3].map((i) => (
        <circle key={i} cx={278 + i * 28} cy="222" r="5" fill={i % 2 ? '#E0743A' : '#4ADE80'} className={styles.led} style={{ animationDelay: `${i * 0.35}s` }} />
      ))}
      <rect x="268" y="108" width="104" height="52" rx="6" fill="#0b2545" stroke="#ffffff22" />
      <path d="M278,148 H300 V122 H326 V140 H350 V118 H364" fill="none" stroke="#9FDDE2" strokeWidth="2" className={styles.plcTrace} />

      {/* outputs: motor, valve, screen */}
      {OUTPUTS.map((p, i) => (
        <g key={`out${i}`}>
          <rect x="528" y={p.y - 24} width="84" height="48" rx="8" fill="#12385e" stroke="#ffffff33" />
          {i === 0 && (
            <g className={styles.spin} style={{ transformOrigin: '556px ' + p.y + 'px' }}>
              <circle cx="556" cy={p.y} r="13" fill="none" stroke="#F4B48C" strokeWidth="3" />
              <path d={`M556,${p.y - 13} V${p.y + 13} M543,${p.y} H569`} stroke="#F4B48C" strokeWidth="2.5" />
            </g>
          )}
          {i === 1 && <path d={`M542,${p.y - 12} L570,${p.y + 12} V${p.y - 12} L542,${p.y + 12} Z`} fill="none" stroke="#F4B48C" strokeWidth="3" strokeLinejoin="round" />}
          {i === 2 && (
            <g>
              <rect x="543" y={p.y - 13} width="28" height="20" rx="3" fill="none" stroke="#F4B48C" strokeWidth="3" />
              <path d={`M547,${p.y + 2} l6,-6 l5,4 l8,-8`} fill="none" stroke="#9FDDE2" strokeWidth="2" />
            </g>
          )}
          <text x="591" y={p.y + 4} fill="#ffffffb3" fontSize="11" textAnchor="middle" fontFamily="ui-monospace, monospace">{p.label}</text>
        </g>
      ))}

      {/* pulses */}
      <g className={styles.pulses}>
        {INPUTS.map((_, i) => (
          <circle key={`pi${i}`} r="5" fill="#9FDDE2">
            <animateMotion dur="2.6s" begin={`${i * 0.7}s`} repeatCount="indefinite" calcMode="linear">
              <mpath href={`#pf-in-${i}`} />
            </animateMotion>
          </circle>
        ))}
        {OUTPUTS.map((_, i) => (
          <circle key={`po${i}`} r="5" fill="#F4B48C">
            <animateMotion dur="2.6s" begin={`${1.3 + i * 0.7}s`} repeatCount="indefinite" calcMode="linear">
              <mpath href={`#pf-out-${i}`} />
            </animateMotion>
          </circle>
        ))}
      </g>
    </svg>
  );
}
