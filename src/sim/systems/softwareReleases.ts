import { markChanged } from '../changes';
import { Rng } from '../rng';
import { takeDown } from '../rollouts';
import { crashesPerMinute, isSoftware, secondsToNextSoftware, softwareBehind } from '../software';
import type { SimState, SoftwareType } from '../types';
import { isRunning } from '../vms';

/**
 * Once per metrics window (D203): publish the releases that are due, only for software the player
 * runs, then crash some of the components left too far behind.
 */
export function advanceSoftware(state: SimState, seconds: number): void {
  const used = new Set<SoftwareType>();
  for (const node of state.nodes.values()) if (isSoftware(node)) used.add(node.type);
  for (const type of used) {
    const software = state.software[type];
    software.nextReleaseIn -= seconds;
    if (software.nextReleaseIn <= 0) publishSoftware(state, type);
  }
  crashOutdated(state, seconds);
}

export function publishSoftware(state: SimState, type: SoftwareType): void {
  const software = state.software[type];
  software.release++;
  software.nextReleaseIn = secondsToNextSoftware(type, software.release);
  for (const node of state.nodes.values()) if (node.type === type) markChanged(state, node);
}

/** A crashed component stays down until the player restarts it. Nothing is drawn for those up to date. */
function crashOutdated(state: SimState, seconds: number): void {
  const rng = new Rng(state.rng);
  for (const node of state.nodes.values()) {
    if (!isSoftware(node) || !isRunning(state, node)) continue;
    const perMinute = crashesPerMinute(softwareBehind(state, node));
    if (perMinute === 0 || !rng.chance((perMinute / 60) * seconds)) continue;
    takeDown(state, node);
    node.crashedByBug = true;
  }
}
