import type { Rng } from '../rng';
import type {
  AppNeeds,
  AppTraits,
  ComponentType,
  FailureReason,
  LbLayer,
  NodeCounters,
  NodeId,
  NodeMetrics,
  NodeOfType,
  Packet,
  Position,
  Protocol,
  SimNode,
  SimState,
  VmId,
} from '../types';

/** Read access to the world a component needs to make a routing decision. */
export interface RoutingContext {
  readonly state: SimState;
  readonly rng: Rng;
  /** Nodes this node is wired to (outgoing edges), in wiring order. */
  outgoing(nodeId: NodeId): SimNode[];
}

/** Packet fields a component may update when forwarding. */
export type PacketUpdate = Partial<Pick<Packet, 'cacheOrigin' | 'cacheMissed' | 'searchIndex' | 'searchOp'>>;

export type RoutingDecision =
  | { readonly action: 'forward'; readonly to: NodeId; readonly update?: PacketUpdate }
  | { readonly action: 'serve' }
  | { readonly action: 'fail'; readonly reason: FailureReason };

/** Fields shared by every node, filled in by the topology before `init` adds component-specific state. */
export interface NodeBaseFields<T extends ComponentType> {
  readonly id: NodeId;
  readonly type: T;
  label: string;
  position: Position;
  up: boolean;
  vmId: VmId | null;
  rev: number;
  metrics: NodeMetrics;
  counters: NodeCounters;
}

/** Creation parameters some component types need. */
export interface NodeParams {
  /** App server: the website it runs (D021). */
  readonly websiteId?: NodeId;
  /** Load balancer: the layer it works at (D047). Default 7. */
  readonly layer?: LbLayer;
  /** Website: what its application needs (D051). Omitted: drawn at random. */
  readonly app?: AppNeeds;
  /** Website: its application's traits (D057). Omitted: drawn at random. */
  readonly traits?: AppTraits;
}

/**
 * Everything the engine needs to know about one component type.
 * Adding a component = one new file implementing this + one line in the registry.
 */
export interface ComponentDefinition<T extends ComponentType> {
  readonly type: T;
  readonly displayName: string;
  readonly description: string;
  /** Component types this one may have outgoing wires to. */
  readonly connectsTo: readonly ComponentType[];
  /** Protocol of its single input, or null for a pure traffic source like a Website (D023). */
  readonly input: Protocol | null;
  /** Label for a new node when none is given. Default: "<displayName> <n>". May use the RNG. */
  readonly defaultLabel?: (state: SimState) => string;
  /** Add component-specific initial state. `state` is read-only context (e.g. existing nodes). */
  init(base: NodeBaseFields<T>, state: SimState, params: NodeParams): NodeOfType<T>;
  /**
   * Decide what happens to a packet that just arrived at a running node.
   * May update the node's own routing state (e.g. a round-robin cursor) and, for a SQL node, the
   * data its cluster stores (databases.ts). Nothing else.
   */
  route(node: NodeOfType<T>, packet: Packet, ctx: RoutingContext): RoutingDecision;
}

export const fail = (reason: FailureReason): RoutingDecision => ({ action: 'fail', reason });
export const serve = (): RoutingDecision => ({ action: 'serve' });
export const forward = (to: NodeId, update?: PacketUpdate): RoutingDecision =>
  update ? { action: 'forward', to, update } : { action: 'forward', to };
