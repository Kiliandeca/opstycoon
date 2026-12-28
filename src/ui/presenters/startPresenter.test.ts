import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../../sim';
import { run, starterSim } from '../../sim/testing';
import { presentNode } from './nodePresenter';
import {
  autoRebootSeconds,
  bootProgressOf,
  movePhaseOf,
  startPhaseOf,
  startProgressOf,
} from './startPresenter';

const { installSeconds, moveStopSeconds, startSeconds, vmBootSeconds, vmStopSeconds } = SIM_CONFIG.resources;

describe('start button and phases (D155 to D157)', () => {
  it('fills one bar over a move’s stop, install and start, naming each phase (D157)', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' });
    const node = sim.getState().nodes.get('app-1');
    if (!node) throw new Error('missing app-1');
    const total = moveStopSeconds + installSeconds + startSeconds.app;
    expect(startPhaseOf(node)).toBe('stopping');
    expect(startProgressOf(node)).toEqual({ label: 'Stopping', remaining: total, total });
    run(sim, moveStopSeconds + 1);
    expect(startPhaseOf(node)).toBe('installing');
    expect(startProgressOf(node)?.label).toBe('Installing');
    expect(startProgressOf(node)?.remaining).toBeCloseTo(total - moveStopSeconds - 1, 1);
    expect(startProgressOf(node)?.total).toBe(total);
    run(sim, installSeconds);
    expect(startPhaseOf(node)).toBe('starting');
    expect(startProgressOf(node)?.label).toBe('Starting');
    expect(startProgressOf(node)?.remaining).toBeCloseTo(startSeconds.app - 1, 1);
    expect(startProgressOf(node)?.total).toBe(total);
  });

  it('fills one bar from a new VM’s provisioning to its component’s start (D201)', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'addNode', componentType: 'redis', position: { x: 0, y: 0 }, host: 'new' });
    const node = [...sim.getState().nodes.values()].at(-1);
    const vm = sim.getState().vms.get(node?.vmId ?? '');
    if (!node || !vm) throw new Error('nothing placed');
    const provision = SIM_CONFIG.resources.vmProvisionSeconds;
    const total = provision + vmBootSeconds + installSeconds + startSeconds.redis;
    expect(startProgressOf(node, vm)).toEqual({ label: 'Provisioning', remaining: total, total });
    expect(bootProgressOf(vm)).toMatchObject({ label: 'Provisioning', remaining: provision + vmBootSeconds });
    expect(presentNode(sim.getState(), node)).toMatchObject({ tone: 'starting', starting: 'provisioning' });
    let elapsed = provision + 0.5;
    run(sim, elapsed);
    expect(bootProgressOf(vm)).toMatchObject({ label: 'Booting', total: provision + vmBootSeconds });
    for (const [label, seconds] of [
      ['Booting', vmBootSeconds],
      ['Installing', installSeconds],
      ['Starting', 0],
    ] as const) {
      const progress = startProgressOf(node, vm);
      expect(progress).toMatchObject({ label, total });
      expect(progress?.remaining).toBeCloseTo(total - elapsed, 0);
      run(sim, seconds);
      elapsed += seconds;
    }
  });

  it('fills one bar over an install first move, while it still serves (D163)', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' });
    sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' });
    const node = () => {
      const found = sim.getState().nodes.get('app-1');
      if (!found) throw new Error('missing app-1');
      return found;
    };
    const total = installSeconds + moveStopSeconds + startSeconds.app;
    expect(startPhaseOf(node())).toBeNull();
    expect(movePhaseOf(node())).toBe('installing');
    expect(startProgressOf(node())).toEqual({ label: 'Installing', remaining: total, total });
    // Then the stop and the start continue the same bar.
    // A drain in between has no countdown: it lasts as long as its pending requests (D189).
    run(sim, installSeconds + 0.1);
    expect(startProgressOf(node())).toMatchObject({ label: 'Draining', remaining: null });
    for (let i = 0; i < 1000 && node().draining; i++) sim.step();
    expect(startProgressOf(node())?.label).toBe('Stopping');
    expect(startProgressOf(node())?.total).toBe(total);
    expect(startProgressOf(node())?.remaining).toBeCloseTo(total - installSeconds, 0);
  });

  it('fills one bar over a start first move: installing, then starting (D163)', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'unlockTech', techId: 'rolloutGraceful' });
    sim.dispatch({ type: 'unlockTech', techId: 'rolloutStartFirst' });
    sim.dispatch({ type: 'setHost', nodeId: 'app-1', vmId: 'vm-app-2' });
    const node = () => {
      const found = sim.getState().nodes.get('app-1');
      if (!found) throw new Error('missing app-1');
      return found;
    };
    const total = installSeconds + startSeconds.app;
    expect(startProgressOf(node())).toEqual({ label: 'Installing', remaining: total, total });
    run(sim, installSeconds + 1);
    expect(movePhaseOf(node())).toBe('starting');
    expect(startProgressOf(node())?.label).toBe('Starting');
    expect(startProgressOf(node())?.total).toBe(total);
  });

  it('reads Installing for a new component, then Starting', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'addNode', componentType: 'redis', position: { x: 0, y: 0 }, host: 'vm-app-3' });
    const redis = [...sim.getState().nodes.values()].at(-1);
    if (!redis) throw new Error('missing redis');
    expect(startPhaseOf(redis)).toBe('installing');
    const total = installSeconds + startSeconds.redis;
    expect(startProgressOf(redis)).toEqual({ label: 'Installing', remaining: total, total });
    run(sim, installSeconds + 0.1);
    expect(startProgressOf(redis)?.label).toBe('Starting');
    expect(startProgressOf(redis)?.total).toBe(total);
  });

  it('shows nothing for a running component', () => {
    const node = starterSim().getState().nodes.get('app-1');
    if (!node) throw new Error('missing app-1');
    expect(startPhaseOf(node)).toBeNull();
    expect(startProgressOf(node)).toBeNull();
  });
});

describe('VM button (D160)', () => {
  it('fills one bar over a resize’s stop and boot, naming each phase', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setVmSize', vmId: 'vm-app-1', size: '4c-8g' });
    const vm = () => sim.getState().vms.get('vm-app-1');
    const total = vmStopSeconds + vmBootSeconds;
    const first = vm();
    if (!first) throw new Error('missing vm-app-1');
    expect(bootProgressOf(first)).toEqual({ label: 'Stopping', remaining: total, total });
    run(sim, vmStopSeconds + 1);
    const booting = vm();
    if (!booting) throw new Error('missing vm-app-1');
    expect(bootProgressOf(booting)?.label).toBe('Booting');
    expect(bootProgressOf(booting)?.total).toBe(total);
    expect(bootProgressOf(booting)?.remaining).toBeCloseTo(vmBootSeconds - 1, 1);
  });

  it('fills over the boot alone after a reboot', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-1', up: false });
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-1', up: true });
    const vm = sim.getState().vms.get('vm-app-1');
    if (!vm) throw new Error('missing vm-app-1');
    expect(bootProgressOf(vm)).toEqual({ label: 'Booting', remaining: vmBootSeconds, total: vmBootSeconds });
  });

  it('counts down to an auto reboot, only once unlocked (D167)', () => {
    const sim = starterSim();
    const seconds = () => autoRebootSeconds(sim.getState().vms.get('vm-app-1'));
    sim.dispatch({ type: 'setVmUp', vmId: 'vm-app-1', up: false });
    run(sim, 1);
    expect(seconds()).toBeNull();
    sim.dispatch({ type: 'unlockTech', techId: 'vmAutoReboot' });
    run(sim, 1.5);
    expect(seconds()).toBe(SIM_CONFIG.resources.vmAutoRebootSeconds - 1);
    run(sim, SIM_CONFIG.resources.vmAutoRebootSeconds);
    expect(seconds()).toBeNull();
  });
});
