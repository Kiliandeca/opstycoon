import { describe, expect, it } from 'vitest';
import { ThrottledText } from './throttledText';

describe('gauge tooltip refresh (D154)', () => {
  it('changes at most once a second while the same gauge is hovered', () => {
    const throttle = new ThrottledText(1000);
    expect(throttle.next('app-1', '99', 0)).toBe('99');
    expect(throttle.next('app-1', '100', 16)).toBe('99');
    expect(throttle.next('app-1', '98', 999)).toBe('99');
    expect(throttle.next('app-1', '100', 1000)).toBe('100');
    expect(throttle.next('app-1', '97', 1500)).toBe('100');
  });

  it('shows a new gauge, or one hovered again, at once', () => {
    const throttle = new ThrottledText(1000);
    throttle.next('app-1', '99', 0);
    expect(throttle.next('app-2', '50', 100)).toBe('50');
    throttle.reset();
    expect(throttle.next('app-2', '60', 200)).toBe('60');
  });
});
