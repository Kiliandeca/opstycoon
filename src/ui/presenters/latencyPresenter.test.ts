import { describe, expect, it } from 'vitest';
import { formatLatency, latencySummary } from './latencyPresenter';

describe('latency text (D101)', () => {
  it('reads in ms below a second, in seconds above', () => {
    expect(formatLatency(null)).toBe('–');
    expect(formatLatency(0.1144)).toBe('114 ms');
    expect(formatLatency(5.24)).toBe('5.2 s');
    expect(formatLatency(24.6)).toBe('25 s');
  });

  it('shows p50 then p95, or a dash when nothing was served', () => {
    const sample = {
      time: 1,
      p50Seconds: 0.114,
      p95Seconds: 0.154,
      servedPerSecond: 5,
      failedPerSecond: 0,
      users: 500,
    };
    expect(latencySummary(sample)).toBe('114 ms · p95 154 ms');
    expect(latencySummary({ ...sample, p50Seconds: null, p95Seconds: null })).toBe('–');
    expect(latencySummary(undefined)).toBe('–');
  });
});
