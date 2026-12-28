// Test helpers for simulation scenario tests. Not part of the public API.
import { SIM_CONFIG } from './config';
import type { Scenario } from './scenarios/scenario';
import { basicScenario } from './scenarios/starter';
import { Simulation } from './simulation';
import { TECH_TREE } from './techTree';
import type { Outcome, SimState } from './types';

export const TEST_SEED = 42;

/**
 * The basic world on 2 vCPU / 8 GB VMs: the size most tests were written for, before new VMs
 * started at the smallest size (D164). A test about sizes or progression sets its own.
 */
export const testScenario: Scenario = {
  ...basicScenario,
  vms: (basicScenario.vms ?? []).map((vm) => ({ ...vm, size: '2c-8g' })),
};

/** The starter world with a second load balancer: the website is wired to both (D040). */
export const twoLbScenario: Scenario = {
  ...testScenario,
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
  return testSimulation({ seed, scenario: testScenario });
}

/**
 * A simulation as most tests were written for, before VMs started at the smallest size (D164):
 * every VM size and groups (D193) unlocked, users who don't come and go (D182), VMs that never fail on their own (D204), tech points to spare, and VMs of the smallest size at 2 vCPU / 8 GB. A test about sizes or
 * the tech tree builds a `Simulation` directly.
 */
export function testSimulation(options: ConstructorParameters<typeof Simulation>[0]): Simulation {
  const sim = new Simulation(options);
  giveTechPoints(sim);
  giveMoney(sim);
  fixUsers(sim);
  keepVmsUp(sim);
  for (const tech of TECH_TREE) {
    const given = tech.theme === 'vms' || tech.theme === 'groups';
    if (given && tech.status === 'upgrade' && tech.id !== 'vmAutoReboot')
      sim.dispatch({ type: 'unlockTech', techId: tech.id });
  }
  const state = sim.getState() as SimState;
  for (const vm of state.vms.values()) if (vm.size === SIM_CONFIG.resources.defaultVmSize) vm.size = '2c-8g';
  return sim;
}

/** Enough tech points for the whole tree, for tests that aren't about earning them. */
export function giveTechPoints(sim: Simulation, points = 10_000): void {
  (sim.getState() as SimState).techPoints = points;
}

/** Enough money never to be in debt, for tests that aren't about it. */
export function giveMoney(sim: Simulation, money = 1_000_000): void {
  (sim.getState() as SimState).money = money;
}

/** Keep every website's users as they are set (D182), for measuring at a steady load. */
export function fixUsers(sim: Simulation): void {
  (sim.getState() as SimState).usersFixed = true;
}

/** No VM fails on its own (D204), for tests and measures that aren't about it. */
export function keepVmsUp(sim: Simulation): void {
  (sim.getState() as SimState).vmsNeverFail = true;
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
      [...state.vms.values()].some((vm) => vm.booting || vm.stopping || vm.autoReboot);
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
export const HISTORY_POINTS = historyPoints(SIM_CONFIG.history.fineSeconds);
/** The same for requests and latency, one per second for `history.requestsFineSeconds` (D207). */
export const REQUEST_HISTORY_POINTS = historyPoints(SIM_CONFIG.history.requestsFineSeconds);

function historyPoints(fineSeconds: number): number {
  return fineSeconds + (SIM_CONFIG.historySeconds - fineSeconds) / SIM_CONFIG.history.coarseSeconds;
}
