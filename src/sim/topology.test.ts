import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from './config';
import { createEmptyState } from './state';
import {
  canConnect,
  connect,
  createNode,
  disconnect,
  edgeIdOf,
  link,
  removeNode,
  setNodeUp,
  setWebsiteUsers,
  stopNode,
} from './topology';
import { advancePromotions, promote } from './promotion';

const origin = { x: 0, y: 0 };

function world() {
  const state = createEmptyState(1);
  const site = createNode(state, 'website', origin);
  const lb = createNode(state, 'loadBalancer', origin);
  const app = createNode(state, 'appServer', origin, { websiteId: site.id });
  const db = createNode(state, 'postgres', origin);
  return { state, site, lb, app, db };
}

describe('wiring rules', () => {
  it('allows wires that follow the component rules', () => {
    const { state, site, lb, app, db } = world();
    expect(canConnect(state, site.id, lb.id).ok).toBe(true);
    expect(canConnect(state, site.id, app.id).ok).toBe(true);
    expect(canConnect(state, lb.id, app.id).ok).toBe(true);
    expect(canConnect(state, app.id, db.id).ok).toBe(true);
  });

  it('rejects invalid, self and duplicate wires', () => {
    const { state, site, lb, db } = world();
    expect(canConnect(state, site.id, db.id).ok).toBe(false);
    expect(canConnect(state, lb.id, site.id).ok).toBe(false);
    expect(canConnect(state, lb.id, lb.id).ok).toBe(false);
    connect(state, site.id, lb.id);
    expect(canConnect(state, site.id, lb.id)).toEqual({ ok: false, error: 'Already wired' });
  });

  it('registers load balancer backends when wired and forgets them when unwired', () => {
    const { state, lb, app } = world();
    connect(state, lb.id, app.id);
    expect(lb.backends[app.id]?.healthy).toBe(true);
    disconnect(state, edgeIdOf(lb.id, app.id));
    expect(lb.backends[app.id]).toBeUndefined();
    expect(state.outgoing.get(lb.id)).toBeUndefined();
  });
});

describe('node lifecycle', () => {
  it('removes a node together with its wires', () => {
    const { state, site, lb, app } = world();
    connect(state, site.id, lb.id);
    connect(state, lb.id, app.id);
    removeNode(state, lb.id);
    expect(state.nodes.has(lb.id)).toBe(false);
    expect(state.edges.size).toBe(0);
    expect(state.outgoing.size).toBe(0);
  });

  it('makes a second Postgres linked to the first a replica of its cluster', () => {
    const { state, db } = world();
    const second = createNode(state, 'postgres', origin);
    expect(db.role).toBe('primary');
    expect(link(state, db.id, second.id).ok).toBe(true);
    expect(second.role).toBe('replica');
    expect(second.cluster).toBe(db.cluster);
  });

  it('keeps replication links out of the request wiring index', () => {
    const { state, db } = world();
    const second = createNode(state, 'postgres', origin);
    link(state, db.id, second.id);
    expect(state.outgoing.get(second.id)).toBeUndefined();
    expect(state.outgoing.get(db.id)).toBeUndefined();
  });

  it('demotes a revived former primary when another primary exists in its cluster', () => {
    const { state, db } = world();
    const second = createNode(state, 'postgres', origin);
    link(state, db.id, second.id);
    setNodeUp(state, db.id, false);
    promote(state, second.id);
    advancePromotions(state, 10);
    setNodeUp(state, db.id, true);
    expect(db.role).toBe('replica');
  });
});

describe('websites', () => {
  it('get a random, unique domain name that is the same for the same seed', () => {
    const names = (seed: number) => {
      const state = createEmptyState(seed);
      return Array.from({ length: 5 }, () => createNode(state, 'website', origin).label);
    };
    const first = names(7);
    expect(first.every((name) => /^[a-z]+\.[a-z]+$/.test(name))).toBe(true);
    expect(new Set(first).size).toBe(first.length);
    expect(names(7)).toEqual(first);
  });

  it('start with the default users, clamped and rounded when changed', () => {
    const { state, site, lb } = world();
    expect(site.users).toBe(SIM_CONFIG.website.defaultUsers);
    setWebsiteUsers(state, site.id, 1234.6);
    expect(site.users).toBe(1235);
    setWebsiteUsers(state, site.id, -5);
    expect(site.users).toBe(0);
    setWebsiteUsers(state, site.id, 1e9);
    expect(site.users).toBe(20000);
    expect(setWebsiteUsers(state, lb.id, 10).ok).toBe(false);
  });

  it('cannot be killed or stopped', () => {
    const { state, site } = world();
    expect(setNodeUp(state, site.id, false).ok).toBe(false);
    expect(stopNode(state, site.id).ok).toBe(false);
    expect(site.up).toBe(true);
  });
});
