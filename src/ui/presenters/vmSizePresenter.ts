import {
  canAffordResize,
  canAffordVm,
  isSizeUnlocked,
  sizeTechId,
  techEntry,
  VM_SIZES,
  type ReadonlySimState,
  type VmFamily,
  type VmSizeId,
} from '../../sim';
import { costText } from './moneyPresenter';

export interface VmSizeOption {
  readonly id: VmSizeId;
  readonly vcpus: number;
  readonly memoryGb: number;
  readonly current: boolean;
  /** Not unlocked yet in the tech tree (D164): shown greyed, not clickable. */
  readonly locked: boolean;
  /** "$20 a minute" (D179). */
  readonly cost: string;
  /** Why it can't be picked in debt (D179), or null. */
  readonly refusal: string | null;
  /** The tech entry that unlocks it, "Memory optimized II". */
  readonly techName: string;
}

export interface VmSizeGroup {
  readonly family: VmFamily;
  readonly title: string;
  readonly options: readonly VmSizeOption[];
}

const FAMILY_TITLE: Readonly<Record<VmFamily, string>> = {
  general: 'General purpose',
  memory: 'Memory optimized',
  compute: 'Compute optimized',
};

/** The size cards (D121), one group per Azure family, locked sizes greyed (D164). `current` is null for a new VM (D200). */
export function presentVmSizes(state: ReadonlySimState, current: VmSizeId | null): VmSizeGroup[] {
  return (['general', 'memory', 'compute'] as const).map((family) => ({
    family,
    title: FAMILY_TITLE[family],
    options: VM_SIZES.filter((size) => size.family === family).map((size) => ({
      id: size.id,
      vcpus: size.vcpus,
      memoryGb: size.memoryMb / 1024,
      current: size.id === current,
      locked: size.id !== current && !isSizeUnlocked(state, size.id),
      cost: costText(size.id),
      refusal: refusalOf(state, current, size.id),
      techName: techEntry(sizeTechId(size))?.name ?? '',
    })),
  }));
}

function refusalOf(state: ReadonlySimState, current: VmSizeId | null, size: VmSizeId): string | null {
  const result = current === null ? canAffordVm(state, size) : canAffordResize(state, current, size);
  return result.ok ? null : result.error;
}
