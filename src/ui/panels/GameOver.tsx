import { useState } from 'react';
import { SIM_CONFIG } from '../../sim';
import { formatMoney } from '../presenters/moneyPresenter';
import { useExitToMenu } from '../simulation/hooks';
import styles from './GameOver.module.css';

/** One of them at random each time, picked by the owner (D206). */
const JOKES = [
  'The cloud provider is going to repossess your house.',
  'The postmortem is blameless, but we all know it was you.',
  'Your children will have to work for the cloud provider to pay off your debt.',
  'Root cause analysis: you.',
] as const;

/** Over the whole game once it's lost: out of money, with every VM stopped (D206). */
export function GameOver() {
  const exitToMenu = useExitToMenu();
  const [joke] = useState(() => JOKES[Math.floor(Math.random() * JOKES.length)]);
  return (
    <div className={styles.overlay}>
      <div
        className={styles.box}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="game-over"
        aria-describedby="game-over-why"
      >
        <h2 id="game-over" className={styles.title}>
          Game over
        </h2>
        <p id="game-over-why" className={styles.why}>
          You owe {formatMoney(SIM_CONFIG.money.debtLimit)} and all your VMs are stopped.
        </p>
        <p className={styles.joke}>{joke}</p>
        <button type="button" className={styles.button} autoFocus onClick={exitToMenu}>
          Main menu
        </button>
      </div>
    </div>
  );
}
