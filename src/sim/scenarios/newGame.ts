import type { Scenario } from './scenario';

/**
 * What a new game starts with (D205): one website with 500 users (D127), an average app that only
 * needs Postgres, both on one VM of the smallest size. It works from the first second.
 */
export const newGameScenario: Scenario = {
  name: 'New game',
  vms: [{ id: 'vm-1', name: 'vm-1', position: { x: 0, y: 0 } }],
  nodes: [
    {
      id: 'website',
      type: 'website',
      position: { x: 0, y: 160 },
      users: 500,
      app: { sql: 'postgres', redis: 'none', search: false },
      traits: { dataSize: 1, writeShare: 1 },
    },
    {
      id: 'app-1',
      type: 'appServer',
      position: { x: 260, y: 160 },
      label: 'App 1',
      websiteId: 'website',
      vm: 'vm-1',
    },
    {
      id: 'pg-1',
      type: 'postgres',
      position: { x: 520, y: 160 },
      label: 'Postgres pg-1',
      role: 'primary',
      cluster: 'main',
      vm: 'vm-1',
    },
  ],
  edges: [
    ['website', 'app-1'],
    ['app-1', 'pg-1'],
  ],
};
