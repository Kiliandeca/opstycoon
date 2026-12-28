import { markTopologyChanged } from './changes';
import { COMPONENT_TYPES } from './components/registry';
import { SIM_CONFIG } from './config';
import { MIDDLE_START_BYTES, NEUTRAL_TRAITS, newWebsiteDatabase } from './databases';
import { isVmSizeId } from './resources';
import { firstSoftware, SOFTWARE_TYPES } from './software';
import { initialResolvers } from './systems/dns';
import { secondsToNextRelease } from './systems/releases';
import { milestonePassed } from './systems/techPoints';
import { isUpgradeId, type UpgradeId } from './techTree';
import { VM_GRID } from './vms';
import type {
  Edge,
  GlobalMetrics,
  Group,
  Outcome,
  Packet,
  QueuedRequest,
  ReplicationPacket,
  SearchCluster,
  SearchStreamPacket,
  SimNode,
  SimState,
  Vm,
  VmSizeId,
} from './types';

/**
 * Save files (D028): the whole world, so resuming continues exactly where it stopped, including
 * packets in flight and the RNG. Plain JSON, versioned so older saves can be
 * migrated when the format changes. Pure: storage, clipboard and files are the UI's business.
 */

export const SAVE_FORMAT = 'ops-tycoon-save';
/**
 * Version 4 (D033): VMs, and each node's `vmId`. Version 3 (D031): manual failover, so no failover timers; Postgres clusters by name, set by
 * linking. Version 2 (briefly) stored replication links as edges. Older versions are migrated.
 */
export const SAVE_VERSION = 4;

export interface SaveFile {
  readonly format: typeof SAVE_FORMAT;
  readonly version: typeof SAVE_VERSION;
  readonly world: SavedWorld;
}

/** Everything in SimState except derived data (the adjacency index) and UI change counters (revisions, node `rev`). */
export interface SavedWorld {
  readonly time: number;
  readonly tick: number;
  readonly rng: number;
  readonly nodes: readonly SimNode[];
  readonly edges: readonly Edge[];
  /** Deleted wires still in use (D197). Saves from before have none. */
  readonly closingEdges?: readonly Edge[];
  readonly vms: readonly Vm[];
  /** Groups of the logical view, with whether each is expanded (D063, D075). */
  readonly groups: readonly Group[];
  readonly packets: readonly Packet[];
  /** Requests in components' waiting lines (D130), every line in one list. Saves from before have none. */
  readonly queued: readonly QueuedRequest[];
  /** Change records streaming to replicas (D079). Saves from before it have none. */
  readonly replicationPackets: readonly ReplicationPacket[];
  /** Elasticsearch clusters (D084) and the messages inside them (D088). Saves from before have none. */
  readonly searchClusters: readonly SearchCluster[];
  readonly searchPackets: readonly SearchStreamPacket[];
  /** Upgrades of the tech tree unlocked (D163). Saves from before have none. */
  readonly unlocked: readonly UpgradeId[];
  /** Tech points to spend (D174). Saves from before have none. */
  readonly techPoints: number;
  /** Money (D171). Saves from before start with what a new world has. */
  readonly money: number;
  readonly providerStopIn: number | null;
  /** Each software's releases (D203). Saves from before start at the first. */
  readonly software: SimState['software'];
  /** Whether VMs may fail on their own (D204). Saves from before begin like a new world. */
  readonly vmFailures: boolean;
  readonly outcomes: readonly Outcome[];
  readonly metrics: GlobalMetrics;
  readonly metricsWindow: SimState['metricsWindow'];
  readonly ids: SimState['ids'];
}

export type ParseResult =
  | { readonly ok: true; readonly save: SaveFile }
  | { readonly ok: false; readonly error: string };

/** Snapshot of the world, detached from the live state. */
export function createSave(state: SimState): SaveFile {
  const world: SavedWorld = {
    time: state.time,
    tick: state.tick,
    rng: state.rng.value,
    // `rev` is a UI redraw counter, not game state: saved as 0 so equal worlds give equal saves.
    nodes: [...state.nodes.values()].map((node) => ({ ...node, rev: 0 })),
    edges: [...state.edges.values()],
    closingEdges: [...state.closingEdges.values()],
    vms: [...state.vms.values()].map((vm) => ({ ...vm, rev: 0 })),
    groups: [...state.groups.values()].map((group) => ({ ...group, rev: 0 })),
    packets: state.packets,
    queued: [...state.queues.values()].flat(),
    replicationPackets: state.replicationPackets,
    searchClusters: [...state.searchClusters.values()],
    searchPackets: state.searchPackets,
    unlocked: [...state.unlocked],
    techPoints: state.techPoints,
    money: state.money,
    providerStopIn: state.providerStopIn,
    software: state.software,
    vmFailures: state.vmFailures,
    outcomes: state.outcomes,
    metrics: state.metrics,
    metricsWindow: state.metricsWindow,
    ids: state.ids,
  };
  return clone({ format: SAVE_FORMAT, version: SAVE_VERSION, world });
}

export function serializeSave(state: SimState): string {
  return JSON.stringify(createSave(state));
}

/** Parse and check a save. Never throws: a broken or foreign file gives a readable error. */
export function parseSave(text: string): ParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return invalid('This is not a save: it is not valid JSON.');
  }
  if (!isRecord(value) || value.format !== SAVE_FORMAT) return invalid('This is not an Ops Tycoon save.');
  if (value.version !== 1 && value.version !== 2 && value.version !== 3 && value.version !== SAVE_VERSION) {
    return invalid(`Unsupported save version ${String(value.version)} (expected ${SAVE_VERSION} or older).`);
  }
  const problem = checkWorld(value.world);
  if (problem) return invalid(`This save is damaged: ${problem}.`);
  if (value.version === SAVE_VERSION && !Array.isArray((value.world as Record<string, unknown>).vms)) {
    return invalid('This save is damaged: bad vms.');
  }
  let world = value.world as Record<string, unknown>;
  if (value.version === 1 || value.version === 2) world = migrateToV3(world);
  if (value.version !== SAVE_VERSION) world = migrateToV4(world);
  world = fillWebsiteDns(world);
  world = fillLbLayer(world);
  world = fillAppNeeds(world);
  world = fillDatabases(world);
  world = fillGroups(world);
  world = fillPacketPaths(world);
  if (world.replicationPackets === undefined) world = { ...world, replicationPackets: [] };
  world = fillSearch(world);
  world = fillVmSizes(world);
  world = fillUnlocked(world);
  world = fillTechPoints(world);
  world = fillMoney(world);
  world = fillReleases(world);
  world = fillSoftware(world);
  world = { ...world, vmFailures: world.vmFailures === true };
  return {
    ok: true,
    save: { format: SAVE_FORMAT, version: SAVE_VERSION, world: world as unknown as SavedWorld },
  };
}

/**
 * Sizes the game had and dropped (D164), and the size a VM of an older save gets instead: the
 * general purpose size with the same vCPUs.
 */
const REMOVED_SIZES: Readonly<Record<string, VmSizeId>> = { '2c-4g': '2c-8g' };

/**
 * Saves from before VM sizes (D105, same format version): every VM gets the default size. A VM of
 * a size since removed (D164) gets its replacement.
 */
function fillVmSizes(world: Record<string, unknown>): Record<string, unknown> {
  const vms = (world.vms as Record<string, unknown>[]).map((vm) => {
    if (isVmSizeId(vm.size)) return vm;
    const replaced = typeof vm.size === 'string' ? REMOVED_SIZES[vm.size] : undefined;
    return { ...vm, size: replaced ?? SIM_CONFIG.resources.defaultVmSize };
  });
  return { ...world, vms };
}

/**
 * Saves from before Elasticsearch (D083, same format version): apps without search, app servers
 * with a fresh round-robin cursor, no clusters or messages.
 */
function fillSearch(world: Record<string, unknown>): Record<string, unknown> {
  const nodes = (world.nodes as Record<string, unknown>[]).map((node) => {
    if (node.type === 'website') {
      const app = node.app as Record<string, unknown>;
      return {
        ...node,
        app: typeof app.search === 'boolean' ? app : { ...app, search: false },
        searchIndices: Array.isArray(node.searchIndices) ? node.searchIndices : [],
      };
    }
    if (node.type === 'appServer' && !isNumber(node.searchCursor)) return { ...node, searchCursor: 0 };
    return node;
  });
  const ids = world.ids as Record<string, unknown>;
  return {
    ...world,
    nodes,
    searchClusters: Array.isArray(world.searchClusters) ? world.searchClusters : [],
    searchPackets: Array.isArray(world.searchPackets) ? world.searchPackets : [],
    queued: Array.isArray(world.queued) ? world.queued : [],
    ids: { ...ids, nextSearchPacket: isNumber(ids.nextSearchPacket) ? ids.nextSearchPacket : 1 },
  };
}

/**
 * Saves from before I-130 (same format version) have packets without a return path. Their path
 * starts where they are: the response comes back as far as the node the packet was heading to
 * when saved, and is served there (or where it is answered, if that is the same node).
 */
function fillPacketPaths(world: Record<string, unknown>): Record<string, unknown> {
  const packets = (world.packets as Record<string, unknown>[]).map((packet) =>
    Array.isArray(packet.returnPath) ? packet : { ...packet, returnPath: [], response: false },
  );
  return { ...world, packets };
}

/**
 * Saves from before D051 have no app needs and no MySQL (same format version): their websites
 * keep working as before, with a Postgres app that uses Redis as a cache.
 */
function fillAppNeeds(world: Record<string, unknown>): Record<string, unknown> {
  const nodes = (world.nodes as Record<string, unknown>[]).map((node) =>
    node.type === 'website' && !isRecord(node.app)
      ? { ...node, app: { sql: 'postgres', redis: 'cache', search: false } }
      : node,
  );
  const ids = world.ids as Record<string, unknown>;
  const perType = { ...(ids.perType as Record<string, unknown>) };
  for (const type of COMPONENT_TYPES) if (!isNumber(perType[type])) perType[type] = 0;
  return { ...world, nodes, ids: { ...ids, perType } };
}

/**
 * Saves from before D052 have no app traits and no databases (same format version): their websites
 * get average traits (×1, D058) and a database not created yet, so it's created on the cluster their
 * app servers reach next; SQL nodes start empty.
 */
function fillDatabases(world: Record<string, unknown>): Record<string, unknown> {
  const nodes = (world.nodes as Record<string, unknown>[]).map((node) => {
    if (node.type === 'website') {
      return {
        ...node,
        traits: isRecord(node.traits) ? node.traits : { ...NEUTRAL_TRAITS },
        database: isRecord(node.database)
          ? node.database
          : newWebsiteDatabase(String(node.label), MIDDLE_START_BYTES),
      };
    }
    if ((node.type === 'postgres' || node.type === 'mysql') && !Array.isArray(node.databases)) {
      return { ...node, databases: [] };
    }
    return node;
  });
  return { ...world, nodes };
}

/** Saves from before money (D171, same format version) start with what a new world has. */
function fillMoney(world: Record<string, unknown>): Record<string, unknown> {
  return {
    ...world,
    money: isNumber(world.money) ? world.money : SIM_CONFIG.money.start,
    providerStopIn: isNumber(world.providerStopIn) ? world.providerStopIn : null,
  };
}

/** Saves from before releases (D185, same format version): every app server runs its website's first. */
function fillReleases(world: Record<string, unknown>): Record<string, unknown> {
  const nodes = (world.nodes as Record<string, unknown>[]).map((node) => {
    if (node.type === 'appServer' && !isNumber(node.release)) return { ...node, release: 0 };
    if (node.type !== 'website' || isNumber(node.release)) return node;
    return { ...node, release: 0, nextReleaseIn: secondsToNextRelease(String(node.id), 0), mixedSeconds: 0 };
  });
  return { ...world, nodes };
}

/** Saves from before software releases (D203, same format version): every component runs the first. */
function fillSoftware(world: Record<string, unknown>): Record<string, unknown> {
  const saved = isRecord(world.software) ? world.software : {};
  const software: Record<string, unknown> = { ...firstSoftware() };
  for (const type of SOFTWARE_TYPES) {
    const line = saved[type];
    if (isRecord(line) && isNumber(line.release) && isNumber(line.nextReleaseIn)) software[type] = line;
  }
  const nodes = (world.nodes as Record<string, unknown>[]).map((node) =>
    (SOFTWARE_TYPES as readonly unknown[]).includes(node.type) && !isNumber(node.release)
      ? { ...node, release: 0 }
      : node,
  );
  return { ...world, nodes, software };
}

/** The move upgrades became the rollouts (D189): a save that has them keeps what it paid for. */
function renamedTech(id: unknown): string {
  if (id === 'moveInstallFirst') return 'rolloutGraceful';
  if (id === 'moveStartFirst') return 'rolloutStartFirst';
  return String(id);
}

/** Saves from before the tech tree (D163, same format version) have nothing unlocked; unknown ids are dropped. */
function fillUnlocked(world: Record<string, unknown>): Record<string, unknown> {
  const unlocked = Array.isArray(world.unlocked) ? world.unlocked.map(renamedTech).filter(isUpgradeId) : [];
  return { ...world, unlocked };
}

/**
 * Saves from before tech points (D174, same format version) start with none; their websites have
 * passed the milestones at or below their users, so loading one pays nothing at once.
 */
function fillTechPoints(world: Record<string, unknown>): Record<string, unknown> {
  const nodes = (world.nodes as Record<string, unknown>[]).map((node) =>
    node.type === 'website' && !isNumber(node.milestone)
      ? { ...node, milestone: milestonePassed(Number(node.users) || 0), milestoneHeld: 0 }
      : node,
  );
  return { ...world, nodes, techPoints: isNumber(world.techPoints) ? Math.max(0, world.techPoints) : 0 };
}

/**
 * Saves from before D063 have no groups (same format version). Members that no longer exist are
 * dropped, and a group they leave with one member dissolves, as in the game (D070). One saved with a
 * single member was shrunk to it (D194) and stays.
 */
function fillGroups(world: Record<string, unknown>): Record<string, unknown> {
  const nodeIds = new Set((world.nodes as Record<string, unknown>[]).map((node) => String(node.id)));
  const groups = (Array.isArray(world.groups) ? (world.groups as Record<string, unknown>[]) : []).flatMap(
    (group) => {
      const saved = group.members as unknown[];
      const members = saved.map(String).filter((id) => nodeIds.has(id));
      const least = saved.length === 1 ? 1 : 2;
      return members.length >= least ? [{ ...group, members }] : [];
    },
  );
  const ids = world.ids as Record<string, unknown>;
  return {
    ...world,
    groups,
    ids: { ...ids, nextGroup: isNumber(ids.nextGroup) ? ids.nextGroup : groups.length },
  };
}

/** Saves from before D047 have only layer 7 load balancers (same format version). */
function fillLbLayer(world: Record<string, unknown>): Record<string, unknown> {
  const nodes = (world.nodes as Record<string, unknown>[]).map((node) =>
    node.type === 'loadBalancer' && node.layer !== 4 && node.layer !== 7 ? { ...node, layer: 7 } : node,
  );
  return { ...world, nodes };
}

/**
 * Saves from before DNS caching (D041) have no TTL or resolver caches: give their websites the
 * default TTL and fresh caches (same format version). Drops D040's short-lived `roundRobinCursor`.
 */
function fillWebsiteDns(world: Record<string, unknown>): Record<string, unknown> {
  const nodes = (world.nodes as Record<string, unknown>[]).map((node) => {
    if (node.type !== 'website') return node;
    if (Array.isArray(node.resolvers)) {
      // Saves from the first DNS version had round-robin cursors (dropped) and no outage yet.
      const website = { ...node };
      delete website.resolverCursor;
      return {
        ...website,
        resolvers: (node.resolvers as Record<string, unknown>[]).map(({ targets, expiresIn }) => ({
          targets,
          expiresIn,
        })),
        dnsOutageRemaining: typeof node.dnsOutageRemaining === 'number' ? node.dnsOutageRemaining : 0,
      };
    }
    const rest = { ...node };
    delete rest.roundRobinCursor;
    const ttlSeconds = SIM_CONFIG.dns.defaultTtlSeconds;
    return {
      ...rest,
      ttlSeconds,
      resolvers: initialResolvers(ttlSeconds),
      dnsOutageRemaining: 0,
    };
  });
  return { ...world, nodes };
}

/**
 * Version 3 to 4 (D033): each component but a website gets a VM of its own, so the world behaves
 * exactly as before until VMs are shared. Boxes are laid out on the infrastructure view's grid.
 */
function migrateToV4(world: Record<string, unknown>): Record<string, unknown> {
  const vms: Vm[] = [];
  const nodes = (world.nodes as Record<string, unknown>[]).map((node) => {
    if (node.type === 'website') return { ...node, vmId: null };
    const id = `vm-${vms.length + 1}`;
    const slot = vms.length;
    const position = {
      x: (slot % VM_GRID.columns) * VM_GRID.width,
      y: Math.floor(slot / VM_GRID.columns) * VM_GRID.height,
    };
    vms.push({ id, name: id, position, up: true, size: SIM_CONFIG.resources.defaultVmSize, rev: 0 });
    return { ...node, vmId: id };
  });
  const ids = { ...(world.ids as Record<string, unknown>), nextVm: vms.length };
  return { ...world, nodes, vms, ids };
}

/**
 * Versions 1 and 2 to 3. Cluster names already describe membership in both. Version 1 had
 * automatic failover timers; version 2 had replication links stored as edges (`kind`).
 */
function migrateToV3(world: Record<string, unknown>): Record<string, unknown> {
  const edges = (world.edges as { kind?: string; id: string; source: string; target: string }[])
    .filter((edge) => edge.kind === undefined || edge.kind === 'wire')
    .map(({ id, source, target }) => ({ id, source, target }));
  const rest = { ...world };
  delete rest.primaryMissingSeconds;
  return { ...rest, edges };
}

/** Replace the live world with the save's, in place (the Simulation and its RNG keep their identity). */
export function restoreSave(state: SimState, save: SaveFile): void {
  const world = clone(save.world);
  state.time = world.time;
  state.tick = world.tick;
  state.rng.value = world.rng;
  state.nodes = new Map(world.nodes.map((node) => [node.id, node]));
  state.edges = new Map(world.edges.map((edge) => [edge.id, edge]));
  state.closingEdges = new Map((world.closingEdges ?? []).map((edge) => [edge.id, edge]));
  state.vms = new Map(world.vms.map((vm) => [vm.id, vm]));
  state.groups = new Map(world.groups.map((group) => [group.id, group]));
  state.outgoing = new Map();
  for (const edge of world.edges) {
    state.outgoing.set(edge.source, [...(state.outgoing.get(edge.source) ?? []), edge.target]);
  }
  state.packets = [...world.packets];
  state.queues = new Map();
  for (const request of world.queued) {
    const line = state.queues.get(request.packet.to);
    if (line) line.push(request);
    else state.queues.set(request.packet.to, [request]);
  }
  state.replicationPackets = [...world.replicationPackets];
  state.searchClusters = new Map(world.searchClusters.map((cluster) => [cluster.name, cluster]));
  state.searchPackets = [...world.searchPackets];
  state.unlocked = new Set(world.unlocked);
  state.techPoints = world.techPoints;
  state.money = world.money;
  state.providerStopIn = world.providerStopIn;
  state.software = world.software;
  state.vmFailures = world.vmFailures;
  state.billing = { samples: [], names: {} };
  state.outcomes = [...world.outcomes];
  state.metrics = world.metrics;
  state.metricsWindow = world.metricsWindow;
  state.edgeRates = new Map();
  state.edgeCounters = new Map();
  state.edgeResponseRates = new Map();
  state.edgeResponseCounters = new Map();
  state.replicationRates = new Map();
  state.replicationCounters = new Map();
  state.cpuRates = new Map();
  state.cpuUsedRates = new Map();
  state.cpuWork = new Map();
  state.cpuDemandWork = new Map();
  state.vmHistory = new Map();
  state.nodeHistory = new Map();
  state.responseTimes = new Map();
  state.latencyCounters = new Map();
  state.latencyHistory = new Map();
  state.ids = world.ids;
  // Every node must re-render: bump each node's rev past anything the UI has seen.
  for (const node of state.nodes.values()) node.rev = state.revision + 1;
  for (const vm of state.vms.values()) vm.rev = state.revision + 1;
  for (const group of state.groups.values()) group.rev = state.revision + 1;
  state.worldGeneration++;
  markTopologyChanged(state);
}

const invalid = (error: string): ParseResult => ({ ok: false, error });
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Structural check, deep enough that a hand-edited or truncated file can't crash the engine. */
function checkWorld(world: unknown): string | null {
  if (!isRecord(world)) return 'no world';
  for (const key of ['time', 'tick', 'rng'] as const) if (!isNumber(world[key])) return `bad ${key}`;
  for (const key of ['nodes', 'edges', 'packets', 'outcomes'] as const) {
    if (!Array.isArray(world[key])) return `bad ${key}`;
  }
  for (const key of ['metrics', 'metricsWindow', 'ids'] as const) {
    if (!isRecord(world[key])) return `bad ${key}`;
  }
  const vmIds = new Set<string>();
  if (world.vms !== undefined) {
    if (!Array.isArray(world.vms)) return 'bad vms';
    for (const vm of world.vms as unknown[]) {
      if (!isRecord(vm) || typeof vm.id !== 'string' || typeof vm.name !== 'string') return 'a VM has no id';
      if (!isRecord(vm.position) || !isNumber(vm.position.x) || !isNumber(vm.position.y)) {
        return `VM ${vm.id} has no position`;
      }
      vmIds.add(vm.id);
    }
  }
  const ids = new Set<string>();
  for (const node of world.nodes as unknown[]) {
    if (!isRecord(node) || typeof node.id !== 'string') return 'a node has no id';
    if (!(COMPONENT_TYPES as readonly unknown[]).includes(node.type))
      return `unknown component "${String(node.type)}"`;
    if (!isRecord(node.position) || !isNumber(node.position.x) || !isNumber(node.position.y)) {
      return `node ${node.id} has no position`;
    }
    if (!isRecord(node.metrics) || !isRecord(node.counters)) return `node ${node.id} has no metrics`;
    if (world.vms !== undefined && node.type !== 'website' && !vmIds.has(String(node.vmId))) {
      return `node ${node.id} runs on an unknown VM`;
    }
    ids.add(node.id);
  }
  for (const edge of world.edges as unknown[]) {
    if (!isRecord(edge) || typeof edge.id !== 'string') return 'a wire has no id';
    if (!ids.has(String(edge.source)) || !ids.has(String(edge.target)))
      return `wire ${edge.id} joins unknown nodes`;
  }
  if (world.groups !== undefined) {
    if (!Array.isArray(world.groups)) return 'bad groups';
    for (const group of world.groups as unknown[]) {
      if (!isRecord(group) || typeof group.id !== 'string' || typeof group.name !== 'string') {
        return 'a group has no id';
      }
      if (!Array.isArray(group.members) || typeof group.expanded !== 'boolean') {
        return `group ${group.id} is damaged`;
      }
    }
  }
  for (const packet of world.packets as unknown[]) {
    if (!isRecord(packet) || !ids.has(String(packet.from)) || !ids.has(String(packet.to))) {
      return 'a packet is between unknown nodes';
    }
    if (packet.returnPath !== undefined) {
      if (!Array.isArray(packet.returnPath) || !packet.returnPath.every((id) => ids.has(String(id)))) {
        return 'a packet returns through unknown nodes';
      }
    }
  }
  if (world.queued !== undefined) {
    if (!Array.isArray(world.queued)) return 'bad queued';
    for (const request of world.queued as unknown[]) {
      if (
        !isRecord(request) ||
        !isRecord(request.packet) ||
        !ids.has(String(request.packet.to)) ||
        !isNumber(request.cpuLeft) ||
        !isNumber(request.since) ||
        !isRecord(request.then)
      ) {
        return 'a waiting request is damaged';
      }
    }
  }
  if (world.replicationPackets !== undefined) {
    if (!Array.isArray(world.replicationPackets)) return 'bad replicationPackets';
    for (const packet of world.replicationPackets as unknown[]) {
      if (
        !isRecord(packet) ||
        !ids.has(String(packet.from)) ||
        !ids.has(String(packet.to)) ||
        !isNumber(packet.progress)
      ) {
        return 'a replication packet is between unknown nodes';
      }
    }
  }
  if (world.searchClusters !== undefined) {
    if (!Array.isArray(world.searchClusters)) return 'bad searchClusters';
    for (const cluster of world.searchClusters as unknown[]) {
      if (
        !isRecord(cluster) ||
        typeof cluster.name !== 'string' ||
        !Array.isArray(cluster.members) ||
        !Array.isArray(cluster.votingConfig) ||
        !Array.isArray(cluster.indices)
      ) {
        return 'an Elasticsearch cluster is damaged';
      }
      for (const index of cluster.indices as unknown[]) {
        if (!isRecord(index) || typeof index.name !== 'string' || !Array.isArray(index.copies)) {
          return `an index of cluster ${cluster.name} is damaged`;
        }
        if (!Array.isArray(index.staleCopies) || !isNumber(index.bytes) || !isNumber(index.replicas)) {
          return `index ${index.name} is damaged`;
        }
      }
    }
  }
  if (world.searchPackets !== undefined) {
    if (!Array.isArray(world.searchPackets)) return 'bad searchPackets';
    for (const packet of world.searchPackets as unknown[]) {
      if (!isRecord(packet) || !ids.has(String(packet.from)) || !ids.has(String(packet.to))) {
        return 'an Elasticsearch message is between unknown nodes';
      }
    }
  }
  return null;
}
