import {
  crashesPerMinute,
  SIM_CONFIG,
  softwareBehind,
  type ReadonlySimState,
  type SoftwareNode,
  type SoftwareType,
} from '../../sim';

type SoftwareView = Readonly<Pick<SoftwareNode, 'type' | 'release' | 'crashedByBug'>>;

/** The release line each software follows in the game: its bug fix releases count up from here (D203). */
const LINE: Readonly<Record<SoftwareType, string>> = {
  loadBalancer: 'v3.0',
  redis: 'v7.4',
  postgres: 'v17',
  mysql: 'v8.4',
  elasticsearch: 'v8.15',
};

export function formatSoftwareVersion(type: SoftwareType, release: number): string {
  return `${LINE[type]}.${release}`;
}

export interface SoftwareStatus {
  readonly text: string;
  /** It crashed, or may at any time. */
  readonly atRisk: boolean;
}

/** How far a component is behind its software's latest release, and what it risks (D203). */
export function presentSoftware(state: ReadonlySimState, node: SoftwareView): SoftwareStatus {
  const behind = softwareBehind(state, node);
  const latest = formatSoftwareVersion(node.type, state.software[node.type].release);
  if (node.crashedByBug)
    return { text: `Crashed on a bug fixed since. Restart it, then update it to ${latest}.`, atRisk: true };
  if (behind === 0) return { text: 'Up to date', atRisk: false };
  const perMinute = crashesPerMinute(behind);
  if (perMinute === 0) {
    const from = SIM_CONFIG.software.crashesPerMinute.findIndex((rate) => rate > 0);
    return { text: `${latest} is out. It may crash once it is ${from} versions behind.`, atRisk: false };
  }
  return {
    text: `${behind} versions behind: known bugs crash it about every ${Math.round(1 / perMinute)} min`,
    atRisk: true,
  };
}
