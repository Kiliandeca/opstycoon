import { newClusterName } from '../clusters';
import { accessDatabase } from '../databases';
import { fail, serve, type ComponentDefinition } from './definition';

/**
 * MySQL database (D051). Works like Postgres (D031): linking puts nodes in one cluster, where one
 * source (the primary) serves reads and writes and replicas follow it through binlog replication,
 * read-only (`super_read_only`). There is no automatic failover in plain MySQL replication: the
 * player promotes a replica (`STOP REPLICA; RESET REPLICA ALL`, topology.ts `promote`).
 * Each website's data is a logical database (a schema) on the cluster (D052, databases.ts).
 * Simplification: replication is asynchronous in real MySQL, but lag is not modeled yet.
 */
export const mysql: ComponentDefinition<'mysql'> = {
  type: 'mysql',
  displayName: 'MySQL',
  description:
    'Database. Link nodes to form a cluster: one source serves the apps, replicas stand by for failover.',
  connectsTo: [],
  input: 'mysql',
  init: (base, state) => ({
    ...base,
    release: state.software.mysql.release,
    role: 'primary',
    cluster: newClusterName(state),
    databases: [],
  }),
  route: (node, packet, ctx) => {
    // A replica runs with super_read_only: writes get ERROR 1290.
    if (packet.kind === 'write' && node.role !== 'primary') return fail('notPrimary');
    // ERROR 1049 (42000): Unknown database, if the app's database was created on another cluster (D052).
    if (accessDatabase(ctx.state, node, packet) === 'unknownDatabase') return fail('unknownDatabase');
    return serve();
  },
};
