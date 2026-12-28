import { useReactFlow, useStore, type ReactFlowState } from '@xyflow/react';
import { useEffect, useRef } from 'react';
import { isSmallScreen } from '../smallScreen';
import { fitOptions } from './viewportMemory';

const selectWidth = (state: ReactFlowState) => state.width;

/** On a phone, fit the diagram again when the screen turns (D212): its width changes, not just its height. */
export function useFitOnRotate(): void {
  const { fitView } = useReactFlow();
  const width = useStore(selectWidth);
  const fittedWidth = useRef(0);
  useEffect(() => {
    if (width === 0) return;
    const turned = fittedWidth.current !== 0 && fittedWidth.current !== width;
    fittedWidth.current = width;
    if (turned && isSmallScreen()) void fitView(fitOptions());
  }, [width, fitView]);
}
