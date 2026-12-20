import { describe, expect, it } from 'vitest';
import { testSimulation } from '../../sim/testing';
import { basicScenario } from '../../sim';
import { NODE_HEIGHT, NODE_WIDTH, borderPoint, hopEndpoints, outputOffset } from './geometry';

describe('port geometry (D023)', () => {
  it('spreads a node outputs evenly: SQL above, Redis below', () => {
    expect(outputOffset(['postgres', 'redis'], 'postgres')).toBeCloseTo(1 / 3);
    expect(outputOffset(['postgres', 'redis'], 'redis')).toBeCloseTo(2 / 3);
    expect(outputOffset(['mysql'], 'mysql')).toBe(0.5);
    expect(outputOffset(['http'], 'http')).toBe(0.5);
  });

  it('starts packets at the output of the wire protocol, and cache misses back at it', () => {
    const state = testSimulation({ seed: 1, scenario: basicScenario }).getState();
    const app = state.nodes.get('app-1');
    const pg = state.nodes.get('pg-1');
    const redis = state.nodes.get('redis');
    if (!app || !pg || !redis) throw new Error('starter nodes missing');

    const toDb = hopEndpoints(state, 'app-1', 'pg-1');
    expect(toDb?.start).toEqual({
      x: app.position.x + NODE_WIDTH,
      y: app.position.y + NODE_HEIGHT / 3,
    });
    expect(toDb?.end).toEqual({ x: pg.position.x, y: pg.position.y + NODE_HEIGHT / 2 });

    const miss = hopEndpoints(state, 'redis', 'app-1');
    expect(miss?.start).toEqual({ x: redis.position.x, y: redis.position.y + NODE_HEIGHT / 2 });
    expect(miss?.end).toEqual({ x: app.position.x + NODE_WIDTH, y: app.position.y + (NODE_HEIGHT * 2) / 3 });
  });
});

describe('replication line ends (D031)', () => {
  const at = { x: 0, y: 0 };
  it('float on the border, on the side facing the other node', () => {
    expect(borderPoint(at, { x: NODE_WIDTH / 2, y: 500 })).toEqual({ x: NODE_WIDTH / 2, y: NODE_HEIGHT });
    expect(borderPoint(at, { x: NODE_WIDTH / 2, y: -500 })).toEqual({ x: NODE_WIDTH / 2, y: 0 });
    expect(borderPoint(at, { x: 900, y: NODE_HEIGHT / 2 })).toEqual({ x: NODE_WIDTH, y: NODE_HEIGHT / 2 });
  });

  it('meet a corner-ward direction on whichever edge it crosses first', () => {
    const point = borderPoint(at, { x: NODE_WIDTH / 2 + 1000, y: NODE_HEIGHT / 2 + 1000 });
    expect(point.y).toBeCloseTo(NODE_HEIGHT);
    expect(point.x).toBeCloseTo(NODE_WIDTH / 2 + NODE_HEIGHT / 2);
  });
});
