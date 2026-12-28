import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newGameScenario, Simulation } from '../sim';
import { newGame, openedGame, openGame, rememberOpened } from './menu/openGame';
import { playedAgo } from './menu/playedAgo';
import { createGame, deleteGame, listGames, readGame, readHistory, writeGame, writeHistory } from './saves';
import { readView, writeView } from './viewMemory';

/** A stand-in for the browser's storage, which refuses what passes `limit` characters. */
function storage(limit = Infinity) {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      const others = [...items].reduce((sum, [k, v]) => sum + (k === key ? 0 : v.length), 0);
      if (others + value.length > limit) throw new Error('QuotaExceededError');
      items.set(key, value);
    },
    removeItem: (key: string) => void items.delete(key),
  };
}

const world = (seconds = 0) => {
  const sim = new Simulation({ seed: 1, scenario: newGameScenario });
  for (let i = 0; i < seconds; i++) sim.advance(1);
  return sim;
};

function create(name: string): string {
  const result = createGame(name, world().save());
  if (!result.ok) throw new Error(result.error);
  return result.id;
}

describe('games, each with its own save (D205)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', storage());
    vi.stubGlobal('sessionStorage', storage());
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T10:00:00Z') });
    return () => vi.useRealTimers();
  });

  it('are kept apart, the last played first', () => {
    const one = create('One');
    vi.setSystemTime(new Date('2026-12-28T11:00:00Z'));
    const two = create('Two');
    expect(listGames().map((game) => game.name)).toEqual(['Two', 'One']);
    vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
    writeGame({ id: one, name: 'One' }, world(5).save());
    expect(listGames().map((game) => game.name)).toEqual(['One', 'Two']);
    expect(readGame(one)?.world.time).toBeCloseTo(5, 0);
    expect(readGame(two)?.world.time).toBe(0);
    expect(listGames()[1]?.users).toBe(500);
    deleteGame(one);
    expect(readGame(one)).toBeNull();
    expect(listGames().map((game) => game.name)).toEqual(['Two']);
  });

  it('include the single autosave from before, where it was', () => {
    expect(listGames()).toEqual([]);
    const text = JSON.stringify(world(3).save());
    localStorage.setItem('ops-tycoon:autosave', text);
    const [first] = listGames();
    expect(first?.users).toBeGreaterThan(0);
    expect(readGame('first')?.world.time).toBeCloseTo(3, 0);
    create('New');
    expect(listGames().map((game) => game.id)).toContain('first');
    expect(localStorage.getItem('ops-tycoon:autosave')).toBe(text);
    // Deleted, it doesn't come back.
    deleteGame('first');
    expect(listGames().map((game) => game.name)).toEqual(['New']);
  });

  it('never show the graphs of another game (D147)', () => {
    const one = create('One');
    const two = create('Two');
    writeHistory(one, world(5).getState());
    expect(readHistory(one)).not.toBeNull();
    expect(readHistory(two)).toBeNull();
    writeHistory(two, world(5).getState());
    expect(readHistory(one)).toBeNull();
  });

  it('are refused when the storage is full, without a trace, and graphs give way to a game', () => {
    const size = JSON.stringify(world().save()).length;
    vi.stubGlobal('localStorage', storage(size * 1.5));
    localStorage.setItem('ops-tycoon:history', 'x'.repeat(size));
    create('One');
    expect(localStorage.getItem('ops-tycoon:history')).toBeNull();
    expect(createGame('Two', world().save()).ok).toBe(false);
    expect(listGames().map((game) => game.name)).toEqual(['One']);
  });

  it('come back after a reload, but a new tab starts at the menu', () => {
    const started = newGame('Mine');
    if (!started.ok) throw new Error(started.error);
    expect(openedGame()).toBeNull();
    rememberOpened(started.game.id);
    expect(openedGame()?.name).toBe('Mine');
    rememberOpened(null);
    expect(openedGame()).toBeNull();
  });

  it('open on the view they were left, and another game on the logical view', () => {
    const one = create('One');
    const two = create('Two');
    openGame(one);
    writeView('billing');
    openGame(one);
    expect(readView()).toBe('billing');
    openGame(two);
    expect(readView()).toBe('logical');
  });

  it('are never opened when damaged', () => {
    const id = create('One');
    localStorage.setItem(`ops-tycoon:game:${id}`, '{');
    expect(openGame(id).ok).toBe(false);
  });

  it('say when they were played', () => {
    const now = new Date('2026-12-28T12:00:00Z');
    expect(playedAgo('2026-12-28T11:59:40Z', now)).toBe('just now');
    expect(playedAgo('2026-12-28T11:48:00Z', now)).toBe('12 min ago');
    expect(playedAgo('2026-12-28T09:00:00Z', now)).toBe('3 h ago');
    expect(playedAgo('2026-12-27T09:00:00Z', now)).toBe('yesterday');
    expect(playedAgo('2026-12-20T09:00:00Z', now)).toBe('8 days ago');
    expect(playedAgo('', now)).toBe('played earlier');
  });
});
