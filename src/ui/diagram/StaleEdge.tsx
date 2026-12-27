import { BaseEdge, EdgeLabelRenderer, useInternalNode, type EdgeProps } from '@xyflow/react';
import { memo } from 'react';
import { inputPoint, outputPoint } from './geometry';
import { flowBox } from './nodeSize';
import styles from './StaleEdge.module.css';
import { useWireStyle } from '../displaySettings';
import { wireCurve } from './wireCurve';

/** A deleted DNS record still cached by some users (D041): the countdown to the last expiry. */
export type StaleEdgeData = { remaining: number };

/**
 * The ghost path of a deleted wire (D041): the record is gone, but resolver caches still send
 * traffic to the old target. Faded and dashed, with a countdown in DNS seconds; it can't be
 * selected or deleted, and disappears once the last cache expires.
 */
function StaleEdgeView({ id, source, target, data }: EdgeProps) {
  const curved = useWireStyle() === 'curved';
  const from = useInternalNode(source);
  const to = useInternalNode(target);
  if (!from || !to) return null;

  const start = outputPoint(flowBox(from), ['http'], 'http');
  const end = inputPoint(flowBox(to));
  const curve = wireCurve(start, end, curved);
  const middle = curve.at(0.5);
  const remaining = (data as StaleEdgeData | undefined)?.remaining ?? 0;
  return (
    <>
      <BaseEdge id={id} path={curve.svg} className={styles.path} />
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
    </>
  );
}

export const StaleEdge = memo(StaleEdgeView);
