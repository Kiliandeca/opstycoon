import {
  recentFailedShare,
  releasesBehind,
  SIM_CONFIG,
  userChangePerMinute,
  type ReadonlySimState,
} from '../../sim';

export interface UserTrend {
  /** "+50 users a minute", "−120 users a minute: 9.6% of its requests fail". */
  readonly text: string;
  readonly losing: boolean;
}

/** Whether a website's users come or go, and why (D182, D185). */
export function presentUserTrend(
  state: ReadonlySimState,
  website: { readonly id: string; readonly users: number; readonly release: number },
): UserTrend {
  const failed = recentFailedShare(state, website.id);
  if (failed === null) return { text: 'No request yet: its users neither come nor go', losing: false };
  const change = userChangePerMinute(state, website);
  const failing = 1 - failed < SIM_CONFIG.users.healthyShare;
  if (!failing) {
    const behind = releasesBehind(state, website);
    const late = behind === 0 ? '' : `: ${behind} ${behind === 1 ? 'release' : 'releases'} behind`;
    if (change > 0) return { text: `+${count(change)} users a minute${late}`, losing: false };
    if (change < 0) return { text: `−${count(change)} users a minute${late}`, losing: true };
    if (website.users >= SIM_CONFIG.website.maxUsers)
      return { text: 'As many users as a website can have', losing: false };
    return { text: `No new users${late}`, losing: true };
  }
  // Rounded up to 0.1%: "0% of its requests fail" would explain nothing.
  const why = `${Math.ceil(failed * 1000) / 10}% of its requests fail`;
  if (change < 0) return { text: `−${count(change)} users a minute: ${why}`, losing: true };
  return { text: `Only its loyal users are left: ${why}`, losing: true };
}

/** At least 1: a change under one user a minute is still a change. */
const count = (change: number): string => Math.max(1, Math.round(Math.abs(change))).toLocaleString('en-US');
