import { describe, expect, it } from 'vitest';
import { emptyScenario, Simulation, starterScenario, type WebsiteNode } from '../../sim';
import { giveTechPoints, run, runUntilStarted } from '../../sim/testing';
import { milestoneText, pointsText, presentTechPoints, websitePointsText } from './techPointsPresenter';

describe('tech points (D174, D175)', () => {
  it('shows whole points and what they rise by', () => {
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    giveTechPoints(sim, 2.9);
    expect(presentTechPoints(sim.getState())).toEqual({
      balance: 2,
      rate: '+1 a minute',
      firefighting: false,
    });
    expect(pointsText(1)).toBe('1 point');
  });

  it('says what a website earns', () => {
    const sim = new Simulation({ seed: 1, scenario: starterScenario });
    const website = () =>
      [...sim.getState().nodes.values()].find((node) => node.type === 'website') as WebsiteNode;
    expect(websitePointsText(sim.getState(), website())).toBe('Tech points: none until served reliably');
    runUntilStarted(sim);
    run(sim, 90);
    expect(websitePointsText(sim.getState(), website())).toBe('Tech points: +0.5 a minute');
    expect(websitePointsText(sim.getState(), { ...website(), users: 500 })).toBeNull();
  });

  it('says how far the next milestone is', () => {
    expect(milestoneText({ users: 500, milestone: 0, milestoneHeld: 0 })).toBe(
      'Next milestone: 750 users, +$150 and +3 points, then +0.25 points a minute',
    );
    expect(milestoneText({ users: 800, milestone: 0, milestoneHeld: 0 })).toMatch(/Must be served reliably$/);
    expect(milestoneText({ users: 800, milestone: 0, milestoneHeld: 18 })).toMatch(/Reached in 42 s$/);
    expect(milestoneText({ users: 20000, milestone: 20000, milestoneHeld: 0 })).toBeNull();
  });
});
