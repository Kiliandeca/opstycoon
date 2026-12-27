import {
  costTypes,
  getDefinition,
  incomePerMinute,
  incomeTier,
  serverCostPerMinute,
  SIM_CONFIG,
  isBilled,
  vmCostPerMinute,
  vmSizeLabel,
  websiteAvailability,
  websiteIncomePerMinute,
  type BillingSample,
  type CostType,
  type ReadonlySimState,
} from '../../sim';
import type { GraphRange } from '../graphRange';
import { formatMoney } from './moneyPresenter';

/** How the costs are split (D180): by what the servers run, or server by server. */
export type CostGrouping = 'type' | 'resource';

/**
 * Chart colors, in the order they stack: checked to stay apart, for color-blind players too, on the
 * card's background. The components' own accents are too close to each other for that.
 */
const PALETTE = [
  '#338ced',
  '#e76624',
  '#00a888',
  '#d28e05',
  '#e24d8b',
  '#0aac23',
  '#9887ef',
  '#eb6263',
] as const;
const OTHER_COLOR = 'var(--color-muted)';
const OTHER = 'other';

/** The resource types in their stacking order, each near its component's accent where it can be. */
const TYPE_COLOR: readonly (readonly [CostType, string])[] = [
  ['loadBalancer', '#338ced'],
  ['mysql', '#e76624'],
  ['appServer', '#00a888'],
  ['elasticsearch', '#d28e05'],
  ['postgres', '#9887ef'],
  ['redis', '#eb6263'],
  ['empty', OTHER_COLOR],
];

/** Seconds each column covers, so every range has 24 to 40 of them. */
const COLUMN_SECONDS: Readonly<Record<GraphRange, number>> = { 120: 5, 600: 15, 1800: 60 };

export interface BillingSeries {
  readonly id: string;
  readonly label: string;
  readonly color: string;
}

export interface BillingColumn {
  readonly start: number;
  /** How long ago it ended: "now", "45 s ago", "12 min ago". */
  readonly when: string;
  /** Dollars a minute of each series, in the series' order; null before the history starts. */
  readonly values: readonly number[] | null;
  readonly total: number;
}

export interface BillingChart {
  readonly series: readonly BillingSeries[];
  readonly columns: readonly BillingColumn[];
  /** The scale's top, a round number, in dollars a minute. */
  readonly top: number;
}

/** The player's money over time (D184). */
export interface CashChart {
  /** The balance at the end of each column; null before the history starts. */
  readonly points: readonly { readonly when: string; readonly balance: number | null }[];
  /** The scale: from zero, or from below it when the range has debt. */
  readonly top: number;
  readonly bottom: number;
}

export interface CostRow extends BillingSeries {
  readonly detail: string;
  /** What it costs now: "$75/min". */
  readonly now: string;
  /** Its part of the current bill. */
  readonly share: string;
}

export interface WebsiteRow extends BillingSeries {
  readonly availability: string;
  readonly now: string;
  readonly requests: string;
  readonly share: string;
}

export interface BillingView {
  readonly income: { readonly total: string; readonly now: string };
  readonly servers: { readonly total: string; readonly now: string };
  readonly profit: { readonly total: string; readonly now: string; readonly losing: boolean };
  readonly costs: { readonly chart: BillingChart; readonly rows: readonly CostRow[] };
  readonly websites: { readonly chart: BillingChart; readonly rows: readonly WebsiteRow[] };
  readonly cash: { readonly now: string; readonly inDebt: boolean; readonly chart: CashChart };
}

type Amounts = Readonly<Record<string, number>>;
type Sample = Readonly<BillingSample>;

/** Everything the Billing tab shows (D180), over the last `range` seconds. */
export function presentBilling(
  state: ReadonlySimState,
  range: GraphRange,
  grouping: CostGrouping,
): BillingView {
  const size = COLUMN_SECONDS[range];
  const slots = range / size;
  // Columns start at round times, so they fill from the right without shimmering.
  const newest = Math.floor(Math.max(0, state.time - SIM_CONFIG.metricsWindowSeconds / 2) / size) * size;
  const from = newest - (slots - 1) * size;
  const samples = (state.billing.samples as readonly Sample[]).filter((sample) => sample.start >= from);
  const columnsOf = (series: readonly BillingSeries[], amountsOf: (sample: Sample) => Amounts) =>
    chartOf(state.time, samples, series, amountsOf, { from, size, slots });

  const costsOf = (sample: Sample): Amounts => (grouping === 'type' ? (sample.types as Amounts) : sample.vms);
  const costTotals = sumOf(samples, costsOf);
  const costNow = costNowOf(state, grouping);
  const costIds = idsOf(costTotals, costNow, state, grouping === 'type');
  const costSeries = grouping === 'type' ? typeSeries(costIds) : pickSeries(state, costIds, costTotals);
  const costTotal = totalOf(costTotals);
  const colorOf = (series: readonly BillingSeries[], id: string) =>
    series.find((line) => line.id === id)?.color ?? OTHER_COLOR;

  const requestTotals = sumOf(samples, (sample) => sample.income);
  const bonusTotals = sumOf(samples, (sample) => sample.bonuses);
  const websites = [...state.nodes.values()].filter((node) => node.type === 'website');
  const incomeNow: Record<string, number> = {};
  for (const website of websites) incomeNow[website.id] = websiteIncomePerMinute(state, website);
  const earnedTotals: Record<string, number> = { ...requestTotals };
  for (const [id, amount] of Object.entries(bonusTotals)) earnedTotals[id] = (earnedTotals[id] ?? 0) + amount;
  const websiteIds = idsOf(earnedTotals, incomeNow, state, false);
  const websiteSeries = pickSeries(state, websiteIds, earnedTotals);
  const earnedTotal = totalOf(earnedTotals);

  const cashPoints = Array.from({ length: slots }, (_, slot) => {
    const start = from + slot * size;
    const inside = samples.filter((sample) => sample.start >= start && sample.start < start + size);
    return { when: whenText(state.time - (start + size)), balance: inside.at(-1)?.balance ?? null };
  });

  const income = incomePerMinute(state);
  const servers = serverCostPerMinute(state);
  return {
    income: { total: formatMoney(earnedTotal), now: `${formatMoney(income)} a minute now` },
    servers: { total: formatMoney(costTotal), now: `${formatMoney(servers)} a minute now` },
    profit: {
      total: signed(earnedTotal - costTotal),
      now: `${signed(income - servers)} a minute now`,
      losing: earnedTotal < costTotal,
    },
    costs: {
      chart: columnsOf(costSeries, costsOf),
      rows: byAmount(byAmount(costIds, costTotals), costNow).map((id) => ({
        id,
        label: grouping === 'type' ? typeLabel(id as CostType) : nameOf(state, id),
        color: colorOf(costSeries, id),
        detail: grouping === 'type' ? typeDetail(state, id as CostType) : vmDetail(state, id),
        now: `${formatMoney(costNow[id] ?? 0)}/min`,
        share: shareOf(costNow[id] ?? 0, servers),
      })),
    },
    websites: {
      chart: columnsOf(websiteSeries, (sample) => sample.income),
      rows: byAmount(websiteIds, earnedTotals).map((id) => ({
        id,
        label: nameOf(state, id),
        color: colorOf(websiteSeries, id),
        availability: availabilityOf(state, id),
        now: `${formatMoney(incomeNow[id] ?? 0)}/min`,
        requests: formatMoney(requestTotals[id] ?? 0),
        share: shareOf(incomeNow[id] ?? 0, income),
      })),
    },
    cash: {
      now: formatMoney(Math.floor(state.money)),
      inDebt: state.money < 0,
      chart: { points: cashPoints, ...cashScale(cashPoints.map((point) => point.balance ?? 0)) },
    },
  };
}

const signed = (amount: number): string => {
  const text = formatMoney(amount);
  return text.startsWith('−') || text === '$0' ? text : `+${text}`;
};

const totalOf = (amounts: Amounts): number => Object.values(amounts).reduce((sum, amount) => sum + amount, 0);

function sumOf(samples: readonly Sample[], amountsOf: (sample: Sample) => Amounts): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const sample of samples)
    for (const [id, amount] of Object.entries(amountsOf(sample))) totals[id] = (totals[id] ?? 0) + amount;
  return totals;
}

/** What each VM or type costs a minute right now. */
function costNowOf(state: ReadonlySimState, grouping: CostGrouping): Record<string, number> {
  const now: Record<string, number> = {};
  for (const vm of state.vms.values()) {
    const cost = isBilled(vm) ? vmCostPerMinute(vm.size) : 0;
    const shares = grouping === 'type' ? costTypes(state, vm) : new Map([[vm.id, 1]]);
    for (const [id, share] of shares) now[id] = (now[id] ?? 0) + cost * share;
  }
  return now;
}

/** Ids in a fixed order: the types' stacking order, or the order they were first billed in. */
function idsOf(totals: Amounts, now: Amounts, state: ReadonlySimState, types: boolean): string[] {
  const ids = new Set([...Object.keys(totals), ...Object.keys(now)]);
  const order: string[] = types ? TYPE_COLOR.map(([type]) => type) : Object.keys(state.billing.names);
  return [...order.filter((id) => ids.has(id)), ...[...ids].filter((id) => !order.includes(id))];
}

const byAmount = (ids: readonly string[], totals: Amounts): string[] =>
  [...ids].sort((a, b) => (totals[b] ?? 0) - (totals[a] ?? 0));

const typeSeries = (ids: readonly string[]): BillingSeries[] =>
  TYPE_COLOR.filter(([type]) => ids.includes(type)).map(([type, color]) => ({
    id: type,
    label: typeLabel(type),
    color,
  }));

/** One color each, up to the palette's 8; past that, the 7 biggest and the rest as "Other". */
function pickSeries(state: ReadonlySimState, ids: readonly string[], totals: Amounts): BillingSeries[] {
  const fits = ids.length <= PALETTE.length;
  const picked = new Set(fits ? ids : byAmount(ids, totals).slice(0, PALETTE.length - 1));
  const series: BillingSeries[] = ids
    .filter((id) => picked.has(id))
    .map((id, i) => ({ id, label: nameOf(state, id), color: PALETTE[i] ?? OTHER_COLOR }));
  if (!fits) series.push({ id: OTHER, label: `${ids.length - picked.size} others`, color: OTHER_COLOR });
  return series;
}

function chartOf(
  now: number,
  samples: readonly Sample[],
  series: readonly BillingSeries[],
  amountsOf: (sample: Sample) => Amounts,
  { from, size, slots }: { from: number; size: number; slots: number },
): BillingChart {
  const index = new Map(series.map((line, i) => [line.id, i]));
  const columns = Array.from({ length: slots }, (_, slot): BillingColumn => {
    const start = from + slot * size;
    const inside = samples.filter((sample) => sample.start >= start && sample.start < start + size);
    const seconds = inside.reduce((sum, sample) => sum + sample.seconds, 0);
    const when = whenText(now - (start + size));
    if (seconds === 0) return { start, when, values: null, total: 0 };
    const values = series.map(() => 0);
    for (const sample of inside)
      for (const [id, amount] of Object.entries(amountsOf(sample))) {
        const i = index.get(id) ?? index.get(OTHER);
        if (i !== undefined) values[i] = (values[i] ?? 0) + (amount / seconds) * 60;
      }
    return { start, when, values, total: values.reduce((sum, value) => sum + value, 0) };
  });
  return { series, columns, top: roundTop(Math.max(...columns.map((column) => column.total))) };
}

const whenText = (secondsAgo: number): string =>
  secondsAgo < 1
    ? 'now'
    : secondsAgo < 60
      ? `${Math.round(secondsAgo)} s ago`
      : `${Math.floor(secondsAgo / 60)} min ago`;

/** The next 1, 2, 4, 5 or 10 times a power of ten: half of it is round too. */
export function roundTop(value: number): number {
  if (value <= 10) return 10;
  const power = 10 ** Math.floor(Math.log10(value));
  return (([1, 2, 4, 5, 10] as const).find((step) => step * power >= value - 1e-6) ?? 10) * power;
}

/** Always with zero in it. In debt, neither side gets so small that the labels would overlap. */
export function cashScale(balances: readonly number[]): { top: number; bottom: number } {
  const high = Math.max(0, ...balances);
  const low = Math.max(0, ...balances.map((balance) => -balance));
  if (low === 0) return { top: roundTop(high), bottom: 0 };
  if (high === 0) return { top: 0, bottom: -roundTop(low) };
  const top = roundTop(Math.max(high, low / 5));
  return { top, bottom: -roundTop(Math.max(low, top / 5)) };
}

const shareOf = (amount: number, total: number): string =>
  total > 0 ? `${Math.round((amount / total) * 100)}%` : '–';

const nameOf = (state: ReadonlySimState, id: string): string =>
  state.vms.get(id)?.name ?? state.nodes.get(id)?.label ?? state.billing.names[id] ?? id;

const TYPE_PLURAL: Readonly<Record<CostType, string>> = {
  loadBalancer: 'Load balancers',
  appServer: 'App servers',
  redis: getDefinition('redis').displayName,
  postgres: getDefinition('postgres').displayName,
  mysql: getDefinition('mysql').displayName,
  elasticsearch: getDefinition('elasticsearch').displayName,
  empty: 'Empty VMs',
};
const typeLabel = (type: CostType): string => TYPE_PLURAL[type];

function typeDetail(state: ReadonlySimState, type: CostType): string {
  let count = 0;
  for (const vm of state.vms.values()) if (isBilled(vm) && costTypes(state, vm).has(type)) count++;
  return `${count} ${count === 1 ? 'VM' : 'VMs'}`;
}

function vmDetail(state: ReadonlySimState, id: string): string {
  const vm = state.vms.get(id);
  if (!vm) return 'deleted';
  const size = vmSizeLabel(vm.size);
  return vm.suspended ? `${size} · stopped for debt` : vm.stopped ? `${size} · stopped` : size;
}

function availabilityOf(state: ReadonlySimState, id: string): string {
  if (!state.nodes.has(id)) return 'deleted';
  const share = websiteAvailability(state, id);
  if (share === null) return 'no request yet';
  return `${Math.floor(share * 10_000 + 1e-6) / 100}% · ×${incomeTier(state, id).factor}`;
}
