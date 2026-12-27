import { cx } from '../classNames';
import type { ReadonlySimState } from '../../sim';
import { formatUsers } from '../presenters/format';
import { presentUserTrend } from '../presenters/usersPresenter';
import styles from './Inspector.module.css';
import { SeriesGraph } from './SeriesGraph';

interface Props {
  readonly state: ReadonlySimState;
  readonly website: { readonly id: string; readonly users: number; readonly release: number };
}

/** A website's users over the picked range (D183), and whether they come or go now. */
export function UsersGraph({ state, website }: Props) {
  const history = state.latencyHistory.get(website.id) ?? [];
  const trend = presentUserTrend(state, website);
  return (
    <section className={styles.section}>
      <div className={styles.usageRow}>
        <span>Users</span>
        <span className={styles.usageNumbers}>{formatUsers(website.users)}</span>
      </div>
      <SeriesGraph
        times={history.map((sample) => sample.time)}
        now={state.time}
        label="Users"
        formatTop={formatUsers}
        series={[
          {
            label: 'users',
            tone: 'primary',
            values: history.map((sample) => sample.users),
            format: (users) => Math.floor(users).toLocaleString('en-US'),
            missing: '–',
          },
        ]}
      />
      <p className={cx(trend.losing ? styles.warningText : styles.muted)}>{trend.text}</p>
    </section>
  );
}
