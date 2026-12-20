/** Graph points after bucketing: one time per bucket and each line's value there. */
export interface Buckets {
  readonly times: number[];
  readonly lines: (number | null)[][];
}

/**
 * Fold samples into at most `count` buckets across the last `span` seconds, each keeping its
 * latest time and each line's peak (D146): at 30 minutes several seconds share a pixel, and the
 * peak keeps a short spike visible. A bucket where a line has no value (down) keeps a gap. Samples
 * older than the span are left out.
 */
export function peakBuckets(
  times: readonly number[],
  lines: readonly (readonly (number | null)[])[],
  now: number,
  span: number,
  count: number,
): Buckets {
  const result: Buckets = { times: [], lines: lines.map(() => []) };
  let current = -1;
  times.forEach((time, index) => {
    if (now - time > span) return;
    const bucket = Math.min(count - 1, Math.floor(((time - (now - span)) / span) * count));
    if (bucket !== current) {
      current = bucket;
      result.times.push(time);
      lines.forEach((line, i) => result.lines[i]?.push(line[index] ?? null));
      return;
    }
    result.times[result.times.length - 1] = time;
    lines.forEach((line, i) => {
      const values = result.lines[i];
      const value = line[index] ?? null;
      if (!values) return;
      const last = values[values.length - 1] ?? null;
      values[values.length - 1] = last === null || value === null ? null : Math.max(last, value);
    });
  });
  return result;
}
