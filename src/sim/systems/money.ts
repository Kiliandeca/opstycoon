import { markVmChanged } from '../changes';
import { SIM_CONFIG } from '../config';
import type { DeepReadonly, NodeId, SimState, Vm, VmSizeId, WebsiteNode } from '../types';
import { setVmUp, type Result } from '../vms';
import { recordBalance, recordBilling } from './billing';
import { websiteTraffic } from './websiteTraffic';

/**
 * Money (D171, D172, D179): each served request pays, multiplied by the website's availability, and
 * each VM costs money for as long as it exists, unless it's stopped (D188). Below zero the player can't grow the infrastructure;
 * at the debt limit the cloud provider stops VMs until the income covers the rest.
 */

type MoneyView = DeepReadonly<
  Pick<SimState, 'time' | 'nodes' | 'vms' | 'latencyHistory' | 'money' | 'providerStopIn'>
>;

/** Once per metrics window, after the window's requests are in the latency history. */
export function advanceMoney(state: SimState, seconds: number): void {
  const income: { websiteId: NodeId; amount: number }[] = [];
  for (const node of state.nodes.values()) {
    if (node.type !== 'website') continue;
    const served = state.latencyHistory.get(node.id)?.at(-1)?.servedPerSecond ?? 0;
    const amount = served * seconds * SIM_CONFIG.money.perServedRequest * incomeTier(state, node.id).factor;
    income.push({ websiteId: node.id, amount });
  }
  const vms = [...state.vms.values()]
    .filter(isBilled)
    .map((vm) => ({ vm, cost: (vmCostPerMinute(vm.size) / 60) * seconds }));
  for (const { amount } of income) state.money += amount;
  for (const { cost } of vms) state.money -= cost;
  recordBilling(state, { seconds, vms, income });
  advanceProviderStop(state, seconds);
  recordBalance(state);
}

/** What a VM of a size costs a minute (D179). */
export function vmCostPerMinute(sizeId: VmSizeId): number {
  const size = SIM_CONFIG.resources.vmSizes.find((known) => known.id === sizeId);
  if (!size) return 0;
  return size.vcpus * SIM_CONFIG.money.perVcpuMinute * SIM_CONFIG.money.familyFactor[size.family];
}

/** One that crashed still costs; one stopped by the player (D188) or by the provider doesn't. */
export const isBilled = (vm: Pick<Vm, 'stopped' | 'suspended'>): boolean => !vm.stopped && !vm.suspended;

/** What every VM costs a minute. */
export function serverCostPerMinute(state: Pick<MoneyView, 'vms'>): number {
  let cost = 0;
  for (const vm of state.vms.values()) if (isBilled(vm)) cost += vmCostPerMinute(vm.size);
  return cost;
}

/** Share of a website's recent requests that were served; null without any. */
export function websiteAvailability(state: MoneyView, websiteId: string): number | null {
  const { served, total } = websiteTraffic(state, websiteId, SIM_CONFIG.money.availabilityWindowSeconds);
  return total === 0 ? null : served / total;
}

/** The income tier a website's availability puts it in, by the nines (D172). */
export function incomeTier(
  state: MoneyView,
  websiteId: string,
): (typeof SIM_CONFIG.money.availabilityTiers)[number] {
  // With no request yet there is nothing to blame: the plain rate.
  return tierOf(websiteAvailability(state, websiteId) ?? SIM_CONFIG.money.plainAvailability);
}

/** The tier of a share of requests served. */
export function tierOf(share: number): (typeof SIM_CONFIG.money.availabilityTiers)[number] {
  const { availabilityTiers } = SIM_CONFIG.money;
  return availabilityTiers.find((tier) => share >= tier.from) ?? availabilityTiers[2];
}

/** What a website earns a minute, from its traffic of the last seconds. */
export function websiteIncomePerMinute(state: MoneyView, website: Pick<WebsiteNode, 'id'>): number {
  const { rateWindowSeconds, perServedRequest } = SIM_CONFIG.money;
  const { served, samples } = websiteTraffic(state, website.id, rateWindowSeconds);
  if (samples === 0) return 0;
  return (served / samples) * 60 * perServedRequest * incomeTier(state, website.id).factor;
}

export function incomePerMinute(state: MoneyView): number {
  let income = 0;
  for (const node of state.nodes.values())
    if (node.type === 'website') income += websiteIncomePerMinute(state, node);
  return income;
}

/**
 * Whether the player may have a VM of this size running, on top of the others (D179). Always with
 * money; in debt only as the one smallest VM, so the player can still recover until the game is over (D206). A VM the player
 * stopped counts as one of the others: stopping one doesn't make room for a new one (D188).
 */
export function canAffordVm(state: Pick<MoneyView, 'vms' | 'money'>, size: VmSizeId, vmId?: string): Result {
  if (state.money >= 0) return { ok: true };
  const others = [...state.vms.values()].some((vm) => vm.id !== vmId && !vm.suspended);
  if (!others && vmCostPerMinute(size) <= vmCostPerMinute(SIM_CONFIG.resources.defaultVmSize))
    return { ok: true };
  return { ok: false, error: IN_DEBT };
}

/** Whether a VM can change to a size: not to a more expensive one in debt. */
export function canAffordResize(state: Pick<MoneyView, 'money'>, from: VmSizeId, to: VmSizeId): Result {
  if (state.money >= 0 || vmCostPerMinute(to) <= vmCostPerMinute(from)) return { ok: true };
  return { ok: false, error: IN_DEBT };
}

const IN_DEBT = 'You are in debt: get back above $0 first';

/**
 * The VM the provider stops next (D179): the most expensive one, an empty one first when several cost
 * the same, then the newest. Null when the income covers the bill. The last one can go too, which
 * ends the game (D206).
 */
export function nextProviderStop(state: MoneyView): DeepReadonly<Vm> | null {
  if (state.money > -SIM_CONFIG.money.debtLimit + 1e-9) return null;
  const running = [...state.vms.values()].filter(isBilled);
  if (running.length === 0) return null;
  if (incomePerMinute(state) >= serverCostPerMinute(state)) return null;
  const used = new Set([...state.nodes.values()].map((node) => node.vmId));
  let pick: DeepReadonly<Vm> | null = null;
  for (const vm of running) {
    const more = pick === null ? 1 : vmCostPerMinute(vm.size) - vmCostPerMinute(pick.size);
    if (more > 0 || (more === 0 && pick && (!used.has(vm.id) || used.has(pick.id)))) pick = vm;
  }
  return pick;
}

/** The game is lost (D206): at the debt limit, with every VM stopped, nothing can earn money again. */
export function isGameOver(state: Pick<MoneyView, 'money' | 'vms'>): boolean {
  return state.money <= -SIM_CONFIG.money.debtLimit + 1e-9 && ![...state.vms.values()].some(isBilled);
}

/** At the debt limit the debt stops growing, and the provider stops a VM every few seconds. */
function advanceProviderStop(state: SimState, seconds: number): void {
  state.money = Math.max(state.money, -SIM_CONFIG.money.debtLimit);
  const next = nextProviderStop(state);
  if (!next) {
    state.providerStopIn = null;
    return;
  }
  state.providerStopIn = (state.providerStopIn ?? SIM_CONFIG.money.providerStopSeconds + seconds) - seconds;
  if (state.providerStopIn > 1e-6) return;
  state.providerStopIn = null;
  const vm = state.vms.get(next.id);
  if (!vm) return;
  setVmUp(state, vm.id, false);
  delete vm.autoReboot;
  vm.suspended = true;
  markVmChanged(state, vm);
}
