import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { encodeHistory, parseHistory } from '../historySave';
import { ladderStage1 } from '../scenarios/ladder';
import { emptyScenario } from '../scenarios/starter';
import { Simulation } from '../simulation';
import { giveMoney, run, runUntilStarted, starterSim } from '../testing';
import type { BillingSample } from '../types';
import { costTypes } from './billing';
import { serverCostPerMinute } from './money';

const samplesOf = (sim: Simulation) => sim.getState().billing.samples;
const total = (sim: Simulation, group: 'vms' | 'types' | 'income' | 'bonuses') =>
  samplesOf(sim).reduce(
    (sum, sample) => sum + Object.values(sample[group]).reduce<number>((a, b) => a + (b ?? 0), 0),
    0,
  );

describe('billing history (D180)', () => {
  it('adds up to what the balance did, bonuses included', () => {
    const sim = new Simulation({ seed: 1, scenario: ladderStage1 });
    runUntilStarted(sim);
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 750 });
    run(sim, 100);
    expect(total(sim, 'bonuses')).toBe(SIM_CONFIG.tech.milestones[0].money);
    const change = sim.getState().money - SIM_CONFIG.money.start;
    expect(total(sim, 'income') + total(sim, 'bonuses') - total(sim, 'vms')).toBeCloseTo(change, 6);
    expect(total(sim, 'types')).toBeCloseTo(total(sim, 'vms'), 6);
  });

  it('keeps one sample per 5 seconds, for the last 30 minutes', () => {
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    giveMoney(sim);
    sim.dispatch({ type: 'createVm' });
    run(sim, 32);
    const full = samplesOf(sim).slice(0, 6);
    expect(full.map((sample) => sample.start)).toEqual([0, 5, 10, 15, 20, 25]);
    for (const sample of full) {
      expect(sample.seconds).toBeCloseTo(5, 5);
      expect(sample.vms['vm-1']).toBeCloseTo((serverCostPerMinute(sim.getState()) / 60) * 5, 5);
    }
    run(sim, SIM_CONFIG.historySeconds);
    expect(samplesOf(sim).length).toBe(SIM_CONFIG.historySeconds / SIM_CONFIG.billing.sampleSeconds);
  });

  it('counts a VM for what it runs, in equal parts, and an empty one apart', () => {
    const sim = starterSim();
    const state = sim.getState();
    expect([...costTypes(state, { id: 'vm-app-1' })]).toEqual([['appServer', 1]]);
    expect([...costTypes(state, { id: 'vm-app-3' })]).toEqual([
      ['appServer', 0.5],
      ['redis', 0.5],
    ]);
    expect([...costTypes(state, { id: 'vm-db' })]).toEqual([['postgres', 1]]);
    sim.dispatch({ type: 'createVm' });
    const empty = [...state.vms.values()].at(-1);
    expect(empty && [...costTypes(state, empty)]).toEqual([['empty', 1]]);
  });

  it('keeps a deleted VM and its name in the past', () => {
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    sim.dispatch({ type: 'createVm' });
    sim.dispatch({ type: 'renameVm', vmId: 'vm-1', name: 'old-one' });
    run(sim, 12);
    sim.dispatch({ type: 'removeVm', vmId: 'vm-1' });
    run(sim, 12);
    expect(samplesOf(sim)[0]?.vms['vm-1']).toBeGreaterThan(0);
    expect(samplesOf(sim).at(-1)?.vms['vm-1']).toBeUndefined();
    expect(sim.getState().billing.names['vm-1']).toBe('old-one');
  });

  it('comes back after a reload with the graphs, small, and starts over in a new world', () => {
    const sim = starterSim();
    run(sim, 120);
    const text = JSON.stringify(encodeHistory(sim.getState()));
    const history = parseHistory(text);
    const next = new Simulation({ seed: 1, scenario: emptyScenario });
    next.dispatch({ type: 'loadSave', save: sim.save() });
    expect(samplesOf(next)).toEqual([]);
    if (history) next.dispatch({ type: 'restoreHistory', history });
    const strip = (sample: BillingSample) => sample.start;
    expect(samplesOf(next).map(strip)).toEqual(samplesOf(sim).map(strip));
    expect(total(next, 'vms')).toBeCloseTo(total(sim, 'vms'), 0);
    expect(total(next, 'income')).toBeCloseTo(total(sim, 'income'), 0);
    expect(next.getState().billing.names).toEqual(sim.getState().billing.names);
    expect(JSON.stringify(history?.billing).length).toBeLessThan(5000);
    next.dispatch({ type: 'loadScenario', scenario: emptyScenario });
    expect(next.getState().billing).toEqual({ samples: [], names: {} });
  });

  it('notes the balance at the end of each sample, back after a reload (D184)', () => {
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    sim.dispatch({ type: 'createVm' });
    run(sim, 12);
    // One $10 VM: 5 s cost $0.83.
    expect(samplesOf(sim)[0]?.balance).toBeCloseTo(SIM_CONFIG.money.start - (10 / 60) * 5, 5);
    expect(samplesOf(sim).at(-1)?.balance).toBe(sim.getState().money);
    // At the debt limit the balance is held.
    giveMoney(sim, -SIM_CONFIG.money.debtLimit);
    run(sim, 8);
    expect(samplesOf(sim).at(-1)?.balance).toBe(-SIM_CONFIG.money.debtLimit);

    const saved = JSON.parse(JSON.stringify(encodeHistory(sim.getState()))) as {
      billing: { balances?: unknown };
    };
    const last = () => {
      const next = new Simulation({ seed: 1, scenario: emptyScenario });
      next.dispatch({ type: 'loadSave', save: sim.save() });
      const history = parseHistory(JSON.stringify(saved));
      if (history) next.dispatch({ type: 'restoreHistory', history });
      return samplesOf(next).at(-1);
    };
    expect(last()?.balance).toBe(-SIM_CONFIG.money.debtLimit);
    delete saved.billing.balances;
    expect(last()?.balance).toBeNull();
  });

  it('history from before it still loads, and a damaged bill is refused', () => {
    const sim = starterSim();
    run(sim, 20);
    const history = JSON.parse(JSON.stringify(encodeHistory(sim.getState()))) as Record<string, unknown>;
    expect(parseHistory(JSON.stringify({ ...history, billing: undefined }))).not.toBeNull();
    expect(parseHistory(JSON.stringify({ ...history, billing: { starts: [1] } }))).toBeNull();
  });
});
