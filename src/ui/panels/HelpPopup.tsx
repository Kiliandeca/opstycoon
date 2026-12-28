import { useState } from 'react';
import { readFlag, writeFlag } from '../storage';
import styles from './HelpPopup.module.css';
import { DRAG_HANDLE, useDraggableCard } from './useDraggableCard';

const DISMISSED_KEY = 'ops-tycoon:help-dismissed';

/**
 * "How to play" card floating at the top right of the diagram (D017). It can be dismissed,
 * which is remembered in this browser, and reopened with the "?" button. The player can drag it
 * by its header (D061).
 */
export function HelpPopup() {
  const [open, setOpen] = useState(() => !readFlag(DISMISSED_KEY, false));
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
      <ul className={styles.list}>
        <li>Drag components from the bar at the bottom onto the diagram.</li>
        <li>Wire them by dragging from a right handle to a left handle. Invalid wires are refused.</li>
        <li>
          Click a node to inspect it, and to stop it. Use Start or Restart on a node that is down: it comes
          back once it has started, which takes longer for heavy software.
        </li>
        <li>Press Delete or Backspace to remove the selection.</li>
        <li>
          A website that works well gains users, and so traffic. One that fails loses them, faster. Click it
          to see how many come or go.
        </li>
        <li>
          A website&apos;s developers release a new version every few minutes. Update each app server with the
          button on it: a website that falls behind stops gaining users, and one that runs mixed versions for
          more than a minute fails some requests. The Continuous deployment upgrade does it for you.
        </li>
        <li>
          Databases, Redis, Elasticsearch and load balancers get bug fixes too, about every 10 minutes. Two
          versions behind, they start to crash, and more often after that. With a database replica, update it
          first, promote it, then update the old primary.
        </li>
        <li>
          From your third VM on, any VM can fail on its own, about once an hour each. Everything on it is down
          until you reboot it, so spread replicas over several VMs. The Auto reboot upgrade does it for you.
        </li>
        <li>
          Each website has its own app server tile. Its app needs Postgres or MySQL, and maybe Redis as a
          cache or a data store: click the website to see which.
        </li>
        <li>
          Hover a Postgres or MySQL node and drag the ◆ on its right onto another of the same engine: that one
          becomes a replica of the cluster.
        </li>
        <li>
          Once Groups is unlocked in the Tech tab, drop an app server, load balancer or Redis onto an
          identical one to group them into a stack (or select several and press Ctrl+G). A wire to the stack
          goes to every member; double-click it to see inside. Its + and − add or remove a replica. Postgres,
          MySQL and Elasticsearch nodes group the same way, within one cluster.
        </li>
        <li>
          Stop an app server and watch the load balancer route around it. Stop a database primary: queries
          fail until you click Promote on a replica, faster than restarting the primary.
        </li>
        <li>
          Served requests earn money, more when a website is reliable. Every VM costs money each minute. In
          debt you can&apos;t add servers, and at the debt limit the cloud provider stops some.
        </li>
        <li>
          Tech points rise slowly on their own, and faster with more and bigger websites that work reliably.
          Spend them in the Tech tab.
        </li>
      </ul>
    </section>
  );
}
