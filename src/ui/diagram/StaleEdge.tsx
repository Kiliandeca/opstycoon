import { BaseEdge, EdgeLabelRenderer, useInternalNode, type EdgeProps } from '@xyflow/react';
import { memo } from 'react';
import { nodeOutputs, type Protocol } from '../../sim';
import { useSimulation } from '../simulation/hooks';
import { inputPoint, outputPoint } from './geometry';
import { representative } from './groupLayout';
import { flowBox } from './nodeSize';
import styles from './StaleEdge.module.css';
import { useWireStyle } from '../displaySettings';
import { wireCurve } from './wireCurve';

/**
 * A deleted DNS record still cached by some users (D041): the countdown to the last expiry. Null
 * for a wire that only waits for its last responses (D197).
 */
export type StaleEdgeData = { remaining: number | null };

/**
 * The ghost path of a deleted wire (D041): the record is gone, but resolver caches still send
 * traffic to the old target. Faded and dashed, with a countdown in DNS seconds; it can't be
 * selected or deleted, and disappears once the last cache expires. Any other deleted wire looks the
 * same, without a label, until the responses due over it are back (D197).
 */
function StaleEdgeView({ id, source, target, sourceHandleId, data }: EdgeProps) {
  const state = useSimulation().getState();
  const curved = useWireStyle() === 'curved';
  const from = useInternalNode(source);
  const to = useInternalNode(target);
  const fromNode = representative(state, source);
  if (!from || !to || !fromNode) return null;

  const start = outputPoint(
    flowBox(from),
    nodeOutputs(state, fromNode),
    (sourceHandleId ?? 'http') as Protocol,
  );
  const end = inputPoint(flowBox(to));
  const curve = wireCurve(start, end, curved);
  const middle = curve.at(0.5);
  const remaining = (data as StaleEdgeData | undefined)?.remaining ?? null;
  return (
    <>
      <BaseEdge id={id} path={curve.svg} className={styles.path} />
      {remaining !== null && (
        <EdgeLabelRenderer>
          <div
            className={styles.label}
            style={{
              transform: `translate(-50%, -50%) translate(${middle.x}px, ${middle.y}px)`,
            }}
            title="DNS record deleted: users whose resolver still caches it keep coming here until it expires"
          >
            cached · {remaining} s
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const StaleEdge = memo(StaleEdgeView);
