import type { ReactNode } from 'react';
import type { WorldView } from '../App';
import { cx } from '../classNames';
import styles from './ViewTabs.module.css';

interface Props {
  readonly view: WorldView;
  readonly onViewChange: (view: WorldView) => void;
}

const VIEWS: readonly { view: WorldView; label: string; title: string; icon: ReactNode }[] = [
  {
    view: 'logical',
    label: 'Logical',
    title: 'Components and wires: build and wire here',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M5 10h4M11 10l4-5M11 10l4 5" />
        <circle cx="4" cy="10" r="2.2" />
        <rect x="8.5" y="7.8" width="4.4" height="4.4" rx="1" />
        <circle cx="16" cy="4.5" r="2.2" />
        <circle cx="16" cy="15.5" r="2.2" />
      </svg>
    ),
  },
  {
    view: 'infrastructure',
    label: 'Infrastructure',
    title: 'VMs and what runs on each',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <rect x="3" y="3" width="14" height="6" rx="1.2" />
        <rect x="3" y="11" width="14" height="6" rx="1.2" />
        <path d="M6 6h0.01M6 14h0.01" />
      </svg>
    ),
  },
];

/** The two views of the world (D033), as big tabs above the canvas (D138). */
export function ViewTabs({ view, onViewChange }: Props) {
  return (
    <nav className={styles.strip} role="tablist" aria-label="View">
      {VIEWS.map((option) => (
        <button
          key={option.view}
          type="button"
          role="tab"
          className={cx(styles.tab, option.view === view && styles.selected)}
          aria-selected={option.view === view}
          title={option.title}
          onClick={() => onViewChange(option.view)}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </nav>
  );
}
