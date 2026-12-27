import { markChanged } from '../changes';
import { SIM_CONFIG } from '../config';
import type { Rng } from '../rng';
import type { DeepReadonly, NodeId, ResolverCache, SimState, WebsiteNode } from '../types';

/**
 * DNS caching (D041, D045). A website's wires are its DNS records. Its users are split into
 * resolver groups whose caches expire at staggered times, so a removed record's share of traffic
 * drains linearly over the TTL and a new one's ramps up the same way. DNS time runs
 * `SIM_CONFIG.dns.timeScale` times faster than the rest of the simulation.
 *
 * During a DNS provider outage (D042, D043) an expiring cache can't be refreshed: that group's
 * users can't resolve the name until the outage ends. Groups whose copy is still valid don't notice.
 *
 * Simplifications: no negative caching (a group with nothing cached asks again on its next
 * request), no serve-stale, and a TTL change only applies when each group next refreshes.
 */

/** Fresh resolver groups for a website: nothing cached, expiries staggered over one TTL. */
export function initialResolvers(ttlSeconds: number): ResolverCache[] {
  const count = SIM_CONFIG.dns.resolverGroups;
  return Array.from({ length: count }, (_, i) => ({
    targets: [],
    expiresIn: (ttlSeconds * (i + 1)) / count,
  }));
}

/**
 * Current DNS records of a website: the targets it is wired to, except a new replica until it answers
 * and one being removed (D196): an admin adds the record last, and removes it first.
 */
function records(state: SimState, websiteId: NodeId): NodeId[] {
  return (state.outgoing.get(websiteId) ?? []).filter((id) => {
    const node = state.nodes.get(id);
    return node !== undefined && !node.joining && node.draining?.then.kind !== 'remove';
  });
}

function sameTargets(a: readonly NodeId[], b: readonly NodeId[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** Count down every resolver cache in DNS time, and refresh the expired ones from the records. */
export function expireDnsCaches(state: SimState, dt: number): void {
  const dnsDt = dt * SIM_CONFIG.dns.timeScale;
  for (const node of state.nodes.values()) {
    if (node.type !== 'website') continue;
    const outage = node.dnsOutageRemaining > 0;
    if (outage) {
      node.dnsOutageRemaining = Math.max(0, node.dnsOutageRemaining - dnsDt);
      if (node.dnsOutageRemaining === 0) markChanged(state, node);
    }
    for (const cache of node.resolvers) {
      // No negative caching: a group with nothing cached gets the records as soon as there are some.
      if (cache.targets.length === 0 && !outage) {
        const current = records(state, node.id);
        if (current.length > 0) {
          cache.targets = current;
          markChanged(state, node);
        }
      }
      cache.expiresIn -= dnsDt;
      if (cache.expiresIn > 0) continue;
      cache.expiresIn += node.ttlSeconds;
      if (cache.expiresIn <= 0) cache.expiresIn = node.ttlSeconds;
      // During an outage the refresh fails: the group has nothing left (it asks again afterwards).
      const fresh = outage ? [] : records(state, node.id);
      if (!sameTargets(cache.targets, fresh)) {
        cache.targets = fresh;
        markChanged(state, node);
      }
    }
  }
}

/** Start a DNS provider outage for a website (D043). It lasts a fixed time and can't be ended early. */
export function startDnsOutage(state: SimState, nodeId: NodeId): { ok: true } | { ok: false; error: string } {
  const node = state.nodes.get(nodeId);
  if (!node) return { ok: false, error: 'Unknown node' };
  if (node.type !== 'website') return { ok: false, error: 'Only a website has DNS' };
  if (node.dnsOutageRemaining > 0) return { ok: false, error: 'Its DNS provider is already down' };
  node.dnsOutageRemaining = SIM_CONFIG.dns.outageSeconds;
  markChanged(state, node);
  return { ok: true };
}

/**
 * Where the next request of a website goes: a random user's resolver group, then a random record
 * among those it cached, so traffic spreads evenly without salvos (D040). Null when the domain has no record at all; 'dnsFailure' when the group has
 * nothing cached and the DNS provider is down (D042).
 */
export function resolveNextTarget(
  state: SimState,
  rng: Rng,
  node: WebsiteNode,
): NodeId | 'dnsFailure' | null {
  const cache = node.resolvers[rng.int(node.resolvers.length)];
  if (!cache) return null;
  if (cache.targets.length === 0) {
    // Nothing cached (expireDnsCaches fills it as soon as there are records): no record at all,
    // or the cache expired during an outage.
    return node.dnsOutageRemaining > 0 && records(state, node.id).length > 0 ? 'dnsFailure' : null;
  }
  return cache.targets[rng.int(cache.targets.length)] ?? null;
}

/** A deleted record still in some resolver caches: the ghost path of D041. */
export interface StaleRecord {
  readonly websiteId: NodeId;
  readonly targetId: NodeId;
  /** DNS seconds until the last cache holding it expires. */
  readonly remaining: number;
  /** Share of the website's resolver groups still using it (0..1). */
  readonly share: number;
}

/** Records removed from a website (wire deleted) that resolver caches still hand out. */
export function staleRecords(state: DeepReadonly<SimState>): StaleRecord[] {
  const result: StaleRecord[] = [];
  for (const node of state.nodes.values()) {
    if (node.type !== 'website') continue;
    const current = new Set(state.outgoing.get(node.id) ?? []);
    const stale = new Map<NodeId, { remaining: number; groups: number }>();
    for (const cache of node.resolvers) {
      for (const target of cache.targets) {
        if (current.has(target)) continue;
        const entry = stale.get(target) ?? { remaining: 0, groups: 0 };
        entry.remaining = Math.max(entry.remaining, cache.expiresIn);
        entry.groups++;
        stale.set(target, entry);
      }
    }
    for (const [targetId, { remaining, groups }] of stale) {
      result.push({ websiteId: node.id, targetId, remaining, share: groups / node.resolvers.length });
    }
  }
  return result;
}
