import { SIM_CONFIG } from './config';
import type { Rng } from './rng';
import { expireDnsCaches } from './systems/dns';
import { runHealthChecks } from './systems/healthChecks';
import { updateMetrics } from './systems/metrics';
import { advanceReplication } from './systems/replication';
import { advanceSearchPackets, runSearchClusters } from './systems/searchCluster';
import { advancePackets, pruneOutcomes, spawnPackets } from './systems/traffic';
import type { SimState } from './types';

/** Advance the world by exactly one fixed step. Systems run in a fixed order for determinism. */
export function tick(state: SimState, rng: Rng): void {
  const dt = SIM_CONFIG.tickSeconds;
  runHealthChecks(state, dt);
  expireDnsCaches(state, dt);
  runSearchClusters(state, rng, dt);
  spawnPackets(state, rng, dt);
  advancePackets(state, rng, dt);
  advanceReplication(state, dt);
  advanceSearchPackets(state, dt);
  pruneOutcomes(state);
  updateMetrics(state, dt);
  state.time += dt;
  state.tick++;
}
