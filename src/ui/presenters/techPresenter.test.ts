import { describe, expect, it } from 'vitest';
import { TECH_TREE } from '../../sim';
import { starterSim } from '../../sim/testing';
import {
  presentTechTree,
  TECH_BOX,
  TECH_CARD,
  TECH_RINGS,
  fitTechTree,
  techCardTransform,
  techLinkPath,
} from './techPresenter';

const byId = (view: ReturnType<typeof presentTechTree>) => new Map(view.nodes.map((node) => [node.id, node]));

describe('the tech tab (D162, D163)', () => {
  it("draws every entry, the root at the center and each entry near its tier's ring (D165)", () => {
    const view = presentTechTree(starterSim().getState(), { onlyNext: false });
    expect(view.nodes).toHaveLength(TECH_TREE.length);
    const nodes = byId(view);
    expect(nodes.get('root')).toMatchObject({ x: 0, y: 0 });
    expect(view.rings.slice(0, 3)).toEqual([TECH_RINGS[1], TECH_RINGS[2], TECH_RINGS[3]]);
    // The force layout only nudges an entry off its ring.
    for (const node of view.nodes) {
      if (node.tier > 0) expect(Math.abs(node.radius - (view.rings[node.tier - 1] ?? 0))).toBeLessThan(40);
    }
    expect(nodes.get('vmMemory1')?.tier).toBe(nodes.get('vm3')?.tier);
    for (const node of view.nodes) {
      expect(Math.hypot(node.x, node.y)).toBeCloseTo(node.radius, 6);
    }
  });

  it('settles the same way every time, whatever is unlocked (D165)', () => {
    const place = (view: ReturnType<typeof presentTechTree>) =>
      view.nodes.map(({ id, x, y }) => ({ id, x, y }));
    const sim = starterSim();
    const before = place(presentTechTree(sim.getState(), { onlyNext: false }));
    sim.dispatch({ type: 'unlockTech', techId: 'vm2' });
    expect(place(presentTechTree(sim.getState(), { onlyNext: false }))).toEqual(before);
    expect(place(presentTechTree(starterSim().getState(), { onlyNext: false }))).toEqual(before);
  });

  it('links an entry beside its parent on one ring with an arc along it (D165)', () => {
    const nodes = byId(presentTechTree(starterSim().getState(), { onlyNext: false }));
    const vm2 = nodes.get('vm2');
    const vm3 = nodes.get('vm3');
    if (!vm2 || !vm3) throw new Error('missing');
    // No entry sits on its parent's ring today: a stand-in beside VM II.
    const beside = { ...vm3, tier: vm2.tier, angle: vm2.angle + 0.5 };
    expect(techLinkPath(vm2, beside)).toMatch(/^M[-\d.]+,[-\d.]+ A/);
    expect(techLinkPath(vm2, vm3)).toMatch(/^M[-\d.]+,[-\d.]+ C/);
  });

  it('pushes boxes apart so no two overlap (D165)', () => {
    const nodes = presentTechTree(starterSim().getState(), { onlyNext: false }).nodes.filter(
      (node) => node.id !== 'root',
    );
    for (const a of nodes) {
      for (const b of nodes) {
        if (a.id >= b.id) continue;
        const apart = Math.abs(a.x - b.x) >= TECH_BOX.width || Math.abs(a.y - b.y) >= TECH_BOX.height;
        expect(apart, `${a.id} and ${b.id}`).toBe(true);
      }
    }
  });

  it('centers a parent on its children, and puts the first theme at the top', () => {
    const nodes = byId(presentTechTree(starterSim().getState(), { onlyNext: false }));
    const replicas = nodes.get('dbReplicas');
    const failover = nodes.get('dbFailover');
    const managed = nodes.get('dbManaged');
    expect(replicas?.angle).toBeCloseTo(((failover?.angle ?? 0) + (managed?.angle ?? 0)) / 2, 1);
    expect(nodes.get('vms')?.angle).toBeCloseTo(-Math.PI / 2, 6);
  });

  it('shows what can be unlocked, what waits on its parent, and what is only planned', () => {
    const sim = starterSim();
    let nodes = byId(presentTechTree(sim.getState(), { onlyNext: false }));
    expect(nodes.get('loadBalancer')?.state).toBe('unlocked');
    expect(nodes.get('rolloutGraceful')?.state).toBe('available');
    expect(nodes.get('rolloutStartFirst')?.state).toBe('locked');
    expect(nodes.get('tracing')?.state).toBe('planned');
    sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' });
    nodes = byId(presentTechTree(sim.getState(), { onlyNext: false }));
    expect(nodes.get('rolloutGraceful')?.state).toBe('unlocked');
    expect(nodes.get('rolloutStartFirst')?.state).toBe('available');
  });

  it('with "only what\'s next", hides what is further than one step', () => {
    const nodes = byId(presentTechTree(starterSim().getState(), { onlyNext: true }));
    expect(nodes.has('rolloutGraceful')).toBe(true);
    expect(nodes.has('rolloutStartFirst')).toBe(false);
    // Planned entries one step away still show, so the player sees where a branch goes.
    expect(nodes.has('vmAutoReboot')).toBe(true);
    expect(nodes.has('alerts')).toBe(true);
    expect(nodes.has('runbooks')).toBe(false);
  });

  it('draws links from the parent to the child', () => {
    const nodes = byId(presentTechTree(starterSim().getState(), { onlyNext: false }));
    const parent = nodes.get('vms');
    const child = nodes.get('vmAutoReboot');
    if (!parent || !child) throw new Error('missing nodes');
    const path = techLinkPath(parent, child);
    expect(path.startsWith(`M${Math.round(parent.x * 10) / 10},`)).toBe(true);
    expect(path.endsWith(`${Math.round(child.x * 10) / 10},${Math.round(child.y * 10) / 10}`)).toBe(true);
  });
});

describe('an entry’s card (D018)', () => {
  const pane = { width: 1000, height: 800 };
  const home = { x: 0, y: 0, zoom: 1 };
  const halfWidth = TECH_BOX.width / 2;
  const halfHeight = TECH_BOX.height / 2;
  const { gap } = TECH_CARD;

  it('opens just right of its box, and follows pan and zoom', () => {
    expect(techCardTransform({ x: 0, y: 0 }, home, pane)).toBe(
      `translate(${500 + halfWidth + gap}px, ${400 - halfHeight}px) translate(0, 0)`,
    );
    expect(techCardTransform({ x: 100, y: 40 }, { x: -200, y: 30, zoom: 0.5 }, pane)).toBe(
      `translate(${350 + halfWidth / 2 + gap}px, ${450 - halfHeight / 2}px) translate(0, 0)`,
    );
  });

  it('opens on the left without room on the right, and upward near the bottom', () => {
    expect(techCardTransform({ x: 400, y: 0 }, home, pane)).toBe(
      `translate(${900 - halfWidth - gap}px, ${400 - halfHeight}px) translate(-100%, 0)`,
    );
    expect(techCardTransform({ x: 0, y: 350 }, home, pane)).toBe(
      `translate(${500 + halfWidth + gap}px, ${750 + halfHeight}px) translate(0, -100%)`,
    );
  });
});

describe('fitting the tech tree on a phone (D212)', () => {
  it('shows every entry inside the pane', () => {
    const { nodes } = presentTechTree(starterSim().getState(), { onlyNext: false });
    for (const pane of [
      { width: 375, height: 660 },
      { width: 812, height: 270 },
    ]) {
      const camera = fitTechTree(nodes, pane);
      for (const node of nodes) {
        const x = Math.abs(camera.x + node.x * camera.zoom) + (TECH_BOX.width / 2) * camera.zoom;
        const y = Math.abs(camera.y + node.y * camera.zoom) + (TECH_BOX.height / 2) * camera.zoom;
        expect(x).toBeLessThanOrEqual(pane.width / 2);
        expect(y).toBeLessThanOrEqual(pane.height / 2);
      }
    }
  });

  it('never magnifies a small tree', () => {
    expect(fitTechTree([{ x: 0, y: 0 }], { width: 800, height: 600 }).zoom).toBe(1);
  });
});
