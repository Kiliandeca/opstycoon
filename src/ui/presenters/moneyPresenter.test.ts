import { describe, expect, it } from 'vitest';
import { emptyScenario, SIM_CONFIG, Simulation, type SimState } from '../../sim';
import { giveMoney, giveTechPoints, run, runUntilStarted, starterSim } from '../../sim/testing';
import { costText, formatMoney, newVmRefusal, presentIncome, presentMoney } from './moneyPresenter';
import { presentVmSizes } from './vmSizePresenter';

describe('money (D171, D179)', () => {
  it('formats dollars', () => {
    expect(formatMoney(1240.4)).toBe('$1,240');
    expect(formatMoney(-12)).toBe('−$12');
    expect(formatMoney(5.6)).toBe('$6');
    expect(formatMoney(-0.01)).toBe('$0');
    expect(costText('4c-32g')).toBe('$52 a minute');
  });

  it('shows the balance, the rate and where it comes from', () => {
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    sim.dispatch({ type: 'createVm' });
    expect(presentMoney(sim.getState())).toEqual({
      balance: '$1,000',
      rate: '−$10 a minute',
      losing: true,
      inDebt: false,
      detail: 'Websites +$0 · servers −$10 a minute',
      notice: null,
    });
    expect(newVmRefusal(sim.getState())).toBeNull();
  });

  it('says what the debt does, then which VM the provider stops', () => {
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    sim.dispatch({ type: 'createVm' });
    sim.dispatch({ type: 'createVm' });
    giveMoney(sim, -10);
    expect(presentMoney(sim.getState()).notice).toMatch(/^In debt/);
    expect(newVmRefusal(sim.getState())).toMatch(/in debt/);
    giveMoney(sim, -SIM_CONFIG.money.debtLimit);
    run(sim, 3);
    expect(presentMoney(sim.getState()).notice).toMatch(/^Debt limit: the provider stops vm-2 in \ds$/);
    run(sim, SIM_CONFIG.money.providerStopSeconds);
    expect(presentMoney(sim.getState()).notice).toMatch(/vm-1 in \d+s, your last VM: game over$/);
  });

  it('explains a website income', () => {
    const sim = starterSim();
    runUntilStarted(sim);
    run(sim, 60);
    expect(presentIncome(sim.getState(), { id: 'website' }).reason).toBe(
      '100% served in the last 5 minutes: ×1.25',
    );
  });

  it('marks the sizes that cost more than the current one in debt', () => {
    const sim = new Simulation({ seed: 1, scenario: emptyScenario });
    giveTechPoints(sim);
    sim.dispatch({ type: 'unlockTech', techId: 'vm2' });
    const second = () => presentVmSizes(sim.getState() as SimState, '1c-2g')[0]?.options[1];
    expect(second()).toMatchObject({ cost: '$20 a minute', refusal: null });
    giveMoney(sim, -5);
    expect(second()?.refusal).toMatch(/in debt/);
  });
});
