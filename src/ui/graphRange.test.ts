import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('graph range (D146)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    vi.resetModules();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('starts at 2 minutes and remembers the pick across reloads', async () => {
    const first = await import('./graphRange');
    expect(first.getGraphRange()).toBe(120);
    first.setGraphRange(1800);
    vi.resetModules();
    const reloaded = await import('./graphRange');
    expect(reloaded.getGraphRange()).toBe(1800);
    expect(reloaded.rangeLabel(600)).toBe('10 min');
  });

  it('ignores a value it does not know', async () => {
    localStorage.setItem('ops-tycoon:graph-range', '42');
    const { getGraphRange } = await import('./graphRange');
    expect(getGraphRange()).toBe(120);
  });
});
