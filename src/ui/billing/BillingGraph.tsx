import { useState, type MouseEvent } from 'react';
import type { BillingChart } from '../presenters/billingPresenter';
import { formatMoney } from '../presenters/moneyPresenter';
import styles from './BillingView.module.css';

interface Props {
  readonly chart: BillingChart;
  readonly label: string;
  /** The range: "2 min". */
  readonly span: string;
}

/**
 * Dollars a minute over the range (D180), as a cloud provider's cost analysis draws them: a line per
 * part, stacked on the one before, so the top line is the total. Hovering reads every part.
 */
export function BillingGraph({ chart, label, span }: Props) {
  const [hovered, setHovered] = useState<number | null>(null);
  const { series, columns, top } = chart;
  const column = hovered === null ? undefined : columns[hovered];

  const onMove = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    setHovered(Math.min(columns.length - 1, Math.max(0, Math.round(share * (columns.length - 1)))));
  };
  const center = hovered === null ? 0 : (hovered / (columns.length - 1)) * 100;

  return (
    <figure className={styles.figure} aria-label={label}>
      <div className={styles.scale} aria-hidden="true">
        {[top, top / 2, 0].map((value) => (
          <span key={value}>{formatMoney(value)}</span>
        ))}
      </div>
      <div className={styles.plot} onMouseMove={onMove} onMouseLeave={() => setHovered(null)}>
        <span className={styles.gridLine} style={{ top: 0 }} />
        <span className={styles.gridLine} style={{ top: '50%' }} />
        <svg className={styles.lines} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {stackedLines(chart).map(({ id, color, area, line }) => (
            <g key={id}>
              <polygon points={area} fill={color} className={styles.area} />
              <polyline points={line} stroke={color} className={styles.line} />
            </g>
          ))}
        </svg>
        {column && <span className={styles.guide} style={{ left: `${center}%` }} />}
        {column && (
          <div
            className={styles.tooltip}
            style={center > 50 ? { right: `${100 - center + 2}%` } : { left: `${center + 2}%` }}
            role="status"
          >
            <span className={styles.tooltipWhen}>{column.when}</span>
            {column.values === null ? (
              <span>No data yet</span>
            ) : (
              <>
                <span className={styles.tooltipRow}>
                  <strong>{formatMoney(column.total)}</strong> a minute in all
                </span>
                {/* Top of the stack first, as drawn. */}
                {series
                  .map((line, k) => ({ line, value: column.values?.[k] ?? 0 }))
                  .filter(({ value }) => value > 0)
                  .reverse()
                  .map(({ line, value }) => (
                    <span key={line.id} className={styles.tooltipRow}>
                      <i className={styles.lineKey} style={{ background: line.color }} />
                      <strong>{formatMoney(value)}</strong> {line.label}
                    </span>
                  ))}
              </>
            )}
          </div>
        )}
      </div>
      <figcaption className={styles.axis}>
        <span>{span} ago</span>
        <span>$ a minute</span>
        <span>now</span>
      </figcaption>
    </figure>
  );
}

interface StackedLine {
  readonly id: string;
  readonly color: string;
  /** SVG points, in percent of the graph: the line, and the band down to the line under it. */
  readonly line: string;
  readonly area: string;
}

/** One line per series, each on top of the ones before it, from where the history starts. */
function stackedLines({ series, columns, top }: BillingChart): StackedLine[] {
  const points = columns.flatMap(({ values }, i) =>
    values === null ? [] : [{ x: (i / (columns.length - 1)) * 100, values }],
  );
  // The first point alone would draw nothing: give it a little length.
  const [first] = points;
  if (points.length === 1 && first) points.unshift({ ...first, x: first.x - 50 / (columns.length - 1) });
  const heights = points.map(() => 0);
  const path = () => points.map(({ x }, i) => `${x.toFixed(2)},${(100 - (heights[i] ?? 0)).toFixed(2)}`);
  return series.map((item, k) => {
    const under = path();
    points.forEach(({ values }, i) => {
      heights[i] = (heights[i] ?? 0) + ((values[k] ?? 0) / top) * 100;
    });
    const line = path();
    return {
      id: item.id,
      color: item.color,
      line: line.join(' '),
      area: [...line, ...under.reverse()].join(' '),
    };
  });
}
