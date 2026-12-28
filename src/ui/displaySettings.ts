import { useSyncExternalStore } from 'react';
import { readFlag, writeFlag } from './storage';

/** How wires are drawn (D078): straight lines, or curves like React Flow's new-wire preview. */
export type WireStyle = 'straight' | 'curved';

const CURVED_KEY = 'ops-tycoon:curved-wires';

/**
 * A per-browser display preference, not part of the world or its saves. Kept outside React so the
 * packet canvas can read it every frame; React components subscribe with `useWireStyle`.
 */
let wireStyle: WireStyle = readFlag(CURVED_KEY, true) ? 'curved' : 'straight';
const listeners = new Set<() => void>();

export function getWireStyle(): WireStyle {
  return wireStyle;
}

export function setWireStyle(style: WireStyle): void {
  if (style === wireStyle) return;
  wireStyle = style;
  writeFlag(CURVED_KEY, style === 'curved');
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useWireStyle(): WireStyle {
  return useSyncExternalStore(subscribe, getWireStyle);
}

const TECH_ONLY_NEXT_KEY = 'ops-tycoon:tech-only-next';

/**
 * The tech tab shows the whole tree, or only what's unlocked and the next step of each branch: an
 * option for now, until the owner picks what feels better (D163). Per browser, like the wires.
 */
let techOnlyNext = readFlag(TECH_ONLY_NEXT_KEY, false);

export function setTechOnlyNext(value: boolean): void {
  if (value === techOnlyNext) return;
  techOnlyNext = value;
  writeFlag(TECH_ONLY_NEXT_KEY, value);
  for (const listener of listeners) listener();
}

export function useTechOnlyNext(): boolean {
  return useSyncExternalStore(subscribe, () => techOnlyNext);
}

const MENU_BACKGROUND_KEY = 'ops-tycoon:menu-background';

/** Whether a live game plays behind the main menu (D205). Per browser. */
let menuBackground = readFlag(MENU_BACKGROUND_KEY, true);

export function setMenuBackground(value: boolean): void {
  if (value === menuBackground) return;
  menuBackground = value;
  writeFlag(MENU_BACKGROUND_KEY, value);
  for (const listener of listeners) listener();
}

export function useMenuBackground(): boolean {
  return useSyncExternalStore(subscribe, () => menuBackground);
}

const DEBUG_ACTIONS_KEY = 'ops-tycoon:debug-actions';

/** Debug actions exist only on the development server, never in production builds. */
export const HAS_DEBUG_ACTIONS: boolean = import.meta.env.DEV;

/** Whether the debug actions are shown (D192): kill, release, set users, unlearn. Per browser. */
let debugActions = readFlag(DEBUG_ACTIONS_KEY, true);

export function setDebugActions(value: boolean): void {
  if (value === debugActions) return;
  debugActions = value;
  writeFlag(DEBUG_ACTIONS_KEY, value);
  for (const listener of listeners) listener();
}

export const getDebugActions = (): boolean => HAS_DEBUG_ACTIONS && debugActions;

export function useDebugActions(): boolean {
  return useSyncExternalStore(subscribe, getDebugActions);
}
