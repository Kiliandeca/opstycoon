import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readView, writeView } from './viewMemory';

describe('view memory (D140)', () => {
  // Tests run in Node: a small in-memory stand-in for the browser's storage.
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    });
  });

  it('opens the logical view the first time', () => {
    expect(readView()).toBe('logical');
  });

  it('comes back to the view that was open', () => {
    writeView('infrastructure');
    expect(readView()).toBe('infrastructure');
    writeView('tech');
    expect(readView()).toBe('tech');
    writeView('billing');
    expect(readView()).toBe('billing');
    writeView('logical');
    expect(readView()).toBe('logical');
  });

  it('reads the older memory, from before the tech tab', () => {
    localStorage.setItem('ops-tycoon:infrastructure-view', 'true');
    expect(readView()).toBe('infrastructure');
  });
});
