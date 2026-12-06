import type { DragEvent } from 'react';
import { COMPONENT_TYPES, type ComponentType, type LbLayer, type NodeId } from '../sim';

/** Drag-and-drop contract between the palette and the diagram. */
const COMPONENT_MIME = 'application/x-ops-component';

/** What a palette tile places: a component type, and for an app server its website (D021). */
export interface ComponentDrag {
  readonly componentType: ComponentType;
  readonly websiteId?: NodeId;
  /** A load balancer's layer (D047). */
  readonly layer?: LbLayer;
}

export function startComponentDrag(event: DragEvent, drag: ComponentDrag): void {
  event.dataTransfer.setData(COMPONENT_MIME, JSON.stringify(drag));
  event.dataTransfer.effectAllowed = 'copy';
}

export function isComponentDrag(event: DragEvent): boolean {
  return event.dataTransfer.types.includes(COMPONENT_MIME);
}

export function readComponentDrag(event: DragEvent): ComponentDrag | null {
  try {
    const value: unknown = JSON.parse(event.dataTransfer.getData(COMPONENT_MIME));
    if (typeof value !== 'object' || value === null) return null;
    const { componentType, websiteId, layer } = value as Record<string, unknown>;
    if (!(COMPONENT_TYPES as readonly unknown[]).includes(componentType)) return null;
    return {
      componentType: componentType as ComponentType,
      ...(typeof websiteId === 'string' ? { websiteId } : {}),
      ...(layer === 4 || layer === 7 ? { layer } : {}),
    };
  } catch {
    return null;
  }
}

/** Dragging a component chip onto another VM box in the infrastructure view moves it (D038). */
const HOST_MIME = 'application/x-ops-host';

export function startHostDrag(event: DragEvent, nodeId: NodeId): void {
  event.dataTransfer.setData(HOST_MIME, nodeId);
  event.dataTransfer.effectAllowed = 'move';
}

export function isHostDrag(event: DragEvent): boolean {
  return event.dataTransfer.types.includes(HOST_MIME);
}

export function readHostDrag(event: DragEvent): NodeId | null {
  return event.dataTransfer.getData(HOST_MIME) || null;
}
