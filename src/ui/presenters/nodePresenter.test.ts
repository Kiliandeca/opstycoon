import { describe, expect, it } from 'vitest';
import { ROUND_TRIP_SECONDS, run, testSimulation } from '../../sim/testing';
import { Simulation, basicScenario } from '../../sim';
import { appProfile, appRequirements, presentNode, showsForwarded, trafficStats } from './nodePresenter';

const sim = () => testSimulation({ seed: 1, scenario: basicScenario });
const view = (s: Simulation, id: string) => {
  const node = s.getState().nodes.get(id);
  if (!node) throw new Error(`missing ${id}`);
  return presentNode(s.getState(), node);
};

describe('presentNode', () => {
  it('shows the Postgres role as a badge', () => {
    expect(view(sim(), 'pg-1').badges).toContain('primary');
    expect(view(sim(), 'pg-2').badges).toContain('replica');
  });

  it('shows load balancer backend health', () => {
    expect(view(sim(), 'lb').badges).toContain('3/3 healthy');
  });

  it('marks a crashed node as down', () => {
    const s = sim();
    s.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    const v = view(s, 'app-1');
    expect(v.tone).toBe('down');
    expect(v.badges).toContain('down');
  });

  it('tells a stopped node or VM from a failed one (D187)', () => {
    const s = sim();
    expect(s.dispatch({ type: 'stopNode', nodeId: 'app-1' })).toEqual({ ok: true });
    s.dispatch({ type: 'stopVm', vmId: 'vm-db' });
    expect(view(s, 'app-1')).toMatchObject({ tone: 'stopped', running: false });
    expect(view(s, 'app-1').badges).toContain('stopped');
    expect(view(s, 'pg-2')).toMatchObject({ tone: 'stopped', running: false });
    expect(view(s, 'pg-2').badges).toContain('db-1 stopped');
    s.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: true });
    expect(view(s, 'app-1').tone).toBe('starting');
    // Killed after that, it's a failure again.
    s.dispatch({ type: 'setNodeUp', nodeId: 'app-1', up: false });
    expect(view(s, 'app-1').tone).toBe('down');
  });

  it('shows a component whose VM is down, naming the VM (D038)', () => {
    const s = sim();
    s.dispatch({ type: 'setVmUp', vmId: 'vm-db', up: false });
    const v = view(s, 'pg-2');
    expect(v.tone).toBe('down');
    expect(v.running).toBe(false);
    expect(v.hostDown).toBe(true);
    expect(v.badges).toContain('db-1 down');
    expect(v.host?.name).toBe('db-1');
  });

  it('reports traffic once metrics are available', () => {
    const s = sim();
    run(s, ROUND_TRIP_SECONDS);
    expect(view(s, 'website').stats).toMatch(/^2,000 users · \d+\/s sent/);
    expect(view(s, 'redis').stats).toMatch(/served/);
  });
});

describe('appRequirements', () => {
  it('reports a met SQL need with its cluster, and an optional Redis cache', () => {
    const s = sim();
    expect(appRequirements(s.getState(), 'app-1')).toEqual([
      { name: 'Postgres', required: true, met: true, detail: 'Connected to cluster main' },
      { name: 'Redis cache', required: false, met: true, detail: 'Connected' },
    ]);
  });

  it('reports needs that are no longer wired', () => {
    const s = sim();
    s.dispatch({ type: 'removeNode', nodeId: 'redis' });
    s.dispatch({ type: 'removeNode', nodeId: 'pg-1' });
    s.dispatch({ type: 'removeNode', nodeId: 'pg-2' });
    const [sql, redis] = appRequirements(s.getState(), 'app-1');
    expect(sql).toMatchObject({ met: false, detail: 'Not connected: its requests fail' });
    expect(redis).toMatchObject({
      required: false,
      met: false,
      detail: 'Not connected: reads go to Postgres',
    });
  });

  it('is empty for a node that is not an app server', () => {
    expect(appRequirements(sim().getState(), 'lb')).toEqual([]);
  });
});

describe('appProfile', () => {
  it('names the profile and explains the write share', () => {
    expect(appProfile({ writeShare: 1, dataSize: 1 })).toMatchObject({ kind: 'Balanced' });
    expect(appProfile({ writeShare: 2, dataSize: 1 }).kind).toBe('Write-heavy');
    expect(appProfile({ writeShare: 0.5, dataSize: 1 }).kind).toBe('Read-heavy');
    expect(appProfile({ writeShare: 1, dataSize: 1 }).explanation).toMatch(
      /^30% of its requests are writes, 70% reads\./,
    );
  });
});

describe('traffic summary (D136)', () => {
  const metrics = { servedPerSecond: 7, forwardedPerSecond: 9, failedPerSecond: 2 };

  it("doesn't show an app server's forwards, only what it served and failed", () => {
    expect(trafficStats(metrics, 'appServer')).toBe('7/s served · 2/s failed');
  });

  it('shows what other components forward', () => {
    expect(trafficStats(metrics, 'loadBalancer')).toBe('7/s served · 9/s fwd · 2/s failed');
    expect(trafficStats(metrics)).toBe('7/s served · 9/s fwd · 2/s failed');
  });

  it('shows no forwards for a website, only its requests per second (D143)', () => {
    expect(showsForwarded('website')).toBe(false);
    expect(showsForwarded('appServer')).toBe(false);
    expect(showsForwarded('loadBalancer')).toBe(true);
  });
});
