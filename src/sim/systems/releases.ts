import { markChanged } from '../changes';
import { SIM_CONFIG } from '../config';
import { smoothNoise } from '../noise';
import type { Result } from '../topology';
import type { AppServerNode, DeepReadonly, NodeId, SimNode, SimState, WebsiteNode } from '../types';
import { isSoftware, softwareBehind } from '../software';
import { isRunning } from '../vms';
import { publishSoftware } from './softwareReleases';

/**
 * Releases and deploys (D185): a website's developers publish a new version of its app every few
 * minutes, and the player deploys it on each app server. A release is a whole number, 0 for the
 * first one. A website stands at the oldest release its app servers run.
 */

type WorldView = DeepReadonly<Pick<SimState, 'nodes' | 'vms' | 'outgoing'>>;
type WebsiteView = DeepReadonly<WebsiteNode>;

/**
 * Seconds between a release and the next: around `everySeconds`, a little different each time. It
 * hashes the website and the release, so it draws nothing from the simulation's RNG.
 */
export function secondsToNextRelease(websiteId: NodeId, release: number): number {
  const { everySeconds, spreadShare } = SIM_CONFIG.releases;
  return everySeconds * (1 + spreadShare * smoothNoise(`${websiteId}/release`, release, 1));
}

/** Whether a release brings features; most only bring fixes (D199). Hashed, like the time between two. */
export function isFeatureRelease(websiteId: NodeId, release: number): boolean {
  return (smoothNoise(`${websiteId}/feature`, release, 1) + 1) / 2 < SIM_CONFIG.releases.featureShare;
}

/** Once per metrics window: publish what's due, and time how long versions have been mixed. */
export function advanceReleases(state: SimState, seconds: number): void {
  for (const node of state.nodes.values()) {
    if (node.type !== 'website') continue;
    node.nextReleaseIn -= seconds;
    if (node.nextReleaseIn <= 0) publish(state, node);
    node.mixedSeconds = isMixed(servingReleases(state, node.id)) ? node.mixedSeconds + seconds : 0;
  }
}

function publish(state: SimState, website: WebsiteNode): void {
  website.release++;
  website.nextReleaseIn = secondsToNextRelease(website.id, website.release);
  markChanged(state, website);
  for (const app of state.nodes.values())
    if (app.type === 'appServer' && app.websiteId === website.id) markChanged(state, app);
}

/**
 * Debug: publish the next release now, and wait a whole interval for the one after: a website's
 * (D187), or a component's software (D203).
 */
export function publishNow(state: SimState, nodeId: NodeId): Result {
  const node = state.nodes.get(nodeId);
  if (node && isSoftware(node)) publishSoftware(state, node.type);
  else if (node?.type === 'website') publish(state, node);
  else return { ok: false, error: 'It has no releases of its own' };
  return { ok: true };
}

/** The release of each app server that answers this website's users: running, and wired to it. */
export function servingReleases(state: WorldView, websiteId: NodeId): number[] {
  return wiredApps(state, websiteId)
    .filter((app) => isRunning(state, app))
    .map((app) => app.release);
}

/** The app servers this website's requests can reach, running or not. */
export function wiredApps(state: WorldView, websiteId: NodeId): DeepReadonly<AppServerNode>[] {
  const apps: DeepReadonly<AppServerNode>[] = [];
  const seen = new Set<NodeId>([websiteId]);
  const queue: NodeId[] = [websiteId];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    for (const next of state.outgoing.get(id) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      const node = state.nodes.get(next);
      if (node?.type === 'loadBalancer') queue.push(next);
      else if (node?.type === 'appServer' && node.websiteId === websiteId) apps.push(node);
    }
  }
  return apps;
}

const isMixed = (releases: readonly number[]): boolean => releases.some((release) => release !== releases[0]);

/** The release a website stands at: the oldest its app servers run; null when none answers. */
export function websiteRelease(state: WorldView, websiteId: NodeId): number | null {
  const releases = servingReleases(state, websiteId);
  return releases.length === 0 ? null : Math.min(...releases);
}

/** How many releases a website is behind its developers; 0 when no app server answers. */
export function releasesBehind(state: WorldView, website: Pick<WebsiteView, 'id' | 'release'>): number {
  return Math.max(0, website.release - (websiteRelease(state, website.id) ?? website.release));
}

/**
 * Share of a website's requests that fail because its app servers have run different versions for
 * too long: a user's page comes from one version and its next request lands on another that doesn't
 * understand it. In proportion to the odds that two requests land on different versions, so it's
 * highest when versions are spread evenly. 0 during the grace that a rolling deploy needs.
 */
export function mismatchFailShare(
  state: WorldView,
  website: Pick<WebsiteView, 'id' | 'mixedSeconds'>,
): number {
  const { mixGraceSeconds, mixFailShare } = SIM_CONFIG.releases;
  if (website.mixedSeconds <= mixGraceSeconds) return 0;
  const releases = servingReleases(state, website.id);
  const counts = new Map<number, number>();
  for (const release of releases) counts.set(release, (counts.get(release) ?? 0) + 1);
  let same = 0;
  for (const count of counts.values()) same += (count / releases.length) ** 2;
  return releases.length === 0 ? 0 : mixFailShare * (1 - same);
}

/**
 * The release a component can be updated to: its website's for an app server, its software's for the
 * others (D203). Null when it runs the latest or has none.
 */
export function pendingRelease(
  state: DeepReadonly<Pick<SimState, 'nodes' | 'software'>>,
  app: DeepReadonly<SimNode>,
): number | null {
  if (isSoftware(app)) return softwareBehind(state, app) > 0 ? state.software[app.type].release : null;
  if (app.type !== 'appServer') return null;
  const website = app.websiteId === null ? undefined : state.nodes.get(app.websiteId);
  return website?.type === 'website' && website.release > app.release ? website.release : null;
}
