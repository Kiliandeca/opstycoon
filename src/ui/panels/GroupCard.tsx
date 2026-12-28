import { useEffect, useState } from 'react';
import {
  databaseClusterStatus,
  isSoftware,
  isSql,
  searchNodeRole,
  type Group,
  type ReadonlySimNode,
  type ReadonlySimState,
} from '../../sim';
import { cx } from '../classNames';
import { formatRate } from '../presenters/format';
import { presentGroup } from '../presenters/groupPresenter';
import { formatVersion, pendingVersion } from '../presenters/releasePresenter';
import { formatSoftwareVersion } from '../presenters/softwarePresenter';
import { sqlRoleName } from '../presenters/nodePresenter';
import { startProgressOf, vmTransition } from '../presenters/startPresenter';
import { useSimulation } from '../simulation/hooks';
import { ReplicaStepper } from '../diagram/ReplicaStepper';
import { UpdateButton } from './UpdateButton';
import styles from './Inspector.module.css';
import { PinButton } from './PinButton';
import { DRAG_HANDLE } from './useDraggableCard';
import { RestartActionButton } from './RestartActionButton';

type GroupView = Readonly<Omit<Group, 'members'>> & { readonly members: readonly string[] };

interface Props {
  readonly state: ReadonlySimState;
  readonly group: GroupView;
  readonly onClose: () => void;
  readonly pinned: boolean;
  readonly onTogglePin: () => void;
}

/**
 * Card of a group (D067): its editable name (D071), its members with their VM and a Restart button,
 * and the actions to expand or collapse it and to ungroup (D070).
 */
export function GroupCard({ state, group, onClose, pinned, onTogglePin }: Props) {
  const simulation = useSimulation();
  const view = presentGroup(state, group);
  const first = view.members[0]?.node;
  const cluster = first && (isSql(first) || first.type === 'elasticsearch') ? first.cluster : null;

  return (
    <>
      <header className={styles.header} {...DRAG_HANDLE}>
        <h2 className={styles.heading}>
          {cluster === null ? `Group of ${view.typeName.toLowerCase()}s` : `${view.typeName} nodes`}
        </h2>
        <div className={styles.headerButtons}>
          <PinButton pinned={pinned} onToggle={onTogglePin} />
          <button type="button" className={styles.close} aria-label="Close inspector" onClick={onClose}>
            ×
          </button>
        </div>
      </header>
      <GroupName group={group} />
      <p className={cx(styles.status, styles[view.tone])}>
        {view.running}/{view.members.length} running
        {cluster !== null && ` · cluster ${cluster}${view.roles ? ` · ${view.roles}` : ''}`}
      </p>

      <dl className={styles.metrics}>
        <dt>Served</dt>
        <dd>{formatRate(view.metrics.servedPerSecond)}</dd>
        {view.showsForwarded && (
          <>
            <dt>Forwarded</dt>
            <dd>{formatRate(view.metrics.forwardedPerSecond)}</dd>
          </>
        )}
        <dt>Failed</dt>
        <dd className={view.metrics.failedPerSecond > 0 ? styles.danger : undefined}>
          {formatRate(view.metrics.failedPerSecond)}
        </dd>
      </dl>

      <section className={styles.section}>
        <h3 className={cx(styles.heading, styles.headingRow)}>
          Members
          <ReplicaStepper groupId={group.id} />
        </h3>
        <ul className={styles.backends}>
          {view.members.map(({ node, view: member }) => (
            <li key={node.id} className={member.running ? undefined : styles.down}>
              <span>
                {node.label}
                <span className={styles.muted}>
                  {' '}
                  · {memberRole(state, node)}
                  {member.host?.name ?? 'no VM'}
                </span>
              </span>
              {!member.hostDown && startProgressOf(node) ? (
                <span className={styles.muted}>{startProgressOf(node)?.label.toLowerCase()}</span>
              ) : member.running ? (
                pendingVersion(state, node) !== null && !needsPrimary(state, node) ? (
                  <UpdateButton className={styles.button} node={node} />
                ) : isSql(node) && node.role === 'replica' ? (
                  <button
                    type="button"
                    className={styles.button}
                    title="Make it the cluster's primary (D031)"
                    onClick={() => simulation.dispatch({ type: 'promote', nodeId: node.id })}
                  >
                    Promote
                  </button>
                ) : (
                  <span className={styles.ok}>running</span>
                )
              ) : member.hostDown && (member.host?.booting || member.host?.stopping) ? (
                <span className={styles.muted}>
                  {member.host.name} {vmTransition(member.host)}
                </span>
              ) : (
                <RestartActionButton
                  className={styles.button}
                  target={
                    member.hostDown && member.host
                      ? { kind: 'vm', id: member.host.id }
                      : { kind: 'node', id: node.id }
                  }
                  label={
                    member.hostDown
                      ? member.host?.stopped
                        ? 'Start VM'
                        : 'Reboot VM'
                      : node.stopped
                        ? 'Start'
                        : 'Restart'
                  }
                  title={member.hostDown && member.host ? `It boots ${member.host.name}` : undefined}
                />
              )}
            </li>
          ))}
        </ul>
        <p className={styles.muted}>
          {cluster === null
            ? 'A wire drawn to or from the group goes to every member. Drop an identical component on it to add it; drag a member out of the expanded frame to take it out.'
            : `A wire drawn to or from the group goes to every member. Drop another node of cluster ${cluster} on it to add it, or link a node from the group's diamond: it joins the cluster and the group. Drag a member out of the expanded frame to take it out.`}
        </p>
      </section>

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.button}
          onClick={() =>
            simulation.dispatch({ type: 'setGroupExpanded', groupId: group.id, expanded: !group.expanded })
          }
        >
          {group.expanded ? 'Collapse' : 'Expand'}
        </button>
        <button
          type="button"
          className={styles.button}
          title="The members stay where they are, with their wires"
          onClick={() => simulation.dispatch({ type: 'ungroup', groupId: group.id })}
        >
          Ungroup
        </button>
      </div>
    </>
  );
}

/** A replica whose primary is down: promoting it comes before updating it (D202, D203). */
function needsPrimary(state: ReadonlySimState, node: ReadonlySimNode): boolean {
  return (
    isSql(node) &&
    node.role === 'replica' &&
    databaseClusterStatus(state, node.cluster).status === 'noPrimary'
  );
}

/** A cluster member's role (D096), or an app server's version (D185), followed by " · "; empty for other kinds. */
function memberRole(state: ReadonlySimState, node: ReadonlySimNode): string {
  const version = isSoftware(node) ? `${formatSoftwareVersion(node.type, node.release)} · ` : '';
  if (isSql(node)) return `${sqlRoleName(node.type, node.role)} · ${version}`;
  if (node.type === 'appServer') return `${formatVersion(node.websiteId, node.release)} · `;
  if (node.type === 'elasticsearch')
    return searchNodeRole(state, node.id)?.master ? `master · ${version}` : version;
  return version;
}

/** The group's name, edited in place (D071). */
function GroupName({ group }: { group: GroupView }) {
  const simulation = useSimulation();
  const [draft, setDraft] = useState(group.name);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(group.name), [group.name]);

  const apply = () => {
    const result = simulation.dispatch({ type: 'renameGroup', groupId: group.id, name: draft });
    setError(result.ok ? null : result.error);
    if (!result.ok) setDraft(group.name);
  };

  return (
    <>
      <input
        className={styles.textInput}
        aria-label="Group name"
        value={draft}
        spellCheck={false}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={apply}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setDraft(group.name);
            setError(null);
          }
        }}
      />
      {error && <p className={styles.danger}>{error}</p>}
    </>
  );
}
