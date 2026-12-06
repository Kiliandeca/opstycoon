import { markChanged } from '../changes';
import { SIM_CONFIG } from '../config';
import type { NodeMetrics, SimState } from '../types';

/** Turn the window counters into per-second rates once per metrics window. */
export function updateMetrics(state: SimState, dt: number): void {
  const window = state.metricsWindow;
  window.elapsed += dt;
  if (window.elapsed < SIM_CONFIG.metricsWindowSeconds) return;

  const seconds = window.elapsed;
  for (const node of state.nodes.values()) {
    const next: NodeMetrics = {
      servedPerSecond: node.counters.served / seconds,
      failedPerSecond: node.counters.failed / seconds,
      forwardedPerSecond: node.counters.forwarded / seconds,
    };
    if (!sameMetrics(node.metrics, next)) {
      node.metrics = next;
      markChanged(state, node);
    }
    node.counters = { served: 0, failed: 0, forwarded: 0 };
  }

  const edgeRates = new Map<string, number>();
  for (const [edgeId, count] of state.edgeCounters) edgeRates.set(edgeId, count / seconds);
  state.edgeRates = edgeRates;
  state.edgeCounters = new Map();

  state.metrics = { servedPerSecond: window.served / seconds, failedPerSecond: window.failed / seconds };
  state.metricsWindow = { elapsed: 0, served: 0, failed: 0 };
  markChanged(state);
}

const sameMetrics = (a: NodeMetrics, b: NodeMetrics): boolean =>
  a.servedPerSecond === b.servedPerSecond &&
  a.failedPerSecond === b.failedPerSecond &&
  a.forwardedPerSecond === b.forwardedPerSecond;
