import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { parseSave } from '../save';
import { ladderStage1 } from '../scenarios/ladder';
import { emptyScenario, starterScenario } from '../scenarios/starter';
import { Simulation } from '../simulation';
import { giveMoney, giveTechPoints, run, runUntilStarted } from '../testing';
import type { LatencySample, SimState, VmSizeId } from '../types';
import {
  incomePerMinute,
  incomeTier,
  isGameOver,
  nextProviderStop,
  serverCostPerMinute,
  vmCostPerMinute,
  websiteIncomePerMinute,
} from './money';
import { websiteTraffic } from './websiteTraffic';

const { money: config, tech } = SIM_CONFIG;
const world = (scenario = ladderStage1) => new Simulation({ seed: 1, scenario });
const live = (sim: Simulation) => sim.getState() as SimState;
const money = (sim: Simulation) => sim.getState().money;
const setUsers = (sim: Simulation, users: number) =>
  sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users });
/** A world of `count` empty VMs, with nothing coming in. */
const vmsOnly = (sizes: readonly VmSizeId[]) => {
  const sim = world(emptyScenario);
  giveMoney(sim);
  sizes.forEach((size, i) => {
    sim.dispatch({ type: 'createVm' });
    const vm = live(sim).vms.get(`vm-${i + 1}`);
    if (!vm) return;
    vm.size = size;
    // Up at once: these tests aren't about its boot (D201).
    delete vm.booting;
    vm.up = true;
  });
  return sim;
};

describe('what servers cost (D179)', () => {
  it('goes by vCPU, more for memory optimized and less for compute optimized', () => {
    expect(vmCostPerMinute('1c-2g')).toBe(10);
    expect(vmCostPerMinute('4c-16g')).toBe(40);
    expect(vmCostPerMinute('4c-32g')).toBeCloseTo(52, 10);
    expect(vmCostPerMinute('4c-8g')).toBeCloseTo(36, 10);
  });

  it('is not paid while the player keeps a VM stopped (D188)', () => {
    const sim = vmsOnly(['1c-2g', '2c-8g']);
    giveMoney(sim, 500);
    sim.dispatch({ type: 'stopVm', vmId: 'vm-2' });
    expect(serverCostPerMinute(sim.getState())).toBe(10);
    run(sim, 60);
    expect(money(sim)).toBeCloseTo(490, 0);
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-2', up: true });
    expect(serverCostPerMinute(sim.getState())).toBe(30);
  });

  it('is paid as time passes, for a dead VM too, and nothing once deleted', () => {
    const sim = vmsOnly(['1c-2g', '2c-8g']);
    giveMoney(sim, 500);
    run(sim, 60);
    expect(money(sim)).toBeCloseTo(470, 0);
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-2', up: false });
    expect(serverCostPerMinute(sim.getState())).toBe(30);
    sim.dispatch({ type: 'removeVm', vmId: 'vm-2' });
    expect(serverCostPerMinute(sim.getState())).toBe(10);
  });
});

describe('what websites earn (D172)', () => {
  it('about $45 a minute per 1,000 users, times the availability tier', () => {
    const sim = world();
    runUntilStarted(sim);
    run(sim, 60);
    const users = [...sim.getState().nodes.values()].find((node) => node.type === 'website');
    const expected = ((users?.type === 'website' ? users.users : 0) / 1000) * 45 * 1.25;
    expect(incomeTier(sim.getState(), 'website').factor).toBe(1.25);
    expect(websiteIncomePerMinute(sim.getState(), { id: 'website' })).toBeGreaterThan(expected * 0.7);
    expect(websiteIncomePerMinute(sim.getState(), { id: 'website' })).toBeLessThan(expected * 1.3);
  });

  it('adds up to the income minus the server costs', () => {
    const sim = world();
    runUntilStarted(sim);
    run(sim, 120);
    const before = money(sim);
    let expected = 0;
    for (let i = 0; i < 60; i++) {
      run(sim, 1);
      expected += (incomePerMinute(sim.getState()) - serverCostPerMinute(sim.getState())) / 60;
    }
    expect(money(sim) - before).toBeCloseTo(expected, -1);
  });

  it('nothing for failed requests', () => {
    const sim = world();
    runUntilStarted(sim);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    run(sim, 30);
    expect(incomePerMinute(sim.getState())).toBe(0);
  });

  it('by the nines of its last 5 minutes (D207)', () => {
    const tierAt = (failedOf10000: number) => {
      const sample: LatencySample = {
        time: 0,
        p50Seconds: null,
        p95Seconds: null,
        servedPerSecond: 10_000 - failedOf10000,
        users: null,
        failedPerSecond: failedOf10000,
      };
      const state = { ...live(world()), latencyHistory: new Map([['website', [sample]]]) };
      return incomeTier(state, 'website').factor;
    };
    expect(tierAt(0)).toBe(1.25);
    expect(tierAt(5)).toBe(1.25);
    expect(tierAt(50)).toBe(1);
    expect(tierAt(200)).toBe(0.5);
  });

  it('counts every failure of the last 5 minutes once, and none before (D207)', () => {
    const sim = world();
    runUntilStarted(sim);
    run(sim, 60);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    run(sim, 4);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: true });
    runUntilStarted(sim);
    run(sim, 5);
    const failures = () => {
      const { total, served } = websiteTraffic(sim.getState(), 'website', config.availabilityWindowSeconds);
      return total - served;
    };
    const before = failures();
    expect(before).toBeGreaterThan(5);
    // Past the graphs' 2 minutes of fine points, still exact.
    run(sim, 200);
    expect(failures()).toBeCloseTo(before, 5);
    expect(incomeTier(sim.getState(), 'website').factor).toBeLessThan(1.25);
    run(sim, 100);
    expect(failures()).toBe(0);
    expect(incomeTier(sim.getState(), 'website').factor).toBe(1.25);
  });

  it('a bonus at each user milestone, once', () => {
    const sim = world();
    runUntilStarted(sim);
    const first = tech.milestones[0];
    setUsers(sim, first.users);
    run(sim, tech.milestoneHoldSeconds - 5);
    const before = money(sim);
    run(sim, 10);
    expect(money(sim) - before).toBeGreaterThan(first.money - 10);
    expect(money(sim) - before).toBeLessThan(first.money + 30);
  });
});

describe('debt (D179)', () => {
  it('blocks new and more expensive servers, never cheaper ones', () => {
    const sim = vmsOnly(['4c-16g', '1c-2g']);
    giveTechPoints(sim);
    for (const techId of ['vm2', 'vm3', 'vm4']) sim.dispatch({ type: 'unlockTech', techId });
    giveMoney(sim, -1);
    expect(sim.dispatch({ type: 'createVm' }).ok).toBe(false);
    expect(
      sim.dispatch({ type: 'addNode', componentType: 'redis', position: { x: 0, y: 0 }, host: 'new' }).ok,
    ).toBe(false);
    expect(sim.getState().nodes.size).toBe(0);
    expect(sim.dispatch({ type: 'setVmSize', vmId: 'vm-1', size: '8c-32g' }).ok).toBe(false);
    expect(sim.dispatch({ type: 'setVmSize', vmId: 'vm-1', size: '2c-8g' }).ok).toBe(true);
    // Repairing a dead VM is always allowed.
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-2', up: false });
    expect(sim.dispatch({ type: 'setVmUp', vmId: 'vm-2', up: true }).ok).toBe(true);
    giveMoney(sim, 0);
    expect(sim.dispatch({ type: 'createVm' }).ok).toBe(true);
  });

  it('always allows one smallest VM below the limit, so the player can recover (D169)', () => {
    const sim = world(emptyScenario);
    giveMoney(sim, -50);
    expect(sim.dispatch({ type: 'createVm' }).ok).toBe(true);
    expect(sim.dispatch({ type: 'createVm' }).ok).toBe(false);
  });

  it('lets the player start a stopped VM again, but not make room for a new one (D188)', () => {
    const sim = vmsOnly(['1c-2g']);
    giveMoney(sim, -50);
    sim.dispatch({ type: 'stopVm', vmId: 'vm-1' });
    expect(sim.dispatch({ type: 'createVm' }).ok).toBe(false);
    expect(sim.dispatch({ type: 'setVmUp', vmId: 'vm-1', up: true }).ok).toBe(true);
  });

  it('at the limit, the provider leaves alone what the player stopped (D188)', () => {
    const sim = vmsOnly(['1c-2g', '4c-16g', '2c-8g']);
    sim.dispatch({ type: 'stopVm', vmId: 'vm-2' });
    giveMoney(sim, -config.debtLimit);
    run(sim, 2);
    expect(nextProviderStop(sim.getState())?.id).toBe('vm-3');
    run(sim, 11);
    expect(sim.getState().vms.get('vm-2')).toMatchObject({ stopped: true });
    expect(sim.getState().vms.get('vm-2')?.suspended).toBeUndefined();
  });

  it('at the limit, the provider stops the most expensive VMs one by one', () => {
    const sim = vmsOnly(['1c-2g', '4c-16g', '2c-8g']);
    giveMoney(sim, -config.debtLimit);
    const suspended = () => [...sim.getState().vms.values()].filter((vm) => vm.suspended).map((vm) => vm.id);
    run(sim, 2);
    expect(nextProviderStop(sim.getState())?.id).toBe('vm-2');
    expect(suspended()).toEqual([]);
    run(sim, config.providerStopSeconds + 1);
    expect(suspended()).toEqual(['vm-2']);
    run(sim, config.providerStopSeconds);
    expect(suspended()).toEqual(['vm-2', 'vm-3']);
    expect(sim.getState().vms.get('vm-1')?.up).toBe(true);
    // The debt stops growing at the limit.
    expect(money(sim)).toBe(-config.debtLimit);
    expect(serverCostPerMinute(sim.getState())).toBe(10);
  });

  it('then the last one, and the game is over: the world stands still (D206)', () => {
    const sim = vmsOnly(['1c-2g', '1c-2g']);
    giveMoney(sim, -config.debtLimit);
    run(sim, config.providerStopSeconds + 2);
    expect(isGameOver(sim.getState())).toBe(false);
    run(sim, config.providerStopSeconds + 2);
    expect([...sim.getState().vms.values()].every((vm) => vm.suspended)).toBe(true);
    expect(isGameOver(sim.getState())).toBe(true);
    const { time } = sim.getState();
    run(sim, 30);
    expect(sim.getState().time).toBe(time);
    // It comes back lost from a save, and another world plays on.
    const parsed = parseSave(JSON.stringify(sim.save()));
    const other = world(emptyScenario);
    if (parsed.ok) other.dispatch({ type: 'loadSave', save: parsed.save });
    expect(isGameOver(other.getState())).toBe(true);
    other.dispatch({ type: 'loadSave', save: world().save() });
    expect(isGameOver(other.getState())).toBe(false);
    run(other, 1);
    expect(other.getState().time).toBeGreaterThan(0.9);
  });

  it('is over neither with every VM stopped before the limit, nor at the limit with one that crashed (D206)', () => {
    const sim = vmsOnly(['1c-2g']);
    giveMoney(sim, -config.debtLimit);
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-1', up: false });
    expect(isGameOver(sim.getState())).toBe(false);
    giveMoney(sim, -config.debtLimit + 1);
    sim.dispatch({ type: 'stopVm', vmId: 'vm-1' });
    run(sim, 5);
    expect(isGameOver(sim.getState())).toBe(false);
  });

  it('stops nothing while the income covers the bill', () => {
    const sim = world();
    runUntilStarted(sim);
    setUsers(sim, 900);
    run(sim, 30);
    giveMoney(sim, -config.debtLimit);
    run(sim, 60);
    expect([...sim.getState().vms.values()].some((vm) => vm.suspended)).toBe(false);
    expect(money(sim)).toBeGreaterThan(-config.debtLimit);
  });

  it('a stopped VM costs nothing and starts again only out of debt, not by Auto reboot', () => {
    const sim = vmsOnly(['2c-8g', '1c-2g']);
    giveTechPoints(sim);
    sim.dispatch({ type: 'unlockTech', techId: 'vmAutoReboot' });
    giveMoney(sim, -config.debtLimit);
    run(sim, 60);
    const vm = () => sim.getState().vms.get('vm-1');
    expect(vm()).toMatchObject({ suspended: true, up: false });
    expect(vm()?.autoReboot).toBeUndefined();
    expect(sim.dispatch({ type: 'setVmUp', vmId: 'vm-1', up: true }).ok).toBe(false);
    giveMoney(sim, 1);
    expect(sim.dispatch({ type: 'setVmUp', vmId: 'vm-1', up: true }).ok).toBe(true);
    expect(vm()?.suspended).toBeUndefined();
  });

  it('can be climbed out of from the limit, with one small VM running the app and its database', () => {
    const base = ladderStage1;
    const sim = world({
      ...base,
      vms: [{ id: 'only', position: { x: 0, y: 0 } }],
      nodes: base.nodes.map((node) =>
        node.type === 'website' ? { ...node, users: 500 } : { ...node, vm: 'only' },
      ),
    });
    runUntilStarted(sim);
    giveMoney(sim, -config.debtLimit);
    run(sim, 180);
    expect(money(sim)).toBeGreaterThan(-config.debtLimit + 10);
  });
});

describe('money in a world and a save', () => {
  it('a new world starts with some, and the starting world makes a profit', () => {
    const sim = world(starterScenario);
    expect(money(sim)).toBe(config.start);
    runUntilStarted(sim);
    run(sim, 180);
    expect(incomePerMinute(sim.getState())).toBeGreaterThan(serverCostPerMinute(sim.getState()));
    expect([...sim.getState().vms.values()].some((vm) => vm.suspended)).toBe(false);
  });

  it('comes back, and older saves get the starting money', () => {
    const sim = world();
    giveMoney(sim, -12);
    const text = JSON.stringify(sim.save());
    const parsed = parseSave(text);
    const other = world(emptyScenario);
    if (parsed.ok) other.dispatch({ type: 'loadSave', save: parsed.save });
    expect(money(other)).toBe(-12);
    const old = JSON.parse(text) as { world: Record<string, unknown> };
    delete old.world.money;
    delete old.world.providerStopIn;
    const parsedOld = parseSave(JSON.stringify(old));
    if (!parsedOld.ok) throw new Error(parsedOld.error);
    expect(parsedOld.save.world).toMatchObject({ money: config.start, providerStopIn: null });
  });
});
