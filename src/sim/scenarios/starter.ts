import type { Scenario } from './scenario';

/**
 * The prototype's topology: a website -> LB -> 3 apps -> Postgres pair + Redis. The website name is
 * random; its app uses Postgres, and Redis as a cache (D051). Postgres sits above Redis, matching the app servers' outputs (D023). pg-1 and pg-2 are
 * linked into one cluster (D031); each app is wired to both, like a two-host connection string.
 */
export const starterScenario: Scenario = {
  name: 'Starter',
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
      app: { sql: 'postgres', redis: 'cache' },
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

export const emptyScenario: Scenario = { name: 'Empty', nodes: [], edges: [] };
