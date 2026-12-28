// The balance report (D125): runs reference infrastructures headless across user counts and
// measures what they use, so tuning values can be checked after every change. Pure and
// deterministic like the rest of the engine; `scripts/balance.ts` prints it.
import { SIM_CONFIG } from './config';
import { vmSize, vmUsage } from './resources';
import type { Scenario } from './scenarios/scenario';
import { ladderStage1, ladderStage2, safeStage2 } from './scenarios/ladder';
import { starterScenario } from './scenarios/starter';
import { Simulation } from './simulation';
import { serverCostPerMinute, tierOf } from './systems/money';
import { fixUsers, keepVmsUp, giveMoney, run, runUntilStarted } from './testing';
import type { VmId } from './types';

/** Where a ladder stage should end (D126): the users, and the VM whose CPU fills then. */
export interface StageTarget {
  readonly ceilingUsers: number;
  readonly bottleneckVm: string;
  /**
   * The bottleneck must be the first VM to fill in the reference infrastructure itself (stage 1).
   * False when the player is expected to scale out what fills first (stage 2 adds app servers
   * until the database stops them): then only the bottleneck's own ceiling is checked.
   */
  readonly fillsFirst: boolean;
  /** How far the projected ceiling may be from the target, as a share: 0.25 is ±25%. */
  readonly tolerance: number;
  readonly decision: string;
}

/** How much of its income an infrastructure should keep once its servers are paid (D181). */
export interface MoneyTarget {
  /** Users when well filled, as a share of its ceiling: lower when it keeps room to lose a server. */
  readonly filledShare: number;
  /** Share of the income kept as profit when well filled. */
  readonly keptShare: number;
}

/** Shared by every money target (D181). */
export const MONEY_TARGETS = {
  /** How far a well-filled setup may be from its target, in points of income: 0.1 is ±10 points. */
  tolerance: 0.1,
  /** Overloaded: this many times the ceiling... */
  overloadedShare: 1.3,
  /** ...should keep about nothing, within these points of income. */
  overloadedKept: 0,
  overloadedTolerance: 0.25,
  /** The run that finds the ceiling: a multiple of the users that overloads no setup, and its length. */
  ceilingFactor: 2,
  ceilingSeconds: 120,
  /** Seconds before measuring: requests of an overload only fail after their 30 s (D131). */
  warmupSeconds: 75,
} as const;

/** An infrastructure every balance run measures, like a tuning model's test city. */
export interface ReferenceInfrastructure {
  readonly name: string;
  readonly scenario: Scenario;
  /** Set once the owner has decided where it should end. */
  readonly target?: StageTarget;
  readonly money?: MoneyTarget;
}

export const REFERENCE_INFRASTRUCTURES: readonly ReferenceInfrastructure[] = [
  {
    name: 'Ladder stage 1: website, 1 app, Postgres (D126)',
    scenario: ladderStage1,
    target: {
      ceilingUsers: 2000,
      bottleneckVm: 'app-1',
      fillsFirst: true,
      tolerance: 0.25,
      decision: 'D127',
    },
    money: { filledShare: 0.8, keptShare: 0.6 },
  },
  {
    name: 'Ladder stage 2: website, L7 LB, 3 apps, Postgres (D126)',
    scenario: ladderStage2,
    // Its 3 apps fill around 6,000: the player adds more until the database stops them.
    target: {
      ceilingUsers: 10000,
      bottleneckVm: 'db-1',
      fillsFirst: false,
      tolerance: 0.25,
      decision: 'D129',
    },
    money: { filledShare: 0.8, keptShare: 0.6 },
  },
  {
    name: 'Safe stage 2: 2 LBs, 3 apps, Postgres and a replica (D181)',
    scenario: safeStage2,
    // Two of its three apps must hold everyone when one dies: 80% of two thirds.
    money: { filledShare: (0.8 * 2) / 3, keptShare: 0.3 },
  },
  { name: 'Starter: three websites (the world Reset loads)', scenario: starterScenario },
];

export interface BalanceOptions {
  /** Multiples of each website's users in the scenario. */
  readonly userFactors: readonly number[];
  /** Game seconds measured, after everything has started and a warm-up. */
  readonly measureSeconds: number;
  readonly warmupSeconds: number;
  readonly seed: number;
}

export const DEFAULT_BALANCE_OPTIONS: BalanceOptions = {
  userFactors: [1, 2, 5, 10],
  measureSeconds: 20,
  // Long enough for the requests of an overload to fail, after their 30 s (D131).
  warmupSeconds: 35,
  seed: 1,
};

export interface VmBalance {
  readonly name: string;
  readonly size: string;
  /** CPU its components wanted over its vCPUs: past 1 when starved. */
  readonly cpuAvg: number;
  readonly cpuPeak: number;
  readonly memoryAvg: number;
  readonly memoryPeak: number;
  /** The component wanting the most CPU on average, and how many cores. */
  readonly topComponent: { readonly label: string; readonly cores: number } | null;
}

export interface BalanceRun {
  readonly infrastructure: string;
  readonly userFactor: number;
  readonly users: number;
  readonly websites: number;
  readonly requestsPerSecond: number;
  readonly servedPerSecond: number;
  readonly failedPerSecond: number;
  /** Components OOM killed at least once while measured (D107). */
  readonly oomKilled: readonly string[];
  readonly vms: readonly VmBalance[];
  /**
   * Where this infrastructure ends (D126): the users at which the first VM's CPU would be full,
   * projected linearly from this run (CPU grows with requests). Null when nothing uses CPU.
   */
  readonly ceiling: { readonly users: number; readonly vm: string } | null;
  readonly target: StageTarget | null;
  readonly money: RunMoney;
}

/** What a run earns and costs, in dollars a minute (D179). */
export interface RunMoney {
  readonly income: number;
  readonly cost: number;
  /** Users at which the income covers the cost, with every request served. */
  readonly breakEvenUsers: number;
}

/** Share of the income left once the servers are paid; negative at a loss, null without income. */
export const keptShare = ({ income, cost }: RunMoney): number | null =>
  income > 0 ? (income - cost) / income : null;

/**
 * Income at the average traffic of these users, not at the run's own, which fluctuates (D133): the
 * same setup always gives the same number.
 */
function moneyOf(requestsPerSecond: number, users: number, availability: number, cost: number): RunMoney {
  const perServed = 60 * SIM_CONFIG.money.perServedRequest;
  const perUser = perServed * SIM_CONFIG.website.requestsPerUserPerSecond * tierOf(1).factor;
  return {
    income: users === 0 ? 0 : requestsPerSecond * availability * perServed * tierOf(availability).factor,
    cost,
    breakEvenUsers: cost / perUser,
  };
}

/** Whether a run's projected ceiling meets its stage's target (D127). */
export function meetsTarget(result: BalanceRun): boolean | null {
  const { target, ceiling } = result;
  if (!target) return null;
  if (target.fillsFirst && ceiling?.vm !== target.bottleneckVm) return false;
  const at = vmCeiling(result, target.bottleneckVm);
  return at !== null && Math.abs(at / target.ceilingUsers - 1) <= target.tolerance;
}

/** The users at which one VM's CPU would be full, projected from the run. */
function vmCeiling(result: BalanceRun, name: string): number | null {
  const vm = result.vms.find((candidate) => candidate.name === name);
  return vm && vm.cpuAvg > 0 ? result.users / vm.cpuAvg : null;
}

/** The VM whose CPU fills first as users grow, and at how many users. */
function projectCeiling(users: number, vms: readonly VmBalance[]): BalanceRun['ceiling'] {
  let ceiling: BalanceRun['ceiling'] = null;
  for (const vm of vms) {
    if (vm.cpuAvg <= 0) continue;
    const at = users / vm.cpuAvg;
    if (!ceiling || at < ceiling.users) ceiling = { users: at, vm: vm.name };
  }
  return ceiling;
}

/** Run one infrastructure at one multiple of its users and measure it. */
export function measure(
  infrastructure: ReferenceInfrastructure,
  userFactor: number,
  options: BalanceOptions = DEFAULT_BALANCE_OPTIONS,
): BalanceRun {
  const sim = new Simulation({ seed: options.seed, scenario: infrastructure.scenario });
  // It measures load: debt must not stop its VMs (D179).
  giveMoney(sim);
  fixUsers(sim);
  keepVmsUp(sim);
  let users = 0;
  for (const node of sim.getState().nodes.values()) {
    if (node.type !== 'website') continue;
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: node.id, users: node.users * userFactor });
  }
  let websites = 0;
  for (const node of sim.getState().nodes.values())
    if (node.type === 'website') {
      users += node.users;
      websites += 1;
    }
  runUntilStarted(sim);
  run(sim, options.warmupSeconds);

  const window = SIM_CONFIG.metricsWindowSeconds;
  const samples = Math.max(1, Math.round(options.measureSeconds / window));
  const vmSums = new Map<VmId, { cpu: number[]; memory: number[] }>();
  const componentCores = new Map<string, number>();
  const oomKilled = new Set<string>();
  let served = 0;
  let failed = 0;
  for (let i = 0; i < samples; i++) {
    run(sim, window);
    const state = sim.getState();
    served += state.metrics.servedPerSecond;
    failed += state.metrics.failedPerSecond;
    for (const vm of state.vms.values()) {
      const usage = vmUsage(state, vm.id);
      if (!usage) continue;
      const sums = vmSums.get(vm.id) ?? { cpu: [], memory: [] };
      sums.cpu.push(usage.cpuDemandCores / usage.size.vcpus);
      sums.memory.push(usage.memoryShare);
      vmSums.set(vm.id, sums);
      for (const row of usage.nodes)
        componentCores.set(row.nodeId, (componentCores.get(row.nodeId) ?? 0) + row.cpuCores);
    }
    for (const node of state.nodes.values()) if (node.oomKilled) oomKilled.add(node.label);
  }

  const state = sim.getState();
  const vms: VmBalance[] = [];
  for (const vm of state.vms.values()) {
    const sums = vmSums.get(vm.id);
    if (!sums) continue;
    let top: VmBalance['topComponent'] = null;
    for (const node of state.nodes.values()) {
      if (node.vmId !== vm.id) continue;
      const cores = (componentCores.get(node.id) ?? 0) / samples;
      if (!top || cores > top.cores) top = { label: node.label, cores };
    }
    const size = vmSize(vm.size);
    vms.push({
      name: vm.name,
      size: `${size.vcpus}c-${size.memoryMb / 1024}g`,
      cpuAvg: average(sums.cpu),
      cpuPeak: Math.max(...sums.cpu),
      memoryAvg: average(sums.memory),
      memoryPeak: Math.max(...sums.memory),
      topComponent: top,
    });
  }
  const requestsPerSecond = users * SIM_CONFIG.website.requestsPerUserPerSecond;
  const answered = served + failed;
  return {
    infrastructure: infrastructure.name,
    userFactor,
    users,
    websites,
    requestsPerSecond,
    servedPerSecond: served / samples,
    failedPerSecond: failed / samples,
    oomKilled: [...oomKilled],
    vms,
    ceiling: projectCeiling(users, vms),
    target: infrastructure.target ?? null,
    money: moneyOf(
      requestsPerSecond,
      users,
      answered > 0 ? served / answered : 0,
      serverCostPerMinute(state),
    ),
  };
}

/** Every reference infrastructure at every multiple of its users. */
export function balanceReport(options: BalanceOptions = DEFAULT_BALANCE_OPTIONS): BalanceRun[] {
  return REFERENCE_INFRASTRUCTURES.flatMap((infrastructure) =>
    options.userFactors.map((factor) => measure(infrastructure, factor, options)),
  );
}

/** One line of the economy check: a setup in one state, against its target (D181). */
export interface MoneyCheck {
  readonly infrastructure: string;
  readonly state: 'well filled' | 'overloaded';
  readonly users: number;
  readonly availability: number;
  readonly money: RunMoney;
  readonly kept: number | null;
  readonly target: number;
  readonly tolerance: number;
  readonly ok: boolean;
}

/** Check an infrastructure's money when well filled and when overloaded; nothing without a target. */
export function checkMoney(infrastructure: ReferenceInfrastructure, seed = 1): MoneyCheck[] {
  const { money } = infrastructure;
  if (!money) return [];
  const base = measure(infrastructure, MONEY_TARGETS.ceilingFactor, {
    ...DEFAULT_BALANCE_OPTIONS,
    seed,
    measureSeconds: MONEY_TARGETS.ceilingSeconds,
  });
  if (!base.ceiling || base.requestsPerSecond === 0) return [];
  // Traffic drifts around its average (D133): count the CPU against the requests it really served.
  const drift = (base.servedPerSecond + base.failedPerSecond) / base.requestsPerSecond;
  const ceilingUsers = base.ceiling.users * drift;
  const { warmupSeconds, tolerance, overloadedShare, overloadedKept, overloadedTolerance } = MONEY_TARGETS;
  const check = (state: MoneyCheck['state'], share: number, target: number, within: number): MoneyCheck => {
    const result = measure(
      infrastructure,
      (ceilingUsers * share * MONEY_TARGETS.ceilingFactor) / base.users,
      {
        ...DEFAULT_BALANCE_OPTIONS,
        seed,
        warmupSeconds,
      },
    );
    const answered = result.servedPerSecond + result.failedPerSecond;
    const kept = keptShare(result.money);
    return {
      infrastructure: infrastructure.name,
      state,
      users: result.users,
      availability: answered > 0 ? result.servedPerSecond / answered : 0,
      money: result.money,
      kept,
      target,
      tolerance: within,
      ok: kept !== null && Math.abs(kept - target) <= within,
    };
  };
  return [
    check('well filled', money.filledShare, money.keptShare, tolerance),
    check('overloaded', overloadedShare, overloadedKept, overloadedTolerance),
  ];
}

/** The economy check of every reference infrastructure with a money target. */
export const moneyReport = (seed = 1): MoneyCheck[] =>
  REFERENCE_INFRASTRUCTURES.flatMap((infrastructure) => checkMoney(infrastructure, seed));

/** The economy check as Markdown. */
export function formatMoneyReport(checks: readonly MoneyCheck[]): string {
  return [
    '## Economy: income against servers (D181)',
    '',
    'A minute, at the average traffic. Kept: the share of the income left once the servers are paid.',
    '',
    '| Setup | State | Users | Availability | Income | Servers | Profit | Kept | Target | |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...checks.map(
      ({ infrastructure, state, users, availability, money, kept, target, tolerance, ok }) =>
        `| ${infrastructure} | ${state} | ${roundUsers(users).toLocaleString('en-US')} | ${(availability * 100).toFixed(1)}% | ${dollars(money.income)} | ${dollars(money.cost)} | ${dollars(money.income - money.cost)} | ${kept === null ? '-' : percent(kept)} | ${percent(target)} ±${Math.round(tolerance * 100)} points | ${ok ? '**OK**' : '**OFF**'} |`,
    ),
    '',
  ].join('\n');
}

const dollars = (amount: number): string => `${amount < 0 ? '-' : ''}$${Math.abs(Math.round(amount))}`;

/** The money line of a run. */
function formatMoneyLine({ money }: BalanceRun): string {
  const kept = keptShare(money);
  return (
    `Money a minute: income ${dollars(money.income)}, servers ${dollars(money.cost)}, profit ${dollars(money.income - money.cost)}` +
    `${kept === null ? '' : ` (${percent(kept)} kept)`}. Breaks even at ${roundUsers(money.breakEvenUsers).toLocaleString('en-US')} users`
  );
}

const average = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);

const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** The target line of a run, with OK or OFF and how far off (D127). */
function formatTarget(result: BalanceRun): string[] {
  const { target, ceiling } = result;
  if (!target) return [];
  const goal = `${target.ceilingUsers.toLocaleString('en-US')} users at ${target.bottleneckVm} (±${Math.round(target.tolerance * 100)}%, ${target.decision})`;
  const reached = vmCeiling(result, target.bottleneckVm);
  if (meetsTarget(result) && reached !== null)
    return [`Target: ${goal}. **OK**: projected full at ${roundUsers(reached).toLocaleString('en-US')}`, ''];
  const at = vmCeiling(result, target.bottleneckVm);
  const off =
    target.fillsFirst && ceiling && ceiling.vm !== target.bottleneckVm
      ? `${ceiling.vm} fills first`
      : at === null
        ? `${target.bottleneckVm} uses no CPU`
        : `${target.bottleneckVm} projected full at ${roundUsers(at).toLocaleString('en-US')}, ×${(at / target.ceilingUsers).toFixed(1)} of the target`;
  return [`Target: ${goal}. **OFF**: ${off}`, ''];
}

/** Two significant digits: a projection, not a measurement. */
const roundUsers = (users: number): number => {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(users)) - 1);
  return Math.round(users / step) * step;
};

/** The report as Markdown: one section per run, one row per VM. */
export function formatBalanceReport(runs: readonly BalanceRun[]): string {
  const lines = ['# Balance report (D125)', ''];
  let current = '';
  for (const result of runs) {
    if (result.infrastructure !== current) {
      current = result.infrastructure;
      lines.push(`## ${current}`, '');
    }
    const answered = result.servedPerSecond + result.failedPerSecond;
    const availability = answered > 0 ? result.servedPerSecond / answered : 1;
    lines.push(
      `### Users ×${result.userFactor}: ${result.users.toLocaleString('en-US')} users, ${result.requestsPerSecond.toFixed(0)} req/s`,
      '',
      `Served ${result.servedPerSecond.toFixed(1)}/s, failed ${result.failedPerSecond.toFixed(1)}/s, availability ${(availability * 100).toFixed(1)}%` +
        (result.oomKilled.length ? `. OOM killed: ${result.oomKilled.join(', ')}` : ''),
      '',
      result.ceiling
        ? `Projected ceiling: ${roundUsers(result.ceiling.users).toLocaleString('en-US')} users${result.websites > 1 ? ' (all its websites growing together)' : ''}, when ${result.ceiling.vm}'s CPU is full`
        : 'Projected ceiling: none (no CPU used)',
      '',
      ...formatTarget(result),
      formatMoneyLine(result),
      '',
      '| VM | Size | CPU avg | CPU peak | Mem avg | Mem peak | Top CPU user |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...result.vms.map(
        (vm) =>
          `| ${vm.name} | ${vm.size} | ${percent(vm.cpuAvg)} | ${percent(vm.cpuPeak)} | ${percent(vm.memoryAvg)} | ${percent(vm.memoryPeak)} | ${
            vm.topComponent ? `${vm.topComponent.label} (${vm.topComponent.cores.toFixed(3)} cores)` : '-'
          } |`,
      ),
      '',
    );
  }
  return lines.join('\n');
}
