import {
  mismatchFailShare,
  pendingRelease,
  rolloutMode,
  servingReleases,
  SIM_CONFIG,
  type ReadonlySimNode,
  type ReadonlySimState,
} from '../../sim';

type WebsiteView = Extract<ReadonlySimNode, { type: 'website' }>;

/** A release as a semantic version (D185): each one brings features, so it's a new minor version. */
export const formatVersion = (release: number): string => `v1.${release}.0`;

/** The version an app server can be updated to, or null when it runs the latest. */
export function pendingVersion(state: ReadonlySimState, node: ReadonlySimNode): string | null {
  const release = node.type === 'appServer' ? pendingRelease(state, node) : null;
  return release === null ? null : formatVersion(release);
}

/** What an update does to the server meanwhile, by the best rollout unlocked (D189). */
export function updateEffect(state: ReadonlySimState): string {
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
  const versions = older.map(formatVersion).join(', ');
  return {
    latest: formatVersion(website.release),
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
