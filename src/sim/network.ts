import { SIM_CONFIG } from './config';
import type { DeepReadonly, NodeId, SimState } from './types';

/**
 * The real network time of one hop (D101, D150): nothing between two components on the same VM,
 * which talk over loopback (tens of microseconds, research/network-latency.md), and
 * `latency.networkHopSeconds` between VMs, or to and from a website (its users are outside).
 */
export function hopNetworkSeconds(state: DeepReadonly<SimState>, from: NodeId, to: NodeId): number {
  const a = state.nodes.get(from)?.vmId ?? null;
  const b = state.nodes.get(to)?.vmId ?? null;
  return a !== null && a === b ? 0 : SIM_CONFIG.latency.networkHopSeconds;
}
