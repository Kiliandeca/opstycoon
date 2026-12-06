import { useEffect, useState } from 'react';
import type { Group, ReadonlySimState } from '../../sim';
import { cx } from '../classNames';
import { formatRate } from '../presenters/format';
import { presentGroup } from '../presenters/groupPresenter';
import { useSimulation } from '../simulation/hooks';
import styles from './Inspector.module.css';
import { PinButton } from './PinButton';
import { DRAG_HANDLE } from './useDraggableCard';

type GroupView = Readonly<Omit<Group, 'members'>> & { readonly members: readonly string[] };

interface Props {
  readonly state: ReadonlySimState;
  readonly group: GroupView;
  readonly onClose: () => void;
  readonly pinned: boolean;
  readonly onTogglePin: () => void;
}

/**
 * Card of a group (D067): its editable name (D071), its members with their VM and a Repair button,
 * and the actions to expand or collapse it and to ungroup (D070).
 */
export function GroupCard({ state, group, onClose, pinned, onTogglePin }: Props) {
  const simulation = useSimulation();
  const view = presentGroup(state, group);

  return (
    <>
      <header className={styles.header} {...DRAG_HANDLE}>
        <h2 className={styles.heading}>Group of {view.typeName.toLowerCase()}s</h2>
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
      </p>

      <dl className={styles.metrics}>
        <dt>Served</dt>
        <dd>{formatRate(view.metrics.servedPerSecond)}</dd>
        <dt>Forwarded</dt>
        <dd>{formatRate(view.metrics.forwardedPerSecond)}</dd>
        <dt>Failed</dt>
        <dd className={view.metrics.failedPerSecond > 0 ? styles.danger : undefined}>
          {formatRate(view.metrics.failedPerSecond)}
        </dd>
      </dl>

      <section className={styles.section}>
        <h3 className={styles.heading}>Members</h3>
        <ul className={styles.backends}>
          {view.members.map(({ node, view: member }) => (
            <li key={node.id} className={member.running ? undefined : styles.down}>
              <span>
                {node.label}
                <span className={styles.muted}> · {member.host?.name ?? 'no VM'}</span>
              </span>
              {member.running ? (
                <span className={styles.ok}>running</span>
              ) : (
                <button
                  type="button"
                  className={styles.button}
                  title={member.hostDown && member.host ? `Repair VM ${member.host.name}` : undefined}
                  onClick={() =>
                    member.hostDown && member.host
                      ? simulation.dispatch({ type: 'setVmUp', vmId: member.host.id, up: true })
                      : simulation.dispatch({ type: 'setNodeUp', nodeId: node.id, up: true })
                  }
                >
                  {member.hostDown ? 'Repair VM' : 'Repair'}
                </button>
              )}
            </li>
          ))}
        </ul>
        <p className={styles.muted}>
          A wire drawn to or from the group goes to every member. Drop an identical component on it to add it;
          drag a member out of the expanded frame to take it out.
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
