import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { parseSave } from '../save';
import { Simulation } from '../simulation';
import { giveMoney, run, runAndCollect, runUntilStarted, starterSim, testScenario } from '../testing';
import type { AppServerNode, SimState, WebsiteNode } from '../types';
import { mismatchFailShare, releasesBehind, secondsToNextRelease, websiteRelease } from './releases';
import { userChangePerMinute } from './users';

const { everySeconds, spreadShare, mixGraceSeconds, mixFailShare } = SIM_CONFIG.releases;
const { moveStopSeconds, startSeconds } = SIM_CONFIG.resources;
const APPS = ['app-1', 'app-2', 'app-3'];

const website = (sim: Simulation) => sim.getState().nodes.get('website') as WebsiteNode;
const app = (sim: Simulation, id = 'app-1') => sim.getState().nodes.get(id) as AppServerNode;
const deploy = (sim: Simulation, id: string) => sim.dispatch({ type: 'deployRelease', nodeId: id });

/** The developers publish `count` releases, and no more after them. */
function publish(sim: Simulation, count = 1): void {
  website(sim).release += count;
  website(sim).nextReleaseIn = Infinity;
}

describe('releases (D185)', () => {
  it('publishes a new one about every 4 minutes', () => {
    const sim = starterSim();
    expect(website(sim).release).toBe(0);
    const first = secondsToNextRelease('website', 0);
    run(sim, first + 2);
    expect(website(sim).release).toBe(1);
    expect(app(sim).release).toBe(0);
    for (let release = 0; release < 50; release++) {
      const seconds = secondsToNextRelease('website', release);
      expect(Math.abs(seconds / everySeconds - 1)).toBeLessThanOrEqual(spreadShare);
    }
  });

  it('can be published at once, for debug (D187)', () => {
    const sim = starterSim();
    run(sim, 30);
    expect(sim.dispatch({ type: 'publishRelease', nodeId: 'website' })).toEqual({ ok: true });
    expect(website(sim)).toMatchObject({ release: 1, nextReleaseIn: secondsToNextRelease('website', 1) });
    expect(sim.dispatch({ type: 'publishRelease', nodeId: 'app-1' }).ok).toBe(false);
  });

  it('gives a new app server the latest release', () => {
    const sim = starterSim();
    publish(sim, 3);
    sim.dispatch({
      type: 'addNode',
      componentType: 'appServer',
      websiteId: 'website',
      host: 'new',
      position: { x: 0, y: 0 },
    });
    const added = [...sim.getState().nodes.values()].at(-1) as AppServerNode;
    expect(added.release).toBe(3);
  });

  it('survives a save, and older saves start at the first release', () => {
    const sim = starterSim();
    publish(sim, 2);
    website(sim).nextReleaseIn = 100;
    deploy(sim, 'app-1');
    const save = sim.save();
    const other = starterSim();
    other.dispatch({ type: 'loadSave', save });
    expect(website(other)).toMatchObject({ release: 2, nextReleaseIn: 100 });
    expect(app(other).release).toBe(2);

    const old = JSON.parse(JSON.stringify(save)) as { world: { nodes: Record<string, unknown>[] } };
    for (const node of old.world.nodes) {
      delete node.release;
      delete node.nextReleaseIn;
      delete node.mixedSeconds;
    }
    const parsed = parseSave(JSON.stringify(old));
    if (!parsed.ok) throw new Error(parsed.error);
    other.dispatch({ type: 'loadSave', save: parsed.save });
    expect(website(other)).toMatchObject({ release: 0, mixedSeconds: 0 });
    expect(website(other).nextReleaseIn).toBeGreaterThan(0);
    expect(app(other).release).toBe(0);
  });
});

describe('deploying a release (D185)', () => {
  it('stops the app server, then starts it on the latest release', () => {
    const sim = starterSim();
    publish(sim, 2);
    expect(deploy(sim, 'app-1')).toEqual({ ok: true });
    expect(app(sim)).toMatchObject({ release: 2, starting: { kind: 'deploy', stopping: moveStopSeconds } });
    const vm = app(sim).vmId;
    run(sim, moveStopSeconds + startSeconds.app - 0.2);
    expect(app(sim).starting).toBeDefined();
    run(sim, 0.5);
    expect(app(sim).starting).toBeUndefined();
    expect(app(sim).vmId).toBe(vm);
  });

  it('refuses without a newer release, or when the app server does not run', () => {
    const sim = starterSim();
    expect(deploy(sim, 'app-1').ok).toBe(false);
    publish(sim);
    expect(deploy(sim, 'website').ok).toBe(false);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    expect(deploy(sim, 'app-1')).toEqual({ ok: false, error: 'Restart it first' });
    deploy(sim, 'app-2');
    expect(deploy(sim, 'app-2').ok).toBe(false);
  });

  it('loses fewer requests one server at a time than all at once', () => {
    const failures = (oneByOne: boolean) => {
      const sim = starterSim();
      run(sim, 10);
      publish(sim);
      const outcomes = APPS.flatMap((id) => {
        deploy(sim, id);
        return oneByOne ? runAndCollect(sim, 12) : [];
      });
      if (!oneByOne) outcomes.push(...runAndCollect(sim, 36));
      expect(websiteRelease(sim.getState(), 'website')).toBe(1);
      return outcomes.filter((outcome) => outcome.result === 'failed').length;
    };
    // Not none: a hard stop drops the requests in progress, and the load balancer takes 3 checks to notice.
    expect(failures(true)).toBeLessThan(failures(false) * 0.7);
  });
});

describe('users follow the releases (D185)', () => {
  it('counts the oldest release its app servers run', () => {
    const sim = starterSim();
    publish(sim);
    deploy(sim, 'app-1');
    deploy(sim, 'app-2');
    runUntilStarted(sim);
    expect(releasesBehind(sim.getState(), website(sim))).toBe(1);
    deploy(sim, 'app-3');
    runUntilStarted(sim);
    expect(releasesBehind(sim.getState(), website(sim))).toBe(0);
  });

  it('ignores an app server that is not wired to the website', () => {
    const sim = starterSim();
    publish(sim);
    sim.dispatch({
      type: 'disconnect',
      edgeId: [...sim.getState().edges.values()].find((e) => e.target === 'app-3')?.id ?? '',
    });
    deploy(sim, 'app-1');
    deploy(sim, 'app-2');
    runUntilStarted(sim);
    expect(websiteRelease(sim.getState(), 'website')).toBe(1);
  });

  it('grows less with each release it is behind, then shrinks to the loyal core', () => {
    const sim = new Simulation({ seed: 3, scenario: testScenario });
    giveMoney(sim);
    website(sim).users = 1000;
    run(sim, 25);
    const changes = [0, 1, 2, 3, 9].map((release) => {
      website(sim).release = release;
      return userChangePerMinute(sim.getState(), website(sim)) / website(sim).users;
    });
    const [upToDate, one, two, three] = SIM_CONFIG.users.growthPerMinute;
    [upToDate, one, two, three, three].forEach((share, i) => expect(changes[i]).toBeCloseTo(share));
    expect(userChangePerMinute(sim.getState(), { ...website(sim), users: 500 })).toBe(0);
  });
});

describe('mixed versions (D185)', () => {
  const mixed = () => {
    const sim = starterSim();
    publish(sim);
    deploy(sim, 'app-1');
    runUntilStarted(sim);
    return sim;
  };
  const mismatches = (sim: Simulation, seconds: number) => {
    const outcomes = runAndCollect(sim, seconds);
    return {
      failed: outcomes.filter((outcome) => outcome.reason === 'versionMismatch').length,
      total: outcomes.length,
    };
  };

  it('fails nothing while a rolling deploy lasts, then a share of the requests', () => {
    const sim = mixed();
    expect(mismatches(sim, mixGraceSeconds - 5).failed).toBe(0);
    run(sim, 10);
    // One server in three: two requests land on different versions 4 times in 9.
    expect(mismatchFailShare(sim.getState(), website(sim))).toBeCloseTo((mixFailShare * 4) / 9);
    const { failed, total } = mismatches(sim, 120);
    expect(failed / total).toBeGreaterThan(0.02);
    expect(failed / total).toBeLessThan(0.08);
  });

  it('stops once every app server runs the same version', () => {
    const sim = mixed();
    run(sim, mixGraceSeconds + 10);
    deploy(sim, 'app-2');
    deploy(sim, 'app-3');
    runUntilStarted(sim);
    run(sim, 2);
    expect(website(sim).mixedSeconds).toBe(0);
    expect(mismatches(sim, 60).failed).toBe(0);
  });

  it('fails nothing when every app server is equally late', () => {
    const sim = starterSim();
    publish(sim, 4);
    run(sim, mixGraceSeconds + 10);
    expect(mismatchFailShare(sim.getState() as SimState, website(sim))).toBe(0);
  });
});
