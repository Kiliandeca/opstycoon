import { useSyncExternalStore } from 'react';

/**
 * The replication link being dragged (D031), shared by the nodes (to light up the ones that
 * accept it) and the diagram (to draw the rubber band and drop it). Not a React Flow connection:
 * a link can be dropped anywhere on the target node, not just on a port.
 */
export interface LinkDrag {
  /** The node or collapsed cluster group (D096) the drag started from. */
  readonly from: string;
  /** Pointer position in screen coordinates. */
  readonly clientX: number;
  readonly clientY: number;
}

let current: LinkDrag | null = null;
const listeners = new Set<() => void>();

export function setLinkDrag(next: LinkDrag | null): void {
  current = next;
  for (const listener of listeners) listener();
}

export function getLinkDrag(): LinkDrag | null {
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The whole drag, re-rendering on every pointer move. For the rubber band only. */
export function useLinkDrag(): LinkDrag | null {
  return useSyncExternalStore(subscribe, getLinkDrag);
}

/** Only the node the drag started from, so nodes re-render when a drag starts or ends. */
export function useLinkDragSource(): string | null {
  return useSyncExternalStore(subscribe, () => current?.from ?? null);
}
