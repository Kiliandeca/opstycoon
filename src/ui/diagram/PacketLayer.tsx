import { useReactFlow } from '@xyflow/react';
import { useRef } from 'react';
import { useFrame, useSimulation } from '../simulation/hooks';
import styles from './DiagramView.module.css';
import { FlowTracker } from './flowLines';
import { getWireStyle } from '../displaySettings';
import { drawTraffic } from './trafficRenderer';

/** Transparent canvas over the diagram that redraws packets every frame (D010). */
export function PacketLayer() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const simulation = useSimulation();
  const { getViewport } = useReactFlow();
  const flowTrackerRef = useRef(new FlowTracker());

  useFrame(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pixelRatio = window.devicePixelRatio || 1;
    const width = Math.round(canvas.clientWidth * pixelRatio);
    const height = Math.round(canvas.clientHeight * pixelRatio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    drawTraffic(
      ctx,
      simulation.getState(),
      getViewport(),
      pixelRatio,
      flowTrackerRef.current,
      getWireStyle() === 'curved',
    );
  });

  return <canvas ref={canvasRef} className={styles.packetLayer} aria-hidden="true" />;
}
