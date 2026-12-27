import { SIM_CONFIG } from './config';
import type {
  Billing,
  BillingSample,
  LatencySample,
  NodeSample,
  ReadonlySimState,
  SimState,
  VmSample,
} from './types';

/**
 * The usage graphs' history, kept across a reload beside the autosave (D147). Not part of the save
 * file: it's too big for the named saves and of no use in an exported world. Stored by column,
 * values rounded to 3 significant digits, so the many repeats (a VM's limit, a steady 512 MB) cost
 * little: about 100 kB for the starter world's 30 minutes, as plain JSON.
 */
export interface HistorySave {
  readonly version: 2;
  /** Game time it was taken at: it only fits the autosave taken at the same moment. */
  readonly time: number;
  readonly series: readonly SavedSeries[];
  /** The Billing tab's history (D180). Missing from history stored before it. */
  readonly billing?: SavedBilling;
}

/**
 * Billing samples by column, like the graphs: for each id, dollars a second in each sample, or a
 * single value when it never changed (a VM that kept its size).
 */
interface SavedBilling {
  readonly starts: readonly number[];
  readonly seconds: readonly number[];
  readonly names: Readonly<Record<string, string>>;
  /** The balance at the end of each sample (D184). Missing from history stored before it. */
  readonly balances?: readonly (number | null)[];
  readonly groups: Readonly<Record<BillingGroup, Readonly<Record<string, number | readonly number[]>>>>;
}

const BILLING_GROUPS = [
  'vms',
  'types',
  'income',
  'bonuses',
] as const satisfies readonly (keyof BillingSample)[];
type BillingGroup = (typeof BILLING_GROUPS)[number];

interface SavedSeries {
  readonly kind: Kind;
  readonly id: string;
  /** Sample times: the first one, then the difference from the previous one, to 0.01 s. */
  readonly times: readonly number[];
  /**
   * One array per value, in `COLUMNS[kind]` order, one entry per time, null for a gap; or a single
   * value when it never changed (a VM's size, Elasticsearch's queue on any other component).
   */
  readonly columns: readonly (number | null | readonly (number | null)[])[];
}

type Kind = 'vm' | 'node' | 'latency';

const COLUMNS = {
  vm: ['cpuCores', 'memoryMb', 'vcpus', 'memoryLimitMb'],
  node: ['cpuCores', 'memoryMb', 'waiting', 'writeWaiting', 'oldestWaitSeconds', 'cpuUsedCores', 'vcpus'],
  latency: ['p50Seconds', 'p95Seconds', 'servedPerSecond', 'failedPerSecond', 'users'],
} as const satisfies Record<Kind, readonly string[]>;

const round = (value: number | null): number | null => (value === null ? null : Number(value.toPrecision(3)));
/** Users are shown in full, not to 3 digits. */
const whole = (value: number | null): number | null => (value === null ? null : Math.floor(value));
const hundredths = (value: number): number => Math.round(value * 100) / 100;

/** The graphs' history as it's stored (D147). */
export function encodeHistory(state: ReadonlySimState): HistorySave {
  const series: SavedSeries[] = [];
  const add = (kind: Kind, id: string, samples: readonly object[]) => {
    if (samples.length === 0) return;
    const rows = samples as readonly Record<string, number | null>[];
    const times = rows.map((row, i) =>
      hundredths((row.time ?? 0) - (i === 0 ? 0 : (rows[i - 1]?.time ?? 0))),
    );
    const columns = COLUMNS[kind].map((key) => {
      const values = rows.map((row) => (key === 'users' ? whole(row[key] ?? null) : round(row[key] ?? null)));
      return values.every((value) => value === values[0]) ? (values[0] ?? null) : values;
    });
    series.push({ kind, id, times, columns });
  };
  for (const [id, samples] of state.vmHistory) add('vm', id, samples);
  for (const [id, samples] of state.nodeHistory) add('node', id, samples);
  for (const [id, samples] of state.latencyHistory) add('latency', id, samples);
  return { version: 2, time: state.time, series, billing: encodeBilling(state) };
}

/** Read stored history, or null if it isn't one this version understands. */
export function parseHistory(text: string): HistorySave | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null) return null;
    const save = value as Record<string, unknown>;
    if (save.version !== 2 || typeof save.time !== 'number' || !Array.isArray(save.series)) return null;
    if (save.billing !== undefined && !isBilling(save.billing)) return null;
    return save.series.every(isSeries) ? (save as unknown as HistorySave) : null;
  } catch {
    return null;
  }
}

function isSeries(value: unknown): value is SavedSeries {
  if (typeof value !== 'object' || value === null) return false;
  const series = value as Record<string, unknown>;
  const kind = series.kind;
  if (kind !== 'vm' && kind !== 'node' && kind !== 'latency') return false;
  const { times, columns } = series;
  if (typeof series.id !== 'string' || !Array.isArray(times) || !Array.isArray(columns)) return false;
  if (!times.every((time) => typeof time === 'number')) return false;
  return (
    // History stored before a website's users were kept (D183) misses that last column.
    (columns.length === COLUMNS[kind].length || (kind === 'latency' && columns.length === 4)) &&
    columns.every(
      (column) =>
        column === null ||
        typeof column === 'number' ||
        (Array.isArray(column) &&
          column.length === times.length &&
          column.every((cell) => cell === null || typeof cell === 'number')),
    )
  );
}

/**
 * Put stored history back (D147), right after the autosave it was taken with is loaded. Taken at
 * another moment (another tab saved the world since), it would draw the wrong past: it's ignored.
 * A series of a VM or node that's gone is dropped.
 */
export function restoreHistory(state: SimState, save: HistorySave): void {
  if (Math.abs(save.time - state.time) > SIM_CONFIG.metricsWindowSeconds) return;
  const oldest = state.time - SIM_CONFIG.historySeconds;
  const vmHistory = new Map(state.vmHistory);
  const nodeHistory = new Map(state.nodeHistory);
  const latencyHistory = new Map(state.latencyHistory);
  for (const series of save.series) {
    const keys = COLUMNS[series.kind];
    let time = 0;
    const samples = series.times.flatMap((delta, i) => {
      time = i === 0 ? delta : hundredths(time + delta);
      if (time <= oldest || time > state.time + 1e-6) return [];
      const sample: Record<string, number | null> = { time };
      keys.forEach((key, k) => {
        const column = series.columns[k];
        sample[key] = typeof column === 'number' || column === null ? column : (column?.[i] ?? null);
      });
      return [sample];
    });
    if (samples.length === 0) continue;
    if (series.kind === 'vm') {
      if (state.vms.has(series.id)) vmHistory.set(series.id, samples as unknown as VmSample[]);
    } else if (state.nodes.has(series.id)) {
      if (series.kind === 'node') nodeHistory.set(series.id, samples as unknown as NodeSample[]);
      else latencyHistory.set(series.id, samples as unknown as LatencySample[]);
    }
  }
  state.vmHistory = vmHistory;
  state.nodeHistory = nodeHistory;
  state.latencyHistory = latencyHistory;
  if (save.billing) state.billing = decodeBilling(save.billing);
}

function encodeBilling(state: ReadonlySimState): SavedBilling {
  const { samples, names } = state.billing;
  const groups = Object.fromEntries(
    BILLING_GROUPS.map((group) => {
      const ids = new Set(samples.flatMap((sample) => Object.keys(sample[group])));
      const columns = [...ids].map((id) => {
        const rates = samples.map((sample) => {
          const amount = (sample[group] as Readonly<Record<string, number>>)[id] ?? 0;
          return Number((amount / Math.max(sample.seconds, 1e-9)).toFixed(4));
        });
        return [id, rates.every((rate) => rate === rates[0]) ? (rates[0] ?? 0) : rates] as const;
      });
      return [group, Object.fromEntries(columns)];
    }),
  ) as SavedBilling['groups'];
  return {
    starts: samples.map((sample) => sample.start),
    seconds: samples.map((sample) => hundredths(sample.seconds)),
    names: { ...names },
    balances: samples.map(({ balance }) => (balance === null ? null : Math.round(balance))),
    groups,
  };
}

function decodeBilling(save: SavedBilling): Billing {
  const samples = save.starts.map((start, i): BillingSample => {
    const seconds = save.seconds[i] ?? 0;
    const read = (group: BillingGroup): Record<string, number> => {
      const amounts: Record<string, number> = {};
      for (const [id, column] of Object.entries(save.groups[group])) {
        const rate = typeof column === 'number' ? column : (column[i] ?? 0);
        if (rate !== 0) amounts[id] = rate * seconds;
      }
      return amounts;
    };
    return {
      start,
      seconds,
      vms: read('vms'),
      types: read('types'),
      income: read('income'),
      bonuses: read('bonuses'),
      balance: save.balances?.[i] ?? null,
    };
  });
  return { samples, names: { ...save.names } };
}

function isBilling(value: unknown): value is SavedBilling {
  const isObject = (item: unknown): item is Record<string, unknown> =>
    typeof item === 'object' && item !== null && !Array.isArray(item);
  const isNumbers = (item: unknown, length: number): boolean =>
    Array.isArray(item) && item.length === length && item.every((cell) => typeof cell === 'number');
  if (!isObject(value) || !Array.isArray(value.starts)) return false;
  const { starts, seconds, names, groups, balances } = value;
  const { length } = value.starts;
  if (!isNumbers(starts, length) || !isNumbers(seconds, length)) return false;
  const validBalances =
    Array.isArray(balances) &&
    balances.length === length &&
    balances.every((cell) => cell === null || typeof cell === 'number');
  if (balances !== undefined && !validBalances) return false;
  if (!isObject(names) || !Object.values(names).every((name) => typeof name === 'string')) return false;
  if (!isObject(groups)) return false;
  return BILLING_GROUPS.every((group) => {
    const columns = groups[group];
    return (
      isObject(columns) &&
      Object.values(columns).every((column) => typeof column === 'number' || isNumbers(column, length))
    );
  });
}
