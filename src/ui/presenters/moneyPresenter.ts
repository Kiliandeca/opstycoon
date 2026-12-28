import {
  canAffordVm,
  incomePerMinute,
  isBilled,
  incomeTier,
  nextProviderStop,
  serverCostPerMinute,
  SIM_CONFIG,
  vmCostPerMinute,
  websiteAvailability,
  websiteIncomePerMinute,
  type ReadonlySimState,
  type VmSizeId,
} from '../../sim';

/** "$1,240", "−$12": whole dollars, rounded to the nearest. */
export function formatMoney(amount: number): string {
  const rounded = Math.round(Math.abs(amount));
  const sign = amount < 0 && rounded > 0 ? '−' : '';
  return `${sign}$${rounded.toLocaleString('en-US')}`;
}

const withSign = (amount: number): string => {
  const text = formatMoney(amount);
  return text.startsWith('−') ? text : `+${text}`;
};

/** What a VM of this size costs: "$40 a minute" (D179). */
export const costText = (size: VmSizeId): string => `${formatMoney(vmCostPerMinute(size))} a minute`;

export interface MoneyView {
  /** Whole dollars, rounded down: what the player really has. */
  readonly balance: string;
  readonly rate: string;
  readonly losing: boolean;
  readonly inDebt: boolean;
  /** Where the rate comes from: "Websites +$240 · servers −$180 a minute". */
  readonly detail: string;
  /** What the debt does right now, or null without debt. */
  readonly notice: string | null;
}

export function presentMoney(state: ReadonlySimState): MoneyView {
  const income = incomePerMinute(state);
  const cost = serverCostPerMinute(state);
  const inDebt = state.money < 0;
  return {
    balance: formatMoney(Math.floor(state.money)),
    rate: `${withSign(income - cost)} a minute`,
    losing: income < cost,
    inDebt,
    detail: `Websites ${withSign(income)} · servers ${formatMoney(-cost)} a minute`,
    notice: inDebt ? debtNotice(state) : null,
  };
}

function debtNotice(state: ReadonlySimState): string {
  const next = nextProviderStop(state);
  if (next && state.providerStopIn !== null) {
    const last = [...state.vms.values()].filter(isBilled).length === 1;
    const seconds = Math.max(1, Math.ceil(state.providerStopIn));
    return `Debt limit: the provider stops ${next.name} in ${seconds}s${last ? ', your last VM: game over' : ''}`;
  }
  return `In debt: no new or bigger servers. At ${formatMoney(-SIM_CONFIG.money.debtLimit)}, the provider stops VMs, and with none left it's game over`;
}

/** What a website earns: "+$80 a minute", and why: "99.95% served in the last 5 minutes: ×1.25". */
export function presentIncome(
  state: ReadonlySimState,
  website: { readonly id: string },
): { readonly earned: string; readonly reason: string } {
  const share = websiteAvailability(state, website.id);
  const minutes = SIM_CONFIG.money.availabilityWindowSeconds / 60;
  return {
    earned: `Income: ${withSign(websiteIncomePerMinute(state, website))} a minute`,
    reason:
      share === null
        ? 'No request yet'
        : `${percent(share)} served in the last ${minutes} minutes: ×${incomeTier(state, website.id).factor}`,
  };
}

/** Rounded down, so 99.99% never shows for a website just under it. */
const percent = (share: number): string => `${Math.floor(share * 10_000 + 1e-6) / 100}%`;

/** Why the player can't add a new VM right now, or null (D179). */
export function newVmRefusal(state: ReadonlySimState): string | null {
  const result = canAffordVm(state, SIM_CONFIG.resources.defaultVmSize);
  return result.ok ? null : result.error;
}
