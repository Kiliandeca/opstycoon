import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { randomHosts, type VmId, type VmSizeId } from '../../sim';
import { cx } from '../classNames';
import { newVmRefusal } from '../presenters/moneyPresenter';
import { sortedVms, vmContents } from '../presenters/vmPresenter';
import { vmTransition } from '../presenters/startPresenter';
import { presentVmSizes } from '../presenters/vmSizePresenter';
import { useSimState } from '../simulation/hooks';
import { VmSizeCards } from './VmSizeCards';
import styles from './HostPicker.module.css';

const RANDOM = 'random';
const NEW_VM = 'new';
type Choice = VmId | typeof NEW_VM | typeof RANDOM;

interface Props {
  /** What is being placed, for the heading ("Run Redis on"). */
  readonly componentName: string;
  /** `size` comes with a new VM (D200). */
  readonly onPick: (host: Choice, size?: VmSizeId) => void;
  readonly onCancel: () => void;
}

/**
 * Asks which VM a component dropped in the logical view runs on (D035): two buttons on top (D200),
 * Random, preselected (a running VM, D050), and New, which then asks for the size; then the VMs.
 * Enter or a click confirms; Escape or a click outside cancels the placement (D036). Shown as a
 * popover at the drop point (D039).
 */
export function HostPicker({ componentName, onPick, onCancel }: Props) {
  const [sizing, setSizing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // A click anywhere else cancels, like Escape.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onCancel();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [onCancel]);

  return (
    <div
      ref={rootRef}
      className={styles.picker}
      role="dialog"
      aria-label={sizing ? 'Size of the new VM' : `Run ${componentName} on`}
    >
      {sizing ? (
        <SizeStep onPick={(size) => onPick(NEW_VM, size)} onBack={() => setSizing(false)} />
      ) : (
        <HostStep
          componentName={componentName}
          onPick={(choice) => (choice === NEW_VM ? setSizing(true) : onPick(choice))}
          onCancel={onCancel}
        />
      )}
    </div>
  );
}

interface HostStepProps {
  readonly componentName: string;
  readonly onPick: (choice: Choice) => void;
  readonly onCancel: () => void;
}

function HostStep({ componentName, onPick, onCancel }: HostStepProps) {
  const state = useSimState();
  const vms = sortedVms(state);
  const [active, setActive] = useState<Choice>(RANDOM);
  const [randomHost] = randomHosts(state);
  const refusal = newVmRefusal(state);
  // In debt, nothing that needs a new VM can be picked (D179).
  const refused = (choice: Choice) =>
    refusal !== null && (choice === NEW_VM || (choice === RANDOM && !randomHost));
  const pick = (choice: Choice) => {
    if (!refused(choice)) onPick(choice);
  };
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => listRef.current?.focus(), []);
  // Keep the active VM visible in a long list.
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const onKeyDown = (event: KeyboardEvent) => {
    // Up and down go through the VMs, the two buttons counting as one row above them.
    const rows: Choice[] = [RANDOM, ...vms.map((vm) => vm.id)];
    const row = Math.max(0, rows.indexOf(active));
    if (event.key === 'ArrowDown') setActive(rows[(row + 1) % rows.length] ?? RANDOM);
    else if (event.key === 'ArrowUp') setActive(rows[(row - 1 + rows.length) % rows.length] ?? RANDOM);
    else if (event.key === 'ArrowRight') setActive(active === RANDOM ? NEW_VM : active);
    else if (event.key === 'ArrowLeft') setActive(active === NEW_VM ? RANDOM : active);
    else if (event.key === 'Enter') pick(active);
    else if (event.key === 'Escape') onCancel();
    else return;
    event.preventDefault();
  };

  const optionProps = (choice: Choice) => ({
    id: `host-${choice}`,
    role: 'option',
    'aria-selected': choice === active,
    'aria-disabled': refused(choice),
    onPointerMove: () => setActive(choice),
    onClick: () => pick(choice),
  });
  const button = (choice: Choice, icon: ReactNode, name: string, detail: string) => (
    <div
      {...optionProps(choice)}
      className={cx(styles.tile, choice === active && styles.active, refused(choice) && styles.refused)}
      title={refused(choice) ? (refusal ?? undefined) : undefined}
    >
      {icon}
      <span className={styles.tileName}>{name}</span>
      <span className={styles.contents}>{detail}</span>
    </div>
  );

  return (
    <>
      <p className={styles.heading}>Run {componentName} on</p>
      <div
        ref={listRef}
        className={styles.choices}
        role="listbox"
        aria-label="VM"
        tabIndex={0}
        aria-activedescendant={`host-${active}`}
        onKeyDown={onKeyDown}
      >
        <div className={styles.tiles} role="presentation">
          {button(
            RANDOM,
            <DiceIcon />,
            'Random',
            !randomHost ? 'A new VM' : randomHost.up ? 'A running VM' : 'A booting VM',
          )}
          {button(NEW_VM, <PlusIcon />, 'New', 'A new VM')}
        </div>
        {refusal && <p className={styles.refusal}>{refusal}</p>}
        {vms.length > 0 && <p className={styles.subheading}>Or one of your VMs</p>}
        <div className={styles.list} role="presentation">
          {vms.map((vm) => (
            <div
              key={vm.id}
              {...optionProps(vm.id)}
              className={cx(
                styles.option,
                vm.id === active && styles.active,
                !vm.up && !vm.booting && !vm.stopping && styles.down,
              )}
            >
              <span className={styles.name}>
                {vm.name}
                {vm.booting || vm.stopping ? (
                  <span className={styles.bootingTag}>{vmTransition(vm)}</span>
                ) : (
                  !vm.up && (
                    <span className={styles.downTag}>
                      {vm.stopped ? 'stopped' : vm.failed ? 'failed' : 'down'}
                    </span>
                  )
                )}
              </span>
              <span className={styles.contents}>{vmContents(state, vm)}</span>
            </div>
          ))}
        </div>
      </div>
      <p className={styles.hint}>Arrows choose · Enter confirm · Esc cancel</p>
    </>
  );
}

interface SizeStepProps {
  readonly onPick: (size: VmSizeId) => void;
  readonly onBack: () => void;
}

/** The new VM's size (D200): the same cards as to resize one, the first that can be had focused. */
function SizeStep({ onPick, onBack }: SizeStepProps) {
  const state = useSimState();
  const cardsRef = useRef<HTMLDivElement>(null);
  const cards = () => [
    ...(cardsRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
  ];
  useEffect(() => cardsRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus(), []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onBack();
    else if (event.key.startsWith('Arrow')) {
      const all = cards();
      const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
      const index = all.findIndex((card) => card === document.activeElement);
      all[(index + step + all.length) % all.length]?.focus();
    } else return;
    event.preventDefault();
  };

  return (
    <div onKeyDown={onKeyDown}>
      <div className={styles.sizeHeader}>
        <p className={styles.heading}>Size of the new VM</p>
        <button type="button" className={styles.back} onClick={onBack}>
          Back
        </button>
      </div>
      <div ref={cardsRef} className={styles.sizes}>
        <VmSizeCards groups={presentVmSizes(state, null)} onPick={onPick} />
      </div>
      <p className={styles.hint}>Arrows choose · Enter confirm · Esc back</p>
    </div>
  );
}

function DiceIcon() {
  return (
    <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true">
      <rect x="3" y="3" width="14" height="14" rx="3" />
      {[7, 13].flatMap((x) => [7, 13].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r="0.8" />))}
      <circle cx="10" cy="10" r="0.8" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg className={styles.icon} viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 4v12M4 10h12" />
    </svg>
  );
}
