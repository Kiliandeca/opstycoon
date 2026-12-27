import { isRunning } from '../vms';
import type { RoutingContext } from '../components/definition';
import { searchTarget } from '../components/appServer';
import { routePacket } from '../components/registry';
import { allocateHeap, chargeDemand, requestCpuSeconds, requestHeapMb } from '../resources';
import { isSql } from '../clusters';
import { SIM_CONFIG } from '../config';
import { applyWrite, writeRatioOf } from '../databases';
import { acceptsWhileDraining } from '../rollouts';
import type { Rng } from '../rng';
import { edgeIdOf, outgoingNodes } from '../topology';
import { hopNetworkSeconds } from '../network';
import { resolveNextTarget } from './dns';
import { answerProbe } from './healthChecks';
import { streamWrite } from './replication';
import { enqueue, lineFull, processQueues, searchPoolFull } from './queues';
import { pendingAcks, replicateIndexWrite } from './searchCluster';
import type {
  DeepReadonly,
  FailureReason,
  NodeId,
  Packet,
  QueuedAction,
  QueuedRequest,
  ResponseTime,
  SimNode,
  SimState,
  WebsiteNode,
} from '../types';

/** Requests per second a website's users generate on average. */
export function websiteRequestRate(node: DeepReadonly<WebsiteNode>): number {
  return node.users * SIM_CONFIG.website.requestsPerUserPerSecond;
}

/**
 * Its rate at a moment (D135): the average, drifting by up to `waveShare` in two slow waves. Their
 * periods and phases come from the website's id, so each website has its own and a save resumes
 * them exactly.
 */
export function websiteRateAt(node: DeepReadonly<WebsiteNode>, time: number): number {
  const { waveShare, slowWaveSeconds, fastWaveSeconds } = SIM_CONFIG.website;
  const seed = hashOf(node.id);
  const wave = (range: readonly number[], salt: number) => {
    const low = range[0] ?? 60;
    const high = range[1] ?? low;
    const period = low + (high - low) * fraction(seed, salt);
    return Math.sin((2 * Math.PI * time) / period + 2 * Math.PI * fraction(seed, salt + 1));
  };
  const drift = 0.6 * wave(slowWaveSeconds, 1) + 0.4 * wave(fastWaveSeconds, 3);
  return websiteRequestRate(node) * (1 + waveShare * drift);
}

/** A 32-bit hash of a string (FNV-1a). */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}

/** A fraction in [0, 1) drawn from a hash and a salt. */
function fraction(hash: number, salt: number): number {
  let x = Math.imul(hash ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** How many requests arrive in a step when `mean` are expected: a Poisson draw (D135). */
export function poisson(rng: Rng, mean: number): number {
  if (mean <= 0) return 0;
  // Knuth's method, fine for the few requests a step brings; a normal approximation past 30.
  if (mean > 30) return Math.max(0, Math.round(mean + Math.sqrt(mean) * normal(rng)));
  const limit = Math.exp(-mean);
  let count = 0;
  let product = rng.next();
  while (product > limit) {
    count++;
    product *= rng.next();
  }
  return count;
}

/** A standard normal draw (Box-Muller). */
function normal(rng: Rng): number {
  return Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next());
}

/**
 * Emit packets from every website: its users' requests arrive at random moments around a rate
 * that drifts in slow waves (D019, D135), sent to the targets their resolver caches hand out,
 * round robin, dead or alive (D040, D041). A cached target that was deleted can't be reached: the
 * request fails at the website.
 */
export function spawnPackets(state: SimState, rng: Rng, dt: number): void {
  for (const node of state.nodes.values()) {
    if (node.type !== 'website') continue;
    const arrivals = poisson(rng, websiteRateAt(node, state.time) * dt);
    for (let i = 0; i < arrivals; i++) {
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
    // The hop's real network time, not its animation (D101): none on the same VM (D150).
    packet.latency = (packet.latency ?? 0) + hopNetworkSeconds(state, packet.from, packet.to);
    if (arrive(state, ctx, packet)) survivors.push(packet);
  }
  state.packets = survivors;
}

/** Handle a packet arriving at `packet.to`. Returns true if it keeps travelling. */
function arrive(state: SimState, ctx: RoutingContext, packet: Packet): boolean {
  const node = state.nodes.get(packet.to);
  if (!node) return false;
  if (!isRunning(state, node) || !acceptsWhileDraining(state, node, packet, SIM_CONFIG.hopSeconds)) {
    recordFailure(state, node, packet, 'nodeDown');
    return false;
  }
  markArrival(node, packet);
  if (packet.response) {
    const indexing = indexWrite(state, node, packet);
    if (indexing !== 'none') return indexing === 'sent';
    return sendBack(state, node, packet);
  }

  const decision = routePacket(node, packet, ctx);
  if (decision.action === 'fail') {
    recordFailure(state, node, packet, decision.reason);
    return false;
  }
  // What the component is asked to do counts even when it can't take it (D130): a refusing
  // component shows as starved.
  const cost = requestCpuSeconds(node, packet, decision.action);
  chargeDemand(state, node.id, cost);
  // Elasticsearch rejects at once when the thread pool's queue is full (D131).
  if (node.type === 'elasticsearch') {
    const indexing =
      (decision.action === 'forward' ? decision.update?.searchOp : undefined) ?? packet.searchOp;
    if (searchPoolFull(state, node.id, indexing === 'index')) {
      recordFailure(state, node, packet, 'rejected');
      return false;
    }
  }
  // A full line refuses at once (D133).
  if (lineFull(state, node)) {
    recordFailure(state, node, packet, 'refused');
    return false;
  }
  // The request waits its turn for the component's CPU, then goes on (D130).
  enqueue(state, node.id, { packet, cpuLeft: cost, since: state.time, then: decision });
  return false;
}

/**
 * Process every component's waiting line for one step (D130): requests whose processing is done
 * go on, those past their timeout fail where they wait (D131).
 */
export function processRequestQueues(state: SimState, dt: number): void {
  processQueues(state, dt, {
    done: (node, request, finishedAt) => {
      // A health check answered in time (D148); a late one already failed.
      if (request.probe) {
        if (!request.timedOut) answerProbe(state, request.probe, true);
        return;
      }
      // Its wait in the line and its CPU time there (D101).
      request.packet.latency = (request.packet.latency ?? 0) + (finishedAt - request.since);
      if (proceed(state, node, request)) {
        request.packet.progress = 0;
        state.packets.push(request.packet);
      }
    },
    fail: (node, request, reason) => {
      if (request.probe) answerProbe(state, request.probe, false);
      else recordFailure(state, node, request.packet, reason);
    },
  });
}

/**
 * A component has processed a request: it answers it or sends it on. True if it keeps travelling.
 * One that timed out was processed all the same (a write is committed), but nobody waits for it.
 */
function proceed(state: SimState, node: SimNode, request: QueuedRequest): boolean {
  const { packet, then } = request;
  allocateHeap(state, node, requestHeapMb(node, packet, then.action));
  if (then.action === 'serve' && isSql(node)) applyWrite(state, node, packet);
  if (request.timedOut) return false;
  return act(state, node, packet, then);
}

function act(state: SimState, node: SimNode, packet: Packet, decision: QueuedAction): boolean {
  switch (decision.action) {
    case 'serve':
      return answer(state, node, packet);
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
  // The app answers the user's request: its queries were sub-requests (D136).
  if (node.type === 'appServer' && packet.response && packet.answeredBy !== node.id) node.counters.served++;
  if (packet.response) recordRequestTime(state, node, packet);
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
  recordLatency(state, packet.websiteId, packet.latency ?? 0);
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
  countLatencyNode(state, packet.websiteId, 'failed');
  if (measuresRequestTime(node)) countLatencyNode(state, node.id, 'failed');
  state.outcomes.push({
    packetId: packet.id,
    nodeId: node.id,
    kind: packet.kind,
    result: 'failed',
    reason,
    time: state.time,
  });
}

/**
 * Load balancers and app servers measure their full request time (D145): from a request's
 * arrival to its response coming back through them, like HAProxy's `Tt` or nginx's
 * `$request_time`.
 */
const measuresRequestTime = (node: SimNode): boolean =>
  node.type === 'loadBalancer' || node.type === 'appServer';

/** A request reached a load balancer or app server: note its latency, once per node (D145). */
function markArrival(node: SimNode, packet: Packet): void {
  if (packet.response || !measuresRequestTime(node)) return;
  packet.latencyMarks ??= [];
  if (packet.latencyMarks.some((mark) => mark.nodeId === node.id)) return;
  packet.latencyMarks.push({ nodeId: node.id, latency: packet.latency ?? 0 });
}

/** Its response came back through a load balancer or app server: its request time there (D145). */
function recordRequestTime(state: SimState, node: SimNode, packet: Packet): void {
  const mark = packet.latencyMarks?.find((entry) => entry.nodeId === node.id);
  if (!mark || !packet.latencyMarks) return;
  packet.latencyMarks = packet.latencyMarks.filter((entry) => entry !== mark);
  recordLatency(state, node.id, (packet.latency ?? 0) - mark.latency);
}

/** A served request's latency at a website, load balancer or app server (D142, D145). */
function recordLatency(state: SimState, nodeId: NodeId, seconds: number): void {
  countLatencyNode(state, nodeId, 'served');
  const time: ResponseTime = { time: state.time, seconds };
  const times = state.responseTimes.get(nodeId);
  if (times) times.push(time);
  else state.responseTimes.set(nodeId, [time]);
}

/**
 * A request was served or failed, for a node's throughput graph: a website's wherever it happened,
 * a load balancer's or app server's when it came back through it or failed at it.
 */
function countLatencyNode(state: SimState, nodeId: NodeId, result: 'served' | 'failed'): void {
  const counters = state.latencyCounters.get(nodeId) ?? { served: 0, failed: 0 };
  counters[result]++;
  state.latencyCounters.set(nodeId, counters);
}

/** Forget outcomes older than their display lifetime. */
export function pruneOutcomes(state: SimState): void {
  const cutoff = state.time - SIM_CONFIG.outcomeTtlSeconds;
  if (state.outcomes.length && (state.outcomes[0]?.time ?? Infinity) < cutoff) {
    state.outcomes = state.outcomes.filter((o) => o.time >= cutoff);
  }
}
