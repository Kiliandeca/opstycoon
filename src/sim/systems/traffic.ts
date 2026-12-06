import { isRunning } from '../vms';
import type { RoutingContext } from '../components/definition';
import { routePacket } from '../components/registry';
import { SIM_CONFIG } from '../config';
import { writeRatioOf } from '../databases';
import type { Rng } from '../rng';
import { edgeIdOf, outgoingNodes } from '../topology';
import { resolveNextTarget } from './dns';
import type { DeepReadonly, FailureReason, NodeId, Packet, SimNode, SimState, WebsiteNode } from '../types';

/** Requests per second a website's users generate. */
export function websiteRequestRate(node: DeepReadonly<WebsiteNode>): number {
  return node.users * SIM_CONFIG.website.requestsPerUserPerSecond;
}

/**
 * Emit packets from every website: its users generate requests at a steady rate (D019), sent to
 * the targets their resolver caches hand out, round robin, dead or alive (D040, D041). A cached
 * target that was deleted can't be reached: the request fails at the website.
 */
export function spawnPackets(state: SimState, rng: Rng, dt: number): void {
  for (const node of state.nodes.values()) {
    if (node.type !== 'website') continue;
    node.spawnAccumulator += websiteRequestRate(node) * dt;
    while (node.spawnAccumulator >= 1) {
      node.spawnAccumulator -= 1;
      const targetId = resolveNextTarget(state, rng, node);
      if (targetId === null) continue;
      const packet: Packet = {
        id: state.ids.nextPacket++,
        kind: rng.chance(writeRatioOf(node.traits)) ? 'write' : 'read',
        websiteId: node.id,
        from: node.id,
        to: targetId === 'dnsFailure' ? node.id : targetId,
        progress: 0,
        cacheMissed: false,
      };
      if (targetId === 'dnsFailure') {
        recordFailure(state, node, packet, 'dnsFailure');
        continue;
      }
      if (!state.nodes.has(targetId)) {
        recordFailure(state, node, packet, 'connectionFailed');
        continue;
      }
      state.packets.push(packet);
      node.counters.forwarded++;
      countHop(state, node.id, targetId);
    }
  }
}

/** Move packets along their hop; packets reaching a node get routed, served or failed. */
export function advancePackets(state: SimState, rng: Rng, dt: number): void {
  const ctx: RoutingContext = { state, rng, outgoing: (id) => outgoingNodes(state, id) };
  const survivors: Packet[] = [];
  const step = dt / SIM_CONFIG.hopSeconds;

  for (const packet of state.packets) {
    packet.progress += step;
    if (packet.progress < 1) {
      survivors.push(packet);
      continue;
    }
    packet.progress -= 1;
    if (arrive(state, ctx, packet)) survivors.push(packet);
  }
  state.packets = survivors;
}

/** Handle a packet arriving at `packet.to`. Returns true if it keeps travelling. */
function arrive(state: SimState, ctx: RoutingContext, packet: Packet): boolean {
  const node = state.nodes.get(packet.to);
  if (!node) return false;
  if (!isRunning(state, node)) {
    recordFailure(state, node, packet, 'nodeDown');
    return false;
  }

  const decision = routePacket(node, packet, ctx);
  switch (decision.action) {
    case 'serve':
      recordServed(state, node, packet);
      return false;
    case 'fail':
      recordFailure(state, node, packet, decision.reason);
      return false;
    case 'forward':
      if (!state.nodes.has(decision.to)) {
        recordFailure(state, node, packet, 'noRoute');
        return false;
      }
      packet.from = node.id;
      packet.to = decision.to;
      Object.assign(packet, decision.update);
      node.counters.forwarded++;
      countHop(state, node.id, decision.to);
      return true;
  }
}

/**
 * Count a request sent from `from` to `to` on the wire between them (D062). Hops with no wire
 * (a cache miss going back to its app server, a DNS record that was deleted) aren't counted.
 */
function countHop(state: SimState, from: NodeId, to: NodeId): void {
  const edgeId = edgeIdOf(from, to);
  if (!state.edges.has(edgeId)) return;
  state.edgeCounters.set(edgeId, (state.edgeCounters.get(edgeId) ?? 0) + 1);
}

function recordServed(state: SimState, node: SimNode, packet: Packet): void {
  node.counters.served++;
  state.metricsWindow.served++;
  state.outcomes.push({
    packetId: packet.id,
    nodeId: node.id,
    kind: packet.kind,
    result: 'served',
    time: state.time,
  });
}

function recordFailure(state: SimState, node: SimNode, packet: Packet, reason: FailureReason): void {
  node.counters.failed++;
  state.metricsWindow.failed++;
  state.outcomes.push({
    packetId: packet.id,
    nodeId: node.id,
    kind: packet.kind,
    result: 'failed',
    reason,
    time: state.time,
  });
}

/** Forget outcomes older than their display lifetime. */
export function pruneOutcomes(state: SimState): void {
  const cutoff = state.time - SIM_CONFIG.outcomeTtlSeconds;
  if (state.outcomes.length && (state.outcomes[0]?.time ?? Infinity) < cutoff) {
    state.outcomes = state.outcomes.filter((o) => o.time >= cutoff);
  }
}
