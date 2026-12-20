import { useState, type MouseEvent } from 'react';
import { cx } from '../classNames';
import { agoText, nearestSample } from '../presenters/graphHover';
import styles from './UsageGraph.module.css';

/** One line of a graph as the hover readout reads it. */
export interface HoverLine {
  readonly label: string;
  /** Its value at each sample time; null for a gap. */
  readonly values: readonly (number | null)[];
  /** Class of its dot and swatch, from UsageGraph.module.css. */
  readonly tone: string;
  readonly format: (value: number) => string;
  /** What a gap reads as: "down" for a VM or component, "–" for no request served. */
  readonly missing?: string;
}

interface Props {
  /** The sample times, oldest first. */
  readonly times: readonly number[];
  readonly now: number;
  /** The graph's range, in seconds (D146). */
  readonly span: number;
  /** The graph's scale top, to place the dots. */
  readonly top: number;
  readonly lines: readonly HoverLine[];
}

/** Where a time sits across the graph, 0 (the range's start) to 1 (now). */
const positionOf = (time: number, now: number, span: number): number => Math.max(0, 1 - (now - time) / span);

/**
 * A graph's hover readout (D144): under the cursor, the nearest sample gets a guide line, a dot on
 * each line and a label with each line's value and how long ago it was.
 */
export function GraphHover({ times, now, span, top, lines }: Props) {
  const [index, setIndex] = useState<number | null>(null);

  const onMove = (event: MouseEvent<HTMLDivElement>) => {
    if (times.length === 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    setIndex(nearestSample(times, now - (1 - share) * span));
  };

  const time = index === null ? undefined : times[index];
  const left = time === undefined ? 0 : positionOf(time, now, span) * 100;

  return (
    <div className={styles.hoverArea} onMouseMove={onMove} onMouseLeave={() => setIndex(null)}>
      {index !== null && time !== undefined && (
        <>
          <span className={styles.guide} style={{ left: `${left}%` }} />
          {lines.map((line) => {
            const value = line.values[index];
            if (value === null || value === undefined) return null;
            const bottom = Math.min(100, (value / Math.max(top, 1e-9)) * 100);
            return (
              <span
                key={line.label}
                className={cx(styles.dot, styles[`${line.tone}Key`])}
                style={{ left: `${left}%`, bottom: `${bottom}%` }}
              />
            );
          })}
          <div
            className={cx(styles.readout, left > 50 && styles.readoutLeft)}
            style={left > 50 ? { right: `${100 - left}%` } : { left: `${left}%` }}
            role="status"
          >
            <span className={styles.readoutTime}>{agoText(now - time)}</span>
            {lines.map((line) => {
              const value = line.values[index];
              return (
                <span key={line.label} className={styles.readoutRow}>
                  <span className={cx(styles.key, styles[`${line.tone}Key`])} aria-hidden="true" />
                  {line.label}{' '}
                  {value === null || value === undefined ? (line.missing ?? 'down') : line.format(value)}
                </span>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
