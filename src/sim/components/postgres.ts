import { newClusterName } from '../clusters';
import { accessDatabase } from '../databases';
import { fail, serve, type ComponentDefinition } from './definition';

/**
 * Relational database. Linking puts nodes in one cluster (D031); in each cluster one primary serves
 * reads and writes; replicas are hot standbys, kept in sync for failover (D046). A new node is a
 * standalone primary. MySQL works the same way (D051, mysql.ts). There is no
 * automatic failover: the player promotes a replica (topology.ts `promote`).
 * Each website's data is a logical database on the cluster (D052, databases.ts).
 * Simplification: replication lag is not modeled yet.
 */
export const postgres: ComponentDefinition<'postgres'> = {
  type: 'postgres',
  displayName: 'Postgres',
  description:
    'Database. Link nodes to form a cluster: one primary serves the apps, replicas stand by for failover.',
  connectsTo: [],
  input: 'postgres',
  init: (base, state) => ({
    ...base,
    release: state.software.postgres.release,
    role: 'primary',
    cluster: newClusterName(state),
    databases: [],
  }),
  route: (node, packet, ctx) => {
    if (packet.kind === 'write' && node.role !== 'primary') return fail('notPrimary');
    // FATAL: database "..." does not exist, if the app's database was created on another cluster (D052).
    if (accessDatabase(ctx.state, node, packet) === 'unknownDatabase') return fail('unknownDatabase');
    return serve();
  },
};
