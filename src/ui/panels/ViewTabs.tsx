import type { ReactNode } from 'react';
import type { WorldView } from '../App';
import { cx } from '../classNames';
import { pointsText, presentTechPoints } from '../presenters/techPointsPresenter';
import { useSimState } from '../simulation/hooks';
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
  {
    view: 'tech',
    label: 'Tech',
    title: 'The tech tree: unlock new capabilities',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="2.2" />
        <circle cx="10" cy="3" r="1.6" />
        <circle cx="16.5" cy="13.5" r="1.6" />
        <circle cx="3.5" cy="13.5" r="1.6" />
        <path d="M10 7.8V4.6M11.9 11.1l3.2 1.6M8.1 11.1l-3.2 1.6" />
      </svg>
    ),
  },
  {
    view: 'billing',
    label: 'Billing',
    title: 'What the servers cost and the websites earn',
    icon: (
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d="M3 17h14M5.5 14v-3M10 14V7M14.5 14V4" />
      </svg>
    ),
  },
];

/** The views of the world (D033) the tech tree (D163) and the billing (D180), as big tabs above the canvas (D138). */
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
          {option.view === 'tech' && <TechPointsBadge />}
        </button>
      ))}
    </nav>
  );
}

/** The tech points to spend (D174), on the Tech tab so they show in every view. */
function TechPointsBadge() {
  const { balance } = presentTechPoints(useSimState());
  return (
    <span className={styles.badge} aria-label={`${pointsText(balance)} to spend`}>
      {balance}
    </span>
  );
}
