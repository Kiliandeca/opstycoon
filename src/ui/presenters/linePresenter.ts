import { SIM_CONFIG, type LineDetails } from '../../sim';

/** What a waiting line is called in a component's Usage tab. */
export const LINE_LABEL: Record<LineDetails['pool'], string> = {
  line: 'Waiting',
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
