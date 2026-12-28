import type { DeepReadonly, NodeId, SimState } from '../types';

/** Requests a website had over its last seconds, summed over one sample a second (D142). */
export interface WebsiteTraffic {
  readonly served: number;
  readonly total: number;
  readonly samples: number;
}

/**
 * Exact up to `history.requestsFineSeconds` back: older samples are merged into peaks (D146), which would
 * count failures too high.
 */
export function websiteTraffic(
  state: DeepReadonly<Pick<SimState, 'time' | 'latencyHistory'>>,
  websiteId: NodeId,
  seconds: number,
): WebsiteTraffic {
  const from = state.time - seconds;
  const history = state.latencyHistory.get(websiteId) ?? [];
  let served = 0;
  let failed = 0;
  let samples = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const sample = history[i];
    if (!sample || sample.time < from) break;
    served += sample.servedPerSecond;
    failed += sample.failedPerSecond;
    samples++;
  }
  return { served, total: served + failed, samples };
}
