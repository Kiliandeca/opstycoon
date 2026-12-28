import { markChanged } from './changes';
import type { EdgeId, NodeId, SimState } from './types';

/**
 * Deleted wires still in use (D197). Deleting a wire only stops new requests, like taking a target
 * out of a configuration: those already sent over it finish, and their responses come back the same
 * way. Until then it stays in `state.closingEdges`, drawn dashed.
 */

const idOf = (source: NodeId, target: NodeId): EdgeId => `${source}->${target}`;

/** Every wire that a request on its way, or waiting somewhere, is on or will come back over. */
function edgesInUse(state: SimState): Set<EdgeId> {
  const used = new Set<EdgeId>();
  const addPath = (path: readonly NodeId[], end: NodeId) => {
    path.forEach((id, i) => used.add(idOf(id, path[i + 1] ?? end)));
  };
  for (const { returnPath, from, to } of state.packets) {
    addPath(returnPath, to);
    // The hop it's on: a request going out, or a response coming back.
    used.add(idOf(from, to));
    used.add(idOf(to, from));
  }
  for (const [nodeId, line] of state.queues) {
    for (const { packet, then, timedOut, probe } of line) {
      // Nobody waits for the answer to one that timed out (D131).
      if (timedOut || probe) continue;
      addPath(packet.returnPath, nodeId);
      // Where it goes next is already decided.
      if (then.action === 'forward') used.add(idOf(nodeId, then.to));
    }
  }
  return used;
}

/** Forget the deleted wires whose last response is back. */
export function pruneClosingEdges(state: SimState): void {
  if (state.closingEdges.size === 0) return;
  const used = edgesInUse(state);
  for (const { id, source, target } of [...state.closingEdges.values()]) {
    const website = state.nodes.get(source);
    // Users whose resolver still caches a deleted DNS record keep sending requests over it (D041).
    const cached =
      website?.type === 'website' && website.resolvers.some((cache) => cache.targets.includes(target));
    if (cached || used.has(id)) continue;
    state.closingEdges.delete(id);
    markChanged(state);
  }
}
