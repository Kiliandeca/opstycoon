import { cx } from '../classNames';
import { presentMoney } from '../presenters/moneyPresenter';
import { useSimState } from '../simulation/hooks';
import styles from './MoneyDisplay.module.css';

/** The money, in the top bar so it shows in every view (D179): balance, rate, and what a debt does.
 * A click opens the Billing tab (D180). */
export function MoneyDisplay({ onOpen }: { readonly onOpen: () => void }) {
  const money = presentMoney(useSimState());
  return (
    <button
      type="button"
      className={styles.money}
      title={`${money.detail}. Click for the details`}
      onClick={onOpen}
    >
      <span className={cx(styles.balance, money.inDebt && styles.negative)}>{money.balance}</span>
      <span className={cx(styles.rate, money.losing && styles.negative)}>{money.rate}</span>
      {money.notice && (
        <span className={styles.notice} role="status">
          {money.notice}
        </span>
      )}
    </button>
  );
}
