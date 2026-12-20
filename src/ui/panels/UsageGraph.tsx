import { useId } from 'react';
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
/** A CPU graph shows what was wanted up to this many times the VM's vCPUs (D152). */
const WANTED_HEADROOM = 3;

/**
 * A sample's value and limit for one metric, in its own unit (cores or MB). CPU is what was got,
 * with what was wanted beside it and the VM's size as the limit (D152); a component's memory has no
 * limit (D124) and is scaled to its own peak.
 */
function read(
  sample: VmSample | NodeSample,
  metric: Props['metric'],
): { value: number | null; wanted: number | null; limit: number | null } {
  if ('memoryLimitMb' in sample) {
    // A VM gives its components at most its vCPUs; what they wanted past that is hatched (D152).
    return metric === 'cpu'
      ? {
          value: sample.cpuCores === null ? null : Math.min(sample.cpuCores, sample.vcpus),
          wanted: sample.cpuCores,
          limit: sample.vcpus,
        }
      : { value: sample.memoryMb, wanted: null, limit: sample.memoryLimitMb };
  }
  if (metric === 'memory') return { value: sample.memoryMb, wanted: null, limit: null };
  // History stored before D152 knows only what it wanted.
  const got = sample.cpuUsedCores === undefined ? sample.cpuCores : sample.cpuUsedCores;
  return { value: got, wanted: sample.cpuCores, limit: sample.vcpus ?? null };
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
 * A VM's or a component's CPU (D152) draws what it got, what it wanted dashed and the gap hatched,
 * with the VM's size dashed and room above it for what was wanted.
 */
export function UsageGraph({ samples, metric, now, label }: Props) {
  const span = useGraphRange();
  const hatchId = useId();
  const raw = samples.map((sample) => read(sample, metric));
  const buckets = peakBuckets(
    samples.map((sample) => sample.time),
    [raw.map((point) => point.value), raw.map((point) => point.limit), raw.map((point) => point.wanted)],
    now,
    span,
    WIDTH,
  );
  const points = buckets.times.map((time, i) => ({
    time,
    value: buckets.lines[0]?.[i] ?? null,
    limit: buckets.lines[1]?.[i] ?? null,
    wanted: buckets.lines[2]?.[i] ?? null,
  }));
  const showsWanted = metric === 'cpu';
  const ofVm = samples.some((sample) => 'memoryLimitMb' in sample);
  // A VM's or a component's CPU (D152) is scaled to its VM, with room above for what it wanted past it, up
  // to `WANTED_HEADROOM` times the VM: past that it's cut at the top. Otherwise an app using its
  // whole VM would draw got and wanted as one line along the top edge.
  const top = Math.max(
    1e-9,
    ...points.map((point) => {
      const limit = point.limit ?? 0;
      const wanted = showsWanted ? (point.wanted ?? 0) : 0;
      const shown = limit > 0 ? Math.min(wanted, limit * WANTED_HEADROOM) : wanted;
      return Math.max(limit, point.value ?? 0, shown);
    }),
  );
  const x = (time: number) => Math.max(0, WIDTH - ((now - time) / span) * WIDTH);
  const y = (amount: number) => Math.max(0, HEIGHT - (amount / top) * HEIGHT);
  const at = (time: number, amount: number) => `${x(time).toFixed(1)},${y(amount).toFixed(1)}`;

  // One run per stretch of samples while it was up: a line, and for a component's CPU the wanted
  // line and the gap between them hatched.
  const runs: (typeof points)[] = [];
  let current: typeof points = [];
  for (const point of points) {
    if (point.value === null) {
      if (current.length > 0) runs.push(current);
      current = [];
      continue;
    }
    current.push(point);
  }
  if (current.length > 0) runs.push(current);
  const line = (run: typeof points, pick: (point: (typeof points)[number]) => number) =>
    run.map((point) => at(point.time, pick(point))).join(' ');
  const wantedOf = (point: (typeof points)[number]) => Math.max(point.wanted ?? 0, point.value ?? 0);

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

  const name = metric === 'cpu' ? (showsWanted ? 'got' : 'CPU') : 'Memory';
  return (
    <figure className={styles.graph} aria-label={`${label}, last ${span / 60} minutes`}>
      <div className={styles.plot}>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className={styles.svg}>
          {showsWanted && (
            <defs>
              <pattern
                id={hatchId}
                width="4"
                height="4"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line x1="0" y1="0" x2="0" y2="4" className={styles.hatchStroke} />
              </pattern>
            </defs>
          )}
          {showsWanted &&
            runs.map((run, index) => (
              <polygon
                key={`gap-${index}`}
                fill={`url(#${hatchId})`}
                className={styles.missing}
                points={`${line(run, wantedOf)} ${line([...run].reverse(), (point) => point.value ?? 0)}`}
              />
            ))}
          {limit.length > 1 && (
            <polyline className={styles.limit} points={limit.join(' ')} vectorEffect="non-scaling-stroke" />
          )}
          {showsWanted &&
            runs.map((run, index) => (
              <polyline
                key={`wanted-${index}`}
                className={styles.wanted}
                points={line(run, wantedOf)}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          {runs.map((run, index) => (
            <polyline
              key={index}
              className={metric === 'cpu' ? styles.cpu : styles.memory}
              points={line(run, (point) => point.value ?? 0)}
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
              label: name,
              tone: metric,
              values: points.map((point) => point.value),
              format: (value) => formatTop(metric, value),
            },
            ...(showsWanted
              ? [
                  {
                    label: 'wanted',
                    tone: 'wanted',
                    values: points.map((point) => (point.value === null ? null : wantedOf(point))),
                    format: (value: number) => formatTop(metric, value),
                  },
                ]
              : []),
            ...(points.some((point) => point.limit !== null)
              ? [
                  {
                    label: showsWanted && !ofVm ? 'VM' : 'limit',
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
