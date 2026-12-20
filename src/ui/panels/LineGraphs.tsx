import { SIM_CONFIG, type NodeId, type ReadonlySimState } from '../../sim';
import { cx } from '../classNames';
import { formatLatency } from '../presenters/latencyPresenter';
import styles from './Inspector.module.css';
import { SeriesGraph } from './SeriesGraph';
import graphStyles from './UsageGraph.module.css';

const count = (value: number): string => Math.round(value).toLocaleString('en-US');
const percent = (value: number): string => `${Math.round(value)}%`;

/**
 * A component's waiting line over the picked range (D149): how many requests wait, against the
 * line's limit, past which it refuses (D133), and how long the oldest has waited, against the 30 s
 * timeout (D131). Elasticsearch's search and write queues have very different limits: they're
 * drawn as a share of each.
 */
export function LineGraphs({ state, nodeId }: { state: ReadonlySimState; nodeId: NodeId }) {
  const node = state.nodes.get(nodeId);
  if (!node || node.type === 'website') return null;
  const history = state.nodeHistory.get(nodeId) ?? [];
  const times = history.map((sample) => sample.time);
  const latest = history.at(-1);
  const { searchQueueSize, writeQueueSize, limits, timeoutSeconds } = SIM_CONFIG.queues;
  const search = node.type === 'elasticsearch';
  const share = (value: number | null | undefined, size: number) =>
    value === null || value === undefined ? null : (value / size) * 100;

  return (
    <section className={styles.section}>
      <div className={styles.usageRow}>
        <span>{search ? 'Queues' : 'Requests waiting'}</span>
        <span className={styles.usageNumbers}>
          {search ? (
            <>
              <Key tone="primary" /> search {count(latest?.waiting ?? 0)} <Key tone="secondary" /> write{' '}
              {count(latest?.writeWaiting ?? 0)}
            </>
          ) : (
            <>
              {count(latest?.waiting ?? 0)} / {count(limits[node.type])}
            </>
          )}
        </span>
      </div>
      {search ? (
        <SeriesGraph
          times={times}
          now={state.time}
          label="Queues"
          formatTop={percent}
          limit={{ value: 100, label: 'full' }}
          series={[
            {
              label: 'search',
              tone: 'primary',
              values: history.map((sample) => share(sample.waiting, searchQueueSize)),
              format: percent,
            },
            {
              label: 'write',
              tone: 'secondary',
              values: history.map((sample) => share(sample.writeWaiting, writeQueueSize)),
              format: percent,
            },
          ]}
        />
      ) : (
        <SeriesGraph
          times={times}
          now={state.time}
          label="Requests waiting"
          formatTop={count}
          limit={{ value: limits[node.type], label: 'limit' }}
          series={[
            {
              label: 'waiting',
              tone: 'primary',
              values: history.map((sample) => sample.waiting ?? null),
              format: count,
            },
          ]}
        />
      )}
      <div className={styles.usageRow}>
        <span>Oldest wait</span>
        <span className={styles.usageNumbers}>{formatLatency(latest?.oldestWaitSeconds ?? 0)}</span>
      </div>
      <SeriesGraph
        times={times}
        now={state.time}
        label="Oldest wait"
        formatTop={formatLatency}
        limit={{ value: timeoutSeconds, label: 'timeout' }}
        series={[
          {
            label: 'oldest',
            tone: 'primary',
            values: history.map((sample) => sample.oldestWaitSeconds ?? null),
            format: formatLatency,
          },
        ]}
      />
    </section>
  );
}

/** A small swatch of a line's color, before its number. */
const Key = ({ tone }: { tone: 'primary' | 'secondary' }) => (
  <span className={cx(graphStyles.key, graphStyles[`${tone}Key`])} aria-hidden="true" />
);
