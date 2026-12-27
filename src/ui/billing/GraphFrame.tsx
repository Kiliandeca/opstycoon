import { useState, type MouseEvent, type ReactNode } from 'react';
import styles from './BillingView.module.css';

export interface Tick {
  readonly label: string;
  /** Where it is, in percent from the top. */
  readonly at: number;
}

interface Props {
  readonly label: string;
  /** The range: "2 min". */
  readonly span: string;
  /** What the scale counts: "$ a minute". */
  readonly unit: string;
  readonly ticks: readonly Tick[];
  /** How many points the graph has, at equal distances. */
  readonly count: number;
  /** The lines, in a 100 by 100 SVG stretched over the graph. */
  readonly children: ReactNode;
  /** What hovering a point reads. */
  readonly readout: (index: number) => ReactNode;
}

/** What the Billing tab's graphs share (D180): the scale, the time under them and the hover readout. */
export function GraphFrame({ label, span, unit, ticks, count, children, readout }: Props) {
  const [hovered, setHovered] = useState<number | null>(null);
  const onMove = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    setHovered(Math.min(count - 1, Math.max(0, Math.round(share * (count - 1)))));
  };
  const center = hovered === null ? 0 : (hovered / (count - 1)) * 100;

  return (
    <figure className={styles.figure} aria-label={label}>
      <div className={styles.scale} aria-hidden="true">
        {ticks.map((tick) => (
          <span key={tick.at} style={{ top: `${tick.at}%` }}>
            {tick.label}
          </span>
        ))}
      </div>
      <div className={styles.plot} onMouseMove={onMove} onMouseLeave={() => setHovered(null)}>
        {ticks.map((tick) => (
          <span key={tick.at} className={styles.gridLine} style={{ top: `${tick.at}%` }} />
        ))}
        <svg className={styles.lines} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {children}
        </svg>
        {hovered !== null && (
          <>
            <span className={styles.guide} style={{ left: `${center}%` }} />
            <div
              className={styles.tooltip}
              style={center > 50 ? { right: `${100 - center + 2}%` } : { left: `${center + 2}%` }}
              role="status"
            >
              {readout(hovered)}
            </div>
          </>
        )}
      </div>
      <figcaption className={styles.axis}>
        <span>{span} ago</span>
        <span>{unit}</span>
        <span>now</span>
      </figcaption>
    </figure>
  );
}
