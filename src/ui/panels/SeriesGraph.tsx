import { useGraphRange } from '../graphRange';
import { peakBuckets } from '../presenters/graphBuckets';
import { GraphHover } from './GraphHover';
import styles from './UsageGraph.module.css';

/** One line of a graph: its values at the sample times (null for a gap) and its color. */
export interface Series {
  readonly label: string;
  readonly values: readonly (number | null)[];
  readonly tone: 'primary' | 'secondary' | 'danger';
  /** Its value as the hover readout shows it (D144). */
  readonly format: (value: number) => string;
  /** What a gap reads as in the hover readout. */
  readonly missing?: string;
}

interface Props {
  /** The sample times, oldest first, one per value of each series. */
  readonly times: readonly number[];
  readonly series: readonly Series[];
  /** The current time, so the graph ends at "now" even between samples. */
  readonly now: number;
  /** The scale's top, as text: "top 154 ms". */
  readonly formatTop: (top: number) => string;
  readonly label: string;
  /** A fixed limit drawn dashed, and part of the scale: a line's size, the 30 s timeout (D149). */
  readonly limit?: { readonly value: number; readonly label: string };
}

const WIDTH = 240;
const HEIGHT = 48;

/**
 * Several lines over the range the player picked (D146), like the usage graphs (D120): latency (p50
 * and p95) or requests. Each pixel shows the peak of the seconds it covers; the scale's top is the
 * highest value in the window.
 */
export function SeriesGraph({
  times: sampleTimes,
  series: sampleSeries,
  now,
  formatTop,
  label,
  limit,
}: Props) {
  const span = useGraphRange();
  const buckets = peakBuckets(
    sampleTimes,
    sampleSeries.map((line) => line.values),
    now,
    span,
    WIDTH,
  );
  const times = buckets.times;
  const series = sampleSeries.map((line, i) => ({ ...line, values: buckets.lines[i] ?? [] }));
  const top = Math.max(
    1e-9,
    limit?.value ?? 0,
    ...series.flatMap((line) => line.values.map((value) => value ?? 0)),
  );
  const x = (time: number) => Math.max(0, WIDTH - ((now - time) / span) * WIDTH);
  const y = (amount: number) => HEIGHT - (amount / top) * HEIGHT;

  // One polyline per run of values without a gap.
  const runsOf = (values: readonly (number | null)[]): string[] => {
    const runs: string[] = [];
    let current: string[] = [];
    values.forEach((value, index) => {
      const time = times[index];
      if (value === null || time === undefined) {
        if (current.length > 0) runs.push(current.join(' '));
        current = [];
        return;
      }
      current.push(`${x(time).toFixed(1)},${y(value).toFixed(1)}`);
    });
    if (current.length > 0) runs.push(current.join(' '));
    return runs;
  };

  return (
    <figure className={styles.graph} aria-label={`${label}, last ${span / 60} minutes`}>
      <div className={styles.plot}>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className={styles.svg}>
          {limit && (
            <polyline
              className={styles.limit}
              points={`0,${y(limit.value).toFixed(1)} ${WIDTH},${y(limit.value).toFixed(1)}`}
              vectorEffect="non-scaling-stroke"
            />
          )}
          {/* The first series is drawn last, on top, as it comes first in the readout. */}
          {[...series]
            .reverse()
            .map((line) =>
              runsOf(line.values).map((run, index) => (
                <polyline
                  key={`${line.label}-${index}`}
                  className={styles[line.tone]}
                  points={run}
                  vectorEffect="non-scaling-stroke"
                />
              )),
            )}
        </svg>
        <GraphHover
          times={times}
          now={now}
          span={span}
          top={top}
          lines={
            limit
              ? [
                  ...series,
                  {
                    label: limit.label,
                    tone: 'limit',
                    values: times.map(() => limit.value),
                    format: formatTop,
                  },
                ]
              : series
          }
        />
      </div>
      <figcaption className={styles.axis}>
        <span>{span / 60} min ago</span>
        <span>top {formatTop(top)}</span>
        <span>now</span>
      </figcaption>
    </figure>
  );
}
