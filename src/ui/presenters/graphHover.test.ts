import { describe, expect, it } from 'vitest';
import { agoText, nearestSample } from './graphHover';

describe('graph hover readout (D144)', () => {
  it('picks the sample nearest the cursor', () => {
    expect(nearestSample([], 5)).toBeNull();
    expect(nearestSample([1, 2, 3], 2.4)).toBe(1);
    expect(nearestSample([1, 2, 3], 2.6)).toBe(2);
    expect(nearestSample([1, 2, 3], -10)).toBe(0);
    expect(nearestSample([1, 2, 3], 99)).toBe(2);
  });

  it('says how long ago it was', () => {
    expect(agoText(0.4)).toBe('now');
    expect(agoText(42.2)).toBe('42 s ago');
    expect(agoText(1500)).toBe('25 min ago');
  });
});
