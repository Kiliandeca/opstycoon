import { useReactFlow } from '@xyflow/react';
import { useEffect, useRef } from 'react';
import type { ReadonlySimState } from '../../sim';
import { useFrame, useSimulation } from '../simulation/hooks';
import styles from './DiagramView.module.css';
import { FlowTracker } from './flowLines';
import { getWireStyle } from '../displaySettings';
import { gaugeTooltip } from '../presenters/linePresenter';
import { ThrottledText } from './throttledText';
import { drawTraffic, GAUGE_WIDTH, gaugeAt, lineGauges } from './trafficRenderer';

/**
 * Transparent canvas over the diagram that redraws packets every frame (D010). The canvas lets
 * the pointer through, so it watches the pointer over the diagram to show a waiting gauge's
 * tooltip (D154), kept up to date every frame like the gauge itself.
 */
export function PacketLayer() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const simulation = useSimulation();
  const { getViewport } = useReactFlow();
  const flowTrackerRef = useRef(new FlowTracker());
  const tooltipTextRef = useRef(new ThrottledText(TOOLTIP_REFRESH_MS));

  useEffect(() => {
    const area = canvasRef.current?.parentElement;
    if (!area) return;
    const move = (event: PointerEvent) => {
      // Not while a button is held: dragging a node or panning.
      pointerRef.current = event.buttons === 0 ? { x: event.clientX, y: event.clientY } : null;
    };
    const leave = () => {
      pointerRef.current = null;
    };
    area.addEventListener('pointermove', move);
    area.addEventListener('pointerleave', leave);
    return () => {
      area.removeEventListener('pointermove', move);
      area.removeEventListener('pointerleave', leave);
    };
  }, []);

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
    const state = simulation.getState();
    const viewport = getViewport();
    drawTraffic(ctx, state, viewport, pixelRatio, flowTrackerRef.current, getWireStyle() === 'curved');
    showGaugeTooltip(tooltipRef.current, tooltipTextRef.current, canvas, pointerRef.current, state, viewport);
  });

  return (
    <>
      <canvas ref={canvasRef} className={styles.packetLayer} aria-hidden="true" />
      <div ref={tooltipRef} className={styles.gaugeTooltip} role="tooltip" hidden />
    </>
  );
}

/** The tooltip's count changes at most this often, in real time, so it can be read (D154). */
const TOOLTIP_REFRESH_MS = 1000;

function showGaugeTooltip(
  tooltip: HTMLDivElement | null,
  throttle: ThrottledText,
  canvas: HTMLCanvasElement,
  pointer: { x: number; y: number } | null,
  state: ReadonlySimState,
  viewport: { x: number; y: number; zoom: number },
): void {
  if (!tooltip) return;
  const rect = canvas.getBoundingClientRect();
  const gauge =
    pointer &&
    gaugeAt(
      lineGauges(state),
      {
        x: (pointer.x - rect.left - viewport.x) / viewport.zoom,
        y: (pointer.y - rect.top - viewport.y) / viewport.zoom,
      },
      viewport.zoom,
    );
  const text = gauge && gaugeTooltip(state, gauge.lineOf);
  if (!gauge || !text) {
    tooltip.hidden = true;
    throttle.reset();
    return;
  }
  const shown = throttle.next(gauge.nodeId, text, performance.now());
  if (tooltip.textContent !== shown) tooltip.textContent = shown;
  // Centered above the gauge's top (the CSS shifts it), clear of the component's box.
  tooltip.style.left = `${(gauge.x + GAUGE_WIDTH / 2) * viewport.zoom + viewport.x}px`;
  tooltip.style.top = `${gauge.y * viewport.zoom + viewport.y}px`;
  tooltip.hidden = false;
}
