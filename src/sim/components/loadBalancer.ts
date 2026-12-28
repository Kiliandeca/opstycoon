import type { LoadBalancerNode, Packet, SimNode } from '../types';
import { fail, forward, type ComponentDefinition, type RoutingContext } from './definition';

/**
 * Round-robin load balancer, at layer 7 or layer 4 (D047). Among its backends it uses the ones its
 * health checks consider healthy, so a crashed backend keeps receiving traffic until it is detected
 * (see systems/healthChecks.ts).
 *
 * One the player takes down gracefully is taken out before it stops (D189).
 *
 * - **Layer 7** reads the request and routes by Host (D021): a request only goes to app servers
 *   running its website, like nginx `server_name` or ALB host rules. A load balancer behind it is a
 *   backend for every website (D048).
 * - **Layer 4** forwards connections without reading them, like AWS NLB or HAProxy `mode tcp`: it
 *   can't see the Host, so it spreads over every backend, and a request that lands on another
 *   website's app server fails there.
 * Either kind can sit in front of other load balancers of either kind (D047, D048).
 *   Simplification: it balances each request, where a real one balances each TCP connection.
 */
export const loadBalancer: ComponentDefinition<'loadBalancer'> = {
  type: 'loadBalancer',
  displayName: 'Load balancer',
  description: 'Spreads traffic across healthy backends, using health checks.',
  connectsTo: ['appServer', 'loadBalancer'],
  input: 'http',
  init: (base, state, params) => ({
    ...base,
    release: state.software.loadBalancer.release,
    layer: params.layer ?? 7,
    backends: {},
    roundRobinCursor: 0,
    healthCheckElapsed: 0,
  }),
  route: (node, packet, ctx) => {
    const backends = backendsFor(node, packet, ctx);
    if (backends.length === 0) return fail(node.layer === 7 ? 'unknownHost' : 'noRoute');
    const candidates = backends.filter(
      (backend) => !backend.drained && (node.backends[backend.id]?.healthy ?? true),
    );
    if (candidates.length === 0) return fail('noHealthyBackend');
    const target = candidates[node.roundRobinCursor % candidates.length];
    node.roundRobinCursor = (node.roundRobinCursor + 1) % candidates.length;
    return target ? forward(target.id) : fail('noHealthyBackend');
  },
};

function backendsFor(node: LoadBalancerNode, packet: Packet, ctx: RoutingContext): SimNode[] {
  const wired = ctx.outgoing(node.id);
  if (node.layer === 4) return wired;
  return wired.filter(
    (backend) =>
      backend.type === 'loadBalancer' ||
      (backend.type === 'appServer' && backend.websiteId === packet.websiteId),
  );
}

/** Display name with its layer, e.g. "Layer 4 load balancer" (D047). */
export const lbLayerName = (layer: 4 | 7): string => `Layer ${layer} load balancer`;
