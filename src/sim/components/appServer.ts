import { isSql } from '../clusters';
import { SIM_CONFIG } from '../config';
import { mismatchFailShare } from '../systems/releases';
import type { AppServerNode, SimNode, SimState } from '../types';
import { isRunning } from '../vms';
import { fail, forward, type ComponentDefinition } from './definition';

/**
 * Application server running one website's application (D021). Requests for another website
 * fail (unknown host). What it queries depends on what the application needs (D051):
 * - SQL: Postgres or MySQL. Reads and writes both go to the cluster's primary (D046): sending reads
 *   to replicas is a read/write split the app has to be built for, a later choice. Its SQL wires are
 *   like a connection string with several hosts that targets the read-write node (libpq's
 *   `target_session_attrs=read-write`; for MySQL, a multi-host driver or a router) (D031): queries go
 *   to whichever wired node is the primary now, so after a promotion an app not wired to the new
 *   primary can't reach the database.
 * - Redis as a cache: reads try a running Redis first; a miss, or no running Redis, falls back to SQL.
 * - Redis as a data store: a share of reads and writes (sessions, carts, queues) is data kept only
 *   in Redis, so it goes there and fails without it; the rest goes to SQL.
 * - Search (D083): a share of reads are searches sent to Elasticsearch. A write SQL has answered is
 *   then indexed into Elasticsearch too (`searchTarget`, used by traffic.ts), before the response
 *   goes on to the user. The app spreads its Elasticsearch requests over the nodes it's wired to,
 *   round robin, skipping the ones that don't answer, like the official clients (D088).
 */
export const appServer: ComponentDefinition<'appServer'> = {
  type: 'appServer',
  displayName: 'App server',
  description: "Runs your website's application. Queries its SQL database, and Redis if the app uses it.",
  // Order = order of the outputs on the node, most important to the app first (D023).
  connectsTo: ['postgres', 'mysql', 'redis', 'elasticsearch'],
  input: 'http',
  init: (base, state, params) => {
    const website = params.websiteId === undefined ? undefined : state.nodes.get(params.websiteId);
    return {
      ...base,
      websiteId: params.websiteId ?? null,
      // Installed with the latest release (D185).
      release: website?.type === 'website' ? website.release : 0,
      searchCursor: 0,
    };
  },
  route: (node, packet, ctx) => {
    if (packet.websiteId !== node.websiteId) return fail('unknownHost');
    const website = ctx.state.nodes.get(packet.websiteId);
    if (website?.type !== 'website') return fail('unknownHost');
    // Its app servers have run different versions for too long (D185). Not drawn again after a cache miss.
    const mismatch = packet.cacheMissed ? 0 : mismatchFailShare(ctx.state, website);
    if (mismatch > 0 && ctx.rng.chance(mismatch)) return fail('versionMismatch');
    const targets = ctx.outgoing(node.id);
    const cache = targets.find((target) => target.type === 'redis');

    if (
      website.app.search &&
      packet.kind === 'read' &&
      !packet.cacheMissed &&
      ctx.rng.chance(SIM_CONFIG.search.searchShare)
    ) {
      const target = searchTarget(ctx.state, node);
      return target === null ? fail('noRoute') : forward(target, { searchOp: 'query' });
    }

    if (website.app.redis === 'store' && !packet.cacheMissed && ctx.rng.chance(SIM_CONFIG.redis.storeShare)) {
      return cache ? forward(cache.id) : fail('noRoute');
    }
    if (website.app.redis === 'cache' && packet.kind === 'read' && !packet.cacheMissed) {
      if (cache && !cache.drained && isRunning(ctx.state, cache))
        return forward(cache.id, { cacheOrigin: node.id });
    }

    // Wiring allows a single cluster per app server (D022), of the app's engine (D051); the wires are its host list (D031).
    const primary = targets.find(
      (db: SimNode) => isSql(db) && db.type === website.app.sql && db.role === 'primary',
    );
    return primary ? forward(primary.id) : fail('noRoute');
  },
};

/**
 * The Elasticsearch node an app server sends its next search or indexed write to (D088): round
 * robin over the nodes it's wired to that answer, or over all of them if none does (the request then
 * fails there). Null without any.
 */
export function searchTarget(state: SimState, app: AppServerNode): string | null {
  const wired = (state.outgoing.get(app.id) ?? [])
    .map((id) => state.nodes.get(id))
    .filter((node): node is SimNode => node?.type === 'elasticsearch');
  if (wired.length === 0) return null;
  const running = wired.filter((node) => !node.drained && isRunning(state, node));
  const pool = running.length > 0 ? running : wired;
  const target = pool[app.searchCursor % pool.length];
  app.searchCursor = (app.searchCursor + 1) % 1_000_000;
  return target?.id ?? null;
}
