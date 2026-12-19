import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from './config';
import { footprintMb, memoryProfile, requestCpuSeconds, vmSize, vmUsage } from './resources';
import { createSave, parseSave } from './save';
import { emptyScenario } from './scenarios/starter';
import { Simulation } from './simulation';
import { isWaitingToRestart } from './starts';
import { run, runUntilStarted, starterSim } from './testing';
import type { DeepReadonly, Packet, SimNode, SimState, VmSizeId } from './types';

const origin = { x: 0, y: 0 };
const cost = SIM_CONFIG.resources.cpuSeconds;

function nodeOf(sim: Simulation, id: string): DeepReadonly<SimNode> {
  const node = sim.getState().nodes.get(id);
  if (!node) throw new Error(`no node ${id}`);
  return node;
}

/** An empty world with one VM of `size` and the given components on it. */
function vmWith(types: SimNode['type'][], size: VmSizeId = SIM_CONFIG.resources.defaultVmSize) {
  const sim = new Simulation({ seed: 1, scenario: emptyScenario });
  sim.dispatch({ type: 'createVm', position: origin });
  const [vm] = sim.getState().vms.values();
  if (!vm) throw new Error('no vm');
  sim.dispatch({ type: 'setVmSize', vmId: vm.id, size });
  for (const componentType of types)
    sim.dispatch({ type: 'addNode', componentType, position: origin, host: vm.id });
  runUntilStarted(sim);
  return { sim, vmId: vm.id };
}

describe('VM sizes (D105)', () => {
  it('gives a new VM 2 vCPU and 4 GB, and resizes it from the list only', () => {
    const { sim, vmId } = vmWith([]);
    sim.dispatch({ type: 'setVmSize', vmId, size: '2c-4g' });
    expect(vmSize(sim.getState().vms.get(vmId)?.size ?? '1c-2g')).toEqual({
      id: '2c-4g',
      vcpus: 2,
      memoryMb: 4096,
    });
    expect(sim.dispatch({ type: 'setVmSize', vmId, size: '8c-16g' }).ok).toBe(true);
    expect(sim.getState().vms.get(vmId)?.size).toBe('8c-16g');
    expect(sim.dispatch({ type: 'setVmSize', vmId, size: '3c-5g' as '1c-2g' }).ok).toBe(false);
  });

  it('keeps sizes in saves, and gives VMs of older saves the default size', () => {
    const { sim, vmId } = vmWith([], '4c-8g');
    const save = createSave(sim.getState() as SimState);
    const parsed = parseSave(JSON.stringify(save));
    expect(parsed.ok && parsed.save.world.vms[0]?.size).toBe('4c-8g');

    const old = JSON.parse(JSON.stringify(save)) as { world: { vms: Record<string, unknown>[] } };
    delete old.world.vms[0]?.size;
    const migrated = parseSave(JSON.stringify(old));
    expect(migrated.ok && migrated.save.world.vms.find((vm) => vm.id === vmId)?.size).toBe('2c-4g');
  });
});

describe('CPU per request (D100)', () => {
  const packet = (kind: 'read' | 'write', searchOp?: 'query' | 'index') =>
    ({ kind, ...(searchOp ? { searchOp } : {}) }) as unknown as Packet;

  it('charges each request type its own cost per component', () => {
    const { sim } = vmWith(['postgres', 'elasticsearch', 'loadBalancer', 'redis']);
    const byType = (type: SimNode['type']) => {
      const node = [...sim.getState().nodes.values()].find((n) => n.type === type);
      if (!node) throw new Error(type);
      return node;
    };
    const pg = byType('postgres');
    expect(requestCpuSeconds(pg, packet('write'), 'serve')).toBeGreaterThan(
      requestCpuSeconds(pg, packet('read'), 'serve'),
    );
    const es = byType('elasticsearch');
    expect(requestCpuSeconds(es, packet('read', 'query'), 'serve')).toBe(cost.searchQuery);
    expect(requestCpuSeconds(es, packet('write', 'index'), 'serve')).toBe(cost.searchIndex);
    expect(requestCpuSeconds(es, packet('read', 'query'), 'forward')).toBe(cost.searchCoordinate);
    // The app's own code costs far more than proxying or a Redis command.
    // An app server needs a website to be placed: its type alone sets its cost.
    const app = requestCpuSeconds({ type: 'appServer' } as SimNode, packet('read'), 'forward');
    expect(app).toBeGreaterThan(100 * requestCpuSeconds(byType('loadBalancer'), packet('read'), 'forward'));
    expect(app).toBeGreaterThan(100 * requestCpuSeconds(byType('redis'), packet('read'), 'serve'));
  });

  it('measures what each node used in the last window: an app pays every request it handles', () => {
    const sim = starterSim();
    run(sim, 10);
    const state = sim.getState();
    const app = nodeOf(sim, 'app-1');
    expect(app.metrics.forwardedPerSecond).toBeGreaterThan(0);
    // An app server forwards every request it gets (to Redis or SQL), a cache miss twice.
    expect(state.cpuRates.get('app-1')).toBeCloseTo(app.metrics.forwardedPerSecond * cost.app, 9);
    // The primary serves the queries; its replica pays for applying the writes streamed to it.
    expect(state.cpuRates.get('pg-1') ?? 0).toBeGreaterThan(0);
    expect(state.cpuRates.get('pg-2') ?? 0).toBeGreaterThan(0);
    expect(state.cpuRates.get('pg-2') ?? 0).toBeLessThan(state.cpuRates.get('pg-1') ?? 0);
  });

  it('adds up a VM’s components, and flags it starved when they want more than its vCPUs', () => {
    const sim = starterSim();
    run(sim, 3);
    const state = sim.getState() as SimState;
    const vmId = nodeOf(sim, 'app-3').vmId ?? '';
    const usage = vmUsage(state, vmId);
    expect(usage?.cpuDemandCores).toBeCloseTo(
      (state.cpuRates.get('app-3') ?? 0) + (state.cpuRates.get('redis') ?? 0),
      9,
    );
    expect(usage?.cpuStarved).toBe(false);

    state.cpuRates.set('app-3', 2.5);
    const starved = vmUsage(state, vmId);
    expect(starved?.cpuStarved).toBe(true);
    expect(starved?.cpuShare).toBe(1);
  });
});

describe('Memory footprints by runtime family (D106)', () => {
  const footprint = (type: SimNode['type'], memoryMb: number) => {
    const { sim } = vmWith([type]);
    const node = [...sim.getState().nodes.values()][0];
    const profile = node && memoryProfile(node);
    if (!profile) throw new Error(type);
    return footprintMb(profile, memoryMb);
  };
  const mem = SIM_CONFIG.resources.memory;

  it('sizes Elasticsearch’s JVM heap to half the RAM, plus memory outside the heap', () => {
    expect(footprint('elasticsearch', 4096)).toBe(2048 + mem.jvmOffHeapMb);
    expect(footprint('elasticsearch', 16384)).toBe(8192 + mem.jvmOffHeapMb);
  });

  it('sizes Postgres shared_buffers at 25% and the InnoDB buffer pool as innodb_dedicated_server does', () => {
    expect(footprint('postgres', 4096)).toBe(1024 + mem.postgresProcessesMb);
    expect(footprint('mysql', 4096)).toBe(2048 + mem.mysqlProcessMb);
    expect(footprint('mysql', 8192)).toBe(6144 + mem.mysqlProcessMb);
  });

  it('counts the OS and every running component, and overflows when two self-sizing servers share a VM', () => {
    const { sim, vmId } = vmWith(['postgres', 'elasticsearch']);
    const usage = vmUsage(sim.getState(), vmId);
    const expected = mem.osMb + 1024 + mem.postgresProcessesMb + 2048 + mem.jvmOffHeapMb;
    expect(usage?.memoryMb).toBe(expected);
    // 4 GB: Linux, a quarter for Postgres, half for Elasticsearch: no room left for an app.
    expect(usage?.memoryMb).toBeGreaterThan(4096 - mem.appMb);

    sim.dispatch({ type: 'setVmUp', vmId, up: false });
    expect(vmUsage(sim.getState(), vmId)?.memoryMb).toBe(0);
  });
});

describe('OOM killer (D107)', () => {
  const mem = SIM_CONFIG.resources.memory;

  const start = SIM_CONFIG.resources.startSeconds;
  const delay = SIM_CONFIG.resources.restartDelaySeconds;
  const nodeOf = (sim: Simulation, type: SimNode['type']) =>
    [...sim.getState().nodes.values()].filter((node) => node.type === type);

  it('raises a starting component’s memory with its start, from nothing to its footprint (D113)', () => {
    const { sim, vmId } = vmWith([]);
    sim.dispatch({ type: 'addNode', componentType: 'postgres', position: origin, host: vmId });
    expect(vmUsage(sim.getState(), vmId)?.memoryMb).toBe(mem.osMb);
    run(sim, start.postgres / 2);
    const half = (1024 + mem.postgresProcessesMb) / 2;
    expect(vmUsage(sim.getState(), vmId)?.memoryMb).toBeCloseTo(mem.osMb + half, -1);
    runUntilStarted(sim);
    expect(vmUsage(sim.getState(), vmId)?.memoryMb).toBe(mem.osMb + 1024 + mem.postgresProcessesMb);
  });

  it('kills a start that runs out of memory partway, shows it OOM killed, then restarts it: a crash loop', () => {
    // 2 GB: Linux 256 + Postgres 612 leave 1,180 MB; Elasticsearch needs 1,280 MB once started.
    const { sim, vmId } = vmWith(['postgres'], '1c-2g');
    sim.dispatch({ type: 'addNode', componentType: 'elasticsearch', position: origin, host: vmId });
    const [es] = nodeOf(sim, 'elasticsearch');
    // On 1 vCPU its start gets 1 of the 1.5 cores it wants (D115), so it takes 1.5 times as long.
    const slowStart = start.jvm * (SIM_CONFIG.resources.startCpuCores.jvm / 1);
    // Killed at about 92% of its start, before it ever answers.
    run(sim, slowStart * 0.97);
    expect(es?.oomKilled).toBe(true);
    expect(es?.starting).toMatchObject({ kind: 'restart' });
    expect(isWaitingToRestart(es as SimNode)).toBe(true);
    expect(vmUsage(sim.getState(), vmId)?.memoryShare).toBeLessThanOrEqual(1);
    // The service manager launches it again after a moment (D114).
    run(sim, delay + 0.1);
    expect(isWaitingToRestart(es as SimNode)).toBe(false);
    expect(es?.starting?.kind).toBe('restart');
    expect(es?.oomKilled).toBe(true);
    // And it's killed again partway, over and over.
    let elapsed = 0;
    while (!isWaitingToRestart(es as SimNode) && elapsed < slowStart * 2) {
      run(sim, 0.25);
      elapsed += 0.25;
    }
    expect(isWaitingToRestart(es as SimNode)).toBe(true);
    expect(elapsed).toBeLessThan(slowStart);
    expect(nodeOf(sim, 'postgres')[0]?.oomKilled).toBeUndefined();
  });

  it('kills the biggest process by then: a starting component can push out a running one', () => {
    // 4 GB: Linux 256 + Postgres 1,124 + Elasticsearch 2,304 = 3,684 MB. A second Elasticsearch
    // grows past the free 412 MB while still small, so the running one, the biggest, is killed.
    const { sim, vmId } = vmWith(['postgres', 'elasticsearch']);
    const [running] = nodeOf(sim, 'elasticsearch');
    sim.dispatch({ type: 'addNode', componentType: 'elasticsearch', position: origin, host: vmId });
    run(sim, start.jvm / 2);
    expect(running?.oomKilled).toBe(true);
    expect(nodeOf(sim, 'elasticsearch')[1]?.oomKilled).toBeUndefined();
    expect(vmUsage(sim.getState(), vmId)?.memoryShare).toBeLessThanOrEqual(1);
  });

  it('kills when a smaller size no longer fits, and the restart clears the mark once it fits', () => {
    const { sim, vmId } = vmWith(['postgres', 'elasticsearch'], '4c-8g');
    expect([...sim.getState().nodes.values()].some((node) => node.oomKilled)).toBe(false);
    // 2 GB: Linux 256 + Postgres 612 + Elasticsearch 1,280 = 2,148 MB: Elasticsearch, the biggest, goes.
    sim.dispatch({ type: 'setVmSize', vmId, size: '1c-2g' });
    const es = [...sim.getState().nodes.values()].find((node) => node.type === 'elasticsearch');
    expect(es?.oomKilled).toBe(true);
    expect(vmUsage(sim.getState(), vmId)?.memoryMb).toBe(mem.osMb + 512 + mem.postgresProcessesMb);

    // Back to 8 GB: the restart finishes and clears the mark.
    sim.dispatch({ type: 'setVmSize', vmId, size: '4c-8g' });
    runUntilStarted(sim);
    const back = sim.getState().nodes.get(es?.id ?? '');
    expect(back?.up).toBe(true);
    expect(back?.starting).toBeUndefined();
    expect(back?.oomKilled).toBeUndefined();
  });
});

describe('CPU during a start (D115)', () => {
  const cores = SIM_CONFIG.resources.startCpuCores;
  const start = SIM_CONFIG.resources.startSeconds;

  it('charges each software its start CPU, a JVM much more than a database', () => {
    const { sim, vmId } = vmWith([], '4c-8g');
    sim.dispatch({ type: 'addNode', componentType: 'elasticsearch', position: origin, host: vmId });
    sim.dispatch({ type: 'addNode', componentType: 'postgres', position: origin, host: vmId });
    run(sim, 2);
    const usage = vmUsage(sim.getState(), vmId);
    const [es, pg] = [...sim.getState().nodes.values()];
    const coresOf = (id: string | undefined) => usage?.nodes.find((row) => row.nodeId === id)?.cpuCores;
    expect(coresOf(es?.id)).toBeCloseTo(cores.jvm, 1);
    expect(coresOf(pg?.id)).toBeCloseTo(cores.postgres, 1);
  });

  it('starts at full speed on a VM with room, slower when the starts want more than its vCPUs', () => {
    const roomy = vmWith([], '4c-8g');
    roomy.sim.dispatch({
      type: 'addNode',
      componentType: 'elasticsearch',
      position: origin,
      host: roomy.vmId,
    });
    run(roomy.sim, start.jvm + 0.1);
    expect([...roomy.sim.getState().nodes.values()][0]?.starting).toBeUndefined();

    // A JVM start wants 1.5 cores; on 1 vCPU it gets 2/3 of that, so it takes 1.5 times as long.
    const tight = vmWith([], '1c-2g');
    tight.sim.dispatch({
      type: 'addNode',
      componentType: 'elasticsearch',
      position: origin,
      host: tight.vmId,
    });
    const [es] = [...tight.sim.getState().nodes.values()];
    run(tight.sim, start.jvm);
    expect(es?.starting?.remaining).toBeCloseTo(start.jvm / 3, 0);
    expect(vmUsage(tight.sim.getState(), tight.vmId)?.cpuShare).toBeCloseTo(1, 1);
    run(tight.sim, start.jvm * 0.5 + 0.1);
    expect(es?.starting).toBeUndefined();
  });
});
