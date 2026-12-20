import type { ReadonlySimState, LatencySample } from '../../sim';

/** A latency as an engineer reads it: "114 ms", "5.2 s"; "–" when nothing was served. */
export function formatLatency(seconds: number | null): string {
  if (seconds === null) return '–';
  if (seconds < 1) return `${Math.round(seconds * 1000)} ms`;
  return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
}

/** A website's latency now, for its Overview: "114 ms · p95 154 ms" (D101). */
export function latencySummary(sample: LatencySample | undefined): string {
  if (!sample || sample.p50Seconds === null) return '–';
  return `${formatLatency(sample.p50Seconds)} · p95 ${formatLatency(sample.p95Seconds)}`;
}

/** A website's latest sample: its latency over the last seconds and its throughput. */
export const latestLatencySample = (state: ReadonlySimState, websiteId: string): LatencySample | undefined =>
  state.latencyHistory.get(websiteId)?.at(-1);
