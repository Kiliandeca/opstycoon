import { useEffect, type RefObject } from 'react';

/**
 * Keep an element's scroll position at 0. React Flow's container has `overflow: hidden` (set inline,
 * so CSS can't change it), and the browser still scrolls it, e.g. when a node near the edge gets
 * keyboard focus. That would shift the nodes away from the packet canvas layered on top.
 */
export function usePinnedScroll(ref: RefObject<HTMLElement | null>, selector: string): void {
  useEffect(() => {
    const element = ref.current?.querySelector<HTMLElement>(selector);
    if (!element) return;
    const reset = () => {
      if (element.scrollTop !== 0) element.scrollTop = 0;
      if (element.scrollLeft !== 0) element.scrollLeft = 0;
    };
    reset();
    element.addEventListener('scroll', reset);
    return () => element.removeEventListener('scroll', reset);
  }, [ref, selector]);
}
