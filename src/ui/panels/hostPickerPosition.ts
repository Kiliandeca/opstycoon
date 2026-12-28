import type { CSSProperties } from 'react';

/** Matches HostPicker.module.css (width) and a generous height, to keep the popover on screen. */
const PICKER_WIDTH = 240;
const PICKER_MAX_HEIGHT = 390;

/** Where the host picker opens for a click or a drop at `point`, inside an area of this size. */
export function pickerPosition(
  point: { readonly x: number; readonly y: number },
  area: { readonly width: number; readonly height: number },
): CSSProperties {
  // Just below-right of the cursor, so the pointer doesn't sit on an option.
  const left = Math.max(8, Math.min(point.x + 12, area.width - PICKER_WIDTH - 8));
  const top = Math.max(8, Math.min(point.y + 12, area.height - PICKER_MAX_HEIGHT - 8));
  return { transform: `translate(${left}px, ${top}px)` };
}
