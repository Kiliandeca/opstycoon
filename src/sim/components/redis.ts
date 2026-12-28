import { SIM_CONFIG } from '../config';
import { fail, forward, serve, type ComponentDefinition } from './definition';

/**
 * In-memory store. As a cache it serves a fixed share of reads; on a miss the packet goes back to
 * the app server that asked, which then queries its SQL database. As a data store (D051) it serves
 * every request sent to it: that data lives only here. Memory, eviction, persistence and TTLs are
 * not modeled yet.
 */
export const redis: ComponentDefinition<'redis'> = {
  type: 'redis',
  displayName: 'Redis',
  description:
    'In-memory cache or data store. As a cache it serves most reads, misses fall through to SQL; as a store it holds data such as sessions.',
  connectsTo: [],
  input: 'redis',
  init: (base, state) => ({ ...base, release: state.software.redis.release }),
  route: (_node, packet, ctx) => {
    // Without a cache origin, the request is for data stored here (D051).
    if (packet.cacheOrigin === undefined) return serve();
    if (ctx.rng.chance(SIM_CONFIG.redis.hitRatio)) return serve();
    if (!packet.cacheOrigin || !ctx.state.nodes.has(packet.cacheOrigin)) return fail('noRoute');
    return forward(packet.cacheOrigin, { cacheMissed: true });
  },
};
