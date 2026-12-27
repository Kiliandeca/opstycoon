import type { Position } from '../../sim';

/** Node box size. Used both for rendering nodes and for placing packets, so they stay aligned. */
export const NODE_WIDTH = 176;
export const NODE_HEIGHT = 64;
/** A collapsed group's front card is bigger (D195): room for its name, its traffic and its members. */
export const STACK_WIDTH = 240;
export const STACK_HEIGHT = 92;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const nodeBox = ({ x, y }: Position): Rect => ({ x, y, width: NODE_WIDTH, height: NODE_HEIGHT });
/** A collapsed group's front card, its back cards aside. */
export const stackBox = ({ x, y }: Position): Rect => ({ x, y, width: STACK_WIDTH, height: STACK_HEIGHT });

/** The box of a node or stack as React Flow holds it, for the lines that end on it. */
export function flowBox(node: {
  readonly type?: string;
  readonly internals: { readonly positionAbsolute: Position };
}): Rect {
  const { positionAbsolute } = node.internals;
  return node.type === 'groupStack' ? stackBox(positionAbsolute) : nodeBox(positionAbsolute);
}
