import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { ladderStage1 } from '../scenarios/ladder';
import { Simulation } from '../simulation';
import { giveMoney, run, runUntilStarted } from '../testing';
import type { WebsiteNode } from '../types';
import { userChangePerMinute } from './users';

const { loyalCore, growthPerMinute } = SIM_CONFIG.users;

function start(users: number): Simulation {
  const sim = new Simulation({ seed: 3, scenario: ladderStage1 });
  giveMoney(sim);
  setUsers(sim, users);
  runUntilStarted(sim);
  return sim;
}

const website = (sim: Simulation) => sim.getState().nodes.get('website') as WebsiteNode;
const setUsers = (sim: Simulation, users: number) =>
  sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users });

describe('users who come and go (D182)', () => {
  it('grows a website that serves its requests', () => {
    const sim = start(1000);
    run(sim, SIM_CONFIG.users.windowSeconds + 5);
    const before = website(sim).users;
    run(sim, 60);
    expect(website(sim).users / before).toBeCloseTo(1 + growthPerMinute[0], 2);
  });

  it('loses users fast in an outage, down to the loyal core and no further', () => {
    const sim = start(1500);
    run(sim, 30);
    const before = website(sim).users;
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    run(sim, 60);
    expect(website(sim).users).toBeLessThan(before * 0.9);
    expect(website(sim).users).toBeGreaterThan(before * 0.7);
    run(sim, 480);
    expect(website(sim).users).toBe(loyalCore);
    expect(userChangePerMinute(sim.getState(), website(sim))).toBe(0);
  });

  it('settles an overload at what the infrastructure holds', () => {
    const sim = start(3500);
    run(sim, 600);
    let low = Infinity;
    let high = 0;
    for (let i = 0; i < 30; i++) {
      run(sim, 10);
      low = Math.min(low, website(sim).users);
      high = Math.max(high, website(sim).users);
    }
    // Stage 1 on 2 vCPU holds about 1,900 users (D127).
    expect(low).toBeGreaterThan(1600);
    expect(high).toBeLessThan(2500);
  });

  it('stops at the maximum, and never pulls a smaller website up to the core', () => {
    const sim = start(0);
    run(sim, 30);
    expect(website(sim).users).toBe(0);
    setUsers(sim, 300);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    run(sim, 60);
    expect(website(sim).users).toBeLessThanOrEqual(310);
    expect(website(sim).users).toBeGreaterThanOrEqual(300);
    const full = { ...website(sim), users: SIM_CONFIG.website.maxUsers };
    expect(userChangePerMinute(sim.getState(), full)).toBeLessThanOrEqual(0);
  });
});
