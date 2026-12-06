import { availability, databaseClusters, getDefinition, type NamedClusterStatus } from '../../sim';
import { sqlRoleName } from '../presenters/nodePresenter';
import { formatPercent, formatRate } from '../presenters/format';
import { TRAFFIC_LEGEND } from '../presenters/trafficColors';
import { useSimState } from '../simulation/hooks';
import styles from './StatusBar.module.css';

/** Bottom bar: global traffic health, cluster alerts and the packet legend. */
export function StatusBar() {
  const state = useSimState();

  return (
    <footer className={styles.bar}>
      <span className={styles.ok}>✔ {formatRate(state.metrics.servedPerSecond)} served</span>
      <span className={state.metrics.failedPerSecond > 0 ? styles.danger : styles.muted}>
        ✖ {formatRate(state.metrics.failedPerSecond)} failed
      </span>
      <span>Availability {formatPercent(availability(state))}</span>
      {databaseClusters(state).map((cluster) => (
        <ClusterAlert key={cluster.cluster} cluster={cluster} />
      ))}
      <span className={styles.spacer} />
      <span className={styles.legend}>
        {TRAFFIC_LEGEND.map(({ label, color }) => (
          <span key={label}>
            <span className={styles.dot} style={{ background: color }} /> {label}
          </span>
        ))}
      </span>
    </footer>
  );
}

/** Alert for one SQL cluster without a running primary: failover is manual (D031, D051). */
function ClusterAlert({ cluster }: { cluster: NamedClusterStatus }) {
  if (cluster.status === 'healthy') return null;
  const engine = getDefinition(cluster.engine).displayName;
  const primary = sqlRoleName(cluster.engine, 'primary');
  return cluster.canPromote ? (
    <span className={styles.warning} role="status">
      {engine} {cluster.cluster}: {primary} down, queries are failing. Promote a replica.
    </span>
  ) : (
    <span className={styles.danger} role="status">
      {engine} {cluster.cluster}: {primary} down and no running replica, queries are failing
    </span>
  );
}
