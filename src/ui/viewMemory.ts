import type { WorldView } from './App';
import { readFlag, readText, writeText } from './storage';

const VIEW_KEY = 'ops-tycoon:view';
/** Before the tech tab (D163), only whether the infrastructure view was open was kept. */
const INFRASTRUCTURE_KEY = 'ops-tycoon:infrastructure-view';
const VIEWS: readonly WorldView[] = ['logical', 'infrastructure', 'tech', 'billing'];

/** The view open when the page was left, so a reload comes back to it (D140). Per browser. */
export function readView(): WorldView {
  const saved = readText(VIEW_KEY);
  const view = VIEWS.find((option) => option === saved);
  if (view) return view;
  return readFlag(INFRASTRUCTURE_KEY, false) ? 'infrastructure' : 'logical';
}

export function writeView(view: WorldView): void {
  writeText(VIEW_KEY, view);
}
