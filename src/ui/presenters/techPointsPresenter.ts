import {
  isFirefighting,
  milestonePassed,
  nextMilestone,
  SIM_CONFIG,
  techPointRate,
  websitePointRate,
  type ReadonlySimState,
} from '../../sim';
import { formatUsers } from './format';
import { formatMoney } from './moneyPresenter';

/** "1 point", "3 points". */
export const pointsText = (count: number): string => `${count} ${count === 1 ? 'point' : 'points'}`;

/** Points per second as "0.25 a minute". */
const perMinuteText = (rate: number): string => `${Math.round(rate * 6000) / 100} a minute`;

export interface TechPointsView {
  /** Whole points the player can spend. */
  readonly balance: number;
  /** "+1 a minute", or "+0.5 a minute, firefighting" while a website is failing (D169). */
  readonly rate: string;
  readonly firefighting: boolean;
}

export function presentTechPoints(state: ReadonlySimState): TechPointsView {
  const firefighting = isFirefighting(state);
  return {
    balance: Math.floor(state.techPoints),
    rate: `+${perMinuteText(techPointRate(state))}${firefighting ? ', firefighting' : ''}`,
    firefighting,
  };
}

/** What a website's card says of its next user milestone (D174), or null once all are reached. */
export function milestoneText(website: {
  readonly users: number;
  readonly milestone: number;
  readonly milestoneHeld: number;
}): string | null {
  const next = nextMilestone(website);
  if (!next) return null;
  const goal = `Next milestone: ${formatUsers(next.users)}, +${formatMoney(next.money)} and +${pointsText(next.points)}, then +${pointsText(next.perMinute)} a minute`;
  if (website.users < next.users) return goal;
  const left = Math.ceil(SIM_CONFIG.tech.milestoneHoldSeconds - website.milestoneHeld);
  return website.milestoneHeld > 0 ? `${goal}. Reached in ${left} s` : `${goal}. Must be served reliably`;
}

/**
 * What a website's card says of the tech points it earns (D177), or null when it is too small to
 * earn any.
 */
export function websitePointsText(
  state: ReadonlySimState,
  website: { readonly id: string; readonly users: number; readonly milestone: number },
): string | null {
  if (milestonePassed(Math.min(website.users, website.milestone)) === 0) return null;
  const rate = websitePointRate(state, website);
  return rate > 0 ? `Tech points: +${perMinuteText(rate)}` : 'Tech points: none until served reliably';
}
