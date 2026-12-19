import { describe, expect, it } from 'vitest';
import { formatLine } from './linePresenter';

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
