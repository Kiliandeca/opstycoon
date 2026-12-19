import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cx } from '../classNames';
import styles from './Dropdown.module.css';

interface Props {
  readonly label: string;
  /** Which edge of the button the card lines up with: its left (default) or its right. */
  readonly align?: 'start' | 'end';
  /** Rendered only while open; receives a function to close the dropdown. */
  readonly children: (close: () => void) => ReactNode;
}

/** A top-bar button that opens a floating card below it. Closes on outside click or Escape. */
export function Dropdown({ label, align = 'start', children }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={styles.root}>
      <button
        type="button"
        className={cx(styles.button, open && styles.active)}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {label} ▾
      </button>
      {open && (
        <div className={cx(styles.card, align === 'end' && styles.end)} role="dialog" aria-label={label}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
