import { describe, expect, it } from 'vitest';
import { Simulation } from '../../sim';
import { ladderStage1 } from '../../sim/scenarios/ladder';
import { run, TEST_SEED } from '../../sim/testing';
import { formatLine, gaugeTooltip } from './linePresenter';

describe('waiting line text (D130)', () => {
  it('shows the count against the limit, and the oldest wait when not empty', () => {
    expect(formatLine({ pool: 'line', waiting: 0, limit: 100, oldestSeconds: 0 })).toBe('0 / 100');
    expect(formatLine({ pool: 'line', waiting: 87, limit: 100, oldestSeconds: 4.26 })).toBe(
      '87 / 100 · oldest 4.3 s',
    );
  });

  it('flags a line whose oldest request is past the 30 s timeout', () => {
    expect(formatLine({ pool: 'search', waiting: 1200, limit: 10000, oldestSeconds: 41 })).toBe(
      '1,200 / 10,000 · oldest 41.0 s, timed out',
    );
  });
});

describe('waiting gauge tooltip (D154)', () => {
  it('names the line and gives its count against the limit', () => {
    const sim = new Simulation({ seed: TEST_SEED, scenario: ladderStage1 });
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: 4000 });
    run(sim, 10);
    const waiting = sim.getState().queues.get('app-1')?.length ?? 0;
    expect(waiting).toBeGreaterThan(50);
    expect(gaugeTooltip(sim.getState(), 'app-1')).toBe(
      `Requests waiting: ${String(waiting).padStart(3, '\u2007')} / 100`,
    );
  });

  it('keeps the same length whatever the count, so the tooltip does not change size', () => {
    const sim = new Simulation({ seed: TEST_SEED, scenario: ladderStage1 });
    const lengths = new Set<number>();
    for (const users of [500, 4000]) {
      sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users });
      for (let second = 0; second < 8; second++) {
        run(sim, 1);
        lengths.add(gaugeTooltip(sim.getState(), 'app-1')?.length ?? 0);
      }
    }
    expect(lengths).toEqual(new Set(['Requests waiting: 100 / 100'.length]));
    expect(gaugeTooltip(sim.getState(), 'website')).toBeUndefined();
  });
});
