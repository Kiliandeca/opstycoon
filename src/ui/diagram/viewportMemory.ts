import type { Viewport } from '@xyflow/react';
import { isSmallScreen } from '../smallScreen';

/** Which view a viewport belongs to: each keeps its own (D141). The tech tab isn't a React Flow one. */
export type ViewportKey = 'logical' | 'infrastructure' | 'tech';

const storageKey = (view: ViewportKey) => `ops-tycoon:viewport:${view}`;

/**
 * Where the player left a view's pan and zoom, so a reload or a tab switch comes back to it
 * (D141). Per browser, not part of the world. Null when none is kept: the diagram fits the view.
 * On a phone, one kept at another screen width (before it was turned) doesn't count (D212).
 */
export function readViewport(view: ViewportKey): Viewport | null {
  try {
    const raw = localStorage.getItem(storageKey(view));
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const { x, y, zoom, screenWidth } = value as Record<string, unknown>;
    if (isSmallScreen() && screenWidth !== window.innerWidth) return null;
    const valid = [x, y, zoom].every((n) => typeof n === 'number' && Number.isFinite(n));
    return valid && (zoom as number) > 0 ? { x: x as number, y: y as number, zoom: zoom as number } : null;
  } catch {
    return null;
  }
}

export function writeViewport(view: ViewportKey, viewport: Viewport): void {
  try {
    localStorage.setItem(
      storageKey(view),
      JSON.stringify(isSmallScreen() ? { ...viewport, screenWidth: window.innerWidth } : viewport),
    );
  } catch {
    // Not kept; the view still works.
  }
}

/** Forget where the diagrams were left: another game is opened, with other places to look at (D205). */
export function forgetViewports(): void {
  try {
    for (const view of ['logical', 'infrastructure'] as const) localStorage.removeItem(storageKey(view));
  } catch {
    // Nothing kept.
  }
}

/** The React Flow props behind the main menu (D205): the whole diagram, and nothing kept. */
export const SHOWCASE_VIEWPORT = { fitView: true, fitViewOptions: { padding: 0.14 } } as const;

/** How a diagram fits its view. On a phone, with thin margins and never magnified (D212). */
export function fitOptions() {
  return isSmallScreen() ? { padding: 0.05, maxZoom: 1 } : { padding: 0.15 };
}

/**
 * The React Flow props that restore a view's kept viewport, or fit the diagram when there is none,
 * and keep it each time the player stops panning or zooming.
 */
export function viewportProps(view: ViewportKey) {
  const kept = readViewport(view);
  return {
    ...(kept ? { defaultViewport: kept } : { fitView: true, fitViewOptions: fitOptions() }),
    onMoveEnd: (_event: unknown, viewport: Viewport) => writeViewport(view, viewport),
  };
}
