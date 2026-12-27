import { markChanged } from '../changes';
import { SIM_CONFIG } from '../config';
import type { DeepReadonly, SimState, WebsiteNode } from '../types';
import { releasesBehind } from './releases';
import { websiteTraffic } from './websiteTraffic';

/**
 * Users who come and go on their own (D169, D182): a website that serves nearly all of its requests
 * gains users while its releases are deployed (D185), a failing one loses them in proportion to its
 * failures, down to a loyal core. So the load always falls back to what the infrastructure holds.
 */

type UsersView = DeepReadonly<Pick<SimState, 'time' | 'latencyHistory' | 'nodes' | 'vms' | 'outgoing'>>;

/** Once per metrics window, after the window's requests are in the latency history. */
export function advanceUsers(state: SimState, seconds: number): void {
  if (state.usersFixed) return;
  for (const node of state.nodes.values()) {
    if (node.type !== 'website') continue;
    const change = userChangePerMinute(state, node);
    if (change === 0) continue;
    const next = node.users + (change / 60) * seconds;
    // Never past the limits, nor pulled to them: the player can set fewer users than the core.
    node.users =
      change > 0
        ? Math.min(SIM_CONFIG.website.maxUsers, next)
        : Math.max(Math.min(node.users, SIM_CONFIG.users.loyalCore), next);
    markChanged(state, node);
  }
}

/** Share of a website's requests of the last seconds that failed; null without any. */
export function recentFailedShare(state: UsersView, websiteId: string): number | null {
  const { served, total } = websiteTraffic(state, websiteId, SIM_CONFIG.users.windowSeconds);
  return total === 0 ? null : 1 - served / total;
}

/** Users a website gains (or loses, below 0) a minute right now; 0 at its limits or without traffic. */
export function userChangePerMinute(
  state: UsersView,
  website: DeepReadonly<Pick<WebsiteNode, 'id' | 'users' | 'release'>>,
): number {
  const { healthyShare, growthPerMinute, lossPerMinute, loyalCore } = SIM_CONFIG.users;
  const failed = recentFailedShare(state, website.id);
  if (failed === null) return 0;
  const behind = Math.min(releasesBehind(state, website), growthPerMinute.length - 1);
  const share = 1 - failed >= healthyShare ? (growthPerMinute[behind] ?? 0) : -lossPerMinute * failed;
  if (share > 0 && website.users >= SIM_CONFIG.website.maxUsers) return 0;
  if (share < 0 && website.users <= loyalCore) return 0;
  return website.users * share;
}
