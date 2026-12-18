import { SIM_CONFIG } from './config';
import { bytesPerWrite } from './databases';
import type { Rng } from './rng';
import type {
  DeepReadonly,
  ElasticsearchNode,
  NodeId,
  ReadonlySimState,
  SearchCluster,
  SearchIndex,
  ShardCopy,
  SimNode,
  SimState,
  WebsiteNode,
} from './types';
import { isRunning } from './vms';

// Elasticsearch (D083 to D088): clusters, indices and shard copies, and the routing rules a node
// applies to a request. The cluster's life (fault detection, election, allocation, recovery) runs
// each tick in systems/searchCluster.ts. Facts: docs/research/elasticsearch.md.

type View = DeepReadonly<Pick<SimState, 'nodes'>>;

export function isElasticsearch(node: SimNode): node is ElasticsearchNode;
export function isElasticsearch(node: DeepReadonly<SimNode>): node is DeepReadonly<ElasticsearchNode>;
export function isElasticsearch(node: DeepReadonly<SimNode>): boolean {
  return node.type === 'elasticsearch';
}

/** A cluster name not used yet: search-1, search-2... */
export function newSearchClusterName(state: View): string {
  const used = new Set<string>();
  for (const node of state.nodes.values()) if (isElasticsearch(node)) used.add(node.cluster);
  let index = 1;
  while (used.has(`search-${index}`)) index++;
  return `search-${index}`;
}

/** Elasticsearch nodes configured with this cluster name, in creation order. */
export function searchNodesOf(state: SimState, cluster: string): ElasticsearchNode[] {
  const nodes: ElasticsearchNode[] = [];
  for (const node of state.nodes.values())
    if (isElasticsearch(node) && node.cluster === cluster) nodes.push(node);
  return nodes;
}

/**
 * Index name prefix for a website (D086): the first label of its domain, as Elasticsearch accepts it
 * (lowercase, no spaces or `\ / * ? " < > | , #`, not starting with `-`, `_` or `+`).
 */
export function indexPrefix(domain: string): string {
  const label = (domain.split('.')[0] ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  const clean = label.replace(/^[-_+]+|-+$/g, '');
  return clean === '' ? 'app' : clean;
}

/** Draw a search app's indices (D086): 2 or 3 distinct names, prefixed with the website's. */
export function randomSearchIndices(rng: Rng, domain: string): string[] {
  const { minIndices, maxIndices, indexNames } = SIM_CONFIG.search;
  const count = minIndices + rng.int(maxIndices - minIndices + 1);
  const pool = [...indexNames];
  const picked: string[] = [];
  for (let i = 0; i < count && pool.length > 0; i++) {
    const [name] = pool.splice(rng.int(pool.length), 1);
    if (name) picked.push(`${indexPrefix(domain)}-${name}`);
  }
  return picked;
}

export type IndexHealth = 'green' | 'yellow' | 'red';

/** Green: every copy started. Yellow: the primary is, a replica isn't. Red: no started primary. */
export function indexHealth(index: DeepReadonly<SearchIndex>): IndexHealth {
  const primary = index.copies.some((copy) => copy.primary && copy.state === 'started');
  if (!primary) return 'red';
  const replicas = index.copies.filter(
    (copy) => !copy.primary && copy.state === 'started' && copy.relocatingFrom === undefined,
  ).length;
  return replicas >= index.replicas ? 'green' : 'yellow';
}

/** A cluster is as healthy as its worst index; green without indices. */
export function clusterHealth(cluster: DeepReadonly<SearchCluster>): IndexHealth {
  const healths = cluster.indices.map(indexHealth);
  if (healths.includes('red')) return 'red';
  return healths.includes('yellow') ? 'yellow' : 'green';
}

/** Copies held by each node, to keep them balanced (D086). */
export function copiesPerNode(cluster: DeepReadonly<SearchCluster>): Map<NodeId, number> {
  const counts = new Map<NodeId, number>(cluster.members.map((id) => [id, 0]));
  for (const index of cluster.indices) {
    for (const copy of index.copies) counts.set(copy.nodeId, (counts.get(copy.nodeId) ?? 0) + 1);
  }
  return counts;
}

/**
 * The running member holding the fewest copies, that holds no copy of `index` yet (a replica never
 * sits beside its primary), or null if none can take it.
 */
export function leastLoadedNode(
  state: SimState,
  cluster: SearchCluster,
  index: SearchIndex | null,
): NodeId | null {
  const counts = copiesPerNode(cluster);
  let best: NodeId | null = null;
  for (const id of cluster.members) {
    const node = state.nodes.get(id);
    if (!node || !isRunning(state, node)) continue;
    if (index?.copies.some((copy) => copy.nodeId === id)) continue;
    if (best === null || (counts.get(id) ?? 0) < (counts.get(best) ?? 0)) best = id;
  }
  return best;
}

/**
 * Create an index the first time a website's app uses it (D086, `action.auto_create_index`): its
 * primary on the least loaded running member, holding the website's existing data; replicas are
 * then allocated by the master like any missing copy. Needs an elected master.
 */
export function createIndex(
  state: SimState,
  cluster: SearchCluster,
  website: DeepReadonly<WebsiteNode>,
  name: string,
): SearchIndex | null {
  if (cluster.master === null) return null;
  const target = leastLoadedNode(state, cluster, null);
  if (target === null) return null;
  const share = Math.max(1, website.searchIndices.length);
  const index: SearchIndex = {
    name,
    websiteId: website.id,
    replicas: SIM_CONFIG.search.defaultReplicas,
    bytes: Math.round((website.database.startBytes * website.traits.dataSize) / share),
    copies: [{ nodeId: target, primary: true, state: 'started', recoveredBytes: 0 }],
    staleCopies: [],
    delayedUntil: 0,
  };
  cluster.indices.push(index);
  return index;
}

export function findIndex<I extends DeepReadonly<SearchIndex>>(
  cluster: { readonly indices: readonly I[] },
  name: string,
): I | undefined {
  return cluster.indices.find((index) => index.name === name);
}

/** The node holding the index's started primary, where its writes go (D088). */
export function primaryNodeOf(index: DeepReadonly<SearchIndex>): NodeId | null {
  return index.copies.find((copy) => copy.primary && copy.state === 'started')?.nodeId ?? null;
}

/**
 * The copy a search goes to (D088): the receiving node's own started copy if it has one, otherwise
 * the least busy running node holding a started copy (a simple stand-in for adaptive replica
 * selection). Null when no copy can answer.
 */
export function searchNodeOf(state: SimState, index: SearchIndex, receiving: NodeId): NodeId | null {
  const started = index.copies.filter((copy) => copy.state === 'started');
  if (started.some((copy) => copy.nodeId === receiving)) return receiving;
  let best: SimNode | null = null;
  for (const copy of started) {
    const node = state.nodes.get(copy.nodeId);
    if (!node || !isRunning(state, node)) continue;
    if (best === null || node.metrics.servedPerSecond < best.metrics.servedPerSecond) best = node;
  }
  return best?.id ?? null;
}

/** The copy of an index on a node, if any. */
export function copyOn<C extends DeepReadonly<ShardCopy>>(
  index: { readonly copies: readonly C[] },
  nodeId: NodeId,
): C | undefined {
  return index.copies.find((copy) => copy.nodeId === nodeId);
}

/** An indexed write grows the shard, in data time like the SQL databases (D057, D086). */
export function growIndex(index: SearchIndex, website: DeepReadonly<WebsiteNode> | undefined): void {
  if (website) index.bytes += bytesPerWrite(website.traits);
}

/** What a node's card lists (D086): each copy it holds, with its index's health. */
export interface ShardCopyEntry {
  readonly index: string;
  readonly websiteLabel: string | null;
  readonly primary: boolean;
  readonly state: 'initializing' | 'started';
  /** Share copied so far, 0..1, while initializing. */
  readonly progress: number;
  readonly bytes: number;
}

export function shardCopiesOn(state: ReadonlySimState, nodeId: NodeId): ShardCopyEntry[] {
  const node = state.nodes.get(nodeId);
  if (!node || !isElasticsearch(node)) return [];
  const cluster = state.searchClusters.get(node.cluster);
  if (!cluster) return [];
  const entries: ShardCopyEntry[] = [];
  for (const index of cluster.indices) {
    const copy = copyOn(index, nodeId);
    if (!copy) continue;
    const website = state.nodes.get(index.websiteId);
    entries.push({
      index: index.name,
      websiteLabel: website?.type === 'website' ? website.label : null,
      primary: copy.primary,
      state: copy.state,
      progress: index.bytes > 0 ? Math.min(1, copy.recoveredBytes / index.bytes) : 1,
      bytes: index.bytes,
    });
  }
  return entries.sort((a, b) => a.index.localeCompare(b.index));
}

/** One index in the cluster's card (D086). */
export interface SearchIndexEntry {
  readonly name: string;
  readonly websiteLabel: string | null;
  readonly health: IndexHealth;
  readonly replicas: number;
  readonly bytes: number;
  /** Copies with nowhere to go yet: wanted but not allocated. */
  readonly unassigned: number;
  /** True while missing replicas wait for their node to come back (D087). */
  readonly delayed: boolean;
}

/** What the cluster's card shows (D084 to D087). */
export interface SearchClusterView {
  readonly name: string;
  readonly master: NodeId | null;
  readonly masterLabel: string | null;
  readonly health: IndexHealth;
  readonly members: readonly NodeId[];
  readonly votingConfig: readonly NodeId[];
  readonly indices: readonly SearchIndexEntry[];
}

export function searchClusterView(state: ReadonlySimState, nodeId: NodeId): SearchClusterView | null {
  const node = state.nodes.get(nodeId);
  if (!node || !isElasticsearch(node)) return null;
  const cluster = state.searchClusters.get(node.cluster);
  if (!cluster) return null;
  const master = cluster.master === null ? undefined : state.nodes.get(cluster.master);
  return {
    name: cluster.name,
    master: cluster.master,
    masterLabel: master?.label ?? null,
    health: clusterHealth(cluster),
    members: cluster.members,
    votingConfig: cluster.votingConfig,
    indices: cluster.indices
      .map((index): SearchIndexEntry => {
        const website = state.nodes.get(index.websiteId);
        const placed = index.copies.filter((copy) => copy.relocatingFrom === undefined).length;
        return {
          name: index.name,
          websiteLabel: website?.type === 'website' ? website.label : null,
          health: indexHealth(index),
          replicas: index.replicas,
          bytes: index.bytes,
          unassigned: Math.max(0, index.replicas + 1 - placed),
          delayed: state.time < index.delayedUntil,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** A node's place in its cluster, for its badge and card (D084, D085). */
export interface SearchNodeRole {
  readonly master: boolean;
  /** In the voting configuration. */
  readonly voting: boolean;
  /** Accepted into the cluster by its master (false while it waits to join, or once removed). */
  readonly joined: boolean;
}

export function searchNodeRole(state: ReadonlySimState, nodeId: NodeId): SearchNodeRole | null {
  const node = state.nodes.get(nodeId);
  if (!node || !isElasticsearch(node)) return null;
  const cluster = state.searchClusters.get(node.cluster);
  return {
    master: cluster?.master === nodeId,
    voting: cluster?.votingConfig.includes(nodeId) ?? false,
    joined: cluster?.members.includes(nodeId) ?? false,
  };
}
