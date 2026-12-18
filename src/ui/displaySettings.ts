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
