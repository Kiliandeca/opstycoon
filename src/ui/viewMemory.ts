import type { WorldView } from './App';
import { readFlag, writeFlag } from './storage';

const INFRASTRUCTURE_KEY = 'ops-tycoon:infrastructure-view';

/** The view open when the page was left, so a reload comes back to it (D140). Per browser. */
export function readView(): WorldView {
  return readFlag(INFRASTRUCTURE_KEY, false) ? 'infrastructure' : 'logical';
}

export function writeView(view: WorldView): void {
  writeFlag(INFRASTRUCTURE_KEY, view === 'infrastructure');
}
