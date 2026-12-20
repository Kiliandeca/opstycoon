import { lineDetails, SIM_CONFIG, type LineDetails, type NodeId, type ReadonlySimState } from '../../sim';

const FIGURE_SPACE = '\u2007';

/** What a waiting line is called in a component's Metrics tab. */
export const LINE_LABEL: Record<LineDetails['pool'], string> = {
  line: 'Requests waiting',
  search: 'Search queue',
  write: 'Write queue',
};

/**
 * Requests waiting (D130) against the line's limit (D133), and how long the oldest has waited,
 * flagged once it is past the timeout (D131).
 */
export function formatLine(line: LineDetails): string {
  const count = `${line.waiting.toLocaleString('en-US')} / ${line.limit.toLocaleString('en-US')}`;
  if (line.waiting === 0) return count;
  const late = line.oldestSeconds >= SIM_CONFIG.queues.timeoutSeconds ? ', timed out' : '';
  return `${count} · oldest ${line.oldestSeconds.toFixed(1)} s${late}`;
}

/**
 * The diagram gauge's hover tooltip: the line it shows, as a count against its limit. For
 * Elasticsearch, the fuller of its two queues, the one the gauge is filled by (D134).
 */
export function gaugeTooltip(state: ReadonlySimState, nodeId: NodeId): string | undefined {
  let fullest: LineDetails | undefined;
  for (const line of lineDetails(state, nodeId)) {
    if (!fullest || line.waiting / line.limit > fullest.waiting / fullest.limit) fullest = line;
  }
  if (!fullest) return undefined;
  const limit = fullest.limit.toLocaleString('en-US');
  // Padded with figure spaces (a digit's width) to the limit's length, so the tooltip keeps its
  // size when the count goes from 99 to 100 and back.
  const waiting = fullest.waiting.toLocaleString('en-US').padStart(limit.length, FIGURE_SPACE);
  return `${LINE_LABEL[fullest.pool]}: ${waiting} / ${limit}`;
}

/**
 * A collapsed group's gauge tooltip (D166): only how many members' lines are at least half full,
 * "Waiting lines: 2 of 4 at least half full".
 */
export function groupLineTooltip(group: { affected: number; members: number }): string {
  return `Waiting lines: ${group.affected} of ${group.members} at least half full`;
}
