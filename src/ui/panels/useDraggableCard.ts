import { useCallback, useState, type PointerEvent as ReactPointerEvent } from 'react';

export interface CardPosition {
  readonly x: number;
  readonly y: number;
}

/** Marks the part of a card that can be grabbed to move it (its header). */
export const DRAG_HANDLE = { 'data-drag-handle': '' } as const;

/** Controls inside the handle keep their own click behavior. */
const INTERACTIVE = 'button, input, select, textarea, a, label';
/** How much of the card must stay inside its container when dropped near an edge. */
const MIN_VISIBLE = 40;

/**
 * Lets the player move a floating card by dragging its header (an element with
 * {@link DRAG_HANDLE}). `position` is null until the card is first moved; after that it is the
 * card's top-left corner in its offset parent's coordinates, kept so the header stays reachable.
 * Put `onPointerDown` on the card's root element.
 */
export function useDraggableCard() {
  const [position, setPosition] = useState<CardPosition | null>(null);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !(event.target instanceof Element)) return;
    if (!event.target.closest('[data-drag-handle]') || event.target.closest(INTERACTIVE)) return;
    const card = event.currentTarget;
    const parent = card.offsetParent;
    if (!(parent instanceof HTMLElement)) return;
    event.preventDefault();

    const cardRect = card.getBoundingClientRect();
    const grabX = event.clientX - cardRect.left;
    const grabY = event.clientY - cardRect.top;
    const pointerId = event.pointerId;
    card.setPointerCapture(pointerId);

    const move = (moveEvent: PointerEvent) => {
      const parentRect = parent.getBoundingClientRect();
      const maxX = parentRect.width - Math.min(cardRect.width, MIN_VISIBLE);
      const minX = Math.min(0, MIN_VISIBLE - cardRect.width);
      const maxY = parentRect.height - MIN_VISIBLE;
      setPosition({
        x: clamp(moveEvent.clientX - parentRect.left - grabX, minX, maxX),
        y: clamp(moveEvent.clientY - parentRect.top - grabY, 0, maxY),
      });
    };
    const end = () => {
      card.removeEventListener('pointermove', move);
      card.removeEventListener('pointerup', end);
      card.removeEventListener('pointercancel', end);
      if (card.hasPointerCapture(pointerId)) card.releasePointerCapture(pointerId);
    };
    card.addEventListener('pointermove', move);
    card.addEventListener('pointerup', end);
    card.addEventListener('pointercancel', end);
  }, []);

  return { position, onPointerDown };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, Math.max(min, max)));
}
