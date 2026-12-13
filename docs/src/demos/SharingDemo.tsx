import { useState } from 'react';
import { sharingModes, visitors } from './sharing-demo.modes.ts';
import styles from './SharingDemo.module.css';

/** Shows which visitors get the same answer. */
export function SharingDemo() {
  const [mode, setMode] = useState(sharingModes[0]);

  return (
    <div className={styles.demo}>
      <div
        className={styles.modes}
        role="group"
        aria-label="What the key contains"
      >
        {sharingModes.map((item) => (
          <button
            key={item.label}
            type="button"
            aria-pressed={item === mode}
            onClick={() => setMode(item)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <svg viewBox="0 0 380 290" role="img" aria-label={mode.text}>
        {visitors.map(({ name, y }, index) => {
          const to = mode.answers[mode.answerOf[index]].y;
          const bend = 115 + Math.abs(to - y);
          return <path key={name} d={`M95 ${y}H115L${bend} ${to}H235`} />;
        })}
        {visitors.map(({ name, y }) => (
          <g key={name}>
            <circle cx="95" cy={y} r="11" />
            <text x="74" y={y + 6} textAnchor="end">
              {name}
            </text>
          </g>
        ))}
        {mode.answers.map(({ name, y }) => (
          <g key={name}>
            <rect x="217" y={y - 18} width="36" height="36" rx="18" />
            <text x="265" y={y + 6}>
              {name}
            </text>
          </g>
        ))}
      </svg>
      <p aria-live="polite">{mode.text}</p>
    </div>
  );
}
