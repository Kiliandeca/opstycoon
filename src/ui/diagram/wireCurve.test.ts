import { describe, expect, it } from 'vitest';
import { wireCurve } from './wireCurve';

describe('wireCurve', () => {
  const output = { x: 0, y: 0 };
  const input = { x: 200, y: 100 };

  it('starts and ends on the ports', () => {
    const curve = wireCurve(output, input, true);
    expect(curve.at(0)).toEqual(output);
    expect(curve.at(1).x).toBeCloseTo(input.x);
    expect(curve.at(1).y).toBeCloseTo(input.y);
  });

  it('curves like React Flow: leaves the output going right', () => {
    const curve = wireCurve(output, input, true);
    expect(curve.svg).toBe('M 0,0 C 100,0 100,100 200,100');
    expect(curve.at(0.05).y).toBeLessThan(5);
    expect(curve.length).toBeGreaterThan(Math.hypot(200, 100));
  });

  it('is a straight line when not curved', () => {
    const line = wireCurve(output, input, false);
    expect(line.svg).toBe('M 0,0 L 200,100');
    expect(line.at(0.5)).toEqual({ x: 100, y: 50 });
  });

  it('puts a reversed hop (a cache miss going back) on the same curve', () => {
    const forward = wireCurve(output, input, true);
    const back = wireCurve(input, output, true, true);
    for (const fraction of [0.25, 0.5, 0.75]) {
      const a = forward.at(fraction);
      const b = back.at(1 - fraction);
      expect(b.x).toBeCloseTo(a.x, 0);
      expect(b.y).toBeCloseTo(a.y, 0);
    }
  });
});
