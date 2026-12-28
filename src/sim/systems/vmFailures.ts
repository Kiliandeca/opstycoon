import { SIM_CONFIG } from '../config';
import { Rng } from '../rng';
import type { SimState } from '../types';
import { setVmUp } from '../vms';

/**
 * Once per metrics window (D204): each running VM has the same small chance to fail, whatever its
 * size, its load or the state of the others: several can be down at once. It begins the first time
 * the player runs `fromVms` VMs.
 */
export function advanceVmFailures(state: SimState, seconds: number): void {
  if (state.vmsNeverFail) return;
  const running = [...state.vms.values()].filter((vm) => vm.up);
  const { everySeconds, fromVms } = SIM_CONFIG.vmFailures;
  if (running.length >= fromVms) state.vmFailures = true;
  if (!state.vmFailures) return;
  const rng = new Rng(state.rng);
  for (const vm of running) {
    if (!rng.chance(seconds / everySeconds)) continue;
    vm.failed = true;
    setVmUp(state, vm.id, false);
  }
}
