import { useSyncExternalStore } from 'react';

/** The time ranges a usage graph can show, in game seconds (D146). */
export const GRAPH_RANGES = [120, 600, 1800] as const;
export type GraphRange = (typeof GRAPH_RANGES)[number];

const KEY = 'ops-tycoon:graph-range';

function readRange(): GraphRange {
  try {
    const value = Number(localStorage.getItem(KEY));
    return GRAPH_RANGES.find((range) => range === value) ?? 120;
  } catch {
    return 120;
  }
}

/**
 * The range every usage graph shows (D146): one choice for all cards, remembered per browser like
 * the display settings (D078).
 */
let graphRange: GraphRange = readRange();
const listeners = new Set<() => void>();

export function getGraphRange(): GraphRange {
  return graphRange;
}

export function setGraphRange(range: GraphRange): void {
  if (range === graphRange) return;
  graphRange = range;
  try {
    localStorage.setItem(KEY, String(range));
  } catch {
    // Not persisted; the range still applies for this session.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useGraphRange(): GraphRange {
  return useSyncExternalStore(subscribe, getGraphRange);
}

/** "2 min", "30 min". */
export const rangeLabel = (range: GraphRange): string => `${range / 60} min`;
