import { describe, expect, it } from 'vitest';
import { run, runAndCollect, runUntilStarted, starterSim } from './testing';

const origin = { x: 0, y: 0 };

/** Starter world plus a second website, wired to the same load balancer, with its own app server. */
function twoWebsites() {
  const sim = starterSim();
  sim.dispatch({
    type: 'addNode',
    componentType: 'website',
    position: origin,
    app: { sql: 'postgres', redis: 'none', search: false },
  });
  const site = [...sim.getState().nodes.values()].find((n) => n.type === 'website' && n.id !== 'website');
  if (!site) throw new Error('second website missing');
  sim.dispatch({
    type: 'addNode',
    componentType: 'appServer',
    position: origin,
    websiteId: site.id,
    host: 'new',
  });
  const app = [...sim.getState().nodes.values()].find(
    (n) => n.type === 'appServer' && n.websiteId === site.id,
  );
  if (!app) throw new Error('second app missing');
  runUntilStarted(sim);
  sim.dispatch({ type: 'connect', source: site.id, target: 'lb' });
  return { sim, site, app };
}

describe('app servers per website (D021)', () => {
  it('needs a website to place an app server', () => {
    const sim = starterSim();
    expect(
      sim.dispatch({ type: 'addNode', componentType: 'appServer', position: origin, host: 'new' }).ok,
    ).toBe(false);
    expect(
      sim.dispatch({
        type: 'addNode',
        componentType: 'appServer',
        position: origin,
        websiteId: 'lb',
        host: 'new',
      }).ok,
    ).toBe(false);
  });

  it('fails requests at a shared load balancer when the website has no app server behind it', () => {
    const { sim } = twoWebsites();
    run(sim, 2);
    const failures = runAndCollect(sim, 3).filter((o) => o.result === 'failed');
    expect(failures.length).toBeGreaterThan(0);
    expect(failures.every((o) => o.nodeId === 'lb' && o.reason === 'unknownHost')).toBe(true);
  });

  it('routes each website to its own app servers by Host', () => {
    const { sim, app } = twoWebsites();
    sim.dispatch({ type: 'connect', source: 'lb', target: app.id });
    sim.dispatch({ type: 'connect', source: app.id, target: 'pg-1' });
    run(sim, 2);
    const outcomes = runAndCollect(sim, 5);
    expect(outcomes.some((o) => o.result === 'failed')).toBe(false);
    const appView = sim.getState().nodes.get(app.id);
    expect(appView?.metrics.forwardedPerSecond).toBeGreaterThan(0);
  });

  it("refuses wiring a website directly to another website's app server", () => {
    const { sim, site } = twoWebsites();
    expect(sim.dispatch({ type: 'connect', source: site.id, target: 'app-1' }).ok).toBe(false);
  });

  it("keeps a deleted website's app servers, with no application", () => {
    const sim = starterSim();
    sim.dispatch({ type: 'removeNode', nodeId: 'website' });
    const app = sim.getState().nodes.get('app-1');
    expect(app?.type === 'appServer' && app.websiteId).toBe(null);
  });
});
