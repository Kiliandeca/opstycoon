import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('debug actions setting (D192)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('starts on, and remembers being turned off across reloads', async () => {
    const first = await import('./displaySettings');
    expect(first.getDebugActions()).toBe(true);
    first.setDebugActions(false);
    expect(first.getDebugActions()).toBe(false);
    vi.resetModules();
    const reloaded = await import('./displaySettings');
    expect(reloaded.getDebugActions()).toBe(false);
  });

  it('stays off in production builds, whatever the setting', async () => {
    vi.stubEnv('DEV', false);
    const { getDebugActions, setDebugActions } = await import('./displaySettings');
    setDebugActions(true);
    expect(getDebugActions()).toBe(false);
  });
});
