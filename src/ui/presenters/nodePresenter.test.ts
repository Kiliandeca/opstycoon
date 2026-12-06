import { describe, expect, it } from 'vitest';
import { Simulation, starterScenario } from '../../sim';
import { presentNode } from './nodePresenter';

const sim = () => new Simulation({ seed: 1, scenario: starterScenario });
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
    for (let i = 0; i < 120; i++) s.step();
    expect(view(s, 'website').stats).toMatch(/^2,000 users · \d+\/s sent/);
    expect(view(s, 'redis').stats).toMatch(/served/);
  });
});
