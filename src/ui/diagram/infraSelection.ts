import { createContext, useContext } from 'react';
import type { NodeId } from '../../sim';

/** The component chip selected in the infrastructure view (D108), shared with the VM boxes. */
export interface InfraNodeSelection {
  readonly selectedNodeId: NodeId | null;
  readonly onSelectNode: (nodeId: NodeId) => void;
}

export const InfraNodeSelectionContext = createContext<InfraNodeSelection>({
  selectedNodeId: null,
  onSelectNode: () => undefined,
});

export const useInfraNodeSelection = (): InfraNodeSelection => useContext(InfraNodeSelectionContext);

/** Attribute that marks a component chip, so its card can be anchored to it. */
export const CHIP_ATTRIBUTE = 'data-chip-node';
