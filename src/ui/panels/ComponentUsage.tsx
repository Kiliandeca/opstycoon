import { vmUsage, type NodeId, type ReadonlySimState } from '../../sim';
import styles from './Inspector.module.css';
import { UsageGraph } from './UsageGraph';

/**
 * A component's Usage tab (D124): its CPU and memory now, and their last two minutes. Memory is
 * what Linux sees, its resident memory, the same number its VM adds up.
 */
export function ComponentUsage({ state, nodeId }: { state: ReadonlySimState; nodeId: NodeId }) {
  const node = state.nodes.get(nodeId);
  const vmId = node?.vmId;
  const row = vmId ? vmUsage(state, vmId)?.nodes.find((usage) => usage.nodeId === nodeId) : undefined;
  const history = state.nodeHistory.get(nodeId) ?? [];
  return (
    <section className={styles.section}>
      <div className={styles.usageRow}>
        <span>CPU</span>
        <span className={styles.usageNumbers}>{formatCores(row?.cpuCores ?? 0)} vCPU</span>
      </div>
      <UsageGraph samples={history} metric="cpu" now={state.time} label="CPU" />
      <div className={styles.usageRow}>
        <span>Memory</span>
        <span className={styles.usageNumbers}>{formatMb(row?.memoryMb ?? 0)}</span>
      </div>
      <UsageGraph samples={history} metric="memory" now={state.time} label="Memory" />
    </section>
  );
}

const formatCores = (cores: number): string => cores.toFixed(cores < 0.1 ? 2 : 1);
const formatMb = (mb: number): string =>
  mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
