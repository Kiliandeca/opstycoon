import { pruneClosingEdges } from './closingEdges';
import { SIM_CONFIG } from './config';
import type { Rng } from './rng';
import { expireDnsCaches } from './systems/dns';
import { runHealthChecks } from './systems/healthChecks';
import { updateMetrics } from './systems/metrics';
import { isGameOver } from './systems/money';
import { runOomKiller } from './resources';
import { advanceDrains } from './rollouts';
import { advanceRemovals } from './replicas';
import { advancePromotions } from './promotion';
import { advanceStarts } from './starts';
import { advanceBoots } from './vms';
import { advanceReplication } from './systems/replication';
import { advanceSearchPackets, runSearchClusters } from './systems/searchCluster';
import { advancePackets, processRequestQueues, pruneOutcomes, spawnPackets } from './systems/traffic';
import type { SimState } from './types';

/** Advance the world by exactly one fixed step. Systems run in a fixed order for determinism. */
export function tick(state: SimState, rng: Rng): void {
  // A lost game stands still (D206).
  if (isGameOver(state)) return;
  const dt = SIM_CONFIG.tickSeconds;
  // A component that just started and doesn't fit is killed in the same tick: it never answers.
  advanceBoots(state, dt);
  advanceStarts(state, dt);
  advancePromotions(state, dt);
  advanceRemovals(state, dt);
  advanceDrains(state, dt);
  runOomKiller(state);
  runHealthChecks(state, dt);
  expireDnsCaches(state, dt);
  runSearchClusters(state, rng, dt);
  spawnPackets(state, rng, dt);
  advancePackets(state, rng, dt);
  processRequestQueues(state, dt);
  pruneClosingEdges(state);
  advanceReplication(state, dt);
  advanceSearchPackets(state, dt);
  pruneOutcomes(state);
  updateMetrics(state, dt);
  state.time += dt;
  state.tick++;
}
