import { describe, expect, it } from 'vitest';
import type { Simulation } from '../simulation';
import { run, runAndCollect, starterSim } from '../testing';
import type { AppServerNode, SimState, WebsiteNode } from '../types';
import { cdOutage, cdStatus } from './cd';

const APPS = ['app-1', 'app-2', 'app-3'];
const live = (sim: Simulation) => sim.getState() as SimState;
const app = (sim: Simulation, id: string) => live(sim).nodes.get(id) as AppServerNode;
const releases = (sim: Simulation) => APPS.map((id) => app(sim, id).release);
const toggle = (sim: Simulation, on: boolean) =>
  sim.dispatch({ type: 'setAutoUpdate', nodeId: 'website', on });

/** The basic world with Rollout II and CD, the switch on, and no release but the ones published by hand. */
function cdSim(on = true): Simulation {
  const sim = starterSim();
  sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' });
  sim.dispatch({ type: 'unlockTech', techId: 'cd' });
  if (on) expect(toggle(sim, true)).toEqual({ ok: true });
  run(sim, 10);
  return sim;
}
function publish(sim: Simulation): void {
  sim.dispatch({ type: 'publishRelease', nodeId: 'website' });
  (live(sim).nodes.get('website') as WebsiteNode).nextReleaseIn = Infinity;
}
const answering = (sim: Simulation) =>
  APPS.filter((id) => {
    const node = app(sim, id);
    return node.up && !node.starting && !node.draining;
  }).length;

describe('continuous deployment (D198)', () => {
  it('needs Rollout II, then CD itself', () => {
    const sim = starterSim();
    expect(sim.dispatch({ type: 'unlockTech', techId: 'cd' })).toEqual({
      ok: false,
      error: 'Unlock Rollout II first',
    });
    expect(toggle(sim, true).ok).toBe(false);
    expect(sim.dispatch({ type: 'setAutoUpdate', nodeId: 'app-1', on: true }).ok).toBe(false);
  });

  it('updates the app servers one at a time and fails no request', () => {
    const sim = cdSim();
    publish(sim);
    let failed = 0;
    let fewest = 3;
    for (let second = 0; second < 60; second++) {
      failed += runAndCollect(sim, 1).filter((o) => o.result === 'failed').length;
      fewest = Math.min(fewest, answering(sim));
    }
    expect(releases(sim)).toEqual([1, 1, 1]);
    expect(fewest).toBe(2);
    expect(failed).toBe(0);
    expect(cdStatus(live(sim), 'website')).toEqual({ kind: 'upToDate' });
  });

  it('does nothing while its switch is off', () => {
    const sim = cdSim(false);
    publish(sim);
    run(sim, 30);
    expect(releases(sim)).toEqual([0, 0, 0]);
    toggle(sim, true);
    run(sim, 60);
    expect(releases(sim)).toEqual([1, 1, 1]);
  });

  it('pauses while an app server is down, and goes on once it is back', () => {
    const sim = cdSim();
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-2', up: false });
    publish(sim);
    run(sim, 30);
    expect(releases(sim)).toEqual([0, 0, 0]);
    expect(cdStatus(live(sim), 'website')).toEqual({ kind: 'paused', nodeId: 'app-2', reason: 'down' });
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-2', up: true });
    run(sim, 70);
    expect(releases(sim)).toEqual([1, 1, 1]);
  });

  it('skips one the player stopped, and updates it once started', () => {
    const sim = cdSim();
    sim.dispatch({ type: 'stopNode', nodeId: 'app-2' });
    run(sim, 20);
    publish(sim);
    run(sim, 50);
    expect(releases(sim)).toEqual([1, 0, 1]);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-2', up: true });
    run(sim, 40);
    expect(releases(sim)).toEqual([1, 1, 1]);
  });

  it('warns when nothing can take the place of the server it updates', () => {
    const sim = cdSim();
    expect(cdOutage(live(sim), 'website')).toBeNull();
    sim.dispatch({ type: 'connect', source: 'website', target: 'app-3' });
    expect(cdOutage(live(sim), 'website')).toBe('noBalancer');
    for (const id of ['app-2', 'app-3']) sim.dispatch({ type: 'removeNode', nodeId: id });
    expect(cdOutage(live(sim), 'website')).toBe('oneServer');
    sim.dispatch({ type: 'unlockTech', techId: 'rolloutStartFirst' });
    expect(cdOutage(live(sim), 'website')).toBeNull();
  });

  it('keeps its switch in a save', () => {
    const sim = cdSim();
    const other = starterSim();
    other.dispatch({ type: 'loadSave', save: sim.save() });
    expect((live(other).nodes.get('website') as WebsiteNode).autoUpdate).toBe(true);
  });
});
