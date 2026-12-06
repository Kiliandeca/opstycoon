import { createRngState } from './rng';
import type { SimState } from './types';

export function createEmptyState(seed: number): SimState {
  return {
    time: 0,
    tick: 0,
    rng: createRngState(seed),
    nodes: new Map(),
    edges: new Map(),
    vms: new Map(),
    groups: new Map(),
    outgoing: new Map(),
    packets: [],
    outcomes: [],
    metrics: { servedPerSecond: 0, failedPerSecond: 0 },
    metricsWindow: { elapsed: 0, served: 0, failed: 0 },
    edgeRates: new Map(),
    edgeCounters: new Map(),
    ids: {
      nextPacket: 1,
      nextVm: 0,
      nextGroup: 0,
      perType: { website: 0, loadBalancer: 0, appServer: 0, redis: 0, postgres: 0, mysql: 0 },
    },
    revision: 0,
    topologyRevision: 0,
    worldGeneration: 0,
  };
}

/** Remove all nodes, edges and traffic, keeping time, RNG and settings. */
export function clearWorld(state: SimState): void {
  state.nodes.clear();
  state.edges.clear();
  state.vms.clear();
  state.ids.nextVm = 0;
  state.groups.clear();
  state.ids.nextGroup = 0;
  state.outgoing.clear();
  state.packets = [];
  state.outcomes = [];
  state.metrics = { servedPerSecond: 0, failedPerSecond: 0 };
  state.metricsWindow = { elapsed: 0, served: 0, failed: 0 };
  state.edgeRates = new Map();
  state.edgeCounters = new Map();
  for (const type of Object.keys(state.ids.perType) as (keyof typeof state.ids.perType)[]) {
    state.ids.perType[type] = 0;
  }
}
