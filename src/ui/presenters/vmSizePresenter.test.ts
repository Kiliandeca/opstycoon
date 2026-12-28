import { describe, expect, it } from 'vitest';
import { emptyScenario, Simulation } from '../../sim';
import { presentVmSizes } from './vmSizePresenter';
import { giveTechPoints } from '../../sim/testing';

describe('VM size cards (D121, D164)', () => {
  it('groups the sizes by Azure family and greys out the ones not unlocked', () => {
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    const groups = presentVmSizes(sim.getState(), '1c-2g');
    expect(groups.map((group) => group.title)).toEqual([
      'General purpose',
      'Memory optimized',
      'Compute optimized',
    ]);
    const all = groups.flatMap((group) => group.options);
    expect(all.filter((option) => !option.locked).map((option) => option.id)).toEqual(['1c-2g']);
    expect(all.find((option) => option.id === '4c-32g')).toMatchObject({
      vcpus: 4,
      memoryGb: 32,
      locked: true,
      techName: 'Memory optimized II',
    });

    giveTechPoints(sim);
    sim.dispatch({ type: 'unlockTech', techId: 'vm2' });
    const unlocked = presentVmSizes(sim.getState(), '1c-2g').flatMap((group) => group.options);
    expect(unlocked.find((option) => option.id === '2c-8g')?.locked).toBe(false);
  });

  it('offers the unlocked sizes for a new VM, none being current (D200)', () => {
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    const options = presentVmSizes(sim.getState(), null).flatMap((group) => group.options);
    expect(options.some((option) => option.current)).toBe(false);
    expect(options.filter((option) => !option.locked).map((option) => option.id)).toEqual(['1c-2g']);
  });

  it('never locks the size a VM already has', () => {
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    const options = presentVmSizes(sim.getState(), '4c-8g').flatMap((group) => group.options);
    expect(options.find((option) => option.id === '4c-8g')).toMatchObject({ current: true, locked: false });
  });
});
