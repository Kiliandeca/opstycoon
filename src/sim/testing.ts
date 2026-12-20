// Test helpers for simulation scenario tests. Not part of the public API.
import { SIM_CONFIG } from './config';
import type { Scenario } from './scenarios/scenario';
import { basicScenario } from './scenarios/starter';
import { Simulation } from './simulation';
import type { Outcome } from './types';

export const TEST_SEED = 42;

/** The starter world with a second load balancer: the website is wired to both (D040). */
export const twoLbScenario: Scenario = {
  ...basicScenario,
  name: 'Two load balancers',
  nodes: [...basicScenario.nodes, { id: 'lb-2', type: 'loadBalancer', position: { x: 200, y: 320 } }],
  edges: [
    ...basicScenario.edges,
    ['website', 'lb-2'],
    ['lb-2', 'app-1'],
    ['lb-2', 'app-2'],
    ['lb-2', 'app-3'],
  ],
};

export function starterSim(seed = TEST_SEED): Simulation {
  return new Simulation({ seed, scenario: basicScenario });
}

/** Run the simulation for `seconds` and return every outcome that happened, in order. */
export function runAndCollect(sim: Simulation, seconds: number): Outcome[] {
  const seen = new Set<number>();
  const collected: Outcome[] = [];
  const ticks = Math.round(seconds / SIM_CONFIG.tickSeconds);
  for (let i = 0; i < ticks; i++) {
    sim.step();
    for (const outcome of sim.getState().outcomes) {
      if (seen.has(outcome.packetId)) continue;
      seen.add(outcome.packetId);
      collected.push(outcome);
    }
  }
  return collected;
}

export function run(sim: Simulation, seconds: number): void {
  runAndCollect(sim, seconds);
}

/**
 * Run until no VM is booting and no component is starting any more (D109, D116): new, restarted
 * and rebooted components answer only once started. Stops after `maxSeconds` (a crash loop never ends).
 */
export function runUntilStarted(sim: Simulation, maxSeconds = 60): void {
  const maxTicks = Math.round(maxSeconds / SIM_CONFIG.tickSeconds);
  for (let i = 0; i < maxTicks; i++) {
    const state = sim.getState();
    const busy =
      [...state.nodes.values()].some((node) => node.starting) ||
      [...state.vms.values()].some((vm) => vm.booting || vm.stopping);
    if (!busy) return;
    sim.step();
  }
}

/** Run for `seconds` and count where each new request from `websiteId` was sent first (by target id). */
export function firstHops(sim: Simulation, seconds: number, websiteId = 'website'): Map<string, number> {
  const seen = new Set<number>();
  const counts = new Map<string, number>();
  const ticks = Math.round(seconds / SIM_CONFIG.tickSeconds);
  for (let i = 0; i < ticks; i++) {
    sim.step();
    for (const packet of sim.getState().packets) {
      if (packet.from !== websiteId || seen.has(packet.id)) continue;
      seen.add(packet.id);
      counts.set(packet.to, (counts.get(packet.to) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Where a request was handled: the node that answered it when served (the outcome itself is at the
 * website, I-130), or the node where it failed.
 */
export const handledBy = (outcome: Outcome): string => outcome.answeredBy ?? outcome.nodeId;

/**
 * Longest round trip in the starter world (I-130): website → LB → app → Redis → app (a miss) →
 * Postgres, then back through the app and the LB: 8 hops.
 */
export const ROUND_TRIP_SECONDS = 8 * SIM_CONFIG.hopSeconds;

/**
 * Points in a full graph history (D146): one per second for `history.fineSeconds`, then one per
 * `history.coarseSeconds` up to `historySeconds`.
 */
export const HISTORY_POINTS =
  SIM_CONFIG.history.fineSeconds +
  (SIM_CONFIG.historySeconds - SIM_CONFIG.history.fineSeconds) / SIM_CONFIG.history.coarseSeconds;
