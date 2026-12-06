import { describe, expect, it } from 'vitest';
import { SIM_CONFIG, type Outcome, type ReadonlySimState } from '../../sim';
import { FAILURE_PULSE_MIN_INTERVAL, selectFailurePulses } from './trafficRenderer';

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
