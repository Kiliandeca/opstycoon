import { SIM_CONFIG } from './config';
import { createRngState } from './rng';
import { firstSoftware } from './software';
import type { SimState } from './types';

export function createEmptyState(seed: number): SimState {
  return {
    time: 0,
    tick: 0,
    rng: createRngState(seed),
    nodes: new Map(),
    edges: new Map(),
    closingEdges: new Map(),
    vms: new Map(),
    groups: new Map(),
    unlocked: new Set(),
    techPoints: 0,
    money: SIM_CONFIG.money.start,
    providerStopIn: null,
    software: firstSoftware(),
    usersFixed: false,
    vmFailures: false,
    vmsNeverFail: false,
    billing: { samples: [], names: {} },
    outgoing: new Map(),
    packets: [],
    queues: new Map(),
    replicationPackets: [],
    outcomes: [],
    metrics: { servedPerSecond: 0, failedPerSecond: 0 },
    metricsWindow: { elapsed: 0, served: 0, failed: 0 },
    edgeRates: new Map(),
    edgeCounters: new Map(),
    edgeResponseRates: new Map(),
    edgeResponseCounters: new Map(),
    replicationRates: new Map(),
    replicationCounters: new Map(),
    cpuRates: new Map(),
    cpuUsedRates: new Map(),
    cpuWork: new Map(),
    cpuDemandWork: new Map(),
    vmHistory: new Map(),
    nodeHistory: new Map(),
    responseTimes: new Map(),
    latencyCounters: new Map(),
    latencyHistory: new Map(),
    searchClusters: new Map(),
    searchPackets: [],
    ids: {
      nextPacket: 1,
      nextVm: 0,
      nextGroup: 0,
      nextSearchPacket: 1,
      perType: {
        website: 0,
        loadBalancer: 0,
        appServer: 0,
        redis: 0,
        postgres: 0,
        mysql: 0,
        elasticsearch: 0,
      },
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
  state.closingEdges.clear();
  state.vms.clear();
  state.ids.nextVm = 0;
  state.groups.clear();
  state.ids.nextGroup = 0;
  state.outgoing.clear();
  state.packets = [];
  state.queues = new Map();
  state.replicationPackets = [];
  state.outcomes = [];
  state.metrics = { servedPerSecond: 0, failedPerSecond: 0 };
  state.metricsWindow = { elapsed: 0, served: 0, failed: 0 };
  state.edgeRates = new Map();
  state.edgeCounters = new Map();
  state.edgeResponseRates = new Map();
  state.edgeResponseCounters = new Map();
  state.replicationRates = new Map();
  state.replicationCounters = new Map();
  state.cpuRates = new Map();
  state.cpuUsedRates = new Map();
  state.cpuWork = new Map();
  state.cpuDemandWork = new Map();
  state.vmHistory = new Map();
  state.nodeHistory = new Map();
  state.responseTimes = new Map();
  state.latencyCounters = new Map();
  state.latencyHistory = new Map();
  state.searchClusters = new Map();
  state.searchPackets = [];
  state.unlocked = new Set();
  state.techPoints = 0;
  state.money = SIM_CONFIG.money.start;
  state.providerStopIn = null;
  state.vmFailures = false;
  state.software = firstSoftware();
  state.billing = { samples: [], names: {} };
  for (const type of Object.keys(state.ids.perType) as (keyof typeof state.ids.perType)[]) {
    state.ids.perType[type] = 0;
  }
}
