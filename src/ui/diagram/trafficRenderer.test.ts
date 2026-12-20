import { describe, expect, it } from 'vitest';
import { SIM_CONFIG, type Outcome, type ReadonlySimState } from '../../sim';
import { ladderStage1 } from '../../sim/scenarios/ladder';
import { starterScenario } from '../../sim/scenarios/starter';
import { run, TEST_SEED, testSimulation } from '../../sim/testing';
import {
  FAILURE_PULSE_MIN_INTERVAL,
  GAUGE_SHOW_AT,
  GAUGE_WIDTH,
  gaugeAt,
  lineGauges,
  holdBars,
  PRESSURE_MIN_SHOW_MS,
  PRESSURE_INSET,
  PRESSURE_REFRESH_MS,
  pressureBarAt,
  pressureBarPlace,
  pressureBars,
  selectFailurePulses,
} from './trafficRenderer';
import { NODE_HEIGHT, NODE_WIDTH } from './geometry';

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

describe('CPU pressure bars (D166)', () => {
  it('draws a bar under a starved component, filled by the share it gets, and none once it recovers', () => {
    const sim = testSimulation({ seed: TEST_SEED, scenario: ladderStage1 });
    run(sim, 10);
    expect(pressureBars(sim.getState())).toEqual([]);
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 3000 });
    sim.dispatch({ type: 'setHost', nodeId: 'pg-1', vmId: 'vm-app-1' });
    run(sim, 40);
    const bar = pressureBars(sim.getState()).find((candidate) => candidate.nodeId === 'app-1');
    const app = sim.getState().nodes.get('app-1');
    expect(bar).toMatchObject({
      width: NODE_WIDTH - PRESSURE_INSET,
      x: (app?.position.x ?? 0) + PRESSURE_INSET,
    });
    expect(bar?.y).toBeGreaterThan((app?.position.y ?? 0) + NODE_HEIGHT);
    expect(bar?.share).toBeGreaterThan(0);
    expect(bar?.share).toBeLessThanOrEqual(1);
    // Hovering it finds it, with a few pixels of slack.
    if (bar) expect(pressureBarAt([bar], { x: bar.x + 10, y: bar.y - 2 }, 1)?.pressureOf).toBe('app-1');
    expect(pressureBarAt(bar ? [bar] : [], { x: 0, y: 0 }, 1)).toBeUndefined();

    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 100 });
    run(sim, 60);
    expect(pressureBars(sim.getState()).find((candidate) => candidate.nodeId === 'app-1')).toBeUndefined();
  });
});

describe('CPU pressure bar refresh (D166)', () => {
  const bar = { nodeId: 'app-1', pressureOf: 'app-1', x: 0, y: 0, width: 100, share: 0.6 };
  const here = () => ({ x: 0, y: 0, width: 100 });

  it('holds the drawn share for the refresh interval, then takes the latest', () => {
    const shown = new Map();
    expect(holdBars(shown, [bar], 1000, here)[0]?.share).toBe(0.6);
    expect(holdBars(shown, [{ ...bar, share: 0.3 }], 1000 + PRESSURE_REFRESH_MS - 1, here)[0]?.share).toBe(
      0.6,
    );
    expect(holdBars(shown, [{ ...bar, share: 0.3 }], 1000 + PRESSURE_REFRESH_MS, here)[0]?.share).toBe(0.3);
  });

  it('keeps a bar that stops starving until it has shown for the minimum time', () => {
    const shown = new Map();
    holdBars(shown, [bar], 1000, here);
    expect(holdBars(shown, [], 1000 + PRESSURE_MIN_SHOW_MS - 1, here)).toHaveLength(1);
    expect(holdBars(shown, [], 1000 + PRESSURE_MIN_SHOW_MS, here)).toEqual([]);
    // Showing again starts a new minimum time.
    holdBars(shown, [bar], 5000, here);
    expect(holdBars(shown, [], 5001, here)).toHaveLength(1);
  });

  it('drops a held bar at once when its box is no longer drawn, and follows it when it moves', () => {
    const shown = new Map();
    holdBars(shown, [bar], 1000, here);
    const moved = holdBars(shown, [], 1100, () => ({ x: 50, y: 60, width: 100 }));
    expect(moved[0]).toMatchObject({ x: 50, y: 60 });
    expect(holdBars(shown, [], 1200, () => undefined)).toEqual([]);
  });

  it('finds no place for a node once it is grouped into a collapsed stack', () => {
    const sim = testSimulation({ seed: TEST_SEED, scenario: starterScenario });
    const pg = sim.getState().nodes.get('pg-1');
    expect(pressureBarPlace(sim.getState(), 'pg-1')).toEqual({
      x: (pg?.position.x ?? 0) + PRESSURE_INSET,
      y: (pg?.position.y ?? 0) + NODE_HEIGHT + 4,
      width: NODE_WIDTH - PRESSURE_INSET,
    });
    sim.dispatch({ type: 'group', items: ['pg-1', 'pg-2'] });
    expect(pressureBarPlace(sim.getState(), 'pg-1')).toBeUndefined();
    expect(pressureBarPlace(sim.getState(), 'no-such-node')).toBeUndefined();
  });
});

describe('collapsed groups (D166)', () => {
  it('counts the starving members and the members with a half-full line', () => {
    const sim = testSimulation({ seed: TEST_SEED, scenario: starterScenario });
    sim.dispatch({ type: 'group', items: ['app-1', 'app-2', 'app-3'] });
    const groupId = [...sim.getState().groups.keys()][0] ?? '';
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 20000 });
    sim.dispatch({ type: 'setHost', nodeId: 'pg-1', vmId: 'vm-app-1' });
    run(sim, 40);
    const state = sim.getState();
    const bar = pressureBars(state).find((candidate) => candidate.nodeId === groupId);
    expect(bar?.group?.members).toBe(3);
    expect(bar?.group?.affected).toBeGreaterThanOrEqual(1);
    const gauge = lineGauges(state).find((candidate) => candidate.nodeId === groupId);
    expect(gauge?.group?.members).toBe(3);
    expect(gauge?.group?.affected).toBeGreaterThanOrEqual(1);
    // A node drawn as itself has no count.
    expect(pressureBars(state).every((candidate) => candidate.nodeId === groupId || !candidate.group)).toBe(
      true,
    );
  });
});
