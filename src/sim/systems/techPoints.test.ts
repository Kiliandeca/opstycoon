import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { createSave, parseSave } from '../save';
import { ladderStage1 } from '../scenarios/ladder';
import { emptyScenario } from '../scenarios/starter';
import { Simulation } from '../simulation';
import { TECH_TREE, techPrice } from '../techTree';
import { giveTechPoints, run, runUntilStarted } from '../testing';
import type { SimState, WebsiteNode } from '../types';
import { isFirefighting, nextMilestone, techPointRate, websitePointRate } from './techPoints';

const { tech } = SIM_CONFIG;
const world = (scenario = ladderStage1) => new Simulation({ seed: 1, scenario });
const points = (sim: Simulation) => sim.getState().techPoints;
const website = (sim: Simulation) => sim.getState().nodes.get('website') as WebsiteNode;
const setUsers = (sim: Simulation, users: number) =>
  sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users });

describe('tech points on their own (D175)', () => {
  it('start at 0 and rise by 1 a minute', () => {
    const sim = world(emptyScenario);
    expect(points(sim)).toBe(0);
    run(sim, 60);
    expect(points(sim)).toBeCloseTo(1, 1);
  });

  it('rise at half speed while a website is failing, and never stop (D169)', () => {
    const sim = world();
    runUntilStarted(sim);
    run(sim, 30);
    expect(isFirefighting(sim.getState())).toBe(false);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    run(sim, 20);
    expect(isFirefighting(sim.getState())).toBe(true);
    expect(techPointRate(sim.getState())).toBeCloseTo(tech.pointsPerSecond * tech.firefightingShare, 10);
    const before = points(sim);
    run(sim, 30);
    expect(points(sim) - before).toBeCloseTo(0.25, 1);
  });

  it('are not slowed by a website with no wire yet: it is not launched', () => {
    const sim = world(emptyScenario);
    sim.dispatch({ type: 'addNode', componentType: 'website', position: { x: 0, y: 0 } });
    run(sim, 20);
    expect(isFirefighting(sim.getState())).toBe(false);
  });
});

describe('user milestones (D174)', () => {
  const first = tech.milestones[0];

  it('pay once, after serving their users reliably for a minute', () => {
    const sim = world();
    runUntilStarted(sim);
    setUsers(sim, first.users);
    run(sim, tech.milestoneHoldSeconds - 5);
    expect(website(sim).milestone).toBe(0);
    const before = points(sim);
    run(sim, 10);
    expect(website(sim).milestone).toBe(first.users);
    expect(points(sim) - before).toBeGreaterThan(first.points);
    // Going down and back up doesn't pay again.
    setUsers(sim, 500);
    run(sim, 5);
    setUsers(sim, first.users);
    const after = points(sim);
    run(sim, tech.milestoneHoldSeconds + 5);
    expect(points(sim) - after).toBeLessThan(2);
  });

  it('pay nothing for users the infrastructure cannot serve', () => {
    const sim = world();
    runUntilStarted(sim);
    setUsers(sim, 5000);
    run(sim, 180);
    expect(website(sim).milestone).toBe(0);
    expect(points(sim)).toBeLessThan(3.5);
  });

  it('skip those a world starts with', () => {
    const sim = world({
      ...ladderStage1,
      nodes: ladderStage1.nodes.map((node) => (node.type === 'website' ? { ...node, users: 2000 } : node)),
    });
    expect(website(sim).milestone).toBe(2000);
    expect(nextMilestone(website(sim))?.users).toBe(5000);
    expect(nextMilestone({ milestone: 20000 })).toBeNull();
  });
});

describe('what websites add to the rate (D177)', () => {
  const started = (users: number) =>
    world({
      ...ladderStage1,
      nodes: ladderStage1.nodes.map((node) => (node.type === 'website' ? { ...node, users } : node)),
    });
  const perMinute = (sim: Simulation) => websitePointRate(sim.getState(), website(sim)) * 60;

  it('is nothing under the first milestone', () => {
    const sim = started(700);
    runUntilStarted(sim);
    run(sim, 10);
    expect(perMinute(sim)).toBe(0);
  });

  it('starts once a milestone is reached, not when the users arrive', () => {
    const sim = started(500);
    runUntilStarted(sim);
    setUsers(sim, 750);
    run(sim, 10);
    expect(perMinute(sim)).toBe(0);
    run(sim, tech.milestoneHoldSeconds);
    expect(perMinute(sim)).toBeCloseTo(0.25, 10);
    expect(techPointRate(sim.getState()) * 60).toBeCloseTo(1.25, 10);
    const before = points(sim);
    run(sim, 60);
    expect(points(sim) - before).toBeCloseTo(1.25, 1);
  });

  it('goes down with its users', () => {
    const sim = started(750);
    runUntilStarted(sim);
    run(sim, 10);
    expect(perMinute(sim)).toBeCloseTo(0.25, 10);
    setUsers(sim, 700);
    expect(perMinute(sim)).toBe(0);
  });

  it('stops while it is failing, on top of the slower rise', () => {
    const sim = started(750);
    runUntilStarted(sim);
    run(sim, 10);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    run(sim, 20);
    expect(perMinute(sim)).toBe(0);
    expect(techPointRate(sim.getState()) * 60).toBeCloseTo(0.5, 10);
  });

  it("keeps the other websites' share while one is failing", () => {
    const sim = started(750);
    runUntilStarted(sim);
    run(sim, 10);
    const state = sim.getState() as SimState;
    // A second website, launched and failing: only its own share and half the player's are lost.
    const failing: WebsiteNode = { ...website(sim), id: 'failing' };
    const nodes = new Map(state.nodes).set('failing', failing);
    const outgoing = new Map(state.outgoing).set('failing', state.outgoing.get('website') ?? []);
    const history = (state.latencyHistory.get('website') ?? []).map((sample) => ({
      ...sample,
      servedPerSecond: 0,
      failedPerSecond: 5,
    }));
    const latencyHistory = new Map(state.latencyHistory).set('failing', history);
    const both = { ...state, nodes, outgoing, latencyHistory };
    expect(websitePointRate(both, failing)).toBe(0);
    expect(techPointRate(both) * 60).toBeCloseTo(0.5 + 0.25, 10);
  });

  it('is the same for one big website as for two half its size, from 5,000 users', () => {
    const at = (users: number) => tech.milestones.find((step) => step.users === users)?.perMinute ?? 0;
    expect(at(10000)).toBe(2 * at(5000));
    expect(at(20000)).toBe(2 * at(10000));
  });
});

describe('prices (D176)', () => {
  it('every upgrade has one, and nothing else does', () => {
    for (const entry of TECH_TREE) expect(entry.price > 0, entry.id).toBe(entry.status === 'upgrade');
  });

  it('an upgrade is refused without enough points, and takes its price', () => {
    const sim = world(emptyScenario);
    const price = techPrice('vm2');
    giveTechPoints(sim, price - 0.5);
    expect(sim.dispatch({ type: 'unlockTech', techId: 'vm2' })).toEqual({
      ok: false,
      error: 'Not enough tech points',
    });
    expect(points(sim)).toBe(price - 0.5);
    giveTechPoints(sim, price + 1);
    expect(sim.dispatch({ type: 'unlockTech', techId: 'vm2' }).ok).toBe(true);
    expect(points(sim)).toBe(1);
  });

  it('unlearning gives back the price of all it takes back (debug, D168)', () => {
    const sim = world(emptyScenario);
    giveTechPoints(sim, 100);
    for (const techId of ['vm2', 'vm3', 'vmMemory1']) sim.dispatch({ type: 'unlockTech', techId });
    expect(points(sim)).toBeLessThan(100);
    sim.dispatch({ type: 'unlearnTech', techId: 'vm2' });
    expect(points(sim)).toBe(100);
  });
});

describe('tech points in a save', () => {
  it('come back, and Clear loses them', () => {
    const sim = world();
    giveTechPoints(sim, 12.5);
    const parsed = parseSave(JSON.stringify(sim.save()));
    const other = world(emptyScenario);
    if (parsed.ok) other.dispatch({ type: 'loadSave', save: parsed.save });
    expect(points(other)).toBe(12.5);
    other.dispatch({ type: 'loadScenario', scenario: emptyScenario });
    expect(points(other)).toBe(0);
  });

  it('are 0 in older saves, whose websites passed the milestones they are at', () => {
    const sim = world();
    setUsers(sim, 6000);
    const save = JSON.parse(JSON.stringify(createSave(sim.getState() as SimState))) as {
      world: { techPoints?: number; nodes: Record<string, unknown>[] };
    };
    delete save.world.techPoints;
    for (const node of save.world.nodes) {
      delete node.milestone;
      delete node.milestoneHeld;
    }
    const parsed = parseSave(JSON.stringify(save));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.save.world.techPoints).toBe(0);
    expect(parsed.save.world.nodes.find((node) => node.id === 'website')).toMatchObject({
      milestone: 5000,
      milestoneHeld: 0,
    });
  });
});
