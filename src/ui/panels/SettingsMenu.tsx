import { useState } from 'react';
import { emptyScenario, starterScenario } from '../../sim';
import { HAS_DEBUG_ACTIONS, setDebugActions, useDebugActions } from '../displaySettings';
import { useExitToMenu, useSimulation } from '../simulation/hooks';
import { DisplaySettings } from './DisplaySettings';
import { Dropdown } from './Dropdown';
import { ExportPanel, ImportPanel } from './SavePanels';
import styles from './SettingsMenu.module.css';

type Page = 'menu' | 'display' | 'export' | 'import';

const PAGES: readonly { page: Exclude<Page, 'menu'>; label: string }[] = [
  { page: 'display', label: 'Display' },
  { page: 'export', label: 'Export the world' },
  { page: 'import', label: 'Import a world' },
];

/**
 * The top bar's single Settings menu (D139): display preferences (D078), export and import (D028),
 * starting over with the starter world (Reset) or an empty one (Clear), and the main menu (D205).
 */
export function SettingsMenu() {
  return (
    <Dropdown label="Settings" align="end">
      {(close) => <SettingsPages close={close} />}
    </Dropdown>
  );
}

function SettingsPages({ close }: { close: () => void }) {
  const simulation = useSimulation();
  const [page, setPage] = useState<Page>('menu');
  const debug = useDebugActions();
  const exitToMenu = useExitToMenu();

  if (page !== 'menu') {
    return (
      <>
        <button type="button" className={styles.back} onClick={() => setPage('menu')}>
          ← Settings
        </button>
        {page === 'display' && <DisplaySettings />}
        {page === 'export' && <ExportPanel />}
        {page === 'import' && <ImportPanel onLoaded={close} />}
      </>
    );
  }

  const load = (scenario: typeof starterScenario) => {
    simulation.dispatch({ type: 'loadScenario', scenario });
    close();
  };
  return (
    <ul className={styles.menu} role="menu">
      {PAGES.map((option) => (
        <li key={option.page}>
          <button type="button" role="menuitem" className={styles.item} onClick={() => setPage(option.page)}>
            {option.label}
            <span className={styles.arrow}>›</span>
          </button>
        </li>
      ))}
      {/* Only where debug actions exist: not in production builds. */}
      {HAS_DEBUG_ACTIONS && (
        <li>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={debug}
            className={styles.item}
            title="Show the debug actions: kill, release, set users, unlearn a tech"
            onClick={() => setDebugActions(!debug)}
          >
            Debug actions
            <span className={styles.arrow}>{debug ? 'On' : 'Off'}</span>
          </button>
        </li>
      )}
      <li className={styles.separator} role="separator" />
      <li>
        <button
          type="button"
          role="menuitem"
          className={styles.item}
          title="Replace the world with the starter world"
          onClick={() => load(starterScenario)}
        >
          Reset to the starter world
        </button>
      </li>
      <li>
        <button
          type="button"
          role="menuitem"
          className={styles.item}
          title="Replace the world with an empty one"
          onClick={() => load(emptyScenario)}
        >
          Clear to an empty world
        </button>
      </li>
      <li className={styles.separator} role="separator" />
      <li>
        <button
          type="button"
          role="menuitem"
          className={styles.item}
          title="Save this game and go back to the main menu"
          onClick={exitToMenu}
        >
          Main menu
        </button>
      </li>
    </ul>
  );
}
