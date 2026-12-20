import { describe, expect, it } from 'vitest';
import { peakBuckets } from './graphBuckets';

describe('graph buckets (D146)', () => {
  it('keeps every sample when each has its own bucket', () => {
    const result = peakBuckets([1, 2, 3], [[5, 6, 7]], 3, 120, 240);
    expect(result).toEqual({ times: [1, 2, 3], lines: [[5, 6, 7]] });
  });

  it("keeps each bucket's peak, so a short spike shows", () => {
    // 10 samples over 10 s into 2 buckets.
    const times = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const values = [1, 1, 9, 1, 1, 2, 2, 2, 2, 2];
    const result = peakBuckets(times, [values], 10, 10, 2);
    expect(result.lines[0]).toEqual([9, 2]);
    expect(result.times).toEqual([4, 10]);
  });

  it('leaves out samples older than the span and keeps gaps', () => {
    const result = peakBuckets([1, 50, 51], [[3, null, 4]], 51, 10, 20);
    expect(result.times).toEqual([50, 51]);
    expect(result.lines[0]).toEqual([null, 4]);
  });
});
