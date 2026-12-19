import { useStore, type ReactFlowState } from '@xyflow/react';
import { useEffect, type RefObject } from 'react';
import { canLinkEnds, type NodeId } from '../../sim';
import { replicationColor } from '../presenters/componentStyle';
import { useSimulation } from '../simulation/hooks';
import styles from './DiagramView.module.css';
import { NODE_HEIGHT, NODE_WIDTH } from './geometry';
import { arrangeClusterGroupOf } from './arrangeCluster';
import { displayPositionOfNode, representative } from './groupLayout';
import { getLinkDrag, setLinkDrag, useLinkDrag } from './linkDrag';

const selectTransform = (state: ReactFlowState) => state.transform;

/**
 * Drives a replication link drag started from a node's diamond (D031): draws a dashed rubber band
 * from the diamond to the pointer, and on release links the SQL node under the pointer (anywhere
 * on the node) if it may join. Escape or a release elsewhere cancels.
 */
export function LinkDragLayer({ containerRef }: { containerRef: RefObject<HTMLDivElement> }) {
  const simulation = useSimulation();
  const drag = useLinkDrag();
  const [x, y, zoom] = useStore(selectTransform);
  const active = drag !== null;

  useEffect(() => {
    if (!active) return;
    const move = (event: PointerEvent) => {
      const current = getLinkDrag();
      if (current) setLinkDrag({ ...current, clientX: event.clientX, clientY: event.clientY });
    };
    const up = (event: PointerEvent) => {
      const current = getLinkDrag();
      setLinkDrag(null);
      const target = nodeAt(event.clientX, event.clientY);
      if (current && target && canLinkEnds(simulation.getState(), current.from, target).ok) {
        const result = simulation.dispatch({ type: 'link', source: current.from, target });
        // A node linked in from a group joins it: lay the group out again (D097).
        if (result.ok) arrangeClusterGroupOf(simulation, target);
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLinkDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('keydown', key);
    };
  }, [active, simulation]);

  const state = simulation.getState();
  // A collapsed cluster group's diamond is on its stack (D096).
  const from = drag ? representative(state, drag.from) : undefined;
  const container = containerRef.current?.getBoundingClientRect();
  if (!drag || !from || !container) return null;
  const position = displayPositionOfNode(state, from);
  // The diamond sits at the middle of the node's right side.
  const startX = (position.x + NODE_WIDTH) * zoom + x;
  const startY = (position.y + NODE_HEIGHT / 2) * zoom + y;
  return (
    <svg className={styles.linkDrag} aria-hidden="true">
      <line
        x1={startX}
        y1={startY}
        x2={drag.clientX - container.left}
        y2={drag.clientY - container.top}
        stroke={replicationColor(
          from.type === 'mysql' || from.type === 'elasticsearch' ? from.type : 'postgres',
        )}
      />
    </svg>
  );
}

/** The diagram node under a screen point, if any. */
function nodeAt(clientX: number, clientY: number): NodeId | null {
  const element = document.elementFromPoint(clientX, clientY);
  const node = element?.closest<HTMLElement>('.react-flow__node');
  return node?.dataset.id ?? null;
}
