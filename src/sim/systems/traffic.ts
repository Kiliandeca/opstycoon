import { isRunning } from '../vms';
import type { RoutingContext } from '../components/definition';
import { searchTarget } from '../components/appServer';
import { routePacket } from '../components/registry';
import { allocateHeap, chargeCpu, requestCpuSeconds, requestHeapMb } from '../resources';
import { isSql } from '../clusters';
import { SIM_CONFIG } from '../config';
import { writeRatioOf } from '../databases';
import type { Rng } from '../rng';
import { edgeIdOf, outgoingNodes } from '../topology';
import { resolveNextTarget } from './dns';
import { streamWrite } from './replication';
import { pendingAcks, replicateIndexWrite } from './searchCluster';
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
        returnPath: [node.id],
        response: false,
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
  const acks = state.packets.some((p) => p.waitingFor) ? pendingAcks(state) : null;

  for (const packet of state.packets) {
    // An indexed write waits at its primary for its replicas' acknowledgements (D088).
    if (packet.waitingFor && acks) {
      if (packet.waitingFor.some((id) => acks.has(id))) {
        survivors.push(packet);
        continue;
      }
      delete packet.waitingFor;
    }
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
  if (packet.response) {
    const indexing = indexWrite(state, node, packet);
    if (indexing !== 'none') return indexing === 'sent';
    return sendBack(state, node, packet);
  }

  const decision = routePacket(node, packet, ctx);
  if (decision.action !== 'fail') {
    chargeCpu(state, node.id, requestCpuSeconds(node, packet, decision.action));
    allocateHeap(state, node, requestHeapMb(node, packet, decision.action));
  }
  switch (decision.action) {
    case 'serve':
      return answer(state, node, packet);
    case 'fail':
      recordFailure(state, node, packet, decision.reason);
      return false;
    case 'forward':
      if (!state.nodes.has(decision.to)) {
        recordFailure(state, node, packet, 'noRoute');
        return false;
      }
      // Going back to the node it came from (a cache miss) retraces the path; anything else extends it.
      if (packet.returnPath.at(-1) === decision.to) packet.returnPath.pop();
      else packet.returnPath.push(node.id);
      packet.from = node.id;
      packet.to = decision.to;
      Object.assign(packet, decision.update);
      node.counters.forwarded++;
      countHop(state, node.id, decision.to);
      return true;
  }
}

/**
 * EXPERIMENT (I-130): `node` answers the request, which turns into a response going back the way
 * it came. The request counts as served only when that response reaches the website. A packet
 * with no way back (from a save made before responses, answered at the node it was heading to)
 * is served right here.
 */
function answer(state: SimState, node: SimNode, packet: Packet): boolean {
  node.counters.served++;
  packet.answeredBy = node.id;
  if (packet.kind === 'write') {
    streamWrite(state, node);
    replicateIndexWrite(state, node, packet);
  }
  if (packet.returnPath.length === 0) {
    recordServed(state, node, packet);
    return false;
  }
  packet.response = true;
  return sendBack(state, node, packet);
}

/**
 * The dual write (D083): once SQL has answered a write of an app with search, the app indexes it
 * into Elasticsearch before answering the user: `sent` when the packet went on to Elasticsearch,
 * `failed` when no Elasticsearch is wired (the request fails at the app), `none` otherwise.
 */
function indexWrite(state: SimState, node: SimNode, packet: Packet): 'none' | 'sent' | 'failed' {
  if (node.type !== 'appServer' || packet.kind !== 'write' || packet.indexed) return 'none';
  const answeredBy = packet.answeredBy === undefined ? undefined : state.nodes.get(packet.answeredBy);
  if (!answeredBy || !isSql(answeredBy)) return 'none';
  const website = state.nodes.get(packet.websiteId);
  if (website?.type !== 'website' || !website.app.search) return 'none';
  packet.indexed = true;
  const target = searchTarget(state, node);
  if (target === null) {
    recordFailure(state, node, packet, 'noRoute');
    return 'failed';
  }
  packet.response = false;
  packet.searchOp = 'index';
  delete packet.searchIndex;
  delete packet.answeredBy;
  packet.returnPath.push(node.id);
  packet.from = node.id;
  packet.to = target;
  node.counters.forwarded++;
  countHop(state, node.id, target);
  return 'sent';
}

/**
 * Send a response on to the next node on its way back, or, at the end of its way back (the
 * website), count the request as served. A node on the way that was deleted breaks the connection: it fails where it is.
 */
function sendBack(state: SimState, node: SimNode, packet: Packet): boolean {
  const next = packet.returnPath.pop();
  if (next === undefined) {
    recordServed(state, node, packet);
    return false;
  }
  if (!state.nodes.has(next)) {
    recordFailure(state, node, packet, 'noRoute');
    return false;
  }
  packet.from = node.id;
  packet.to = next;
  countHop(state, node.id, next);
  return true;
}

/**
 * Count a hop on the wire it travels (D062). A hop along a wire is a request; a hop back along a
 * wire (a response, or a cache miss going back to its app server) is a response on that wire
 * (I-130). Hops with no wire (a DNS record that was deleted) aren't counted.
 */
function countHop(state: SimState, from: NodeId, to: NodeId): void {
  const edgeId = edgeIdOf(from, to);
  if (state.edges.has(edgeId)) {
    state.edgeCounters.set(edgeId, (state.edgeCounters.get(edgeId) ?? 0) + 1);
    return;
  }
  const backId = edgeIdOf(to, from);
  if (!state.edges.has(backId)) return;
  state.edgeResponseCounters.set(backId, (state.edgeResponseCounters.get(backId) ?? 0) + 1);
}

/** A response reached the website: the user got their answer. */
function recordServed(state: SimState, node: SimNode, packet: Packet): void {
  state.metricsWindow.served++;
  state.outcomes.push({
    packetId: packet.id,
    nodeId: node.id,
    kind: packet.kind,
    result: 'served',
    time: state.time,
    ...(packet.answeredBy === undefined ? {} : { answeredBy: packet.answeredBy }),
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
