import { BaseEdge, useInternalNode, type EdgeProps } from '@xyflow/react';
import { memo } from 'react';
import { replicationColor } from '../presenters/componentStyle';
import type { LinkEdgeData } from './flowMapping';
import { borderPoint, boxCenter } from './geometry';
import { flowBox } from './nodeSize';

/**
 * A SQL replication line (D031), in its engine's color (D081): WAL (Postgres) or the binlog (MySQL) streams from the cluster's primary to a
 * replica (target). Dashed, with floating ends: it runs between the two nodes' centers and stops
 * at each border, so it always meets a node on its closest side, wherever the nodes are.
 */
function LinkEdgeView({ id, source, target, interactionWidth, style, selected, data }: EdgeProps) {
  const from = useInternalNode(source);
  const to = useInternalNode(target);
  if (!from || !to) return null;

  const fromBox = flowBox(from);
  const toBox = flowBox(to);
  const start = borderPoint(fromBox, boxCenter(toBox));
  const end = borderPoint(toBox, boxCenter(fromBox));
  return (
    <BaseEdge
      id={id}
      path={`M ${start.x},${start.y} L ${end.x},${end.y}`}
      interactionWidth={interactionWidth}
      style={{
        ...style,
        strokeDasharray: '5 4',
        // In its engine's color (D081); the focus color while selected, like a wire.
        ...(selected
          ? {}
          : { stroke: replicationColor((data as LinkEdgeData | undefined)?.engine ?? 'postgres') }),
      }}
    />
  );
}

export const LinkEdge = memo(LinkEdgeView);
