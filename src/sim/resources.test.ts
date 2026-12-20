import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from './config';
import {
  allocateHeap,
  footprintMb,
  jvmHeap,
  memoryProfile,
  requestCpuSeconds,
  vmSize,
  vmUsage,
} from './resources';
import { createSave, parseSave } from './save';
import { emptyScenario, starterScenario } from './scenarios/starter';
import { Simulation } from './simulation';
import { isWaitingToRestart } from './starts';
import { HISTORY_POINTS, run, runUntilStarted, starterSim } from './testing';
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

/** The OS's memory on a VM right now: it wanders a little around its footprint (D153). */
const osNow = (sim: Simulation, vmId: string): number => vmUsage(sim.getState(), vmId)?.os.memoryMb ?? 0;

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
    // An app server forwards every request it gets (to Redis or SQL), a cache miss twice. It counts
    // one when processed, but pays for it as it arrives (D130): allow for the few in between.
    expect(
      Math.abs((state.cpuRates.get('app-1') ?? 0) - app.metrics.forwardedPerSecond * cost.app),
    ).toBeLessThan(3 * cost.app);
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

  it('keeps Postgres and MySQL caches at their 128 MB defaults on any VM (D117)', () => {
    const postgres = mem.postgresSharedBuffersMb + mem.postgresProcessesMb;
    const mysql = mem.mysqlBufferPoolMb + mem.mysqlProcessMb;
    expect(footprint('postgres', 4096)).toBe(postgres);
    expect(footprint('postgres', 16384)).toBe(postgres);
    expect(footprint('mysql', 4096)).toBe(mysql);
    expect(footprint('mysql', 16384)).toBe(mysql);
  });

  it('counts the OS and every running component: a JVM starts with a quarter of its heap resident (D119)', () => {
    const { sim, vmId } = vmWith(['mysql', 'elasticsearch']);
    const usage = vmUsage(sim.getState(), vmId);
    // 4 GB: Elasticsearch's heap is 2,048 MB, a quarter of it resident once started.
    const baseline = 2048 * mem.jvmBaselineHeapShare + mem.jvmOffHeapMb;
    expect(usage?.memoryMb).toBeCloseTo(
      osNow(sim, vmId) + mem.mysqlBufferPoolMb + mem.mysqlProcessMb + baseline,
      6,
    );

    sim.dispatch({ type: 'setVmUp', vmId, up: false });
    expect(vmUsage(sim.getState(), vmId)?.memoryMb).toBe(0);
  });
});

/** Make a JVM node allocate `mb` of heap, as its requests would (D119). */
function allocate(sim: Simulation, node: DeepReadonly<SimNode> | undefined, mb: number): void {
  if (!node) throw new Error('no node');
  allocateHeap(sim.getState() as SimState, node as SimNode, mb);
}

describe('JVM heap (D119)', () => {
  const mem = SIM_CONFIG.resources.memory;

  it('makes more of the heap resident as requests allocate, up to all of it, and never less', () => {
    const { sim, vmId } = vmWith(['elasticsearch']);
    const [es] = [...sim.getState().nodes.values()];
    expect(jvmHeap(sim.getState(), es as SimNode)).toEqual({ residentMb: 512, usedMb: 512, maxMb: 2048 });
    allocate(sim, es, 500);
    expect(jvmHeap(sim.getState(), es as SimNode)?.residentMb).toBe(1012);
    allocate(sim, es, 5000);
    const heap = jvmHeap(sim.getState(), es as SimNode);
    expect(heap?.residentMb).toBe(2048);
    expect(vmUsage(sim.getState(), vmId)?.memoryMb).toBeCloseTo(
      osNow(sim, vmId) + 2048 + mem.jvmOffHeapMb,
      6,
    );
  });

  it('collects garbage when heap used reaches 70%, back to the live data: a sawtooth', () => {
    const { sim } = vmWith(['elasticsearch']);
    const [es] = [...sim.getState().nodes.values()];
    const used = () => jvmHeap(sim.getState(), es as SimNode)?.usedMb ?? 0;
    const seen: number[] = [];
    for (let i = 0; i < 200; i++) {
      allocate(sim, es, 20);
      seen.push(used());
    }
    // It climbs, drops to 20% of 2,048 MB at each collection, and climbs again.
    expect(Math.max(...seen)).toBeLessThan(2048 * mem.jvmGcTriggerShare);
    expect(seen.filter((mb, k) => k > 0 && mb < (seen[k - 1] ?? 0)).length).toBeGreaterThan(2);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(2048 * mem.jvmLiveHeapShare);
  });

  it('grows with the searches a node serves', () => {
    const sim = new Simulation({ seed: 1, scenario: starterScenario });
    run(sim, 2);
    const nodes = [...sim.getState().nodes.values()].filter((node) => node.type === 'elasticsearch');
    run(sim, 30);
    const heaps = nodes.map((node) => jvmHeap(sim.getState(), node as SimNode));
    const busy = heaps.filter((heap) => heap && heap.residentMb > heap.maxMb * mem.jvmBaselineHeapShare);
    expect(busy.length).toBeGreaterThan(0);
  });

  it('starts over at its baseline when its process restarts', () => {
    const { sim } = vmWith(['elasticsearch']);
    const [es] = [...sim.getState().nodes.values()];
    allocate(sim, es, 5000);
    sim.dispatch({ type: 'setNodeUp', nodeId: es?.id ?? '', up: false });
    sim.dispatch({ type: 'setNodeUp', nodeId: es?.id ?? '', up: true });
    runUntilStarted(sim);
    expect(jvmHeap(sim.getState(), es as SimNode)?.residentMb).toBe(512);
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
    expect(vmUsage(sim.getState(), vmId)?.memoryMb).toBeCloseTo(osNow(sim, vmId), 6);
    // Installing uses no memory (D156); then it rises with the start.
    run(sim, SIM_CONFIG.resources.installSeconds);
    expect(vmUsage(sim.getState(), vmId)?.memoryMb).toBeCloseTo(osNow(sim, vmId), 6);
    run(sim, start.postgres / 2);
    const postgres = mem.postgresSharedBuffersMb + mem.postgresProcessesMb;
    const half = postgres / 2;
    expect(vmUsage(sim.getState(), vmId)?.memoryMb).toBeCloseTo(osNow(sim, vmId) + half, -1);
    runUntilStarted(sim);
    expect(vmUsage(sim.getState(), vmId)?.memoryMb).toBeCloseTo(osNow(sim, vmId) + postgres, 6);
  });

  it('kills a JVM whose heap grows past the free memory minutes after it started, then restarts it', () => {
    // 2 GB: Linux 256 + Postgres 228 + MySQL 228 + Redis 100 leave 1,236 MB. Elasticsearch starts
    // with 512 MB resident (a quarter of its 1,024 MB heap, plus off-heap): it fits.
    const { sim, vmId } = vmWith(['postgres', 'mysql', 'redis', 'elasticsearch'], '1c-2g');
    const [es] = nodeOf(sim, 'elasticsearch');
    expect(es?.oomKilled).toBeUndefined();
    // Under load its heap becomes resident; past about 960 MB of heap it no longer fits.
    allocate(sim, es, 1000);
    run(sim, 0.1);
    expect(es?.oomKilled).toBe(true);
    expect(isWaitingToRestart(es as SimNode)).toBe(true);
    expect(vmUsage(sim.getState(), vmId)?.memoryShare).toBeLessThanOrEqual(1);
    // It shows OOM killed for a moment (D114), restarts, and fits again at its baseline.
    run(sim, delay + 0.1);
    expect(es?.starting?.kind).toBe('restart');
    runUntilStarted(sim);
    expect(es?.oomKilled).toBeUndefined();
    expect(jvmHeap(sim.getState(), es as SimNode)?.residentMb).toBe(256);
  });

  it('kills the biggest process by then: a starting component can push out a running one', () => {
    // 2 GB: Linux 256 + Postgres 228 + a busy Elasticsearch with its whole heap resident (1,280 MB)
    // leave 284 MB. A second Elasticsearch passes that halfway through its start, while still the
    // smaller: the running one, the biggest, is killed.
    const { sim, vmId } = vmWith(['postgres', 'elasticsearch'], '1c-2g');
    const [running] = nodeOf(sim, 'elasticsearch');
    allocate(sim, running, 5000);
    sim.dispatch({ type: 'addNode', componentType: 'elasticsearch', position: origin, host: vmId });
    let elapsed = 0;
    while (!running?.oomKilled && elapsed < 40) {
      run(sim, 0.25);
      elapsed += 0.25;
    }
    expect(running?.oomKilled).toBe(true);
    expect(nodeOf(sim, 'elasticsearch')[1]?.oomKilled).toBeUndefined();
    expect(vmUsage(sim.getState(), vmId)?.memoryShare).toBeLessThanOrEqual(1);
  });

  it('reboots a resized VM, so a JVM starts over with the heap of its new size', () => {
    const { sim, vmId } = vmWith(['elasticsearch'], '4c-8g');
    const [es] = nodeOf(sim, 'elasticsearch');
    allocate(sim, es, 10000);
    expect(jvmHeap(sim.getState(), es as SimNode)?.residentMb).toBe(4096);
    // A resize stops the VM, which boots with its new size, then everything starts (D118, D123).
    sim.dispatch({ type: 'setVmSize', vmId, size: '1c-2g' });
    expect(sim.getState().vms.get(vmId)?.stopping).toBeDefined();
    runUntilStarted(sim);
    expect(jvmHeap(sim.getState(), es as SimNode)).toEqual({ residentMb: 256, usedMb: 256, maxMb: 1024 });
  });
});

describe('CPU during a start (D115)', () => {
  const cores = SIM_CONFIG.resources.startCpuCores;
  const start = SIM_CONFIG.resources.startSeconds;

  it('charges each software its start CPU, a JVM much more than a database', () => {
    const { sim, vmId } = vmWith([], '4c-8g');
    sim.dispatch({ type: 'addNode', componentType: 'elasticsearch', position: origin, host: vmId });
    sim.dispatch({ type: 'addNode', componentType: 'postgres', position: origin, host: vmId });
    run(sim, SIM_CONFIG.resources.installSeconds + 2);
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
    run(roomy.sim, SIM_CONFIG.resources.installSeconds + start.jvm + 0.1);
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
    run(tight.sim, SIM_CONFIG.resources.installSeconds + start.jvm);
    expect(es?.starting?.remaining).toBeCloseTo(start.jvm / 3, 0);
    expect(vmUsage(tight.sim.getState(), tight.vmId)?.cpuShare).toBeCloseTo(1, 1);
    run(tight.sim, start.jvm * 0.5 + 0.1);
    expect(es?.starting).toBeUndefined();
  });
});

describe('VM history for the graphs (D120)', () => {
  it('records CPU and memory with the VM size each second, null while down, for the last 2 minutes', () => {
    const { sim, vmId } = vmWith(['postgres']);
    const history = () => sim.getState().vmHistory.get(vmId) ?? [];
    const before = history().length;
    run(sim, 3);
    expect(history().length).toBe(Math.min(before + 3, 120));
    const last = history().at(-1);
    // The OS's memory wanders a little between the sample and now (D153).
    expect(last?.memoryMb).toBeCloseTo(vmUsage(sim.getState(), vmId)?.memoryMb ?? 0, -1);
    expect(last?.cpuCores).toBeGreaterThanOrEqual(0);
    expect(last).toMatchObject({ vcpus: 2, memoryLimitMb: 4096 });

    // A resize shows as a step in the limit; the VM reboots meanwhile (D118), and its boot shows (D122).
    sim.dispatch({ type: 'setVmSize', vmId, size: '4c-8g' });
    run(sim, 1);
    expect(history().at(-1)).toMatchObject({ cpuCores: 1, vcpus: 4, memoryLimitMb: 8192 });

    sim.dispatch({ type: 'setVmUp', vmId, up: false });
    run(sim, 1);
    expect(history().at(-1)).toMatchObject({ cpuCores: null, memoryMb: null });

    run(sim, SIM_CONFIG.historySeconds + 5);
    expect(Math.abs(history().length - HISTORY_POINTS)).toBeLessThanOrEqual(1);
  });
});

describe('VM boot usage (D122)', () => {
  it('uses 1 vCPU for the OS while booting, its memory rising to the OS footprint', () => {
    const { sim, vmId } = vmWith(['postgres']);
    const { osMb } = SIM_CONFIG.resources.memory;
    sim.dispatch({ type: 'setVmUp', vmId, up: false });
    sim.dispatch({ type: 'setVmUp', vmId, up: true });
    expect(vmUsage(sim.getState(), vmId)).toMatchObject({ cpuDemandCores: 1, memoryMb: 0 });

    run(sim, SIM_CONFIG.resources.vmBootSeconds / 2);
    const half = vmUsage(sim.getState(), vmId);
    expect(half?.os.cpuCores).toBe(1);
    // The OS's memory wanders by up to 5% (D153).
    expect(Math.abs((half?.memoryMb ?? 0) - osMb / 2)).toBeLessThanOrEqual((osMb / 2) * 0.06);
    // Nothing else runs yet: the components start once the boot ends.
    expect(half?.nodes.every((row) => row.cpuCores === 0 && row.memoryMb === 0)).toBe(true);

    run(sim, SIM_CONFIG.resources.vmBootSeconds / 2 + 0.1);
    const os = vmUsage(sim.getState(), vmId)?.os;
    expect(os?.cpuCores).toBe(0);
    expect(Math.abs((os?.memoryMb ?? 0) - osMb)).toBeLessThanOrEqual(osMb * 0.05);
  });

  it('caps the boot CPU at the VM vCPUs and uses nothing while down', () => {
    const { sim, vmId } = vmWith(['redis']);
    sim.dispatch({ type: 'setVmUp', vmId, up: false });
    expect(vmUsage(sim.getState(), vmId)).toMatchObject({ cpuDemandCores: 0, memoryMb: 0 });
    sim.dispatch({ type: 'setVmSize', vmId, size: '1c-2g' });
    sim.dispatch({ type: 'setVmUp', vmId, up: true });
    expect(vmUsage(sim.getState(), vmId)?.os.cpuCores).toBeLessThanOrEqual(1);
  });
});

describe('component history for the graphs (D124)', () => {
  it('records its CPU and resident memory each second, null while it is down', () => {
    const { sim, vmId } = vmWith(['postgres']);
    const id = [...sim.getState().nodes.values()].find((node) => node.type === 'postgres')?.id ?? '';
    const history = () => sim.getState().nodeHistory.get(id) ?? [];
    run(sim, 2);
    const row = vmUsage(sim.getState(), vmId)?.nodes.find((n) => n.nodeId === id);
    expect(history().at(-1)?.memoryMb).toBeCloseTo(row?.memoryMb ?? -1, 5);
    expect(history().at(-1)?.cpuCores).toBeGreaterThanOrEqual(0);

    sim.dispatch({ type: 'setNodeUp', nodeId: id, up: false });
    run(sim, 1);
    expect(history().at(-1)).toMatchObject({ cpuCores: null, memoryMb: null });

    run(sim, SIM_CONFIG.historySeconds + 2);
    expect(Math.abs(history().length - HISTORY_POINTS)).toBeLessThanOrEqual(1);
  });
});
