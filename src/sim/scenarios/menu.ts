import type { VmSizeId } from '../types';
import type { Scenario } from './scenario';
import { starterScenario } from './starter';

const SIZE: VmSizeId = '4c-16g';

/** Components that share a VM in the starter world, a trap a late-game player has fixed. */
const OWN_VM: Readonly<Record<string, string>> = { 'pg-2': 'vm-pg-2', redis: 'vm-redis' };

/**
 * The late-game world that plays behind the main menu (D205): the starter's three websites on
 * bigger VMs, where every database has a replica on another VM, so it survives any one failure.
 */
export const menuScenario: Scenario = {
  ...starterScenario,
  name: 'Main menu',
  vms: [
    ...(starterScenario.vms ?? []).map((vm) => ({ ...vm, size: SIZE })),
    { id: 'vm-pg-2', name: 'db-5', position: { x: 260, y: 950 }, size: SIZE },
    { id: 'vm-redis', name: 'redis-1', position: { x: 520, y: 950 }, size: SIZE },
    { id: 'vm-pg-4', name: 'db-6', position: { x: 780, y: 950 }, size: SIZE },
  ],
  nodes: [
    ...starterScenario.nodes.map((node) => ({ ...node, vm: OWN_VM[node.id] ?? node.vm })),
    {
      id: 'pg-4',
      type: 'postgres',
      position: { x: 1020, y: 720 },
      label: 'Postgres pg-4',
      vm: 'vm-pg-4',
    },
  ],
  links: [...(starterScenario.links ?? []), ['pg-3', 'pg-4']],
  edges: [
    ...starterScenario.edges,
    ...(['app-6', 'app-7', 'app-8'] as const).map((app) => [app, 'pg-4'] as const),
  ],
};
