import { describe, expect, it } from 'vitest';
import {
  checkMoney,
  formatBalanceReport,
  formatMoneyReport,
  keptShare,
  measure,
  meetsTarget,
  moneyReport,
  REFERENCE_INFRASTRUCTURES,
  type BalanceOptions,
  type BalanceRun,
} from './balance';

const quick: BalanceOptions = { userFactors: [1, 2], measureSeconds: 5, warmupSeconds: 2, seed: 1 };
const basic = REFERENCE_INFRASTRUCTURES[0];

describe('balance report (D125)', () => {
  it('measures a reference infrastructure, and its app CPU grows with its users', () => {
    if (!basic) throw new Error('no reference infrastructure');
    const one = measure(basic, 1, quick);
    const two = measure(basic, 2, quick);
    expect(two.users).toBe(one.users * 2);
    expect(one.servedPerSecond).toBeGreaterThan(0);
    const app = (run: typeof one) => run.vms.find((vm) => vm.name === 'app-1')?.cpuAvg ?? 0;
    expect(app(one)).toBeGreaterThan(0);
    expect(app(two) / app(one)).toBeGreaterThan(1.6);
    expect(app(two) / app(one)).toBeLessThan(2.4);
  });

  it('flags a stage whose projected ceiling is off its target (D127, D129)', () => {
    if (!basic) throw new Error('no reference infrastructure');
    const result = measure(basic, 1, quick);
    // Set each VM's CPU so it fills at the given users, and the first to fill as the ceiling.
    const fillingAt = (app: number, db: number): BalanceRun => {
      const vms = result.vms.map((vm) => ({
        ...vm,
        cpuAvg: result.users / (vm.name === 'app-1' ? app : db),
      }));
      return { ...result, vms, ceiling: app <= db ? { users: app, vm: 'app-1' } : { users: db, vm: 'db-1' } };
    };
    expect(meetsTarget(fillingAt(2200, 50000))).toBe(true);
    expect(meetsTarget(fillingAt(20000, 50000))).toBe(false);
    // Stage 1 must end at its app: the database filling first is off.
    expect(meetsTarget(fillingAt(2000, 1500))).toBe(false);
    expect(formatBalanceReport([fillingAt(20000, 50000)])).toContain('**OFF**');

    // Stage 2 checks its database's own ceiling, even when its 3 apps fill first.
    const target = {
      ceilingUsers: 10000,
      bottleneckVm: 'db-1',
      fillsFirst: false,
      tolerance: 0.25,
      decision: 'D129',
    };
    expect(meetsTarget({ ...fillingAt(6000, 11000), target })).toBe(true);
    expect(meetsTarget({ ...fillingAt(6000, 48000), target })).toBe(false);
  });

  it('projects stage 1 ending at its single app server (D126)', () => {
    if (!basic) throw new Error('no reference infrastructure');
    const result = measure(basic, 1, quick);
    expect(result.ceiling?.vm).toBe('app-1');
    expect(result.ceiling?.users).toBeGreaterThan(result.users);
  });

  it('is deterministic: the same seed gives the same report', () => {
    if (!basic) throw new Error('no reference infrastructure');
    expect(formatBalanceReport([measure(basic, 1, quick)])).toBe(
      formatBalanceReport([measure(basic, 1, quick)]),
    );
  });
});

describe('economy check (D181)', () => {
  // Fails when a change to prices, income or CPU costs moves the economy out of its targets: run
  // `npm run balance` to see by how much, then tune the income per served request.
  it('keeps every reference infrastructure within its money targets', () => {
    const checks = moneyReport();
    expect(checks.length).toBeGreaterThanOrEqual(6);
    expect(
      checks
        .filter(({ ok }) => !ok)
        .map(({ infrastructure, state, kept }) => ({ infrastructure, state, kept })),
    ).toEqual([]);
  });

  it('flags a setup that keeps too little', () => {
    if (!basic) throw new Error('no reference infrastructure');
    const [filled] = checkMoney({ ...basic, money: { filledShare: 0.8, keptShare: 0.9 } });
    expect(filled?.ok).toBe(false);
    expect(formatMoneyReport(filled ? [filled] : [])).toContain('**OFF**');
  });

  it('breaks even where the income covers the servers', () => {
    if (!basic) throw new Error('no reference infrastructure');
    const { money, users } = measure(basic, 1, quick);
    const even = measure(basic, money.breakEvenUsers / users, quick);
    expect(even.money.income / even.money.cost).toBeCloseTo(1, 1);
    expect(keptShare({ ...money, income: 0 })).toBeNull();
  });
});
