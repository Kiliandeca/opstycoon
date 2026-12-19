import { clusterMembers, isSql } from './clusters';
import { SIM_CONFIG } from './config';
import type { Rng } from './rng';
import type {
  AppTraits,
  DeepReadonly,
  NodeId,
  Packet,
  ReadonlySimState,
  SimState,
  SqlDatabase,
  SqlEngine,
  SqlNode,
  WebsiteDatabase,
} from './types';

// Logical databases (D052 to D060). Each website owns one database, created on the first SQL
// cluster its app servers reach, like an app whose migrations run on its first connection. Every
// member of a cluster stores a copy (physical replication copies everything, no lag yet). The data
// grows with the website's writes, in data time (10× faster, D057). Its size has no effect yet (D059).

/**
 * Built-in databases each engine creates at install (D055). Shown greyed out, never stored or grown.
 * Postgres: `\l` on a fresh cluster. MySQL: `SHOW DATABASES` on a fresh server.
 */
export const SYSTEM_DATABASES: Readonly<Record<SqlEngine, readonly string[]>> = {
  postgres: ['postgres', 'template0', 'template1'],
  mysql: ['information_schema', 'mysql', 'performance_schema', 'sys'],
};

/** A value drawn on a log scale between `min` and `max`, so the geometric middle is as likely as not. */
function logUniform(rng: Rng, min: number, max: number): number {
  return Math.exp(Math.log(min) + rng.next() * (Math.log(max) - Math.log(min)));
}

/** Draw a new application's traits (D057, D058). */
export function randomAppTraits(rng: Rng): AppTraits {
  const [sizeMin, sizeMax] = SIM_CONFIG.data.dataSizeRange;
  const [writeMin, writeMax] = SIM_CONFIG.data.writeShareRange;
  return { dataSize: logUniform(rng, sizeMin, sizeMax), writeShare: logUniform(rng, writeMin, writeMax) };
}

/** Traits of websites that predate D057 (older saves): ×1 for both (D058). */
export const NEUTRAL_TRAITS: AppTraits = { dataSize: 1, writeShare: 1 };

/** Start size of a website's database (D058), drawn on a log scale, before its data-size multiplier. */
export function randomStartBytes(rng: Rng): number {
  return Math.round(logUniform(rng, SIM_CONFIG.data.startMinBytes, SIM_CONFIG.data.startMaxBytes));
}

/** Middle of the start size range, for websites from older saves. */
export const MIDDLE_START_BYTES = Math.round(
  Math.sqrt(SIM_CONFIG.data.startMinBytes * SIM_CONFIG.data.startMaxBytes),
);

/**
 * A database name from a website's domain: "shop-xyz.io" -> "shop_xyz_io". Lowercase letters, digits
 * and underscores only, so it needs no quoting in either engine, and at most 63 characters
 * (Postgres' NAMEDATALEN - 1; MySQL allows 64).
 */
export function databaseNameFor(domain: string): string {
  const name = domain
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 63);
  if (name === '') return 'app';
  return /^[0-9]/.test(name) ? `db_${name}`.slice(0, 63) : name;
}

/** A new website's database record: not created yet (D052). */
export function newWebsiteDatabase(domain: string, startBytes: number): WebsiteDatabase {
  return { name: databaseNameFor(domain), created: false, startBytes };
}

/** Share of a website's requests that are writes (D057): the base ratio times its write-share trait. */
export function writeRatioOf(traits: DeepReadonly<AppTraits>): number {
  return Math.min(1, SIM_CONFIG.writeRatio * traits.writeShare);
}

/** Bytes one write adds to a database, in data time (D057, D058). */
export function bytesPerWrite(traits: DeepReadonly<AppTraits>): number {
  return SIM_CONFIG.data.bytesPerWrite * traits.dataSize * SIM_CONFIG.data.timeScale;
}

/** The copy of a website's database stored on a SQL node, if any. */
export function findDatabase<D extends DeepReadonly<SqlDatabase>>(
  node: { readonly databases: readonly D[] },
  websiteId: NodeId,
): D | undefined {
  return node.databases.find((db) => db.websiteId === websiteId);
}

export type DatabaseAccess = 'ok' | 'unknownDatabase';

/**
 * A request from a website's app reached a SQL node that will serve it (D052). The first time the
 * website's app reaches any cluster, its database is created there, on every member. Once created,
 * a node without a copy answers "database does not exist". A write grows the database once the
 * node has processed it (`applyWrite`).
 */
export function accessDatabase(state: SimState, node: SqlNode, packet: Packet): DatabaseAccess {
  const website = state.nodes.get(packet.websiteId);
  if (website?.type !== 'website') return 'ok';
  if (!findDatabase(node, website.id)) {
    if (website.database.created) return 'unknownDatabase';
    const bytes = Math.round(website.database.startBytes * website.traits.dataSize);
    for (const member of clusterMembers(state, node.cluster)) {
      if (!findDatabase(member, website.id)) {
        member.databases.push({ name: website.database.name, websiteId: website.id, bytes });
      }
    }
    website.database.created = true;
  }
  return 'ok';
}

/**
 * A SQL node processed a write (D130): it grows the database on every member of the cluster that
 * holds it (replication without lag). It does even if the user stopped waiting (D131).
 */
export function applyWrite(state: SimState, node: SqlNode, packet: DeepReadonly<Packet>): void {
  const website = state.nodes.get(packet.websiteId);
  if (website?.type !== 'website' || packet.kind !== 'write') return;
  const added = bytesPerWrite(website.traits);
  for (const member of clusterMembers(state, node.cluster)) {
    const copy = findDatabase(member, website.id);
    if (copy) copy.bytes += added;
  }
}

/**
 * A node joining a cluster takes the cluster's data and loses its own (D060), like a re-clone with
 * pg_basebackup: it copies the databases of the cluster's primary, or of its first other member.
 */
export function copyClusterData(state: SimState, node: SqlNode): void {
  const others = clusterMembers(state, node.cluster).filter((member) => member.id !== node.id);
  const donor = others.find((member) => member.role === 'primary') ?? others[0];
  node.databases = donor ? donor.databases.map((db) => ({ ...db })) : [];
}

/** One line of a SQL node's database list (D054, D055). */
export interface DatabaseListEntry {
  readonly name: string;
  readonly system: boolean;
  /** Owning website's id, or null for a system database. */
  readonly websiteId: NodeId | null;
  /** Owning website's domain, or null for a system database or a deleted website. */
  readonly websiteLabel: string | null;
  /** Size in bytes, or null for a system database (no size shown, D055). */
  readonly bytes: number | null;
  /**
   * False for a website's copy its app servers don't use: a stale leftover after a cluster split
   * (D060), or the database of a deleted website.
   */
  readonly inUse: boolean;
}

/** What a SQL node's card lists: the engine's system databases, then the websites' (D054, D055). */
export function databaseList(state: ReadonlySimState, nodeId: NodeId): DatabaseListEntry[] {
  const node = state.nodes.get(nodeId);
  if (!node || !isSql(node)) return [];
  const system: DatabaseListEntry[] = SYSTEM_DATABASES[node.type].map((name) => ({
    name,
    system: true,
    websiteId: null,
    websiteLabel: null,
    bytes: null,
    inUse: true,
  }));
  const owned = node.databases.map((db): DatabaseListEntry => {
    const website = state.nodes.get(db.websiteId);
    const label = website?.type === 'website' ? website.label : null;
    return {
      name: db.name,
      system: false,
      websiteId: db.websiteId,
      websiteLabel: label,
      bytes: db.bytes,
      inUse: label !== null && websiteUsesCluster(state, db.websiteId, node.cluster),
    };
  });
  return [...system, ...owned];
}

/** True if one of the website's app servers is wired to a member of the cluster. */
function websiteUsesCluster(state: ReadonlySimState, websiteId: NodeId, cluster: string): boolean {
  for (const app of state.nodes.values()) {
    if (app.type !== 'appServer' || app.websiteId !== websiteId) continue;
    for (const id of state.outgoing.get(app.id) ?? []) {
      const target = state.nodes.get(id);
      if (target && isSql(target) && target.cluster === cluster) return true;
    }
  }
  return false;
}

/** Where a website's database lives now: each cluster holding a copy its app servers use. */
export interface WebsiteDatabaseLocation {
  readonly cluster: string;
  readonly bytes: number;
}

/** The clusters holding the website's database that its app servers use, with the largest copy's size. */
export function websiteDatabaseLocations(
  state: ReadonlySimState,
  websiteId: NodeId,
): WebsiteDatabaseLocation[] {
  const byCluster = new Map<string, number>();
  for (const node of state.nodes.values()) {
    if (!isSql(node)) continue;
    const copy = findDatabase(node, websiteId);
    if (!copy || !websiteUsesCluster(state, websiteId, node.cluster)) continue;
    byCluster.set(node.cluster, Math.max(byCluster.get(node.cluster) ?? 0, copy.bytes));
  }
  return [...byCluster].map(([cluster, bytes]) => ({ cluster, bytes }));
}

/** The database an app server's queries fail on, when its cluster doesn't hold its website's database. */
export interface MissingDatabase {
  readonly name: string;
  readonly cluster: string;
  readonly engine: SqlEngine;
}

/**
 * The app server's website database is missing from the cluster it's wired to (D052): it was
 * created elsewhere, so every query fails with "database does not exist". Null when it's fine.
 */
export function missingDatabase(state: ReadonlySimState, appId: NodeId): MissingDatabase | null {
  const app = state.nodes.get(appId);
  if (app?.type !== 'appServer' || app.websiteId === null) return null;
  const website = state.nodes.get(app.websiteId);
  if (website?.type !== 'website' || !website.database.created) return null;
  for (const id of state.outgoing.get(appId) ?? []) {
    const target = state.nodes.get(id);
    if (!target || !isSql(target) || target.type !== website.app.sql) continue;
    const members = [...state.nodes.values()].filter(
      (node) => isSql(node) && node.cluster === target.cluster,
    );
    const held = members.some((member) => isSql(member) && findDatabase(member, website.id));
    if (!held) return { name: website.database.name, cluster: target.cluster, engine: target.type };
  }
  return null;
}

/** The engine's real error for a missing database (D052). */
export function missingDatabaseError(engine: SqlEngine, name: string): string {
  return engine === 'mysql'
    ? `ERROR 1049 (42000): Unknown database '${name}'`
    : `FATAL: database "${name}" does not exist`;
}
