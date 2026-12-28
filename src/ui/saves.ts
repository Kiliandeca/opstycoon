import {
  encodeHistory,
  parseHistory,
  parseSave,
  type HistorySave,
  type ReadonlySimState,
  type SaveFile,
} from '../sim';

/**
 * Where saves live in the browser (D028): one automatic save per game (D205), plus any number of
 * named saves. localStorage can be unavailable or full, so every access is guarded.
 */

const GAMES_KEY = 'ops-tycoon:games';
/** The only autosave there was before each game had its own (D205): it stays where it is, as this game. */
const FIRST_KEY = 'ops-tycoon:autosave';
const FIRST_ID = 'first';
const SLOTS_KEY = 'ops-tycoon:saves';
const HISTORY_KEY = 'ops-tycoon:history';
/** Whose history is stored: only the last game's, since a history is large and the storage small. */
const HISTORY_GAME_KEY = 'ops-tycoon:history-game';

export interface SaveSlot {
  readonly id: string;
  readonly name: string;
  /** ISO date. */
  readonly savedAt: string;
  /** The save file as JSON text. */
  readonly text: string;
}

export type StorageResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

const STORAGE_REFUSED = {
  ok: false,
  error: 'The browser refused to store it (storage full or blocked).',
} as const;

/** One of the player's games (D205). Its world is stored apart, under its id. */
export interface GameEntry {
  readonly id: string;
  readonly name: string;
  /** ISO date of its last automatic save; empty for one from before this was kept. */
  readonly playedAt: string;
  /** Users of all its websites then. */
  readonly users: number;
}

const gameKey = (id: string): string => (id === FIRST_ID ? FIRST_KEY : `ops-tycoon:game:${id}`);

/** The player's games, the last played first. */
export function listGames(): GameEntry[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(GAMES_KEY) ?? '[]');
    const games = Array.isArray(value) ? (value as unknown[]).filter(isGame) : [];
    if (!games.some((game) => game.id === FIRST_ID)) {
      const first = firstGame();
      if (first) games.push(first);
    }
    return games.sort((a, b) => b.playedAt.localeCompare(a.playedAt));
  } catch {
    return [];
  }
}

/** The autosave from before games had their own (D205), or null. */
function firstGame(): GameEntry | null {
  const save = readGame(FIRST_ID);
  if (!save) return null;
  const site = save.world.nodes.find((node) => node.type === 'website');
  return { id: FIRST_ID, name: site?.label ?? 'My game', playedAt: '', users: usersOf(save) };
}

const usersOf = (save: SaveFile): number =>
  save.world.nodes.reduce((sum, node) => sum + (node.type === 'website' ? Math.round(node.users) : 0), 0);

/** A game's world, or null when it can't be read. */
export function readGame(id: string): SaveFile | null {
  try {
    const text = localStorage.getItem(gameKey(id));
    if (text === null) return null;
    const parsed = parseSave(text);
    return parsed.ok ? parsed.save : null;
  } catch {
    return null;
  }
}

/** Store a new game. */
export function createGame(
  name: string,
  save: SaveFile,
): { ok: true; id: string } | { ok: false; error: string } {
  const id = newId();
  const result = writeGame({ id, name: name.trim() || 'My game' }, save);
  if (!result.ok) {
    deleteGame(id);
    return result;
  }
  return { ok: true, id };
}

/** Store a game's world, and when it was played. */
export function writeGame(game: Pick<GameEntry, 'id' | 'name'>, save: SaveFile): StorageResult {
  const entry: GameEntry = {
    id: game.id,
    name: game.name,
    playedAt: new Date().toISOString(),
    users: usersOf(save),
  };
  // The list first: read after the world, it would hold this very world as the first game.
  const others = listGames().filter((other) => other.id !== game.id);
  const store = () => {
    localStorage.setItem(gameKey(game.id), JSON.stringify(save));
    localStorage.setItem(GAMES_KEY, JSON.stringify([entry, ...others]));
  };
  try {
    try {
      store();
    } catch {
      // Full: a game is worth more than the graphs' history.
      localStorage.removeItem(HISTORY_KEY);
      store();
    }
    return { ok: true };
  } catch {
    return STORAGE_REFUSED;
  }
}

export function deleteGame(id: string): StorageResult {
  try {
    localStorage.setItem(GAMES_KEY, JSON.stringify(listGames().filter((game) => game.id !== id)));
    localStorage.removeItem(gameKey(id));
    if (historyGame() === id) localStorage.removeItem(HISTORY_KEY);
    return { ok: true };
  } catch {
    return STORAGE_REFUSED;
  }
}

/** From before it was stored: the only game there was. */
const historyGame = (): string => localStorage.getItem(HISTORY_GAME_KEY) ?? FIRST_ID;

/** The graphs' history stored with the game's autosave (D147), or null: another game was played since. */
export function readHistory(gameId: string): HistorySave | null {
  try {
    if (historyGame() !== gameId) return null;
    const text = localStorage.getItem(HISTORY_KEY);
    return text === null ? null : parseHistory(text);
  } catch {
    return null;
  }
}

/** Store the graphs' history beside the autosave (D147); written with it, so their times match. */
export function writeHistory(gameId: string, state: ReadonlySimState): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(encodeHistory(state)));
    localStorage.setItem(HISTORY_GAME_KEY, gameId);
  } catch {
    // Not persisted (storage blocked or full): the graphs start empty after a reload.
  }
}

const newId = (): string => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function listSlots(): SaveSlot[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SLOTS_KEY) ?? '[]');
    return Array.isArray(value) ? (value as SaveSlot[]).filter(isSlot) : [];
  } catch {
    return [];
  }
}

export function addSlot(name: string, save: SaveFile): StorageResult {
  const slot: SaveSlot = {
    id: newId(),
    name: name.trim() || 'Untitled save',
    savedAt: new Date().toISOString(),
    text: JSON.stringify(save),
  };
  return writeSlots([slot, ...listSlots()]);
}

export function deleteSlot(id: string): StorageResult {
  return writeSlots(listSlots().filter((slot) => slot.id !== id));
}

function writeSlots(slots: SaveSlot[]): StorageResult {
  try {
    localStorage.setItem(SLOTS_KEY, JSON.stringify(slots));
    return { ok: true };
  } catch {
    return STORAGE_REFUSED;
  }
}

function isGame(value: unknown): value is GameEntry {
  if (typeof value !== 'object' || value === null) return false;
  const game = value as Record<string, unknown>;
  return (
    typeof game.id === 'string' &&
    typeof game.name === 'string' &&
    typeof game.playedAt === 'string' &&
    typeof game.users === 'number'
  );
}

function isSlot(value: unknown): value is SaveSlot {
  if (typeof value !== 'object' || value === null) return false;
  const slot = value as Record<string, unknown>;
  return typeof slot.id === 'string' && typeof slot.name === 'string' && typeof slot.text === 'string';
}

/** A readable default name and file name, based on the first website: "metroleaf.app 2026-12-06 16:45". */
export function defaultSaveName(state: ReadonlySimState, now = new Date()): string {
  const site = [...state.nodes.values()].find((node) => node.type === 'website');
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `${site?.label ?? 'world'} ${date} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function fileNameFor(saveName: string): string {
  return `ops-tycoon-${saveName.replace(/[^a-z0-9.-]+/gi, '-').replace(/-+$/, '')}.json`;
}
