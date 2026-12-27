import { describe, expect, it } from 'vitest';
import { emptyScenario, Simulation, starterScenario } from '../../sim';
import { giveMoney, run, runUntilStarted } from '../../sim/testing';
import { cashScale, presentBilling, roundTop } from './billingPresenter';

const starter = (seconds: number) => {
  const sim = new Simulation({ seed: 1, scenario: starterScenario });
  runUntilStarted(sim);
  run(sim, seconds);
  return sim;
};

describe('billing tab (D180)', () => {
  it('groups costs by resource type, adding up to the bill', () => {
    const { costs, servers } = presentBilling(starter(130).getState(), 120, 'type');
    expect(costs.chart.series.map((line) => line.label)).toEqual([
      'Load balancers',
      'MySQL',
      'App servers',
      'Elasticsearch',
      'Postgres',
      'Redis',
    ]);
    // 8 app servers, one sharing its VM with Redis: 7.5 VMs of $10.
    expect(costs.rows[0]).toMatchObject({
      label: 'App servers',
      detail: '8 VMs',
      now: '$75/min',
      share: '42%',
    });
    expect(servers.now).toBe('$180 a minute now');
    expect(costs.chart.columns).toHaveLength(24);
    for (const column of costs.chart.columns) expect(column.total).toBeCloseTo(180, 5);
    expect(costs.chart.top).toBe(200);
  });

  it('groups them by resource: 7 with a color, the rest as others, all in the table', () => {
    const { costs } = presentBilling(starter(30).getState(), 120, 'resource');
    expect(costs.chart.series).toHaveLength(8);
    expect(costs.chart.series.at(-1)?.label).toBe('11 others');
    expect(costs.rows).toHaveLength(18);
    expect(costs.chart.columns.at(-1)?.total).toBeCloseTo(180, 5);
    // Before the world started there is nothing to show.
    expect(costs.chart.columns[0]?.values).toBeNull();
  });

  it('breaks income down per website, with nothing about servers', () => {
    const sim = starter(130);
    const { websites, income } = presentBilling(sim.getState(), 120, 'type');
    expect(websites.rows).toHaveLength(3);
    expect(websites.chart.series).toHaveLength(3);
    for (const row of websites.rows) expect(row.availability).toMatch(/% · ×/);
    expect(income.now).toMatch(/^\$\d+ a minute now$/);
  });

  it('draws the cash, with zero always on the scale (D184)', () => {
    const sim = starter(30);
    const { cash } = presentBilling(sim.getState(), 120, 'type');
    expect(cash.inDebt).toBe(false);
    expect(cash.chart.points).toHaveLength(24);
    expect(cash.chart.points[0]?.balance).toBeNull();
    expect(cash.chart.points.at(-1)?.balance).toBe(sim.getState().money);
    expect(cashScale([0, 1454])).toEqual({ top: 2000, bottom: 0 });
    expect(cashScale([-300, -20])).toEqual({ top: 0, bottom: -400 });
    expect(cashScale([5, -1000])).toEqual({ top: 200, bottom: -1000 });
    expect(cashScale([])).toEqual({ top: 10, bottom: 0 });
  });

  it('keeps a deleted server in the past', () => {
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    giveMoney(sim);
    sim.dispatch({ type: 'createVm' });
    run(sim, 12);
    sim.dispatch({ type: 'removeVm', vmId: 'vm-1' });
    run(sim, 12);
    expect(presentBilling(sim.getState(), 120, 'resource').costs.rows).toEqual([
      expect.objectContaining({ label: 'vm-1', detail: 'deleted', now: '$0/min', share: '–' }),
    ]);
    expect(presentBilling(sim.getState(), 120, 'type').costs.rows[0]?.label).toBe('Empty VMs');
  });

  it('shows an empty world without failing', () => {
    const view = presentBilling(
      new Simulation({ seed: 1, scenario: emptyScenario }).getState(),
      1800,
      'type',
    );
    expect(view.costs.rows).toEqual([]);
    expect(view.profit).toEqual({ total: '$0', now: '$0 a minute now', losing: false });
  });

  it('rounds the scale up', () => {
    expect([3, 10, 11, 180, 230, 410, 501].map(roundTop)).toEqual([10, 10, 20, 200, 400, 500, 1000]);
  });
});
