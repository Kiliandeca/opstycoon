import { describe, expect, it } from 'vitest';
import { FPS_REPORT_MS, FpsMeter } from './fpsMeter';

describe('FPS meter', () => {
  it('reports the frame rate every half second', () => {
    const meter = new FpsMeter();
    const reports: number[] = [];
    // 60 frames a second for 1.1 s.
    for (let i = 0; i <= 66; i++) {
      const fps = meter.frame((i * 1000) / 60);
      if (fps !== null) reports.push(fps);
    }
    expect(reports).toHaveLength(2);
    for (const fps of reports) expect(fps).toBeCloseTo(60, 0);
  });

  it('sees a slow game: 20 frames a second', () => {
    const meter = new FpsMeter();
    let last: number | null = null;
    for (let t = 0; t <= FPS_REPORT_MS; t += 50) last = meter.frame(t) ?? last;
    expect(last).toBeCloseTo(20, 5);
  });
});
