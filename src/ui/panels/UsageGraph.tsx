import { SIM_CONFIG, type VmSample } from '../../sim';
import styles from './UsageGraph.module.css';

interface Props {
  /** Samples, oldest first (D120). */
  readonly samples: readonly VmSample[];
  /** Which value of each sample to draw. */
  readonly metric: 'cpu' | 'memory';
  /** The current time, so the graph ends at "now" even between samples. */
  readonly now: number;
  readonly label: string;
}

const WIDTH = 240;
const HEIGHT = 48;

/** A sample's value and limit for one metric, in its own unit (cores or MB). */
function read(sample: VmSample, metric: Props['metric']): { value: number | null; limit: number } {
  return metric === 'cpu'
    ? { value: sample.cpuCores, limit: sample.vcpus }
    : { value: sample.memoryMb, limit: sample.memoryLimitMb };
}

/** The scale's top, in the metric's unit: "4 vCPU", "8 GB". */
function formatTop(metric: Props['metric'], top: number): string {
  if (metric === 'cpu') return `${Number(top.toFixed(1))} vCPU`;
  return top >= 1024 ? `${Number((top / 1024).toFixed(1))} GB` : `${Math.round(top)} MB`;
}

/**
 * A VM's recent history of one metric (D120): one line over the last two minutes of game time, in
 * absolute units, with its limit dashed. The limit follows the VM's size, so a resize shows as a
 * step; the scale's top is the highest limit or value in the window. A gap is a time it was down.
 */
export function UsageGraph({ samples, metric, now, label }: Props) {
  const span = SIM_CONFIG.vmHistorySeconds;
  const points = samples.map((sample) => ({ time: sample.time, ...read(sample, metric) }));
  const top = Math.max(1e-9, ...points.map((point) => Math.max(point.limit, point.value ?? 0)));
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
    const previous = points[index - 1];
    if (previous && previous.limit !== point.limit)
      limit.push(`${x(point.time).toFixed(1)},${y(previous.limit).toFixed(1)}`);
    limit.push(`${x(point.time).toFixed(1)},${y(point.limit).toFixed(1)}`);
  });
  const last = points.at(-1);
  if (last) limit.push(`${WIDTH},${y(last.limit).toFixed(1)}`);

  return (
    <figure className={styles.graph} aria-label={`${label}, last ${span / 60} minutes`}>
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
      <figcaption className={styles.axis}>
        <span>{span / 60} min ago</span>
        <span>top {formatTop(metric, top)}</span>
        <span>now</span>
      </figcaption>
    </figure>
  );
}
