import { SIM_CONFIG } from '../config';
import { newWebsiteDatabase, randomAppTraits, randomStartBytes } from '../databases';
import { generateDomainName } from '../names';
import { randomSearchIndices } from '../search';
import { Rng } from '../rng';
import { initialResolvers } from '../systems/dns';
import { secondsToNextRelease } from '../systems/releases';
import type { AppNeeds, RedisUse } from '../types';
import { fail, type ComponentDefinition } from './definition';

/** Draw what a new website's application needs (D051): random for now, scripted by later scenarios. */
export function randomAppNeeds(rng: Rng): AppNeeds {
  const { mysqlChance, redisCacheChance, redisStoreChance, searchChance } = SIM_CONFIG.app;
  const sql = rng.chance(mysqlChance) ? 'mysql' : 'postgres';
  const roll = rng.next();
  const redis: RedisUse =
    roll < redisCacheChance ? 'cache' : roll < redisCacheChance + redisStoreChance ? 'store' : 'none';
  const search = rng.chance(searchChance);
  return { sql, redis, search };
}

/**
 * An application or website with its domain and its users (D019), and what its application needs
 * (D051): Postgres or MySQL, and Redis as a cache, a data store or not at all. Its application has
 * random traits (D057) and its data is a logical database on a SQL cluster (D052, databases.ts). It is a pure traffic source:
 * its users generate requests (see systems/traffic.ts). Its wires are its DNS records: requests go
 * round robin to the records each group of users has cached (D040, D041, systems/dns.ts).
 * Simplifications: no health awareness or client retry, so a dead target still gets its share.
 */
export const website: ComponentDefinition<'website'> = {
  type: 'website',
  displayName: 'Website',
  description:
    'Your application, with its domain name and its users. Wire it to a load balancer or a server.',
  connectsTo: ['loadBalancer', 'appServer'],
  input: null,
  defaultLabel: (state) => {
    const taken = new Set<string>();
    for (const node of state.nodes.values()) if (node.type === 'website') taken.add(node.label);
    return generateDomainName(new Rng(state.rng), taken);
  },
  init: (base, state, params) => {
    const app = params.app ? { ...params.app } : randomAppNeeds(new Rng(state.rng));
    return {
      ...base,
      app,
      traits: params.traits ? { ...params.traits } : randomAppTraits(new Rng(state.rng)),
      // Its database is created on the first cluster its app servers reach (D052).
      database: newWebsiteDatabase(base.label, randomStartBytes(new Rng(state.rng))),
      users: SIM_CONFIG.website.defaultUsers,
      spawnAccumulator: 0,
      ttlSeconds: SIM_CONFIG.dns.defaultTtlSeconds,
      resolvers: initialResolvers(SIM_CONFIG.dns.defaultTtlSeconds),
      dnsOutageRemaining: 0,
      // Its Elasticsearch indices (D086), if its app has search.
      searchIndices: app.search ? randomSearchIndices(new Rng(state.rng), base.label) : [],
      milestone: 0,
      milestoneHeld: 0,
      release: 0,
      nextReleaseIn: secondsToNextRelease(base.id, 0),
      mixedSeconds: 0,
    };
  },
  route: () => fail('noRoute'),
};
