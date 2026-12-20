import { SIM_CONFIG } from './config';
import type { LatencySample, NodeSample, ReadonlySimState, SimState, VmSample } from './types';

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
}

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
  latency: ['p50Seconds', 'p95Seconds', 'servedPerSecond', 'failedPerSecond'],
} as const satisfies Record<Kind, readonly string[]>;

const round = (value: number | null): number | null => (value === null ? null : Number(value.toPrecision(3)));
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
      const values = rows.map((row) => round(row[key] ?? null));
      return values.every((value) => value === values[0]) ? (values[0] ?? null) : values;
    });
    series.push({ kind, id, times, columns });
  };
  for (const [id, samples] of state.vmHistory) add('vm', id, samples);
  for (const [id, samples] of state.nodeHistory) add('node', id, samples);
  for (const [id, samples] of state.latencyHistory) add('latency', id, samples);
  return { version: 2, time: state.time, series };
}

/** Read stored history, or null if it isn't one this version understands. */
export function parseHistory(text: string): HistorySave | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null) return null;
    const save = value as Record<string, unknown>;
    if (save.version !== 2 || typeof save.time !== 'number' || !Array.isArray(save.series)) return null;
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
    columns.length === COLUMNS[kind].length &&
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
}
