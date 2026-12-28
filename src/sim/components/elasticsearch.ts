import {
  createIndex,
  findIndex,
  growIndex,
  newSearchClusterName,
  primaryNodeOf,
  searchNodeOf,
} from '../search';
import { fail, forward, serve, type ComponentDefinition } from './definition';

/**
 * Elasticsearch node (D083 to D088), with the default roles: master-eligible and data. Linking puts
 * nodes in one cluster (D084); the cluster elects its master by majority (D085) and spreads each
 * index's primary and replica copies over its nodes (D086, systems/searchCluster.ts).
 *
 * A request can reach any node: that node coordinates it (D088). It picks one of the website's
 * indices (creating it on first use), then sends an indexed write to the node holding the index's
 * primary, or a search to one started copy (its own if it has one). A hop to another node goes
 * straight across the cluster, not over a wire. The primary then sends the write to its replicas
 * and waits for them (traffic.ts, replicateIndexWrite).
 */
export const elasticsearch: ComponentDefinition<'elasticsearch'> = {
  type: 'elasticsearch',
  displayName: 'Elasticsearch',
  description:
    'Search engine beside your database. Link nodes to form a cluster: it elects a master and keeps copies of each index on several nodes.',
  connectsTo: [],
  input: 'elasticsearch',
  init: (base, state) => ({
    ...base,
    release: state.software.elasticsearch.release,
    cluster: newSearchClusterName(state),
    downSince: null,
  }),
  route: (node, packet, ctx) => {
    const { state } = ctx;
    const cluster = state.searchClusters.get(node.cluster);
    // A node outside any formed cluster has no cluster state: everything is blocked.
    if (!cluster?.members.includes(node.id)) return fail('noMaster');
    const op = packet.searchOp ?? (packet.kind === 'write' ? 'index' : 'query');
    // `cluster.no_master_block: write` (D085): without a master, writes are rejected, searches still answer.
    if (op === 'index' && cluster.master === null) return fail('noMaster');

    if (packet.searchIndex === undefined) {
      // Coordinating: pick the index and the copy that handles it.
      const website = state.nodes.get(packet.websiteId);
      if (website?.type !== 'website' || website.searchIndices.length === 0) return fail('shardUnavailable');
      const name = website.searchIndices[ctx.rng.int(website.searchIndices.length)] ?? '';
      const index = findIndex(cluster, name) ?? createIndex(state, cluster, website, name);
      if (!index) return fail('shardUnavailable');
      const target = op === 'index' ? primaryNodeOf(index) : searchNodeOf(state, index, node.id);
      if (target === null) return fail('shardUnavailable');
      if (target !== node.id) return forward(target, { searchIndex: name, searchOp: op });
      packet.searchIndex = name;
      packet.searchOp = op;
    }

    // At the shard copy.
    const index = findIndex(cluster, packet.searchIndex ?? '');
    const copy = index?.copies.find((c) => c.nodeId === node.id && c.state === 'started');
    if (!index || !copy) return fail('shardUnavailable');
    if (op === 'index') {
      if (!copy.primary) return fail('shardUnavailable');
      const website = state.nodes.get(packet.websiteId);
      growIndex(index, website?.type === 'website' ? website : undefined);
    }
    return serve();
  },
};
