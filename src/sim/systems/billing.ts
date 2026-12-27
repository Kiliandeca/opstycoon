import { SIM_CONFIG } from '../config';
import type { BillingSample, CostType, DeepReadonly, NodeId, SimState, Vm } from '../types';

/**
 * What the Billing tab shows (D180): what each VM cost and each website earned, over time. Income and
 * costs are kept apart: a website's income is never linked to the VMs it runs on.
 */

/** The bill of one VM or website a sample adds up. */
type Amounts = Record<string, number>;

const add = (amounts: Amounts, id: string, amount: number): void => {
  amounts[id] = (amounts[id] ?? 0) + amount;
};

/** The sample being filled: one per `billing.sampleSeconds`, starting at multiples of it. */
function currentSample(state: SimState): BillingSample {
  const { sampleSeconds } = SIM_CONFIG.billing;
  // The middle of the metrics window that just ended: never on a boundary.
  const time = Math.max(0, state.time - SIM_CONFIG.metricsWindowSeconds / 2);
  const start = Math.floor(time / sampleSeconds) * sampleSeconds;
  const samples = state.billing.samples;
  const last = samples.at(-1);
  if (last && last.start === start) return last;
  const sample: BillingSample = {
    start,
    seconds: 0,
    vms: {},
    types: {},
    income: {},
    bonuses: {},
    balance: null,
  };
  samples.push(sample);
  const oldest = start - SIM_CONFIG.historySeconds;
  while (samples[0] && samples[0].start <= oldest) samples.shift();
  return sample;
}

export interface BillingWindow {
  readonly seconds: number;
  /** Each VM billed, and what it cost. */
  readonly vms: readonly { readonly vm: Vm; readonly cost: number }[];
  /** What each website's requests earned. */
  readonly income: readonly { readonly websiteId: NodeId; readonly amount: number }[];
}

/** Add a metrics window to the bill. */
export function recordBilling(state: SimState, window: BillingWindow): void {
  const sample = currentSample(state);
  sample.seconds += window.seconds;
  for (const { vm, cost } of window.vms) {
    add(sample.vms, vm.id, cost);
    for (const [type, share] of costTypes(state, vm)) add(sample.types, type, cost * share);
    state.billing.names[vm.id] = vm.name;
  }
  for (const { websiteId, amount } of window.income) {
    add(sample.income, websiteId, amount);
    nameWebsite(state, websiteId);
  }
}

/** Note the balance (D184), once everything of the window is counted. */
export function recordBalance(state: SimState): void {
  currentSample(state).balance = state.money;
}

/** Add a milestone's one-time bonus (D172), apart from what requests earn. */
export function recordBonus(state: SimState, websiteId: NodeId, amount: number): void {
  add(currentSample(state).bonuses, websiteId, amount);
  nameWebsite(state, websiteId);
}

function nameWebsite(state: SimState, websiteId: NodeId): void {
  const website = state.nodes.get(websiteId);
  if (website) state.billing.names[websiteId] = website.label;
}

/**
 * What a VM is for, by the components it runs: one running several types counts for each, in equal
 * parts per component. An empty VM is a type of its own: money for nothing.
 */
export function costTypes(
  state: DeepReadonly<Pick<SimState, 'nodes'>>,
  vm: Pick<Vm, 'id'>,
): Map<CostType, number> {
  const types: CostType[] = [];
  for (const node of state.nodes.values())
    if (node.vmId === vm.id && node.type !== 'website') types.push(node.type);
  if (types.length === 0) return new Map([['empty', 1]]);
  const shares = new Map<CostType, number>();
  for (const type of types) shares.set(type, (shares.get(type) ?? 0) + 1 / types.length);
  return shares;
}
