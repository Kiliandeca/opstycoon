import { SIM_CONFIG, type NodeId, type ReadonlySimState, type RequestKind } from '../../sim';
import { displayIdOf } from './groupLayout';

/**
 * EXPERIMENT (may be reverted): when a hop carries too many packets to read as dots, draw it as
 * two lines (reads and writes): the bigger on a log scale, the other proportional to it. The smaller rate is drawn
 * on top so it stays visible.
 */

/** Switch a hop to lines above this total rate (req/s), back to dots below FLOW_LINE_OFF_RPS. */
export const FLOW_LINE_ON_RPS = 25;
export const FLOW_LINE_OFF_RPS = 18;
/**
 * Line width grows on a log scale: a line carrying FLOW_LINE_ON_RPS is as wide as a packet, and
 * each doubling of the rate adds FLOW_LINE_PX_PER_DOUBLING. Widths are in diagram pixels at zoom 1.
 */
export const FLOW_LINE_PX_PER_DOUBLING = 3;
/** Floor for the thinner line on a hop, so a small share of traffic stays visible. */
export const FLOW_LINE_MIN_WIDTH = 2;
export const FLOW_LINE_MAX_WIDTH = 24;
/** Smoothing time constant (simulated seconds), so widths don't jitter with each packet. */
const SMOOTHING_SECONDS = 0.6;

export interface HopFlow {
  /** A node at each end of the hop. Hops into a collapsed group's members are one hop (D066). */
  readonly from: NodeId;
  readonly to: NodeId;
  /** Smoothed rate per kind, in req/s. */
  readonly rates: Record<RequestKind, number>;
  /** True when this hop is drawn as lines instead of packets. */
  readonly asLines: boolean;
}

interface MutableHopFlow {
  from: NodeId;
  to: NodeId;
  rates: Record<RequestKind, number>;
  asLines: boolean;
}

/** Hops are keyed as drawn: every member of a collapsed group counts as its stack (D066). */
const hopKey = (state: ReadonlySimState, from: NodeId, to: NodeId) =>
  `${displayIdOf(state, from)}->${displayIdOf(state, to)}`;

/**
 * Width of both lines on a hop. The main line (the bigger rate) uses the log scale and is never
 * thinner than a packet (`packetDiameter`), so switching from dots to lines never makes the
 * traffic look smaller. The other line keeps the same ratio to it, in pixels, as its rate has to
 * the main rate: 20 writes next to 80 reads is a quarter as wide.
 */
export function flowLineWidths(
  rates: Record<RequestKind, number>,
  packetDiameter: number,
): Record<RequestKind, number> {
  const main = Math.max(rates.read, rates.write);
  if (main <= 0) return { read: 0, write: 0 };
  const log = packetDiameter + FLOW_LINE_PX_PER_DOUBLING * Math.log2(main / FLOW_LINE_ON_RPS);
  const mainWidth = Math.min(FLOW_LINE_MAX_WIDTH, Math.max(packetDiameter, log));
  const width = (rate: number) =>
    rate === main ? mainWidth : Math.max(FLOW_LINE_MIN_WIDTH, (mainWidth * rate) / main);
  return { read: width(rates.read), write: width(rates.write) };
}

/**
 * Tracks the rate on each hop from the packets in flight. Every hop takes the same time
 * (hopSeconds), so packets in flight / hopSeconds is the rate entering that hop.
 */
export class FlowTracker {
  private readonly hops = new Map<string, MutableHopFlow>();
  private lastTime: number | null = null;

  update(state: ReadonlySimState): ReadonlyMap<string, HopFlow> {
    const fresh = this.lastTime === null || state.time < this.lastTime; // first frame or save loaded
    if (fresh) this.hops.clear();
    const dt = fresh ? 0 : state.time - (this.lastTime ?? 0);
    this.lastTime = state.time;
    // Fresh: take the instant value. Paused (dt = 0): keep the current one.
    const blend = fresh ? 1 : 1 - Math.exp(-dt / SMOOTHING_SECONDS);

    const counts = new Map<string, { from: NodeId; to: NodeId; read: number; write: number }>();
    for (const packet of state.packets) {
      const key = hopKey(state, packet.from, packet.to);
      let count = counts.get(key);
      if (!count) {
        count = { from: packet.from, to: packet.to, read: 0, write: 0 };
        counts.set(key, count);
      }
      count[packet.kind] += 1;
    }

    for (const [key, count] of counts) {
      if (!this.hops.has(key)) {
        this.hops.set(key, { from: count.from, to: count.to, rates: { read: 0, write: 0 }, asLines: false });
      }
    }

    for (const [key, hop] of this.hops) {
      const count = counts.get(key);
      for (const kind of ['read', 'write'] as const) {
        const instant = (count?.[kind] ?? 0) / SIM_CONFIG.hopSeconds;
        hop.rates[kind] += (instant - hop.rates[kind]) * blend;
      }
      const total = hop.rates.read + hop.rates.write;
      if (total >= FLOW_LINE_ON_RPS) hop.asLines = true;
      else if (total < FLOW_LINE_OFF_RPS) hop.asLines = false;
      if (!count && total < 0.1) this.hops.delete(key);
    }
    return this.hops;
  }

  /** Whether packets on this hop are replaced by lines. */
  static isLineHop(
    flows: ReadonlyMap<string, HopFlow>,
    state: ReadonlySimState,
    from: NodeId,
    to: NodeId,
  ): boolean {
    return flows.get(hopKey(state, from, to))?.asLines ?? false;
  }
}

/** Draw order for a hop: the bigger rate first, so the smaller line ends up on top. */
export function lineDrawOrder(rates: Record<RequestKind, number>): RequestKind[] {
  return rates.read >= rates.write ? ['read', 'write'] : ['write', 'read'];
}
