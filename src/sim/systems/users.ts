import { markChanged } from '../changes';
import { SIM_CONFIG } from '../config';
import type { DeepReadonly, SimState, WebsiteNode } from '../types';
import { websiteTraffic } from './websiteTraffic';

/**
 * Users who come and go on their own (D169, D182): a website that serves nearly all of its requests
 * gains users, a failing one loses them in proportion to its failures, down to a loyal core. So the
 * load always falls back to what the infrastructure holds.
 */

type UsersView = DeepReadonly<Pick<SimState, 'time' | 'latencyHistory'>>;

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
export function userChangePerMinute(state: UsersView, website: Pick<WebsiteNode, 'id' | 'users'>): number {
  const { healthyShare, growthPerMinute, lossPerMinute, loyalCore } = SIM_CONFIG.users;
  const failed = recentFailedShare(state, website.id);
  if (failed === null) return 0;
  if (1 - failed >= healthyShare)
    return website.users >= SIM_CONFIG.website.maxUsers ? 0 : website.users * growthPerMinute;
  return website.users <= loyalCore ? 0 : -website.users * lossPerMinute * failed;
}
