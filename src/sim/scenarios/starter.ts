import type { Scenario } from './scenario';

/**
 * The prototype's topology, the world most tests run on: website -> L7 LB -> 3 apps -> Postgres
 * pair + Redis. Its app uses Postgres, and Redis as a cache (D051). Postgres sits above Redis,
 * matching the app servers' outputs (D023). pg-1 and pg-2 are linked into one cluster (D031); each
 * app is wired to both, like a two-host connection string.
 */
export const basicScenario: Scenario = {
  name: 'Basic',
  // A realistic mix (D039): the LB and each app on their own VM, Redis next to app-3, and both
  // Postgres nodes on one VM, a trap to discover (killing db-1 loses the whole cluster).
  vms: [
    { id: 'vm-lb', name: 'lb-1', position: { x: 0, y: 0 } },
    { id: 'vm-app-1', name: 'app-1', position: { x: 260, y: 0 } },
    { id: 'vm-app-2', name: 'app-2', position: { x: 520, y: 0 } },
    { id: 'vm-app-3', name: 'app-3', position: { x: 780, y: 0 } },
    { id: 'vm-db', name: 'db-1', position: { x: 520, y: 190 } },
  ],
  nodes: [
    {
      id: 'website',
      type: 'website',
      position: { x: 0, y: 160 },
      users: 2000,
      app: { sql: 'postgres', redis: 'cache', search: false },
      // An average app (D058), so the starter behaves as before D057.
      traits: { dataSize: 1, writeShare: 1 },
    },
    { id: 'lb', type: 'loadBalancer', position: { x: 230, y: 160 }, label: 'Load balancer', vm: 'vm-lb' },
    {
      id: 'app-1',
      type: 'appServer',
      position: { x: 490, y: 60 },
      label: 'App 1',
      websiteId: 'website',
      vm: 'vm-app-1',
    },
    {
      id: 'app-2',
      type: 'appServer',
      position: { x: 490, y: 160 },
      label: 'App 2',
      websiteId: 'website',
      vm: 'vm-app-2',
    },
    {
      id: 'app-3',
      type: 'appServer',
      position: { x: 490, y: 260 },
      label: 'App 3',
      websiteId: 'website',
      vm: 'vm-app-3',
    },
    { id: 'redis', type: 'redis', position: { x: 790, y: 300 }, label: 'Redis', vm: 'vm-app-3' },
    {
      id: 'pg-1',
      type: 'postgres',
      position: { x: 790, y: 20 },
      label: 'Postgres pg-1',
      role: 'primary',
      cluster: 'main',
      vm: 'vm-db',
    },
    {
      id: 'pg-2',
      type: 'postgres',
      position: { x: 790, y: 140 },
      label: 'Postgres pg-2',
      vm: 'vm-db',
    },
  ],
  links: [['pg-1', 'pg-2']],
  edges: [
    ['website', 'lb'],
    ...(['app-1', 'app-2', 'app-3'] as const).flatMap(
      (app) =>
        [
          ['lb', app],
          [app, 'redis'],
          [app, 'pg-1'],
          [app, 'pg-2'],
        ] as const,
    ),
  ],
};

/**
 * The world Reset loads, which the owner uses to check that everything still works: the basic
 * world, plus two more websites below it:
 * - website -> L4 LB -> 2 apps -> MySQL source + replica, on separate VMs;
 * - website -> L4 LB -> 3 apps -> a Postgres node (every app needs SQL, D051) and a 3-node
 *   Elasticsearch cluster (D083 to D088), each on its own VM.
 * Website names are random; app traits are average (D058).
 */
export const starterScenario: Scenario = {
  name: 'Starter',
  vms: [
    ...(basicScenario.vms ?? []),
    { id: 'vm-lb-2', name: 'lb-2', position: { x: 0, y: 380 } },
    { id: 'vm-app-4', name: 'app-4', position: { x: 260, y: 380 } },
    { id: 'vm-app-5', name: 'app-5', position: { x: 520, y: 380 } },
    { id: 'vm-my-1', name: 'db-2', position: { x: 780, y: 380 } },
    { id: 'vm-my-2', name: 'db-3', position: { x: 0, y: 570 } },
    { id: 'vm-lb-3', name: 'lb-3', position: { x: 260, y: 570 } },
    { id: 'vm-app-6', name: 'app-6', position: { x: 520, y: 570 } },
    { id: 'vm-app-7', name: 'app-7', position: { x: 780, y: 570 } },
    { id: 'vm-app-8', name: 'app-8', position: { x: 0, y: 760 } },
    { id: 'vm-pg-3', name: 'db-4', position: { x: 260, y: 760 } },
    { id: 'vm-es-1', name: 'es-1', position: { x: 520, y: 760 } },
    { id: 'vm-es-2', name: 'es-2', position: { x: 780, y: 760 } },
    { id: 'vm-es-3', name: 'es-3', position: { x: 0, y: 950 } },
  ],
  nodes: [
    ...basicScenario.nodes,
    // 2. MySQL behind a layer 4 load balancer.
    {
      id: 'website-2',
      type: 'website',
      position: { x: 0, y: 520 },
      users: 2000,
      app: { sql: 'mysql', redis: 'none', search: false },
      traits: { dataSize: 1, writeShare: 1 },
    },
    {
      id: 'lb-2',
      type: 'loadBalancer',
      position: { x: 230, y: 520 },
      label: 'L4 balancer',
      layer: 4,
      vm: 'vm-lb-2',
    },
    {
      id: 'app-4',
      type: 'appServer',
      position: { x: 490, y: 460 },
      label: 'App 4',
      websiteId: 'website-2',
      vm: 'vm-app-4',
    },
    {
      id: 'app-5',
      type: 'appServer',
      position: { x: 490, y: 580 },
      label: 'App 5',
      websiteId: 'website-2',
      vm: 'vm-app-5',
    },
    {
      id: 'my-1',
      type: 'mysql',
      position: { x: 790, y: 460 },
      label: 'MySQL my-1',
      cluster: 'shop',
      vm: 'vm-my-1',
    },
    { id: 'my-2', type: 'mysql', position: { x: 790, y: 580 }, label: 'MySQL my-2', vm: 'vm-my-2' },

    // 3. Search: Postgres and a 3-node Elasticsearch cluster behind a layer 4 load balancer.
    {
      id: 'website-3',
      type: 'website',
      position: { x: 0, y: 860 },
      users: 2000,
      app: { sql: 'postgres', redis: 'none', search: true },
      traits: { dataSize: 1, writeShare: 1 },
    },
    {
      id: 'lb-3',
      type: 'loadBalancer',
      position: { x: 230, y: 860 },
      label: 'L4 balancer',
      layer: 4,
      vm: 'vm-lb-3',
    },
    {
      id: 'app-6',
      type: 'appServer',
      position: { x: 490, y: 760 },
      label: 'App 6',
      websiteId: 'website-3',
      vm: 'vm-app-6',
    },
    {
      id: 'app-7',
      type: 'appServer',
      position: { x: 490, y: 860 },
      label: 'App 7',
      websiteId: 'website-3',
      vm: 'vm-app-7',
    },
    {
      id: 'app-8',
      type: 'appServer',
      position: { x: 490, y: 960 },
      label: 'App 8',
      websiteId: 'website-3',
      vm: 'vm-app-8',
    },
    {
      id: 'pg-3',
      type: 'postgres',
      position: { x: 790, y: 720 },
      label: 'Postgres pg-3',
      cluster: 'search-db',
      vm: 'vm-pg-3',
    },
    { id: 'es-1', type: 'elasticsearch', position: { x: 790, y: 860 }, label: 'es-1', vm: 'vm-es-1' },
    { id: 'es-2', type: 'elasticsearch', position: { x: 1020, y: 930 }, label: 'es-2', vm: 'vm-es-2' },
    { id: 'es-3', type: 'elasticsearch', position: { x: 790, y: 1000 }, label: 'es-3', vm: 'vm-es-3' },
  ],
  links: [...(basicScenario.links ?? []), ['my-1', 'my-2'], ['es-1', 'es-2'], ['es-1', 'es-3']],
  edges: [
    ...basicScenario.edges,
    ['website-2', 'lb-2'],
    ...(['app-4', 'app-5'] as const).flatMap(
      (app) =>
        [
          ['lb-2', app],
          [app, 'my-1'],
          [app, 'my-2'],
        ] as const,
    ),
    ['website-3', 'lb-3'],
    ...(['app-6', 'app-7', 'app-8'] as const).flatMap(
      (app) =>
        [
          ['lb-3', app],
          [app, 'pg-3'],
          [app, 'es-1'],
          [app, 'es-2'],
          [app, 'es-3'],
        ] as const,
    ),
  ],
};

export const emptyScenario: Scenario = { name: 'Empty', nodes: [], edges: [] };
