import type { VmSizeId } from '../../sim';
import { cx } from '../classNames';
import type { VmSizeGroup } from '../presenters/vmSizePresenter';
import styles from './VmSizeCards.module.css';

interface Props {
  readonly groups: readonly VmSizeGroup[];
  readonly onPick: (size: VmSizeId) => void;
}

/** One card per VM size, grouped by Azure family (D121): to resize a VM, or for a new one (D200). */
export function VmSizeCards({ groups, onPick }: Props) {
  return groups.map((group) => (
    <div key={group.family} className={styles.group}>
      <div className={styles.groupTitle}>{group.title}</div>
      <div className={styles.grid} role="group" aria-label={`${group.title} sizes`}>
        {group.options.map((option) => (
          <button
            key={option.id}
            type="button"
            className={cx(
              styles.card,
              option.current && styles.cardCurrent,
              (option.locked || option.refusal) && styles.cardLocked,
            )}
            aria-pressed={option.current}
            disabled={option.locked || option.refusal !== null}
            title={
              option.locked ? `Unlock ${option.techName} in the Tech tab` : (option.refusal ?? undefined)
            }
            onClick={() => {
              if (!option.current) onPick(option.id);
            }}
          >
            <span className={styles.cpu}>{option.vcpus} vCPU</span>
            <span className={styles.memory}>
              {option.memoryGb} GB
              {option.current ? ' · current' : option.locked ? ' · locked' : ''}
            </span>
            <span className={styles.memory}>{option.cost}</span>
          </button>
        ))}
      </div>
    </div>
  ));
}
