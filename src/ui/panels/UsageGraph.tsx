import type { NodeSample, VmSample } from '../../sim';
import { useGraphRange } from '../graphRange';
import { peakBuckets } from '../presenters/graphBuckets';
import { GraphHover } from './GraphHover';
import styles from './UsageGraph.module.css';

interface Props {
  /** A VM's samples (D120) or a component's (D124), oldest first. */
  readonly samples: readonly (VmSample | NodeSample)[];
  /** Which value of each sample to draw. */
  readonly metric: 'cpu' | 'memory';
  /** The current time, so the graph ends at "now" even between samples. */
  readonly now: number;
  readonly label: string;
}

const WIDTH = 240;
const HEIGHT = 48;

/**
 * A sample's value and limit for one metric, in its own unit (cores or MB). A component's sample
 * has no limit (D124): its graph is scaled to its own peak.
 */
function read(
  sample: VmSample | NodeSample,
  metric: Props['metric'],
): { value: number | null; limit: number | null } {
  const vm = 'vcpus' in sample;
  return metric === 'cpu'
    ? { value: sample.cpuCores, limit: vm ? sample.vcpus : null }
    : { value: sample.memoryMb, limit: vm ? sample.memoryLimitMb : null };
}

/** The scale's top, in the metric's unit: "4 vCPU", "8 GB". */
function formatTop(metric: Props['metric'], top: number): string {
  if (metric === 'cpu') return `${Number(top.toFixed(top < 1 ? 2 : 1))} vCPU`;
  return top >= 1024 ? `${Number((top / 1024).toFixed(1))} GB` : `${Math.round(top)} MB`;
}

/**
 * A VM's or a component's recent history of one metric (D120, D124): one line over the range the
 * player picked (D146), in game time, in absolute units, with its limit dashed. Each pixel shows
 * the peak of the seconds it covers. The limit follows the VM's size, so a resize shows as a
 * step; the scale's top is the highest limit or value in the window. A gap is a time it was down.
 */
export function UsageGraph({ samples, metric, now, label }: Props) {
  const span = useGraphRange();
  const raw = samples.map((sample) => read(sample, metric));
  const buckets = peakBuckets(
    samples.map((sample) => sample.time),
    [raw.map((point) => point.value), raw.map((point) => point.limit)],
    now,
    span,
    WIDTH,
  );
  const points = buckets.times.map((time, i) => ({
    time,
    value: buckets.lines[0]?.[i] ?? null,
    limit: buckets.lines[1]?.[i] ?? null,
  }));
  const top = Math.max(1e-9, ...points.map((point) => Math.max(point.limit ?? 0, point.value ?? 0)));
  const x = (time: number) => Math.max(0, WIDTH - ((now - time) / span) * WIDTH);
  const y = (amount: number) => HEIGHT - (amount / top) * HEIGHT;

  // One polyline per run of samples while the VM was up.
  const runs: string[] = [];
  let current: string[] = [];
  for (const point of points) {
    if (point.value === null) {
      if (current.length > 0) runs.push(current.join(' '));
      current = [];
      continue;
    }
    current.push(`${x(point.time).toFixed(1)},${y(point.value).toFixed(1)}`);
  }
  if (current.length > 0) runs.push(current.join(' '));

  // The limit as steps: flat until a resize, then straight to the new size.
  const limit: string[] = [];
  points.forEach((point, index) => {
    if (point.limit === null) return;
    const previous = points[index - 1];
    if (previous?.limit != null && previous.limit !== point.limit)
      limit.push(`${x(point.time).toFixed(1)},${y(previous.limit).toFixed(1)}`);
    limit.push(`${x(point.time).toFixed(1)},${y(point.limit).toFixed(1)}`);
  });
  const lastLimit = points.at(-1)?.limit;
  if (lastLimit != null) limit.push(`${WIDTH},${y(lastLimit).toFixed(1)}`);

  return (
    <figure className={styles.graph} aria-label={`${label}, last ${span / 60} minutes`}>
      <div className={styles.plot}>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className={styles.svg}>
          {limit.length > 1 && (
            <polyline className={styles.limit} points={limit.join(' ')} vectorEffect="non-scaling-stroke" />
          )}
          {runs.map((run, index) => (
            <polyline
              key={index}
              className={metric === 'cpu' ? styles.cpu : styles.memory}
              points={run}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        <GraphHover
          times={points.map((point) => point.time)}
          now={now}
          span={span}
          top={top}
          lines={[
            {
              label: metric === 'cpu' ? 'CPU' : 'Memory',
              tone: metric,
              values: points.map((point) => point.value),
              format: (value) => formatTop(metric, value),
            },
            ...(points.some((point) => point.limit !== null)
              ? [
                  {
                    label: 'limit',
                    tone: 'limit',
                    values: points.map((point) => point.limit),
                    format: (value: number) => formatTop(metric, value),
                  },
                ]
              : []),
          ]}
        />
      </div>
      <figcaption className={styles.axis}>
        <span>{span / 60} min ago</span>
        <span>top {formatTop(metric, top)}</span>
        <span>now</span>
      </figcaption>
    </figure>
  );
}
