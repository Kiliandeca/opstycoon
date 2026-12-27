import { describe, expect, it } from 'vitest';
import type { LatencySample, SimState } from '../../sim';
import { starterSim } from '../../sim/testing';
import { presentUserTrend } from './usersPresenter';

/** The trend of a website with these users, whose last second had these requests. */
function trend(users: number, served: number, failed: number, release = 0) {
  const state = starterSim().getState() as SimState;
  const sample = { time: state.time, servedPerSecond: served, failedPerSecond: failed };
  if (served + failed > 0) state.latencyHistory.set('website', [sample as LatencySample]);
  return presentUserTrend(state, { id: 'website', users, release });
}

describe('user trend (D182)', () => {
  it('says how many users come or go, and why', () => {
    expect(trend(1000, 10, 0)).toEqual({ text: '+60 users a minute', losing: false });
    expect(trend(2000, 9, 1)).toEqual({
      text: '−50 users a minute: 10% of its requests fail',
      losing: true,
    });
  });

  it('says when it is behind its releases (D185)', () => {
    expect(trend(1000, 10, 0, 1)).toEqual({ text: '+30 users a minute: 1 release behind', losing: false });
    expect(trend(1000, 10, 0, 2)).toEqual({ text: 'No new users: 2 releases behind', losing: true });
    expect(trend(1000, 10, 0, 5)).toEqual({ text: '−30 users a minute: 5 releases behind', losing: true });
  });

  it('explains when nothing changes', () => {
    expect(trend(1000, 0, 0).text).toMatch(/^No request yet/);
    expect(trend(20000, 10, 0).text).toMatch(/^As many users/);
    expect(trend(500, 0, 10)).toEqual({
      text: 'Only its loyal users are left: 100% of its requests fail',
      losing: true,
    });
  });
});
