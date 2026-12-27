import type { MouseEvent, ReactNode } from 'react';
import type { Command } from '../../sim';
import { cx } from '../classNames';
import { useSimulation } from '../simulation/hooks';
import styles from './ActionButton.module.css';

interface Props {
  readonly command: Command;
  readonly title: string;
  readonly children: ReactNode;
  /** `main`: something to do. `quiet`: possible, not asked for. `debug`: not part of the game (D187). */
  readonly look?: 'main' | 'quiet' | 'debug';
  readonly className?: string;
}

/** A small action on a node, chip or VM box of the diagram (D186, D190), without opening its card. */
export function ActionButton({ command, title, children, look = 'main', className }: Props) {
  const simulation = useSimulation();
  const onClick = (event: MouseEvent) => {
    // Acting must not also select what's under it or reach the double-click toggle.
    event.stopPropagation();
    simulation.dispatch(command);
  };
  return (
    <button
      type="button"
      className={cx(styles.action, look !== 'main' && styles[look], className, 'nodrag', 'nopan')}
      title={title}
      onClick={onClick}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {children}
    </button>
  );
}
