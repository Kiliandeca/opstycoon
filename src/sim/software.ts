import { SIM_CONFIG } from './config';
import { smoothNoise } from './noise';
import type { DeepReadonly, SimNode, SimState, SoftwareNode, SoftwareReleases, SoftwareType } from './types';

/**
 * The software the player runs but doesn't write (D203): databases, caches, search and load
 * balancers. Each has one line of releases for the whole world, so a new Redis is out for every
 * Redis at once.
 */

export const SOFTWARE_TYPES: readonly SoftwareType[] = [
  'loadBalancer',
  'redis',
  'postgres',
  'mysql',
  'elasticsearch',
];

export function isSoftware(node: SimNode): node is SoftwareNode;
export function isSoftware(node: DeepReadonly<SimNode>): node is DeepReadonly<SoftwareNode>;
export function isSoftware(node: DeepReadonly<SimNode>): boolean {
  return (SOFTWARE_TYPES as readonly string[]).includes(node.type);
}

/** Seconds between a software's release and the next, hashed like a website's (D185). */
export function secondsToNextSoftware(type: SoftwareType, release: number): number {
  const { everySeconds, spreadShare } = SIM_CONFIG.software;
  return everySeconds * (1 + spreadShare * smoothNoise(`${type}/software`, release, 1));
}

/** A new world's: every software at its first release. */
export function firstSoftware(): SoftwareReleases {
  const first = (type: SoftwareType) => ({ release: 0, nextReleaseIn: secondsToNextSoftware(type, 0) });
  return {
    loadBalancer: first('loadBalancer'),
    redis: first('redis'),
    postgres: first('postgres'),
    mysql: first('mysql'),
    elasticsearch: first('elasticsearch'),
  };
}

/** How many releases a component is behind its software's latest. */
export function softwareBehind(
  state: DeepReadonly<Pick<SimState, 'software'>>,
  node: Readonly<Pick<SoftwareNode, 'type' | 'release'>>,
): number {
  return Math.max(0, state.software[node.type].release - node.release);
}

/** How often a component that many releases behind crashes from a bug fixed since, per minute. */
export function crashesPerMinute(behind: number): number {
  const rates: readonly number[] = SIM_CONFIG.software.crashesPerMinute;
  return rates[Math.min(behind, rates.length - 1)] ?? 0;
}
