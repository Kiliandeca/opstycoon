import { BaseEdge, EdgeLabelRenderer, useInternalNode, type EdgeProps } from '@xyflow/react';
import { memo } from 'react';
import { nodeOutputs, type Protocol } from '../../sim';
import { useSimulation } from '../simulation/hooks';
import styles from './DiagramView.module.css';
import { wireEdgeIds } from './flowMapping';
import { inputPoint, outputPoint } from './geometry';
import { representative } from './groupLayout';

/**
 * A wire drawn from the CENTER of the source port's shape to the center of the target port's
 * shape (for the triangle, its centroid). React Flow would stop at the edge of the handle's box.
 * Uses the same points as the packets (geometry.ts), so packets ride exactly on the wire.
 * Ports are drawn above wires, so the line looks like it goes into the shape.
 * A wire to or from a collapsed group stands for one wire per member, labeled ×N (D065).
 */
function WireEdgeView({ id, source, target, sourceHandleId, interactionWidth, style, data }: EdgeProps) {
  const state = useSimulation().getState();
  const from = useInternalNode(source);
  const to = useInternalNode(target);
  const fromNode = representative(state, source);
  if (!from || !to || !fromNode || !sourceHandleId) return null;

  const outputs = nodeOutputs(state, fromNode);
  const start = outputPoint(from.internals.positionAbsolute, outputs, sourceHandleId as Protocol);
  const end = inputPoint(to.internals.positionAbsolute);
  const count = wireEdgeIds({ id, source, target, data, type: 'wire' }).length;
  return (
    <>
      <BaseEdge
        id={id}
        path={`M ${start.x},${start.y} L ${end.x},${end.y}`}
        interactionWidth={interactionWidth}
        style={style}
      />
      {count > 1 && (
        <EdgeLabelRenderer>
          <span
            className={styles.wireCount}
            style={{
              transform: `translate(-50%, -50%) translate(${(start.x + end.x) / 2}px, ${(start.y + end.y) / 2}px)`,
            }}
          >
            ×{count}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const WireEdge = memo(WireEdgeView);
