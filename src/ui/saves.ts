import {
  encodeHistory,
  parseHistory,
  parseSave,
  type HistorySave,
  type ReadonlySimState,
  type SaveFile,
} from '../sim';

/**
 * Where saves live in the browser (D028): one autosave, restored silently on page load, plus any
 * number of named saves. localStorage can be unavailable or full, so every access is guarded.
 */

const AUTOSAVE_KEY = 'ops-tycoon:autosave';
const SLOTS_KEY = 'ops-tycoon:saves';
const HISTORY_KEY = 'ops-tycoon:history';

export interface SaveSlot {
  readonly id: string;
  readonly name: string;
  /** ISO date. */
  readonly savedAt: string;
  /** The save file as JSON text. */
  readonly text: string;
}

export type StorageResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export function readAutosave(): SaveFile | null {
  try {
    const text = localStorage.getItem(AUTOSAVE_KEY);
    if (text === null) return null;
    const parsed = parseSave(text);
    return parsed.ok ? parsed.save : null;
  } catch {
    return null;
  }
}

export function writeAutosave(save: SaveFile): void {
  try {
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(save));
  } catch {
    // Not persisted (storage blocked or full); the game keeps running.
  }
}

/** The graphs' history stored with the autosave (D147), or null. */
export function readHistory(): HistorySave | null {
  try {
    const text = localStorage.getItem(HISTORY_KEY);
    return text === null ? null : parseHistory(text);
  } catch {
    return null;
  }
}

/** Store the graphs' history beside the autosave (D147); written with it, so their times match. */
export function writeHistory(state: ReadonlySimState): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(encodeHistory(state)));
  } catch {
    // Not persisted (storage blocked or full): the graphs start empty after a reload.
  }
}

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
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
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
    return { ok: false, error: 'The browser refused to store it (storage full or blocked).' };
  }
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
