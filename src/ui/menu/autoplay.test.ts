import { describe, expect, it } from 'vitest';
import { Autoplay, createMenuSimulation, SHOW_EVERY_SECONDS } from './autoplay';

describe('the game behind the main menu (D205)', () => {
  it('breaks, repairs itself and keeps serving, for as long as the menu stays open', () => {
    const sim = createMenuSimulation(1);
    const player = new Autoplay(sim);
    const state = sim.getState();
    const downVms = new Set<string>();
    const primaries = new Set<string>();
    let served = 0;
    let failed = 0;
    let longestDown = 0;
    let down = 0;
    // Every show twice.
    for (let quarter = 0; quarter < SHOW_EVERY_SECONDS * 16 * 4; quarter++) {
      sim.advance(0.25);
      player.step();
      for (const vm of state.vms.values()) if (!vm.up) downVms.add(vm.name);
      for (const node of state.nodes.values())
        if ((node.type === 'postgres' || node.type === 'mysql') && node.role === 'primary')
          primaries.add(node.id);
      down = [...state.nodes.values()].some((node) => !node.up) ? down + 0.25 : 0;
      longestDown = Math.max(longestDown, down);
      served += state.metrics.servedPerSecond;
      failed += state.metrics.failedPerSecond;
    }
    expect(downVms.size).toBeGreaterThanOrEqual(5);
    expect([...primaries]).toEqual(expect.arrayContaining(['pg-1', 'pg-2', 'my-1', 'my-2']));
    expect(longestDown).toBeLessThan(5);
    expect(served / (served + failed)).toBeGreaterThan(0.85);
    // Continuous deployment kept up with the releases.
    const website = state.nodes.get('website');
    expect(website?.type === 'website' && website.release).toBeGreaterThan(0);
    for (const node of state.nodes.values())
      if (node.type === 'website') expect(node.users).toBeLessThan(3500);
  });
});
