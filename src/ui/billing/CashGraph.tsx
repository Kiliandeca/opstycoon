import type { CashChart } from '../presenters/billingPresenter';
import { formatMoney } from '../presenters/moneyPresenter';
import styles from './BillingView.module.css';
import { GraphFrame } from './GraphFrame';

interface Props {
  readonly chart: CashChart;
  readonly label: string;
  /** The range: "2 min". */
  readonly span: string;
}

const COLOR = '#338ced';

/** The player's money over the range (D184), filled down (or up, in debt) to zero. */
export function CashGraph({ chart, label, span }: Props) {
  const { points, top, bottom } = chart;
  const y = (value: number) => ((top - value) / (top - bottom)) * 100;
  const middle = bottom < 0 && top > 0 ? 0 : (top + bottom) / 2;
  const drawn = points.flatMap(({ balance }, i) =>
    balance === null ? [] : [{ x: (i / (points.length - 1)) * 100, y: y(balance) }],
  );
  // A single point alone would draw nothing: give it a little length.
  const [first] = drawn;
  if (drawn.length === 1 && first) drawn.unshift({ ...first, x: first.x - 50 / (points.length - 1) });
  const line = drawn.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ');
  const zero = y(0).toFixed(2);

  return (
    <GraphFrame
      label={label}
      span={span}
      unit="$"
      ticks={[top, middle, bottom].map((value) => ({ label: formatMoney(value), at: y(value) }))}
      count={points.length}
      readout={(index) => {
        const point = points[index];
        if (!point) return null;
        return (
          <>
            <span className={styles.tooltipWhen}>{point.when}</span>
            {point.balance === null ? (
              <span>No data yet</span>
            ) : (
              <strong>{formatMoney(point.balance)}</strong>
            )}
          </>
        );
      }}
    >
      {drawn.length > 0 && (
        <>
          <polygon
            points={`${drawn[0]?.x.toFixed(2)},${zero} ${line} ${drawn.at(-1)?.x.toFixed(2)},${zero}`}
            fill={COLOR}
            className={styles.area}
          />
          <polyline points={line} stroke={COLOR} className={styles.line} />
        </>
      )}
    </GraphFrame>
  );
}
