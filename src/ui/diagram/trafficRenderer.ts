import { lineFullness, SIM_CONFIG, type NodeId, type ReadonlySimState } from '../../sim';
import { cpuPressure, liveCpu } from '../presenters/cpuPressurePresenter';
import { TRAFFIC_COLORS } from '../presenters/trafficColors';
import { FlowTracker, flowLineWidths, lineDrawOrder, type HopFlow } from './flowLines';
import { PROTOCOL_STYLE, replicationColor, type PortShape } from '../presenters/componentStyle';
import {
  hopEndpoints,
  NODE_HEIGHT,
  NODE_RADIUS,
  NODE_WIDTH,
  packetPoint,
  PORT_CIRCLE_DIAMETER,
  replicationPoint,
  PORT_SQUARE_SIDE,
  PORT_TRIANGLE_CENTROID_SHIFT,
  PORT_TRIANGLE_HEIGHT,
  PORT_TRIANGLE_SIDE,
  type Point,
} from './geometry';
import { displayIdOf, displayIndex } from './groupLayout';
import { wireCurve } from './wireCurve';

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

const PACKET_RADIUS = 3.5;
/** Packets grow when zoomed out, to stay readable. */
const packetRadius = (zoom: number) => PACKET_RADIUS / Math.min(1, Math.max(zoom, 0.5));
/** How far (in diagram pixels) a failure pulse grows beyond the node's border. */
const FAILURE_PULSE_GROWTH = 12;
const FAILURE_PULSE_ALPHA = 0.8;
const FAILURE_TINT_ALPHA = 0.18;
/**
 * At most one pulse per node per this many seconds, so heavy failure stays readable as separate
 * rings instead of a solid red block: with a 0.6 s lifetime, about 4 rings per node at once.
 */
export const FAILURE_PULSE_MIN_INTERVAL = 0.15;

/**
 * Draw in-flight packets, and a red pulse around nodes where requests fail (D016), on a canvas
 * that sits on top of the diagram. Served requests simply disappear. Pure drawing: no React.
 */
export function drawTraffic(
  ctx: CanvasRenderingContext2D,
  state: ReadonlySimState,
  viewport: Viewport,
  pixelRatio: number,
  flowTracker?: FlowTracker,
  /** Wires are drawn as curves (D078): packets and busy-hop lines follow them. */
  curved = false,
): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const { zoom } = viewport;
  ctx.setTransform(
    pixelRatio * zoom,
    0,
    0,
    pixelRatio * zoom,
    pixelRatio * viewport.x,
    pixelRatio * viewport.y,
  );

  const flows = flowTracker?.update(state) ?? new Map<string, HopFlow>();
  drawFailurePulses(ctx, state);
  drawFlowLines(ctx, state, flows, packetRadius(zoom) * 2, curved);
  drawPackets(ctx, state, zoom, flows, curved);
  drawLineGauges(ctx, state);
  drawPressureBars(ctx, state);
  drawReplication(ctx, state, zoom);
  ctx.globalAlpha = 1;
}

/** Faint dots riding on flow lines: spacing along the line, size relative to it, and look. */
const FLOW_DOT_SPACING = 28;
const FLOW_DOT_SIZE = 0.3;
const FLOW_DOT_MIN_RADIUS = 1.2;
const FLOW_DOT_COLOR = '#ffffff';
const FLOW_DOT_ALPHA = 0.45;

/**
 * EXPERIMENT: busy hops drawn as rate-proportional lines, smaller rate on top (flowLines.ts).
 * Faint dots ride each line at packet speed (hop length / hopSeconds), driven by simulation time,
 * so they stop when the game is paused and speed up with game speed.
 */
function drawFlowLines(
  ctx: CanvasRenderingContext2D,
  state: ReadonlySimState,
  flows: ReadonlyMap<string, HopFlow>,
  packetDiameter: number,
  curved: boolean,
): void {
  // Round ends: a pill that ends on the port, not a square cut across it.
  ctx.lineCap = 'round';
  /** Ports at the ends of the lines, redrawn on top so a wide line doesn't swallow them. */
  const ports: { point: Point; shape: PortShape; color: string }[] = [];
  for (const flow of flows.values()) {
    if (!flow.asLines) continue;
    const hop = hopEndpoints(state, flow.from, flow.to);
    if (!hop) continue;
    const curve = wireCurve(hop.start, hop.end, curved && !hop.straight, hop.reversed);
    const length = curve.length;
    if (length === 0) continue;
    const { shape, color } = PROTOCOL_STYLE[hop.protocol];
    ports.push({ point: hop.start, shape, color }, { point: hop.end, shape, color });
    const firstDot = ((state.time * length) / SIM_CONFIG.hopSeconds) % FLOW_DOT_SPACING;
    const widths = flowLineWidths(flow.rates, packetDiameter);
    for (const kind of lineDrawOrder(flow.rates)) {
      if (flow.rates[kind] < 0.5) continue;
      ctx.globalAlpha = 1;
      ctx.strokeStyle = TRAFFIC_COLORS[kind];
      ctx.lineWidth = widths[kind];
      ctx.beginPath();
      curve.points.forEach((point, i) =>
        i === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y),
      );
      ctx.stroke();

      const radius = Math.max(FLOW_DOT_MIN_RADIUS, widths[kind] * FLOW_DOT_SIZE);
      ctx.globalAlpha = FLOW_DOT_ALPHA;
      ctx.fillStyle = FLOW_DOT_COLOR;
      ctx.beginPath();
      for (let d = firstDot; d < length; d += FLOW_DOT_SPACING) {
        const { x, y } = curve.at(d / length);
        ctx.moveTo(x + radius, y);
        ctx.arc(x, y, radius, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = 'butt';
  for (const port of ports) drawPort(ctx, port.point, port.shape, port.color);
}

/** A port shape (D023, D024, D032) centered on `point`, same sizes as the node handles. */
function drawPort(ctx: CanvasRenderingContext2D, point: Point, shape: PortShape, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  if (shape === 'circle') {
    ctx.arc(point.x, point.y, PORT_CIRCLE_DIAMETER / 2, 0, Math.PI * 2);
  } else if (shape === 'square') {
    const half = PORT_SQUARE_SIDE / 2;
    ctx.roundRect(point.x - half, point.y - half, PORT_SQUARE_SIDE, PORT_SQUARE_SIDE, 1);
  } else {
    // Centered on its centroid, pointing up, like the handle.
    const top = point.y - PORT_TRIANGLE_HEIGHT / 2 - PORT_TRIANGLE_CENTROID_SHIFT;
    ctx.moveTo(point.x, top);
    ctx.lineTo(point.x + PORT_TRIANGLE_SIDE / 2, top + PORT_TRIANGLE_HEIGHT);
    ctx.lineTo(point.x - PORT_TRIANGLE_SIDE / 2, top + PORT_TRIANGLE_HEIGHT);
    ctx.closePath();
  }
  ctx.fill();
}

function drawPackets(
  ctx: CanvasRenderingContext2D,
  state: ReadonlySimState,
  zoom: number,
  flows: ReadonlyMap<string, HopFlow>,
  curved: boolean,
): void {
  const radius = packetRadius(zoom);
  for (const packet of state.packets) {
    if (FlowTracker.isLineHop(flows, state, packet.from, packet.to)) continue;
    const point = packetPoint(state, packet, curved);
    if (!point) continue;
    ctx.fillStyle = TRAFFIC_COLORS[packet.kind];
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The line gauge (D134): a thin bar this far left of the component's box, across its height. */
export const GAUGE_WIDTH = 5;
const GAUGE_GAP = 5;
const GAUGE_INSET = 6;
const GAUGE_TRACK = '#475569';
/** The gauge shows only once a line is this full (D134): orange, then red from `GAUGE_RED_AT`. */
export const GAUGE_SHOW_AT = 0.5;
export const GAUGE_RED_AT = 0.9;
const GAUGE_FILL = '#f97316';
const GAUGE_FULL = TRAFFIC_COLORS.failed;
/** How far a refusal's ring grows around the gauge. */
const GAUGE_FLASH_GROWTH = 6;

export interface LineGauge {
  /** The node as drawn: a collapsed group's stack (D066) shows its fullest member's line. */
  readonly nodeId: NodeId;
  /** The component whose line it shows: the node itself, or a stack's fullest member. */
  readonly lineOf: NodeId;
  readonly x: number;
  readonly y: number;
  readonly height: number;
  /** How full the line is, 0..1. */
  readonly fill: number;
  /** Age (0..1) of the newest refusal there, if one is still showing. */
  readonly refusedAge?: number;
  /** A collapsed group's stack: how many members' lines are at least `GAUGE_SHOW_AT` full, of how many. */
  readonly group?: GroupCount;
}

/** How many members of a collapsed group (D066) a bar or gauge stands for, of how many. */
export interface GroupCount {
  readonly affected: number;
  readonly members: number;
}

/** The member count of a collapsed group's stack, or undefined for a node drawn as itself. */
function groupSize(state: ReadonlySimState, displayId: NodeId): number | undefined {
  return state.groups.get(displayId)?.members.length;
}

/**
 * The line gauges to draw (D134): one at the inputs of each component whose line (D130) is at
 * least `GAUGE_SHOW_AT` full, filled by how full it is, with its newest refusal (D133).
 */
export function lineGauges(state: ReadonlySimState): LineGauge[] {
  const fills = new Map<NodeId, { fill: number; lineOf: NodeId }>();
  const showing = new Map<NodeId, number>();
  for (const nodeId of state.queues.keys()) {
    const id = displayIdOf(state, nodeId);
    const fill = lineFullness(state, nodeId);
    if (fill > (fills.get(id)?.fill ?? -1)) fills.set(id, { fill, lineOf: nodeId });
    if (fill >= GAUGE_SHOW_AT) showing.set(id, (showing.get(id) ?? 0) + 1);
  }
  const refused = new Map<NodeId, number>();
  for (const outcome of state.outcomes) {
    if (outcome.reason !== 'refused' && outcome.reason !== 'rejected') continue;
    const age = (state.time - outcome.time) / SIM_CONFIG.outcomeTtlSeconds;
    if (age < 0 || age > 1) continue;
    const id = displayIdOf(state, outcome.nodeId);
    refused.set(id, Math.min(age, refused.get(id) ?? 1));
  }
  const stacks = displayIndex(state).stackPositions;
  const gauges: LineGauge[] = [];
  for (const [nodeId, { fill, lineOf }] of fills) {
    if (fill < GAUGE_SHOW_AT) continue;
    const position = stacks.get(nodeId) ?? state.nodes.get(nodeId)?.position;
    if (!position) continue;
    const refusedAge = refused.get(nodeId);
    const members = groupSize(state, nodeId);
    gauges.push({
      nodeId,
      lineOf,
      x: position.x - GAUGE_GAP - GAUGE_WIDTH,
      y: position.y + GAUGE_INSET,
      height: NODE_HEIGHT - GAUGE_INSET * 2,
      fill,
      ...(refusedAge === undefined ? {} : { refusedAge }),
      ...(members === undefined ? {} : { group: { affected: showing.get(nodeId) ?? 0, members } }),
    });
  }
  return gauges;
}

/** How far around a gauge, in screen pixels, the pointer still counts as over it. */
const GAUGE_HOVER_SLOP = 4;

/** The gauge under a point of the diagram (flow coordinates), if any, for its tooltip. */
export function gaugeAt(
  gauges: readonly LineGauge[],
  point: { x: number; y: number },
  zoom: number,
): LineGauge | undefined {
  const slop = GAUGE_HOVER_SLOP / zoom;
  return gauges.find(
    (gauge) =>
      point.x >= gauge.x - slop &&
      point.x <= gauge.x + GAUGE_WIDTH + slop &&
      point.y >= gauge.y - slop &&
      point.y <= gauge.y + gauge.height + slop,
  );
}

function drawLineGauges(ctx: CanvasRenderingContext2D, state: ReadonlySimState): void {
  if (
    state.queues.size === 0 &&
    !state.outcomes.some((o) => o.reason === 'refused' || o.reason === 'rejected')
  ) {
    return;
  }
  for (const gauge of lineGauges(state)) {
    const { x, y, height } = gauge;
    ctx.globalAlpha = 1;
    ctx.fillStyle = GAUGE_TRACK;
    ctx.beginPath();
    ctx.roundRect(x, y, GAUGE_WIDTH, height, 2);
    ctx.fill();
    const filled = height * gauge.fill;
    if (filled > 0) {
      ctx.fillStyle = gauge.fill >= GAUGE_RED_AT ? GAUGE_FULL : GAUGE_FILL;
      ctx.beginPath();
      ctx.roundRect(x, y + height - filled, GAUGE_WIDTH, filled, 2);
      ctx.fill();
    }
    if (gauge.refusedAge !== undefined) {
      const grow = gauge.refusedAge * GAUGE_FLASH_GROWTH;
      ctx.globalAlpha = 1 - gauge.refusedAge;
      ctx.strokeStyle = GAUGE_FULL;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x - grow, y - grow, GAUGE_WIDTH + grow * 2, height + grow * 2, 2 + grow);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

/** The bar under a component under CPU pressure (D166): its gap, its height, its colors. */
const PRESSURE_GAP = 4;
/** The box's colored left strip (InfraNode.module.css): the bar starts after it. */
export const PRESSURE_INSET = 4;
export const PRESSURE_HEIGHT = 4;
/** Red once it gets less than this share of what it wants. */
export const PRESSURE_RED_BELOW = 0.5;
const PRESSURE_AMBER = '#f59e0b';
const PRESSURE_RED = TRAFFIC_COLORS.failed;
const PRESSURE_HATCH_STEP = 4;

export interface PressureBar {
  /** The node as drawn: a collapsed group's stack (D066) shows its most starved member. */
  readonly nodeId: NodeId;
  /** The component whose CPU it shows: the node itself, or a stack's most starved member. */
  readonly pressureOf: NodeId;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  /** The share of the CPU it wants that it gets, 0..1. */
  readonly share: number;
  /** A collapsed group's stack: how many members are starving, of how many. */
  readonly group?: GroupCount;
}

let pressuredCache: { key: string; ids: NodeId[] } | undefined;

/** The components under CPU pressure (D152, held 5 s): worked out once per game second. */
function pressuredNodes(state: ReadonlySimState): NodeId[] {
  const key = `${state.worldGeneration}:${Math.floor(state.time)}:${state.nodes.size}`;
  if (pressuredCache?.key === key) return pressuredCache.ids;
  const ids = [...state.nodes.values()]
    .filter((node) => node.vmId && cpuPressure(state, node.id))
    .map((node) => node.id);
  pressuredCache = { key, ids };
  return ids;
}

/**
 * The bars to draw (D166): one under each component under CPU pressure (D152), solid for the share
 * of what it wants that it gets right now (`liveCpu`), so it moves every frame.
 */
export function pressureBars(state: ReadonlySimState): PressureBar[] {
  const starved = new Map<NodeId, { share: number; pressureOf: NodeId }>();
  const starving = new Map<NodeId, number>();
  for (const nodeId of pressuredNodes(state)) {
    const { got, wanted } = liveCpu(state, nodeId);
    const share = wanted > 0 ? got / wanted : 1;
    // Only while it's starving right now: getting what it wants, even with requests waiting, shows nothing.
    if (share >= 1 - SIM_CONFIG.resources.pressureMissingShare) continue;
    const id = displayIdOf(state, nodeId);
    starving.set(id, (starving.get(id) ?? 0) + 1);
    if (share < (starved.get(id)?.share ?? 2)) starved.set(id, { share, pressureOf: nodeId });
  }
  const bars: PressureBar[] = [];
  for (const [nodeId, { share, pressureOf }] of starved) {
    const place = pressureBarPlace(state, nodeId);
    const members = groupSize(state, nodeId);
    const group = members === undefined ? {} : { group: { affected: starving.get(nodeId) ?? 0, members } };
    if (place) bars.push({ nodeId, pressureOf, ...place, share, ...group });
  }
  return bars;
}

/**
 * Where the bar under a displayed box goes: a node drawn as itself, or a collapsed group's stack
 * (D066). Undefined once that box isn't drawn any more (grouped, collapsed, expanded, removed).
 */
export function pressureBarPlace(
  state: ReadonlySimState,
  displayId: NodeId,
): Pick<PressureBar, 'x' | 'y' | 'width'> | undefined {
  const stack = displayIndex(state).stackPositions.get(displayId);
  const node = state.nodes.get(displayId);
  const position = stack ?? (node && displayIdOf(state, displayId) === displayId ? node.position : undefined);
  if (!position) return undefined;
  return {
    x: position.x + PRESSURE_INSET,
    y: position.y + NODE_HEIGHT + PRESSURE_GAP,
    width: NODE_WIDTH - PRESSURE_INSET,
  };
}

/** The bar under a point of the diagram (flow coordinates), if any, for its tooltip (D166). */
export function pressureBarAt(
  bars: readonly PressureBar[],
  point: { x: number; y: number },
  zoom: number,
): PressureBar | undefined {
  const slop = GAUGE_HOVER_SLOP / zoom;
  return bars.find(
    (bar) =>
      point.x >= bar.x - slop &&
      point.x <= bar.x + bar.width + slop &&
      point.y >= bar.y - slop &&
      point.y <= bar.y + PRESSURE_HEIGHT + slop,
  );
}

/** The bar's fill changes at most this often, in real milliseconds, so it doesn't flicker (D166). */
export const PRESSURE_REFRESH_MS = 200;
/** Once a bar shows, it stays at least this long, in real milliseconds, so it doesn't blink (D166). */
export const PRESSURE_MIN_SHOW_MS = 2000;

export interface ShownBar {
  /** The bar as drawn: its share is held for `PRESSURE_REFRESH_MS`. */
  bar: PressureBar;
  /** When its share last changed. */
  at: number;
  /** When it first showed. */
  since: number;
}

/**
 * The bars to draw now (D166), given the starving ones: each one's share changes at most every
 * `PRESSURE_REFRESH_MS`, and a bar that stops starving stays `PRESSURE_MIN_SHOW_MS` after it first
 * showed, at its last share. Updates `shown` in place.
 */
export function holdBars(
  shown: Map<NodeId, ShownBar>,
  bars: readonly PressureBar[],
  nowMs: number,
  place: (displayId: NodeId) => Pick<PressureBar, 'x' | 'y' | 'width'> | undefined,
): PressureBar[] {
  const current = new Set<NodeId>();
  for (const bar of bars) {
    current.add(bar.nodeId);
    const last = shown.get(bar.nodeId);
    if (!last) {
      shown.set(bar.nodeId, { bar, at: nowMs, since: nowMs });
    } else if (nowMs - last.at >= PRESSURE_REFRESH_MS) {
      shown.set(bar.nodeId, { bar, at: nowMs, since: last.since });
    } else {
      // Follow the box if it moves, keep the held share.
      last.bar = { ...bar, share: last.bar.share };
    }
  }
  for (const [nodeId, entry] of shown) {
    if (current.has(nodeId)) continue;
    // A held bar follows its box, and goes at once when its box isn't drawn any more.
    const where = nowMs - entry.since < PRESSURE_MIN_SHOW_MS ? place(nodeId) : undefined;
    if (where) entry.bar = { ...entry.bar, ...where };
    else shown.delete(nodeId);
  }
  return [...shown.values()].map((entry) => entry.bar);
}

const shownBars = new Map<NodeId, ShownBar>();
let drawnBars: PressureBar[] = [];

/** The bars drawn in the last frame, for their tooltip (D166). */
export function drawnPressureBars(): readonly PressureBar[] {
  return drawnBars;
}

function drawPressureBars(ctx: CanvasRenderingContext2D, state: ReadonlySimState): void {
  drawnBars = holdBars(shownBars, pressureBars(state), performance.now(), (id) =>
    pressureBarPlace(state, id),
  );
  for (const bar of drawnBars) {
    const { x, y, width, share } = bar;
    const color = share < PRESSURE_RED_BELOW ? PRESSURE_RED : PRESSURE_AMBER;
    ctx.globalAlpha = 1;
    ctx.fillStyle = GAUGE_TRACK;
    ctx.beginPath();
    ctx.roundRect(x, y, width, PRESSURE_HEIGHT, 2);
    ctx.fill();
    // What it misses: hatched in its color.
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, width, PRESSURE_HEIGHT, 2);
    ctx.clip();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let hx = x - PRESSURE_HEIGHT; hx < x + width; hx += PRESSURE_HATCH_STEP) {
      ctx.moveTo(hx, y + PRESSURE_HEIGHT);
      ctx.lineTo(hx + PRESSURE_HEIGHT, y);
    }
    ctx.stroke();
    ctx.restore();
    // What it gets: solid.
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, width * Math.max(0, Math.min(1, share)), PRESSURE_HEIGHT, 2);
    ctx.fill();
  }
}

/** WAL or binlog records riding the replication lines (D095), in their engine's color (D081). */
function drawReplication(ctx: CanvasRenderingContext2D, state: ReadonlySimState, zoom: number): void {
  const radius = packetRadius(zoom);
  // Inside Elasticsearch clusters (D088): writes to replicas and their acks, recovery chunks.
  ctx.fillStyle = replicationColor('elasticsearch');
  for (const packet of state.searchPackets) {
    const point = replicationPoint(state, packet);
    if (!point) continue;
    ctx.beginPath();
    ctx.arc(point.x, point.y, packet.kind === 'ack' ? radius * 0.6 : radius, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const packet of state.replicationPackets) {
    const point = replicationPoint(state, packet);
    const engine = state.nodes.get(packet.from)?.type;
    if (!point || (engine !== 'postgres' && engine !== 'mysql')) continue;
    ctx.fillStyle = replicationColor(engine);
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

export interface FailurePulses {
  /** Age (0..1) of each ring to draw, per node as drawn (a collapsed group's stack, D066), oldest first. */
  readonly rings: ReadonlyMap<NodeId, readonly number[]>;
  /** Age (0..1) of the newest failure per node, which sets the red tint. */
  readonly newest: ReadonlyMap<NodeId, number>;
}

/**
 * Pick which failures to draw. Failures are grouped in fixed time slots of
 * FAILURE_PULSE_MIN_INTERVAL and only the first of each slot per node gets a ring. Slots are
 * absolute (not relative to the previous ring), so the choice is stable from frame to frame even
 * as old outcomes are pruned: rings don't flicker.
 */
export function selectFailurePulses(state: ReadonlySimState): FailurePulses {
  const rings = new Map<NodeId, number[]>();
  const newest = new Map<NodeId, number>();
  const lastSlot = new Map<NodeId, number>();
  for (const outcome of state.outcomes) {
    if (outcome.result !== 'failed') continue;
    const age = (state.time - outcome.time) / SIM_CONFIG.outcomeTtlSeconds;
    if (age < 0 || age > 1) continue;
    const id = displayIdOf(state, outcome.nodeId);
    newest.set(id, Math.min(age, newest.get(id) ?? 1));
    const slot = Math.floor(outcome.time / FAILURE_PULSE_MIN_INTERVAL);
    if (lastSlot.get(id) === slot) continue;
    lastSlot.set(id, slot);
    const nodeRings = rings.get(id) ?? [];
    nodeRings.push(age);
    rings.set(id, nodeRings);
  }
  return { rings, newest };
}

/**
 * A failing node flashes red and emits expanding, fading outlines (D016), capped per node so
 * many failures still read as rings (D020).
 */
function drawFailurePulses(ctx: CanvasRenderingContext2D, state: ReadonlySimState): void {
  const { rings, newest } = selectFailurePulses(state);
  ctx.strokeStyle = TRAFFIC_COLORS.failed;
  ctx.fillStyle = TRAFFIC_COLORS.failed;
  ctx.lineWidth = 2;

  const stacks = displayIndex(state).stackPositions;
  for (const [nodeId, age] of newest) {
    const position = stacks.get(nodeId) ?? state.nodes.get(nodeId)?.position;
    if (!position) continue;
    const { x, y } = position;
    // One tint per node, from the newest failure, so it never stacks into opaque red.
    ctx.globalAlpha = (1 - age) * FAILURE_TINT_ALPHA;
    ctx.beginPath();
    ctx.roundRect(x, y, NODE_WIDTH, NODE_HEIGHT, NODE_RADIUS);
    ctx.fill();

    for (const ringAge of rings.get(nodeId) ?? []) {
      const grow = ringAge * FAILURE_PULSE_GROWTH;
      ctx.globalAlpha = (1 - ringAge) * FAILURE_PULSE_ALPHA;
      ctx.beginPath();
      ctx.roundRect(x - grow, y - grow, NODE_WIDTH + grow * 2, NODE_HEIGHT + grow * 2, NODE_RADIUS + grow);
      ctx.stroke();
    }
  }
}
