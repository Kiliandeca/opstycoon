import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { SIM_CONFIG, type VmId } from '../../sim';
import { cx } from '../classNames';
import { costText, newVmRefusal } from '../presenters/moneyPresenter';
import { sortedVms, vmContents } from '../presenters/vmPresenter';
import { useSimState } from '../simulation/hooks';
import styles from './HostPicker.module.css';

const NEW_VM = 'new';
const AUTO = 'auto';
type Choice = VmId | typeof NEW_VM | typeof AUTO;

interface Props {
  /** What is being placed, for the heading ("Run Redis on"). */
  readonly componentName: string;
  readonly onPick: (host: Choice) => void;
  readonly onCancel: () => void;
}

/**
 * Asks which VM a component dropped in the logical view runs on (D035): "Auto" first and
 * preselected (a random running VM, D050), then the VMs, then "New VM" last. Enter or a click confirms; Escape or a click outside cancels
 * the placement (D036). Shown as a popover at the drop point (D039).
 */
export function HostPicker({ componentName, onPick, onCancel }: Props) {
  const state = useSimState();
  const choices: Choice[] = [AUTO, ...sortedVms(state).map((vm) => vm.id), NEW_VM];
  const [active, setActive] = useState<Choice>(AUTO);
  const refusal = newVmRefusal(state);
  // In debt, nothing that needs a new VM can be picked (D179).
  const refused = (choice: Choice) =>
    refusal !== null &&
    (choice === NEW_VM || (choice === AUTO && ![...state.vms.values()].some((vm) => vm.up)));
  const pick = (choice: Choice) => {
    if (!refused(choice)) onPick(choice);
  };
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => listRef.current?.focus(), []);
  // Keep the active option visible (the preselected VM may be far down a long list).
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  // A click anywhere else cancels, like Escape.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!listRef.current?.parentElement?.contains(event.target as Node)) onCancel();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [onCancel]);

  const onKeyDown = (event: KeyboardEvent) => {
    const index = Math.max(0, choices.indexOf(active));
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive(choices[(index + step + choices.length) % choices.length] ?? NEW_VM);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      pick(active);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    }
  };

  return (
    <div className={styles.picker} role="dialog" aria-label={`Run ${componentName} on`}>
      <p className={styles.heading}>Run {componentName} on</p>
      <ul
        ref={listRef}
        className={styles.list}
        role="listbox"
        tabIndex={0}
        aria-activedescendant={`host-${active}`}
        onKeyDown={onKeyDown}
      >
        {choices.map((choice) => {
          const vm = choice === NEW_VM || choice === AUTO ? null : state.vms.get(choice);
          return (
            <li
              key={choice}
              id={`host-${choice}`}
              role="option"
              aria-selected={choice === active}
              className={cx(
                styles.option,
                choice === active && styles.active,
                ((vm && !vm.up) || refused(choice)) && styles.down,
              )}
              onPointerMove={() => setActive(choice)}
              onClick={() => pick(choice)}
            >
              {vm ? (
                <>
                  <span className={styles.name}>
                    {vm.name}
                    {!vm.up && <span className={styles.downTag}>down</span>}
                  </span>
                  <span className={styles.contents}>{vmContents(state, vm)}</span>
                </>
              ) : choice === AUTO ? (
                <>
                  <span className={styles.name}>Auto</span>
                  <span className={styles.contents}>A random running VM</span>
                </>
              ) : (
                <>
                  <span className={styles.name}>+ New VM</span>
                  <span className={styles.contents}>
                    {refusal ?? costText(SIM_CONFIG.resources.defaultVmSize)}
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ul>
      <p className={styles.hint}>↑↓ choose · Enter confirm · Esc cancel</p>
    </div>
  );
}
