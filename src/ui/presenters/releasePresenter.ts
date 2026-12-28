import { formatSoftwareVersion } from './softwarePresenter';
import {
  canRunBeside,
  cdOutage,
  cdStatus,
  isFeatureRelease,
  isSoftware,
  isSql,
  isUnlocked,
  mismatchFailShare,
  pendingRelease,
  rolloutMode,
  servingReleases,
  SIM_CONFIG,
  type ReadonlySimNode,
  type CdTrouble,
  type NodeId,
  type ReadonlySimState,
} from '../../sim';

type WebsiteView = Extract<ReadonlySimNode, { type: 'website' }>;

/** A website's release as a semantic version (D185): features make a new minor version, fixes a patch (D199). */
export function formatVersion(websiteId: NodeId | null, release: number): string {
  let minor = 0;
  let patch = 0;
  for (let n = 1; n <= release; n++) {
    if (isFeatureRelease(websiteId ?? '', n)) {
      minor++;
      patch = 0;
    } else patch++;
  }
  return `v1.${minor}.${patch}`;
}

/** The version a component can be updated to, or null when it runs the latest. */
export function pendingVersion(state: ReadonlySimState, node: ReadonlySimNode): string | null {
  const release = pendingRelease(state, node);
  if (release === null) return null;
  if (isSoftware(node)) return formatSoftwareVersion(node.type, release);
  return node.type === 'appServer' ? formatVersion(node.websiteId, release) : null;
}

/** What an update does to the component meanwhile, by the best rollout unlocked (D189). */
export function updateEffect(state: ReadonlySimState, node: ReadonlySimNode): string {
  const effect = rolloutEffect(state, node);
  const replicas =
    isSql(node) &&
    node.role === 'primary' &&
    [...state.nodes.values()].some(
      (other) => isSql(other) && other.id !== node.id && other.cluster === node.cluster,
    );
  return replicas ? `${effect}. Promote an updated replica first to keep serving` : effect;
}

function rolloutEffect(state: ReadonlySimState, node: ReadonlySimNode): string {
  if (!canRunBeside(node) && rolloutMode(state) !== 'stopFirst')
    return 'It finishes its requests, then restarts on the new version';
  switch (rolloutMode(state)) {
    case 'stopFirst':
      return 'It stops at once, then starts on the new version';
    case 'installFirst':
      return 'It leaves the load balancer, finishes its requests, then restarts on the new version';
    case 'startFirst':
      return 'The new version starts beside the old one, then takes over; without the memory for both, it finishes its requests and restarts';
  }
}

export interface ReleasesView {
  readonly latest: string;
  /** What its app servers run: "Running on 2 of 3 app servers, the others run v1.2.0". */
  readonly running: string;
  /** Set while its app servers run different versions (D185): what it does, or will do. */
  readonly warning: string | null;
}

/** A website's latest release and how many of its app servers run it (D185). */
export function presentReleases(state: ReadonlySimState, website: WebsiteView): ReleasesView {
  const releases = servingReleases(state, website.id);
  const upToDate = releases.filter((release) => release === website.release).length;
  const older = [...new Set(releases)].filter((release) => release < website.release).sort((a, b) => a - b);
  const versions = older.map((release) => formatVersion(website.id, release)).join(', ');
  return {
    latest: formatVersion(website.id, website.release),
    running:
      releases.length === 0
        ? 'No app server answers'
        : older.length === 0
          ? 'Running on every app server'
          : upToDate === 0
            ? `No app server updated yet: they run ${versions}`
            : `Running on ${upToDate} of ${releases.length} app servers, the others run ${versions}`,
    warning: new Set(releases).size > 1 ? mixWarning(state, website) : null,
  };
}

function mixWarning(state: ReadonlySimState, website: WebsiteView): string {
  const failing = mismatchFailShare(state, website);
  if (failing > 0) {
    return `Mixed versions for too long: about ${Math.round(failing * 100)}% of its requests fail`;
  }
  const left = Math.max(1, Math.ceil(SIM_CONFIG.releases.mixGraceSeconds - website.mixedSeconds));
  return `Mixed versions: some requests will fail in ${left}s`;
}

const CD_TROUBLE: Readonly<Record<CdTrouble, string>> = {
  down: 'is down',
  outOfMemory: 'ran out of memory',
  unhealthy: 'fails its health checks',
};

export interface CdView {
  readonly on: boolean;
  /** What it's doing, or null when off. */
  readonly status: string | null;
  /** It waits for the player to fix something. */
  readonly paused: boolean;
  /** Why each update still loses requests, or null. */
  readonly outage: string | null;
}

/** A website's automatic updates (D198), or null without the CD upgrade. */
export function presentCd(state: ReadonlySimState, website: WebsiteView): CdView | null {
  if (!isUnlocked(state, 'cd')) return null;
  const status = cdStatus(state, website.id);
  const label = 'nodeId' in status ? (state.nodes.get(status.nodeId)?.label ?? '') : '';
  const outage = cdOutage(state, website.id);
  return {
    on: website.autoUpdate === true,
    paused: status.kind === 'paused',
    status:
      status.kind === 'off'
        ? null
        : status.kind === 'upToDate'
          ? 'Waiting for the next release'
          : status.kind === 'paused'
            ? `Paused: ${label} ${CD_TROUBLE[status.reason]}`
            : status.kind === 'waiting'
              ? `Waiting for ${label} to answer again`
              : `Next: ${label}`,
    outage:
      outage === 'oneServer'
        ? 'With a single app server, the website is down for a few seconds at each update'
        : outage === 'noBalancer'
          ? 'An app server has no load balancer in front: its requests fail while it updates'
          : null,
  };
}
