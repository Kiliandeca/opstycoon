import { useState } from 'react';
import { cx } from '../classNames';
import { rangeLabel, useGraphRange } from '../graphRange';
import { RangeSelector } from '../panels/RangeSelector';
import { presentBilling, type BillingSeries, type CostGrouping } from '../presenters/billingPresenter';
import { useSimState } from '../simulation/hooks';
import { readText, writeText } from '../storage';
import { BillingGraph } from './BillingGraph';
import styles from './BillingView.module.css';
import { CashGraph } from './CashGraph';

const GROUPING_KEY = 'ops-tycoon:billing-grouping';
const GROUPINGS: readonly { id: CostGrouping; label: string }[] = [
  { id: 'type', label: 'Resource type' },
  { id: 'resource', label: 'Resource' },
];

/**
 * The Billing tab (D180), like a cloud provider's cost center: what the servers cost over time, by
 * type or one by one, apart from it what each website earns, and the money left (D184).
 */
export function BillingView() {
  const state = useSimState();
  const range = useGraphRange();
  const [grouping, setGroupingState] = useState<CostGrouping>(() =>
    readText(GROUPING_KEY) === 'resource' ? 'resource' : 'type',
  );
  const setGrouping = (next: CostGrouping) => {
    setGroupingState(next);
    writeText(GROUPING_KEY, next);
  };
  const billing = presentBilling(state, range, grouping);
  const period = `Last ${rangeLabel(range)}`;

  return (
    <div className={styles.view}>
      <div className={styles.page}>
        <div className={styles.toolbar}>
          <RangeSelector />
        </div>

        <div className={styles.tiles}>
          <Tile label={`Income, ${period.toLowerCase()}`} {...billing.income} />
          <Tile label={`Servers, ${period.toLowerCase()}`} {...billing.servers} />
          <Tile label={`Profit, ${period.toLowerCase()}`} {...billing.profit} />
        </div>

        <section className={styles.card} aria-label="Server costs">
          <header className={styles.cardHeader}>
            <h2 className={styles.title}>Server costs</h2>
            <div className={styles.toggle} role="group" aria-label="Group costs by">
              <span className={styles.muted}>Group by</span>
              {GROUPINGS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={cx(styles.button, option.id === grouping && styles.active)}
                  aria-pressed={option.id === grouping}
                  onClick={() => setGrouping(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </header>
          <BillingGraph
            chart={billing.costs.chart}
            label={`Server costs, ${period.toLowerCase()}`}
            span={rangeLabel(range)}
          />
          <Legend series={billing.costs.chart.series} />
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{grouping === 'type' ? 'Resource type' : 'Resource'}</th>
                <th>{grouping === 'type' ? 'Servers' : 'Size'}</th>
                <th className={styles.number}>Current cost</th>
                <th className={styles.number}>Share</th>
              </tr>
            </thead>
            <tbody>
              {billing.costs.rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Swatch color={row.color} />
                    {row.label}
                  </td>
                  <td className={styles.muted}>{row.detail}</td>
                  <td className={styles.number}>{row.now}</td>
                  <td className={styles.number}>{row.share}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {billing.costs.rows.length === 0 && <p className={styles.muted}>No server yet.</p>}
        </section>

        <section className={styles.card} aria-label="Website income">
          <header className={styles.cardHeader}>
            <h2 className={styles.title}>Website income</h2>
          </header>
          <BillingGraph
            chart={billing.websites.chart}
            label={`Website income, ${period.toLowerCase()}`}
            span={rangeLabel(range)}
          />
          <Legend series={billing.websites.chart.series} />
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Website</th>
                <th title="Served in the last 2 minutes, and what it multiplies the income by">
                  Availability
                </th>
                <th className={styles.number}>Current income</th>
                <th className={styles.number} title={`What its requests earned, ${period.toLowerCase()}`}>
                  Requests
                </th>
                <th className={styles.number}>Share</th>
              </tr>
            </thead>
            <tbody>
              {billing.websites.rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Swatch color={row.color} />
                    {row.label}
                  </td>
                  <td className={styles.muted}>{row.availability}</td>
                  <td className={styles.number}>{row.now}</td>
                  <td className={styles.number}>{row.requests}</td>
                  <td className={styles.number}>{row.share}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {billing.websites.rows.length === 0 && <p className={styles.muted}>No website yet.</p>}
        </section>

        <section className={styles.card} aria-label="Cash">
          <header className={styles.cardHeader}>
            <h2 className={styles.title}>Cash</h2>
            <span className={cx(styles.cash, billing.cash.inDebt && styles.losing)}>{billing.cash.now}</span>
          </header>
          <CashGraph
            chart={billing.cash.chart}
            label={`Cash, ${period.toLowerCase()}`}
            span={rangeLabel(range)}
          />
        </section>
      </div>
    </div>
  );
}

function Tile({
  label,
  total,
  now,
  losing = false,
}: {
  label: string;
  total: string;
  now: string;
  losing?: boolean;
}) {
  return (
    <div className={styles.tile}>
      <span className={styles.muted}>{label}</span>
      <span className={cx(styles.tileTotal, losing && styles.losing)}>{total}</span>
      <span className={styles.muted}>{now}</span>
    </div>
  );
}

function Legend({ series }: { series: readonly BillingSeries[] }) {
  if (series.length < 2) return null;
  return (
    <ul className={styles.legend}>
      {series.map((line) => (
        <li key={line.id}>
          <Swatch color={line.color} />
          {line.label}
        </li>
      ))}
    </ul>
  );
}

const Swatch = ({ color }: { color: string }) => (
  <i className={styles.swatch} style={{ background: color }} aria-hidden="true" />
);
