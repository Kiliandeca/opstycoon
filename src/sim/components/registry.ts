import type { ComponentType, NodeOfType, Packet, Protocol, SimNode, SimState } from '../types';
import { appServer } from './appServer';
import { elasticsearch } from './elasticsearch';
import type {
  ComponentDefinition,
  NodeBaseFields,
  NodeParams,
  RoutingContext,
  RoutingDecision,
} from './definition';
import { loadBalancer } from './loadBalancer';
import { mysql } from './mysql';
import { postgres } from './postgres';
import { redis } from './redis';
import { website } from './website';

type Registry = { readonly [T in ComponentType]: ComponentDefinition<T> };

const registry: Registry = { website, loadBalancer, appServer, redis, postgres, mysql, elasticsearch };

/** Component types in palette order. */
export const COMPONENT_TYPES: readonly ComponentType[] = [
  'website',
  'loadBalancer',
  'appServer',
  'redis',
  'postgres',
  'mysql',
  'elasticsearch',
];

/**
 * Protocols a component type can send, one per distinct protocol (D023), in wiring order. A node
 * may show fewer: see `nodeOutputs` (an app server shows only what its application uses, D051).
 */
export function outputProtocols(type: ComponentType): Protocol[] {
  const protocols: Protocol[] = [];
  for (const target of getDefinition(type).connectsTo) {
    const protocol = getDefinition(target).input;
    if (protocol && !protocols.includes(protocol)) protocols.push(protocol);
  }
  return protocols;
}

export function getDefinition<T extends ComponentType>(type: T): ComponentDefinition<T> {
  return registry[type];
}

export function initNode<T extends ComponentType>(
  type: T,
  base: NodeBaseFields<T>,
  state: SimState,
  params: NodeParams,
): NodeOfType<T> {
  return getDefinition(type).init(base, state, params);
}

export function routePacket(node: SimNode, packet: Packet, ctx: RoutingContext): RoutingDecision {
  // TypeScript can't correlate `node.type` with the matching definition in a union; the registry
  // is keyed by type, so the definition always matches the node.
  const definition = getDefinition(node.type) as ComponentDefinition<SimNode['type']>;
  return definition.route(node as never, packet, ctx);
}
