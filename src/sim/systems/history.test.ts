import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { HISTORY_POINTS } from '../testing';
import { appendKept } from './metrics';

interface Point {
  readonly time: number;
  readonly value: number | null;
}

/** A history fed one point per second from 1 s to `seconds`, with a value from `valueAt`. */
function fed(seconds: number, valueAt: (time: number) => number | null = () => 1): Point[] {
  let list: Point[] | undefined;
  for (let time = 1; time <= seconds; time++) list = appendKept(list, { time, value: valueAt(time) });
  return list ?? [];
}

describe('graph history (D146)', () => {
  it('keeps one point per second for the last 2 minutes, then one per 5 s', () => {
    const list = fed(400);
    const fine = list.filter((point) => point.time > 400 - SIM_CONFIG.history.fineSeconds);
    expect(fine.length).toBe(SIM_CONFIG.history.fineSeconds);
    // The newest coarse point is still filling its 5 s period.
    const coarse = list.filter((point) => point.time <= 400 - SIM_CONFIG.history.fineSeconds).slice(0, -1);
    const gaps = coarse.slice(1).map((point, i) => point.time - (coarse[i]?.time ?? 0));
    expect(gaps.every((gap) => gap === SIM_CONFIG.history.coarseSeconds)).toBe(true);
  });

  it("keeps each coarse point's peak, and a gap if any second was down", () => {
    const list = fed(400, (time) => (time === 102 ? 9 : time === 203 ? null : 1));
    expect(list.find((point) => point.time === 104)?.value).toBe(9);
    expect(list.find((point) => point.time === 204)?.value).toBeNull();
    expect(list.find((point) => point.time === 209)?.value).toBe(1);
  });

  it('drops what is older than 30 minutes', () => {
    const list = fed(SIM_CONFIG.historySeconds + 100);
    expect(list[0]?.time).toBeGreaterThan(100);
    expect(Math.abs(list.length - HISTORY_POINTS)).toBeLessThanOrEqual(1);
  });
});
