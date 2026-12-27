import { SIM_CONFIG } from '../config';
import type { DeepReadonly, SimState, WebsiteNode } from '../types';

/**
 * Tech points (D174 to D177). They rise slowly on their own, at half speed while a website is
 * failing. Each website adds to that by its size while it is reliable, and pays some points once at
 * each user milestone.
 */

type TechPointsView = DeepReadonly<
  Pick<SimState, 'time' | 'nodes' | 'latencyHistory' | 'outgoing' | 'techPoints'>
>;

/** Once per metrics window, after the window's requests are in the latency history. */
export function advanceTechPoints(state: SimState, seconds: number): void {
  state.techPoints += techPointRate(state) * seconds;
  for (const node of state.nodes.values())
    if (node.type === 'website') advanceMilestone(state, node, seconds);
}

/** Tech points earned per second right now: the player's own, and every website's. */
export function techPointRate(state: TechPointsView): number {
  const { pointsPerSecond, firefightingShare } = SIM_CONFIG.tech;
  let rate = isFirefighting(state) ? pointsPerSecond * firefightingShare : pointsPerSecond;
  for (const node of state.nodes.values()) if (node.type === 'website') rate += websitePointRate(state, node);
  return rate;
}

/**
 * Tech points a website adds per second (D177): by the highest milestone it has reached and still has
 * the users of, so losing users lowers it. Nothing while it isn't served reliably.
 */
export function websitePointRate(
  state: TechPointsView,
  website: Pick<WebsiteNode, 'id' | 'users' | 'milestone'>,
): number {
  const at = milestonePassed(Math.min(website.users, website.milestone));
  const step = SIM_CONFIG.tech.milestones.find(({ users }) => users === at);
  return step && servesReliably(state, website.id) ? step.perMinute / 60 : 0;
}

/** Whether a website isn't reliable enough: the player is busy with it (D169). */
export function isFirefighting(state: TechPointsView): boolean {
  for (const node of state.nodes.values()) {
    if (node.type === 'website' && !isReliable(state, node.id)) return true;
  }
  return false;
}

/**
 * Whether a website served enough of its recent requests. One with no wire isn't launched yet: its
 * requests have nowhere to go, which isn't an outage.
 */
function isReliable(state: TechPointsView, websiteId: string): boolean {
  if ((state.outgoing.get(websiteId)?.length ?? 0) === 0) return true;
  const share = servedShare(state, websiteId);
  return share === null || share >= SIM_CONFIG.tech.reliableShare;
}

/** Whether a website is launched, has traffic, and served enough of it. */
function servesReliably(state: TechPointsView, websiteId: string): boolean {
  const launched = (state.outgoing.get(websiteId)?.length ?? 0) > 0;
  return launched && servedShare(state, websiteId) !== null && isReliable(state, websiteId);
}

/** Share of a website's requests served over the last `reliableWindowSeconds`; null without any. */
function servedShare(state: TechPointsView, websiteId: string): number | null {
  const from = state.time - SIM_CONFIG.tech.reliableWindowSeconds;
  const history = state.latencyHistory.get(websiteId) ?? [];
  let served = 0;
  let total = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const sample = history[i];
    if (!sample || sample.time < from) break;
    served += sample.servedPerSecond;
    total += sample.servedPerSecond + sample.failedPerSecond;
  }
  return total === 0 ? null : served / total;
}

/** The next user milestone of a website, or null once all are reached. */
export function nextMilestone(
  website: Pick<WebsiteNode, 'milestone'>,
): (typeof SIM_CONFIG.tech.milestones)[number] | null {
  return SIM_CONFIG.tech.milestones.find((step) => step.users > website.milestone) ?? null;
}

/** The highest milestone at or below a number of users: what a website that starts there has passed. */
export function milestonePassed(users: number): number {
  return Math.max(0, ...SIM_CONFIG.tech.milestones.map((step) => step.users).filter((at) => at <= users));
}

/** A milestone pays once its users have been served reliably for a while, without a break. */
function advanceMilestone(state: SimState, website: WebsiteNode, seconds: number): void {
  const next = nextMilestone(website);
  const holds = next !== null && website.users >= next.users && servesReliably(state, website.id);
  if (!next || !holds) {
    website.milestoneHeld = 0;
    return;
  }
  website.milestoneHeld += seconds;
  // The windows add up in floating point: a hair short of the time still counts.
  if (website.milestoneHeld < SIM_CONFIG.tech.milestoneHoldSeconds - 1e-6) return;
  website.milestone = next.users;
  website.milestoneHeld = 0;
  state.techPoints += next.points;
}
