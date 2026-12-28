import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readViewport, viewportProps, writeViewport } from './viewportMemory';

describe('viewport memory (D141)', () => {
  // Tests run in Node: a small in-memory stand-in for the browser's storage.
  let items: Map<string, string>;
  beforeEach(() => {
    items = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    });
  });

  it('fits the diagram when no viewport is kept', () => {
    expect(readViewport('logical')).toBeNull();
    expect(viewportProps('logical')).toMatchObject({ fitView: true });
  });

  it('keeps each view where the player left it', () => {
    writeViewport('logical', { x: 120, y: -40, zoom: 1.5 });
    writeViewport('infrastructure', { x: 5, y: 6, zoom: 0.5 });
    expect(readViewport('logical')).toEqual({ x: 120, y: -40, zoom: 1.5 });
    const props = viewportProps('infrastructure');
    expect(props).toMatchObject({ defaultViewport: { x: 5, y: 6, zoom: 0.5 } });
    expect(props).not.toHaveProperty('fitView');
  });

  it('saves the viewport when a move ends', () => {
    viewportProps('logical').onMoveEnd(null, { x: 1, y: 2, zoom: 3 });
    expect(readViewport('logical')).toEqual({ x: 1, y: 2, zoom: 3 });
  });

  it('ignores a damaged entry', () => {
    items.set('ops-tycoon:viewport:logical', '{"x":1,"zoom":0}');
    expect(readViewport('logical')).toBeNull();
    items.set('ops-tycoon:viewport:logical', 'not json');
    expect(readViewport('logical')).toBeNull();
  });

  it('on a phone, fits again when the kept viewport is from another screen width (D212)', () => {
    const screen = { innerWidth: 375, matchMedia: () => ({ matches: true }) };
    vi.stubGlobal('window', screen);
    try {
      writeViewport('logical', { x: 1, y: 2, zoom: 0.5 });
      expect(readViewport('logical')).toEqual({ x: 1, y: 2, zoom: 0.5 });
      screen.innerWidth = 812;
      expect(viewportProps('logical')).toMatchObject({ fitView: true, fitViewOptions: { maxZoom: 1 } });
      items.set('ops-tycoon:viewport:logical', '{"x":1,"y":2,"zoom":3}');
      expect(readViewport('logical')).toBeNull();
    } finally {
      vi.stubGlobal('window', undefined);
    }
  });
});
