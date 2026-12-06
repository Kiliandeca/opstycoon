import styles from './panel.module.css';

interface Props {
  readonly pinned: boolean;
  readonly onToggle: () => void;
}

/** Pins a card so it stays open when the selection changes (D061). */
export function PinButton({ pinned, onToggle }: Props) {
  return (
    <button
      type="button"
      className={styles.pin}
      aria-pressed={pinned}
      aria-label={pinned ? 'Unpin card' : 'Pin card'}
      title={pinned ? 'Unpin: the card closes with the selection' : 'Pin: keep this card open'}
      onClick={onToggle}
    >
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <path
          d="M5.5 1.5h5l-.8 4.2 2.8 2.8v1H8.6V15h-1.2V9.5H3.5v-1l2.8-2.8z"
          fill={pinned ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
