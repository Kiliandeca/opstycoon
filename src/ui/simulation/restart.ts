import type { Command, NodeId, VmId } from '../../sim';

/**
 * What a Restart button brings back (D116): a crashed component (restarted: it starts at once,
 * D109) or a down VM (rebooted: it boots, then everything on it starts).
 */
export type RestartTarget =
  | { readonly kind: 'node'; readonly id: NodeId }
  | { readonly kind: 'vm'; readonly id: VmId };

export function restartCommand(target: RestartTarget): Command {
  return target.kind === 'node'
    ? { type: 'setNodeUp', nodeId: target.id, up: true }
    : { type: 'setVmUp', vmId: target.id, up: true };
}

/** How long a node or VM flashes its outline green once it's back (D095, D116), in real time. */
export const RESTARTED_FLASH_MS = 1100;
