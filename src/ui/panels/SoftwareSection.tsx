import { isSoftware, type ReadonlySimNode, type ReadonlySimState } from '../../sim';
import { formatSoftwareVersion, presentSoftware } from '../presenters/softwarePresenter';
import { useDebugActions } from '../displaySettings';
import { useSimulation } from '../simulation/hooks';
import styles from './Inspector.module.css';

interface Props {
  readonly state: ReadonlySimState;
  readonly node: ReadonlySimNode;
}

/** The version a database, cache, search node or load balancer runs, and what an old one risks (D203). */
export function SoftwareSection({ state, node }: Props) {
  const simulation = useSimulation();
  const debug = useDebugActions();
  if (!isSoftware(node)) return null;
  const status = presentSoftware(state, node);
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Version</h3>
      <p className={styles.status}>
        <span className={styles.version}>{formatSoftwareVersion(node.type, node.release)}</span>
      </p>
      <p className={status.atRisk ? styles.warningText : styles.muted}>{status.text}</p>
      {/* A debug aid (D187), not in production builds. */}
      {debug && (
        <button
          type="button"
          className={styles.debugButton}
          title="A new version comes out now, for every component of this kind"
          onClick={() => simulation.dispatch({ type: 'publishRelease', nodeId: node.id })}
        >
          New version (debug)
        </button>
      )}
    </section>
  );
}
