import { newGameScenario, Simulation, type SaveFile } from '../../sim';
import { forgetViewports } from '../diagram/viewportMemory';
import { createGame, listGames, readGame } from '../saves';
import { readText, writeText } from '../storage';
import { writeView } from '../viewMemory';

/** A game being played: where it's saved, and the world it opened with. */
export interface OpenGame {
  readonly id: string;
  readonly name: string;
  readonly save: SaveFile;
}

export type OpenResult =
  | { readonly ok: true; readonly game: OpenGame }
  | { readonly ok: false; readonly error: string };

/** The game this tab plays: gone when the tab closes, so the next visit starts at the menu (D205). */
const TAB_KEY = 'ops-tycoon:playing';
/** The game whose views (tab, pan and zoom) are kept in this browser. */
const VIEWS_KEY = 'ops-tycoon:views-of';

/** The game this tab was playing before a reload, or null: the main menu. */
export function openedGame(): OpenGame | null {
  let id: string | null;
  try {
    id = sessionStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
  if (id === null) return null;
  const result = openGame(id);
  return result.ok ? result.game : null;
}

export function rememberOpened(id: string | null): void {
  try {
    if (id === null) sessionStorage.removeItem(TAB_KEY);
    else sessionStorage.setItem(TAB_KEY, id);
  } catch {
    // Not kept: a reload shows the menu.
  }
}

export function openGame(id: string): OpenResult {
  const entry = listGames().find((game) => game.id === id);
  const save = readGame(id);
  // Never opened as an empty world: its autosave would replace what's left of it.
  if (!entry || !save) return { ok: false, error: 'This game can no longer be read.' };
  const viewed = readText(VIEWS_KEY);
  // Before this was kept, there was a single game: its views are the ones stored.
  const before = viewed === null && listGames().length === 1;
  if (viewed !== id && !before) {
    forgetViewports();
    writeView('logical');
  }
  writeText(VIEWS_KEY, id);
  return { ok: true, game: { id, name: entry.name, save } };
}

/** Start a new game (D205), with websites of its own. */
export function newGame(name: string): OpenResult {
  const seed = Math.floor(Math.random() * 2 ** 31);
  const created = createGame(name, new Simulation({ seed, scenario: newGameScenario }).save());
  return created.ok ? openGame(created.id) : created;
}
