import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from './config';
import { smoothNoise } from './noise';
import { vmUsage } from './resources';
import { ladderStage1 } from './scenarios/ladder';
import { Simulation } from './simulation';
import { run, TEST_SEED } from './testing';

describe('memory wobble (D153)', () => {
  it('stays in [-1, 1], is the same for the same key and time, and drifts smoothly', () => {
    const values = Array.from({ length: 200 }, (_, i) => smoothNoise('app-1', i * 0.25, 5));
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(-1);
    expect(smoothNoise('app-1', 12.3, 5)).toBe(smoothNoise('app-1', 12.3, 5));
    expect(smoothNoise('app-1', 12.3, 5)).not.toBe(smoothNoise('app-2', 12.3, 5));
    // It really wanders: over 100 periods it covers most of its range.
    const points = Array.from({ length: 100 }, (_, i) => smoothNoise('app-4', i * 5, 5));
    expect(Math.max(...points) - Math.min(...points)).toBeGreaterThan(1.5);
    for (let i = 1; i < values.length; i++) {
      expect(Math.abs((values[i] ?? 0) - (values[i - 1] ?? 0))).toBeLessThan(0.3);
    }
  });

  it("moves an app's and the OS's memory within 5% of their footprint, not a database's", () => {
    const sim = new Simulation({ seed: TEST_SEED, scenario: ladderStage1 });
    const { appMb, osMb, noiseShare } = SIM_CONFIG.resources.memory;
    const apps = new Set<number>();
    const oses = new Set<number>();
    const dbs = new Set<number>();
    for (let second = 0; second < 60; second++) {
      run(sim, 1);
      const app = vmUsage(sim.getState(), 'vm-app-1');
      const row = app?.nodes.find((entry) => entry.nodeId === 'app-1');
      if (row && row.memoryMb >= appMb * (1 - noiseShare)) {
        expect(row.memoryMb).toBeLessThanOrEqual(appMb * (1 + noiseShare));
        apps.add(Math.round(row.memoryMb));
      }
      expect(app?.os.memoryMb).toBeGreaterThanOrEqual(osMb * (1 - noiseShare));
      expect(app?.os.memoryMb).toBeLessThanOrEqual(osMb * (1 + noiseShare));
      oses.add(Math.round(app?.os.memoryMb ?? 0));
      const db = vmUsage(sim.getState(), 'vm-db')?.nodes.find((entry) => entry.nodeId === 'pg-1');
      if (second > 40) dbs.add(Math.round(db?.memoryMb ?? 0));
    }
    expect(apps.size).toBeGreaterThan(3);
    expect(oses.size).toBeGreaterThan(3);
    expect(dbs.size).toBe(1);
  });
});
