import type { NodeId, ReadonlySimState } from '../../sim';
import { cx } from '../classNames';
import { formatRate } from '../presenters/format';
import { formatLatency, latestLatencySample } from '../presenters/latencyPresenter';
import styles from './Inspector.module.css';
import { SeriesGraph } from './SeriesGraph';
import graphStyles from './UsageGraph.module.css';

/**
 * Latency and requests graphs over the last two minutes: p50 and p95 of the requests served in the
 * last 10 s (D101), and the requests served and failed per second. A website's Metrics tab (D142)
 * shows them for its requests; a load balancer's or app server's (D145) for its full request time.
 */
export function LatencyGraphs({ state, nodeId }: { state: ReadonlySimState; nodeId: NodeId }) {
  const history = state.latencyHistory.get(nodeId) ?? [];
  const latest = latestLatencySample(state, nodeId);
  const times = history.map((sample) => sample.time);
  return (
    <section className={styles.section}>
      <div className={styles.usageRow}>
        <span>Latency</span>
        <span className={styles.usageNumbers}>
          <Key tone="primary" /> p50 {formatLatency(latest?.p50Seconds ?? null)} <Key tone="secondary" /> p95{' '}
          {formatLatency(latest?.p95Seconds ?? null)}
        </span>
      </div>
      <SeriesGraph
        times={times}
        now={state.time}
        label="Latency"
        formatTop={formatLatency}
        series={[
          {
            label: 'p50',
            tone: 'primary',
            values: history.map((sample) => sample.p50Seconds),
            format: formatLatency,
            missing: '–',
          },
          {
            label: 'p95',
            tone: 'secondary',
            values: history.map((sample) => sample.p95Seconds),
            format: formatLatency,
            missing: '–',
          },
        ]}
      />
      <div className={styles.usageRow}>
        <span>Requests</span>
        <span className={styles.usageNumbers}>
          <Key tone="primary" /> {formatRate(latest?.servedPerSecond ?? 0)} served <Key tone="danger" />{' '}
          {formatRate(latest?.failedPerSecond ?? 0)} failed
        </span>
      </div>
      <SeriesGraph
        times={times}
        now={state.time}
        label="Requests"
        formatTop={(top) => formatRate(top)}
        series={[
          {
            label: 'served',
            tone: 'primary',
            values: history.map((sample) => sample.servedPerSecond),
            format: formatRate,
          },
          {
            label: 'failed',
            tone: 'danger',
            values: history.map((sample) => sample.failedPerSecond),
            format: formatRate,
          },
        ]}
      />
    </section>
  );
}

/** A small swatch of a line's color, before its number. */
const Key = ({ tone }: { tone: 'primary' | 'secondary' | 'danger' }) => (
  <span className={cx(graphStyles.key, graphStyles[`${tone}Key`])} aria-hidden="true" />
);
