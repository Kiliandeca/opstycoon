import { markChanged } from '../changes';
import { fitsBeside } from '../resources';
import { isUpdatingBeside } from '../starts';
import { isUnlocked, rolloutMode } from '../techTree';
import type { Result } from '../topology';
import type { AppServerNode, DeepReadonly, NodeId, SimState } from '../types';
import { isRunning } from '../vms';
import { deployRelease } from './deploys';
import { pendingRelease, wiredApps } from './releases';

/**
 * Continuous deployment (D198): with the upgrade of that name, a website whose switch is on updates its app
 * servers on its own, one at a time, the best way unlocked (D189). The next one waits until the
 * last answers again, and everything waits while one of them is in trouble.
 */

type AppView = DeepReadonly<AppServerNode>;

export type CdStatus =
  | { readonly kind: 'off' }
  /** Every app server that can be updated runs the latest release. */
  | { readonly kind: 'upToDate' }
  /** The next one to update, now. */
  | { readonly kind: 'ready'; readonly nodeId: NodeId }
  /** One is updating, starting or moving. */
  | { readonly kind: 'waiting'; readonly nodeId: NodeId }
  /** One is in trouble: updating another would leave even fewer to answer. */
  | { readonly kind: 'paused'; readonly nodeId: NodeId; readonly reason: CdTrouble };

export type CdTrouble = 'down' | 'outOfMemory' | 'unhealthy';

/** Turn a website's automatic updates on or off. */
export function setAutoUpdate(state: SimState, websiteId: NodeId, on: boolean): Result {
  const website = state.nodes.get(websiteId);
  if (website?.type !== 'website') return { ok: false, error: 'Only a website has releases' };
  if (on && !isUnlocked(state, 'cd'))
    return { ok: false, error: 'Unlock Continuous deployment in the Tech tab first' };
  website.autoUpdate = on;
  markChanged(state, website);
  return { ok: true };
}

/** Once per metrics window, after the releases: update the next app server of each website. */
export function advanceCd(state: SimState): void {
  for (const node of [...state.nodes.values()]) {
    if (node.type !== 'website') continue;
    const status = cdStatus(state, node.id);
    if (status.kind === 'ready') deployRelease(state, status.nodeId);
  }
}

/** What a website's continuous deployment is doing. */
export function cdStatus(state: DeepReadonly<SimState>, websiteId: NodeId): CdStatus {
  const website = state.nodes.get(websiteId);
  if (website?.type !== 'website' || !website.autoUpdate || !isUnlocked(state, 'cd')) return { kind: 'off' };
  // One the player stopped is out on purpose: it's updated once it's back.
  const apps = wiredApps(state, websiteId).filter((app) => !isStopped(state, app));
  const behind = apps.filter((app) => pendingRelease(state, app) !== null);
  if (behind.length === 0 && !apps.some(isDeploying)) return { kind: 'upToDate' };
  for (const app of apps) {
    const reason = troubleOf(state, app);
    if (reason) return { kind: 'paused', nodeId: app.id, reason };
  }
  const busy = apps.find((app) => isBusy(state, app));
  if (busy) return { kind: 'waiting', nodeId: busy.id };
  // The oldest version first: it's the one that counts for the website (D185).
  const [first, ...rest] = behind;
  if (!first) return { kind: 'upToDate' };
  return { kind: 'ready', nodeId: rest.reduce((a, b) => (b.release < a.release ? b : a), first).id };
}

/** Why each automatic update would still lose requests (D189), or null: nothing can take the server's place. */
export function cdOutage(
  state: DeepReadonly<SimState>,
  websiteId: NodeId,
): 'oneServer' | 'noBalancer' | null {
  const apps = wiredApps(state, websiteId);
  const restarts = apps.filter(
    (app) => !isUpdatingBeside(app) && (rolloutMode(state) !== 'startFirst' || !fitsBeside(state, app)),
  );
  if (apps.length === 1 && restarts.length === 1) return 'oneServer';
  const direct = state.outgoing.get(websiteId) ?? [];
  return restarts.some((app) => direct.includes(app.id)) ? 'noBalancer' : null;
}

const vmOf = (state: DeepReadonly<SimState>, app: AppView) =>
  app.vmId === null ? undefined : state.vms.get(app.vmId);

function isStopped(state: DeepReadonly<SimState>, app: AppView): boolean {
  return (!app.up && app.stopped === true) || vmOf(state, app)?.stopped === true;
}

function isDeploying(app: AppView): boolean {
  return app.starting?.kind === 'deploy' || app.draining?.then.kind === 'deploy' || isUpdatingBeside(app);
}

/** On its way back, or away: wait for it. `drained` lasts until the load balancers send it requests again. */
function isBusy(state: DeepReadonly<SimState>, app: AppView): boolean {
  return (
    !isRunning(state, app) ||
    app.draining !== undefined ||
    app.relocating !== undefined ||
    app.drained === true
  );
}

function troubleOf(state: DeepReadonly<SimState>, app: AppView): CdTrouble | null {
  const vm = vmOf(state, app);
  if (app.oomKilled) return 'outOfMemory';
  if (!app.up || (vm && !vm.up && !vm.booting && !vm.stopping)) return 'down';
  if (isBusy(state, app)) return null;
  for (const lb of state.nodes.values())
    if (lb.type === 'loadBalancer' && lb.backends[app.id]?.healthy === false) return 'unhealthy';
  return null;
}
