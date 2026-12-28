import { useState } from 'react';
import { cx } from '../classNames';
import { readFlag, writeFlag } from '../storage';
import { HELP_PAGES } from './helpPages';
import styles from './HelpPopup.module.css';
import { DRAG_HANDLE, useDraggableCard } from './useDraggableCard';

const DISMISSED_KEY = 'ops-tycoon:help-dismissed';

/**
 * "How to play" card floating at the top right of the diagram (D017). It can be dismissed,
 * which is remembered in this browser, and reopened with the "?" button. The player can drag it
 * by its header (D061). Its content is split into pages, with Previous and Next (D211).
 */
export function HelpPopup() {
  const [open, setOpen] = useState(() => !readFlag(DISMISSED_KEY, false));
  const [page, setPage] = useState(0);
  const { position, onPointerDown } = useDraggableCard();

  const setOpenAndRemember = (next: boolean) => {
    setOpen(next);
    writeFlag(DISMISSED_KEY, !next);
  };

  if (!open) {
    return (
      <button
        type="button"
        className={styles.reopen}
        aria-label="Show how to play"
        title="How to play"
        onClick={() => setOpenAndRemember(true)}
      >
        ?
      </button>
    );
  }

  return (
    <section
      className={styles.popup}
      aria-label="How to play"
      style={position ? { top: position.y, left: position.x, right: 'auto' } : undefined}
      onPointerDown={onPointerDown}
    >
      <header className={styles.header} {...DRAG_HANDLE}>
        <h2 className={styles.heading}>How to play</h2>
        <button
          type="button"
          className={styles.close}
          aria-label="Dismiss how to play"
          onClick={() => setOpenAndRemember(false)}
        >
          ×
        </button>
      </header>
      <div className={styles.pages}>
        {HELP_PAGES.map(({ title, items }, index) => (
          <div key={title} className={cx(styles.page, index !== page && styles.hidden)}>
            <h3 className={styles.title}>{title}</h3>
            <ul className={styles.list}>
              {items.map((item, itemIndex) => (
                <li key={itemIndex}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <footer className={styles.footer}>
        <button type="button" className={styles.step} disabled={page === 0} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span className={styles.count} aria-live="polite">
          {page + 1} / {HELP_PAGES.length}
        </span>
        <button
          type="button"
          className={styles.step}
          disabled={page === HELP_PAGES.length - 1}
          onClick={() => setPage(page + 1)}
        >
          Next
        </button>
      </footer>
    </section>
  );
}
