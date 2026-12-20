import { useReactFlow } from '@xyflow/react';
import { useEffect, useRef } from 'react';
import type { ReadonlySimState } from '../../sim';
import { useFrame, useSimulation } from '../simulation/hooks';
import styles from './DiagramView.module.css';
import { FlowTracker } from './flowLines';
import { getWireStyle } from '../displaySettings';
import { groupPressureTooltip, pressureTooltip } from '../presenters/cpuPressurePresenter';
import { gaugeTooltip, groupLineTooltip } from '../presenters/linePresenter';
import { ThrottledText } from './throttledText';
import {
  drawTraffic,
  GAUGE_WIDTH,
  gaugeAt,
  lineGauges,
  PRESSURE_HEIGHT,
  drawnPressureBars,
  pressureBarAt,
} from './trafficRenderer';

/**
 * Transparent canvas over the diagram that redraws packets every frame (D010). The canvas lets
 * the pointer through, so it watches the pointer over the diagram to show a waiting gauge's
 * tooltip (D154) or a CPU pressure bar's (D166), its text changing at most once a second.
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
  const point = pointer && {
    x: (pointer.x - rect.left - viewport.x) / viewport.zoom,
    y: (pointer.y - rect.top - viewport.y) / viewport.zoom,
  };
  const target = point && hovered(state, point, viewport.zoom);
  if (!target) {
    tooltip.hidden = true;
    throttle.reset();
    return;
  }
  const shown = throttle.next(target.key, target.text, performance.now());
  if (tooltip.textContent !== shown) tooltip.textContent = shown;
  if (styles.tooltipBelow) tooltip.classList.toggle(styles.tooltipBelow, target.below);
  tooltip.style.left = `${target.x * viewport.zoom + viewport.x}px`;
  tooltip.style.top = `${target.y * viewport.zoom + viewport.y}px`;
  tooltip.hidden = false;
}

/** What the pointer is over: a waiting gauge (D154) or a CPU pressure bar (D166), and its text. */
function hovered(
  state: ReadonlySimState,
  point: { x: number; y: number },
  zoom: number,
): { key: string; text: string; x: number; y: number; below: boolean } | undefined {
  const gauge = gaugeAt(lineGauges(state), point, zoom);
  const gaugeText =
    gauge && (gauge.group ? groupLineTooltip(gauge.group) : gaugeTooltip(state, gauge.lineOf));
  // Centered above the gauge's top (the CSS shifts it), clear of the component's box.
  if (gauge && gaugeText) {
    return {
      key: `gauge:${gauge.nodeId}`,
      text: gaugeText,
      x: gauge.x + GAUGE_WIDTH / 2,
      y: gauge.y,
      below: false,
    };
  }
  const bar = pressureBarAt(drawnPressureBars(), point, zoom);
  const barText =
    bar && (bar.group ? groupPressureTooltip(bar.group) : pressureTooltip(state, bar.pressureOf));
  // Centered under the bar, clear of the component's box.
  if (bar && barText) {
    return {
      key: `cpu:${bar.nodeId}`,
      text: barText,
      x: bar.x + bar.width / 2,
      y: bar.y + PRESSURE_HEIGHT,
      below: true,
    };
  }
  return undefined;
}
