/** The index of the sample nearest to a time, or null when there are none (D144). */
export function nearestSample(times: readonly number[], time: number): number | null {
  let nearest: number | null = null;
  times.forEach((sampleTime, i) => {
    const best = nearest === null ? undefined : times[nearest];
    if (best === undefined || Math.abs(sampleTime - time) < Math.abs(best - time)) nearest = i;
  });
  return nearest;
}

/** How long ago a sample was, as the readout says it: "now", "42 s ago", "25 min ago". */
export function agoText(seconds: number): string {
  const rounded = Math.round(seconds);
  if (rounded <= 1) return 'now';
  return rounded < 120 ? `${rounded} s ago` : `${Math.round(rounded / 60)} min ago`;
}
