import type { VmSizeId } from '../types';
import type { Scenario } from './scenario';

/**
 * The scaling ladder's stages (D126), reference infrastructures of the balance report (D125).
 * Each one is a plain, average app on 2 vCPU VMs, so its ceiling comes from the tuning values,
 * not from the scenario. They start at a new game's 500 users (D127), which the report multiplies.
 */

/** Named, not left to the default: that one follows the tech tree's first size (D164). */
const LADDER_SIZE: VmSizeId = '2c-8g';

const website = {
  id: 'website',
  type: 'website',
  position: { x: 0, y: 160 },
  // A new game's users (D127); the report multiplies them.
  users: 500,
  app: { sql: 'postgres', redis: 'none', search: false },
  traits: { dataSize: 1, writeShare: 1 },
} as const;

const postgres = {
  id: 'pg-1',
  type: 'postgres',
  position: { x: 520, y: 160 },
  label: 'Postgres pg-1',
  role: 'primary',
  cluster: 'main',
  vm: 'vm-db',
} as const;

/** Stage 1: website -> one app -> one database, each on its own VM. Should end at the app's CPU. */
export const ladderStage1: Scenario = {
  name: 'Ladder stage 1',
  vms: [
    { id: 'vm-app-1', name: 'app-1', position: { x: 260, y: 0 }, size: LADDER_SIZE },
    { id: 'vm-db', name: 'db-1', position: { x: 520, y: 0 }, size: LADDER_SIZE },
  ],
  nodes: [
    website,
    {
      id: 'app-1',
      type: 'appServer',
      position: { x: 260, y: 160 },
      label: 'App 1',
      websiteId: 'website',
      vm: 'vm-app-1',
    },
    postgres,
  ],
  edges: [
    ['website', 'app-1'],
    ['app-1', 'pg-1'],
  ],
};

const apps = ['app-1', 'app-2', 'app-3'] as const;

/** Stage 2: website -> load balancer -> 3 apps -> one database. Should end at the database. */
export const ladderStage2: Scenario = {
  name: 'Ladder stage 2',
  vms: [
    { id: 'vm-lb', name: 'lb-1', position: { x: 0, y: 0 }, size: LADDER_SIZE },
    ...apps.map((app, index) => ({
      id: `vm-${app}`,
      name: app,
      position: { x: 260 * (index + 1), y: 0 },
      size: LADDER_SIZE,
    })),
    { id: 'vm-db', name: 'db-1', position: { x: 520, y: 190 }, size: LADDER_SIZE },
  ],
  nodes: [
    website,
    { id: 'lb', type: 'loadBalancer', position: { x: 230, y: 160 }, label: 'Load balancer', vm: 'vm-lb' },
    ...apps.map((app, index) => ({
      id: app,
      type: 'appServer' as const,
      position: { x: 490, y: 60 + 100 * index },
      label: `App ${index + 1}`,
      websiteId: 'website',
      vm: `vm-${app}`,
    })),
    { ...postgres, position: { x: 790, y: 160 } },
  ],
  edges: [['website', 'lb'], ...apps.flatMap((app) => [['lb', app] as const, [app, 'pg-1'] as const])],
};

const balancers = ['lb-1', 'lb-2'] as const;

/**
 * Stage 2 with no single point of failure (D181): two load balancers, 3 apps of which 2 are enough,
 * and a database with a replica, each on its own VM. The load balancers do little: smallest size.
 */
export const safeStage2: Scenario = {
  name: 'Safe stage 2',
  vms: [
    ...balancers.map((name, index) => ({
      id: `vm-${name}`,
      name,
      position: { x: 260 * index, y: 0 },
      size: '1c-2g' as const,
    })),
    ...apps.map((app, index) => ({
      id: `vm-${app}`,
      name: app,
      position: { x: 260 * index, y: 190 },
      size: LADDER_SIZE,
    })),
    { id: 'vm-db', name: 'db-1', position: { x: 0, y: 380 }, size: LADDER_SIZE },
    { id: 'vm-db-2', name: 'db-2', position: { x: 260, y: 380 }, size: LADDER_SIZE },
  ],
  nodes: [
    website,
    ...balancers.map((name, index) => ({
      id: name,
      type: 'loadBalancer' as const,
      position: { x: 230, y: 60 + 200 * index },
      label: `Load balancer ${index + 1}`,
      vm: `vm-${name}`,
    })),
    ...apps.map((app, index) => ({
      id: app,
      type: 'appServer' as const,
      position: { x: 490, y: 60 + 100 * index },
      label: `App ${index + 1}`,
      websiteId: 'website',
      vm: `vm-${app}`,
    })),
    { ...postgres, position: { x: 790, y: 60 } },
    {
      ...postgres,
      id: 'pg-2',
      position: { x: 790, y: 260 },
      label: 'Postgres pg-2',
      role: 'replica',
      vm: 'vm-db-2',
    },
  ],
  edges: [
    ...balancers.flatMap((lb) => [['website', lb] as const, ...apps.map((app) => [lb, app] as const)]),
    ...apps.flatMap((app) => [[app, 'pg-1'] as const, [app, 'pg-2'] as const]),
  ],
};
