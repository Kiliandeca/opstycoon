import { describe, expect, it } from 'vitest';
import { SIM_CONFIG, type Outcome, type ReadonlySimState } from '../../sim';
import { ladderStage1 } from '../../sim/scenarios/ladder';
import { run, TEST_SEED, testSimulation } from '../../sim/testing';
import {
  FAILURE_PULSE_MIN_INTERVAL,
  GAUGE_SHOW_AT,
  GAUGE_WIDTH,
  gaugeAt,
  lineGauges,
  selectFailurePulses,
} from './trafficRenderer';

const failure = (nodeId: string, time: number, packetId: number): Outcome => ({
  packetId,
  nodeId,
  kind: 'read',
  result: 'failed',
  reason: 'nodeDown',
  time,
});

const stateAt = (time: number, outcomes: Outcome[]) =>
  ({ time, outcomes, groups: new Map(), nodes: new Map(), revision: time }) as unknown as ReadonlySimState;

describe('failure pulses', () => {
  it('caps rings per node even when hundreds of requests fail', () => {
    const now = 10;
    // 500 failures per second at the same node, over the whole outcome lifetime.
    const outcomes = Array.from({ length: 300 }, (_, i) =>
      failure('app-1', now - (i / 300) * 0.6, i),
    ).reverse();
    const { rings, newest } = selectFailurePulses(stateAt(now, outcomes));
    const maxRings = Math.ceil(SIM_CONFIG.outcomeTtlSeconds / FAILURE_PULSE_MIN_INTERVAL) + 1;
    expect(rings.get('app-1')?.length).toBeLessThanOrEqual(maxRings);
    expect(rings.get('app-1')?.length).toBeGreaterThanOrEqual(maxRings - 1);
    expect(newest.get('app-1')).toBe(0);
  });

  it('draws every failure when they are rare, and keeps nodes separate', () => {
    const outcomes = [failure('a', 9.5, 1), failure('b', 9.55, 2), failure('a', 9.8, 3)];
    const { rings } = selectFailurePulses(stateAt(10, outcomes));
    expect(rings.get('a')).toHaveLength(2);
    expect(rings.get('b')).toHaveLength(1);
  });

  it('keeps the same rings when older outcomes are pruned', () => {
    const outcomes = Array.from({ length: 60 }, (_, i) => failure('a', 9.4 + i * 0.01, i));
    const before = selectFailurePulses(stateAt(10, outcomes)).rings.get('a') ?? [];
    const after = selectFailurePulses(stateAt(10, outcomes.slice(5))).rings.get('a') ?? [];
    expect(after).toEqual(before.filter((age) => age <= (10 - 9.45) / SIM_CONFIG.outcomeTtlSeconds));
  });
});

describe('line gauges (D134)', () => {
  it('fills a full line to the top and flashes where requests are refused', () => {
    const sim = testSimulation({ seed: TEST_SEED, scenario: ladderStage1 });
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 4000 });
    run(sim, 10);
    const state = sim.getState();
    const gauges = lineGauges(state);
    const app = gauges.find((gauge) => gauge.nodeId === 'app-1');
    expect(app?.fill).toBeGreaterThan(0.95);
    expect(app?.refusedAge).toBeDefined();
    // At the app's inputs: just left of its box.
    const position = state.nodes.get('app-1')?.position;
    expect(app && position && app.x < position.x && app.x > position.x - 20).toBe(true);
    // Postgres keeps up: no gauge, or an almost empty one.
    expect(gauges.find((gauge) => gauge.nodeId === 'pg-1')?.fill ?? 0).toBeLessThan(0.1);
  });

  it('shows a line only once it is almost full', () => {
    const sim = testSimulation({ seed: TEST_SEED, scenario: ladderStage1 });
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 4000 });
    // The app's line grows by about 20 requests a second, up to its 100.
    run(sim, 2);
    const filling = sim.getState().queues.get('app-1')?.length ?? 0;
    expect(filling).toBeGreaterThan(10);
    expect(filling).toBeLessThan(GAUGE_SHOW_AT * 100);
    expect(lineGauges(sim.getState())).toEqual([]);
    run(sim, 3);
    expect(lineGauges(sim.getState()).find((gauge) => gauge.nodeId === 'app-1')?.fill).toBeGreaterThanOrEqual(
      GAUGE_SHOW_AT,
    );
  });

  it('draws nothing when no component has a line', () => {
    const sim = testSimulation({ seed: TEST_SEED, scenario: ladderStage1 });
    expect(lineGauges(sim.getState())).toEqual([]);
  });

  it('finds the gauge under the pointer, with a little slack around it (D154)', () => {
    const sim = testSimulation({ seed: TEST_SEED, scenario: ladderStage1 });
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 4000 });
    run(sim, 10);
    const gauges = lineGauges(sim.getState());
    const app = gauges.find((gauge) => gauge.nodeId === 'app-1');
    if (!app) throw new Error('no gauge at app-1');
    expect(app.lineOf).toBe('app-1');
    const middle = { x: app.x + GAUGE_WIDTH / 2, y: app.y + app.height / 2 };
    expect(gaugeAt(gauges, middle, 1)).toBe(app);
    // 3 px left of it still counts; 10 px doesn't. Zoomed out, the slack covers more of the diagram.
    expect(gaugeAt(gauges, { x: app.x - 3, y: middle.y }, 1)).toBe(app);
    expect(gaugeAt(gauges, { x: app.x - 10, y: middle.y }, 1)).toBeUndefined();
    expect(gaugeAt(gauges, { x: app.x - 10, y: middle.y }, 0.25)).toBe(app);
    expect(gaugeAt(gauges, { x: app.x, y: app.y + app.height + 10 }, 1)).toBeUndefined();
  });
});
