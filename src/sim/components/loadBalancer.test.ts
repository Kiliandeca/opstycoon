import { describe, expect, it } from 'vitest';
import { parseSave } from '../save';
import type { Scenario } from '../scenarios/scenario';
import { basicScenario } from '../scenarios/starter';

import { runAndCollect, runUntilStarted, TEST_SEED, testSimulation, ROUND_TRIP_SECONDS } from '../testing';

/** The starter world whose load balancer works at `layer`, plus a second website with its own app server behind it. */
function withSecondSite(layer: 4 | 7): Scenario {
  return {
    ...basicScenario,
    nodes: [
      ...basicScenario.nodes.map((node) => (node.id === 'lb' ? { ...node, layer } : node)),
      {
        id: 'site-2',
        type: 'website',
        position: { x: 0, y: 400 },
        users: 0,
        app: { sql: 'postgres', redis: 'none', search: false },
      },
      { id: 'app-4', type: 'appServer', position: { x: 490, y: 400 }, websiteId: 'site-2' },
    ],
    edges: [...basicScenario.edges, ['lb', 'app-4'], ['app-4', 'pg-1']],
  };
}

const sim = (scenario: Scenario) => testSimulation({ seed: TEST_SEED, scenario });

describe('load balancer layers (D047)', () => {
  it('creates layer 7 load balancers by default', () => {
    const lb = sim(basicScenario).getState().nodes.get('lb');
    expect(lb?.type === 'loadBalancer' && lb.layer).toBe(7);
  });

  it('at layer 7 routes by Host: no request reaches another website’s app server', () => {
    const outcomes = runAndCollect(sim(withSecondSite(7)), 10 + ROUND_TRIP_SECONDS);
    expect(outcomes.length).toBeGreaterThan(100);
    expect(outcomes.every((o) => o.result === 'served')).toBe(true);
  });

  it('at layer 4 spreads blindly: requests landing on another website’s app server fail there', () => {
    const outcomes = runAndCollect(sim(withSecondSite(4)), 20);
    const failed = outcomes.filter((o) => o.result === 'failed');
    expect(failed.every((o) => o.nodeId === 'app-4' && o.reason === 'unknownHost')).toBe(true);
    // One backend in four runs the other website.
    expect(failed.length / outcomes.length).toBeGreaterThan(0.2);
    expect(failed.length / outcomes.length).toBeLessThan(0.3);
  });

  it('lets a layer 4 load balancer sit in front of layer 7 and layer 4 ones', () => {
    const s = sim(basicScenario);
    for (let i = 0; i < 2; i++) {
      s.dispatch({
        type: 'addNode',
        componentType: 'loadBalancer',
        layer: 4,
        position: { x: 0, y: 0 },
        host: 'new',
      });
    }
    const [l4a, l4b] = [...s.getState().nodes.values()].filter(
      (n) => n.type === 'loadBalancer' && n.layer === 4,
    );
    if (!l4a || !l4b) throw new Error('missing load balancers');
    expect(s.dispatch({ type: 'disconnect', edgeId: 'website->lb' }).ok).toBe(true);
    expect(s.dispatch({ type: 'connect', source: 'website', target: l4a.id }).ok).toBe(true);
    expect(s.dispatch({ type: 'connect', source: l4a.id, target: l4b.id }).ok).toBe(true);
    expect(s.dispatch({ type: 'connect', source: l4b.id, target: 'lb' }).ok).toBe(true);

    // Let resolver caches pick up the new record, then everything is served through L4 → L4 → L7.
    runAndCollect(s, 120);
    const outcomes = runAndCollect(s, 10);
    expect(outcomes.length).toBeGreaterThan(100);
    expect(outcomes.every((o) => o.result === 'served')).toBe(true);
  });

  it('lets any load balancer front any other, layer 7 included, but refuses loops (D048)', () => {
    const s = sim(withSecondSite(7));
    s.dispatch({
      type: 'addNode',
      componentType: 'loadBalancer',
      layer: 4,
      position: { x: 0, y: 0 },
      host: 'new',
    });
    s.dispatch({
      type: 'addNode',
      componentType: 'loadBalancer',
      layer: 7,
      position: { x: 0, y: 0 },
      host: 'new',
    });
    const added = [...s.getState().nodes.values()].filter((n) => n.type === 'loadBalancer' && n.id !== 'lb');
    const [l4, l7] = added;
    if (!l4 || !l7) throw new Error('missing load balancers');
    expect(s.dispatch({ type: 'connect', source: 'lb', target: l4.id }).ok).toBe(true);
    expect(s.dispatch({ type: 'connect', source: l4.id, target: l7.id }).ok).toBe(true);
    expect(s.dispatch({ type: 'connect', source: l7.id, target: 'lb' }).ok).toBe(false);
    expect(s.dispatch({ type: 'connect', source: l7.id, target: l4.id }).ok).toBe(false);
  });

  it('at layer 7 forwards to a load balancer behind it, whatever the website (D048)', () => {
    const s = sim(withSecondSite(7));
    s.dispatch({
      type: 'addNode',
      componentType: 'loadBalancer',
      layer: 4,
      position: { x: 0, y: 0 },
      host: 'new',
    });
    const l4 = [...s.getState().nodes.values()].find((n) => n.type === 'loadBalancer' && n.layer === 4);
    if (!l4) throw new Error('missing load balancer');
    for (const app of ['app-1', 'app-2', 'app-3']) {
      expect(s.dispatch({ type: 'disconnect', edgeId: `lb->${app}` }).ok).toBe(true);
      expect(s.dispatch({ type: 'connect', source: l4.id, target: app }).ok).toBe(true);
    }
    expect(s.dispatch({ type: 'connect', source: 'lb', target: l4.id }).ok).toBe(true);
    // The starter website's requests have no app server of their own on the L7: all go to the L4,
    // once it has installed and started (D156) and passes its health checks.
    runUntilStarted(s);
    runAndCollect(s, 3);
    const outcomes = runAndCollect(s, 10);
    expect(outcomes.length).toBeGreaterThan(100);
    expect(outcomes.every((o) => o.result === 'served')).toBe(true);
  });

  it('loads saves from before layers with layer 7 load balancers', () => {
    const save = sim(basicScenario).save();
    const old = JSON.parse(JSON.stringify(save)) as { world: { nodes: Record<string, unknown>[] } };
    for (const node of old.world.nodes) delete node.layer;
    const parsed = parseSave(JSON.stringify(old));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const restored = testSimulation({ seed: TEST_SEED });
    restored.dispatch({ type: 'loadSave', save: parsed.save });
    const lb = restored.getState().nodes.get('lb');
    expect(lb?.type === 'loadBalancer' && lb.layer).toBe(7);
  });
});
