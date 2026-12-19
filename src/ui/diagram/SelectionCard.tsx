import { useInternalNode, useStore, type ReactFlowState } from '@xyflow/react';
import { useState, type ReactNode } from 'react';
import type { NodeId } from '../../sim';
import { useDraggableCard } from '../panels/useDraggableCard';
import styles from './DiagramView.module.css';
import { NODE_WIDTH } from './geometry';

/** Gap between the node's right edge and the card, in screen pixels. */
const GAP = 14;
/** Matches the card width in panel.module.css; decides whether the card fits on the right. */
const CARD_WIDTH = 300;

const selectTransform = (state: ReactFlowState) => state.transform;
const selectPaneWidth = (state: ReactFlowState) => state.width;

/** Stacking order of the cards: the last one touched is on top. */
let topLayer = 0;

/** Where a card's anchor is on the pane, in screen pixels relative to the React Flow pane. */
export interface AnchorRect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

interface Props {
  readonly nodeId: NodeId;
  readonly children: ReactNode;
  /**
   * Anchor the card to something other than a React Flow node, such as a component chip inside a
   * VM box (D108). Called on every render, which follows pan and zoom.
   */
  readonly anchor?: () => AnchorRect | null;
}

/**
 * Shows `children` just right of a node, following pan and zoom, at a constant readable size
 * (D018). It lives outside React Flow's layers so it stays above the packet canvas. When the
 * node is too close to the right edge, the card opens on its left instead. Once the player drags
 * the card by its header, it stays where it was dropped (D061).
 */
export function SelectionCard({ nodeId, children, anchor }: Props) {
  const [x, y, zoom] = useStore(selectTransform);
  const paneWidth = useStore(selectPaneWidth);
  const node = useInternalNode(nodeId);
  const { position, onPointerDown } = useDraggableCard();
  const [layer, setLayer] = useState(() => ++topLayer);
  let rect: AnchorRect | null = null;
  if (anchor) rect = anchor();
  else if (node) {
    const { x: nodeX, y: nodeY } = node.internals.positionAbsolute;
    const width = node.measured.width ?? NODE_WIDTH;
    rect = { left: nodeX * zoom + x, right: (nodeX + width) * zoom + x, top: nodeY * zoom + y };
  }
  if (!rect) return null;

  let transform: string;
  if (position) {
    transform = `translate(${position.x}px, ${position.y}px)`;
  } else {
    const { left: nodeLeft, right: nodeRight, top } = rect;
    transform =
      nodeRight + GAP + CARD_WIDTH <= paneWidth
        ? `translate(${nodeRight + GAP}px, ${top}px)`
        : `translate(${nodeLeft - GAP}px, ${top}px) translateX(-100%)`;
  }

  return (
    <div
      className={styles.selectionCard}
      style={{ transform, zIndex: layer }}
      onPointerDownCapture={() => {
        if (layer !== topLayer) setLayer(++topLayer);
      }}
      onPointerDown={onPointerDown}
    >
      {children}
    </div>
  );
}

interface CardLayerProps {
  /** The selected node, if any. */
  readonly selectedId: NodeId | null;
  /** Nodes whose card is pinned: it stays open when the selection changes (D061). */
  readonly pinnedIds: readonly NodeId[];
  readonly renderCard: (nodeId: NodeId) => ReactNode;
  /** Anchor each card to something other than its React Flow node (see `SelectionCard`). */
  readonly anchorOf?: (nodeId: NodeId) => () => AnchorRect | null;
}

/** The cards of the pinned nodes and of the selected one, each next to its node. */
export function CardLayer({ selectedId, pinnedIds, renderCard, anchorOf }: CardLayerProps) {
  const ids = selectedId === null || pinnedIds.includes(selectedId) ? pinnedIds : [...pinnedIds, selectedId];
  return (
    <div className={styles.cardLayer}>
      {ids.map((id) => (
        <SelectionCard key={id} nodeId={id} {...(anchorOf ? { anchor: anchorOf(id) } : {})}>
          {renderCard(id)}
        </SelectionCard>
      ))}
    </div>
  );
}
