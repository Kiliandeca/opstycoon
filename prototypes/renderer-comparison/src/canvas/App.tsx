// Prototype B: everything on one custom 2D canvas (nodes, edges, packets, editing).
// React is only used for the HUD panel.
import { useEffect, useRef } from 'react';
import { MiniSim, NODE_H, NODE_W, NodeType, SimNode } from '../shared/sim';
import { drawPackets, isUnhealthyInLb, nodeMeta } from '../shared/draw';
import { Hud, useFps } from '../shared/Hud';

const sim = new MiniSim(3);
const view = { x: 0, y: 0, zoom: 1 };
const PORT_R = 5;

type Drag =
  | { kind: 'none' }
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'node'; id: string; ox: number; oy: number; sx: number; sy: number; moved: boolean }
  | { kind: 'wire'; from: string; wx: number; wy: number };

let drag: Drag = { kind: 'none' };

function toWorld(sx: number, sy: number) {
  return { x: (sx - view.x) / view.zoom, y: (sy - view.y) / view.zoom };
}

function hitNode(wx: number, wy: number): SimNode | undefined {
  const all = [...sim.nodes.values()];
  for (let i = all.length - 1; i >= 0; i--) {
    const n = all[i];
    if (wx >= n.x && wx <= n.x + NODE_W && wy >= n.y && wy <= n.y + NODE_H) return n;
  }
  return undefined;
}

function hitOutPort(wx: number, wy: number): SimNode | undefined {
  const tol = (PORT_R + 4) / Math.min(view.zoom, 1);
  for (const n of sim.nodes.values()) {
    const px = n.x + NODE_W;
    const py = n.y + NODE_H / 2;
    if ((wx - px) ** 2 + (wy - py) ** 2 <= tol * tol) return n;
  }
  return undefined;
}

function fitView(w: number, h: number) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of sim.nodes.values()) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + NODE_W);
    maxY = Math.max(maxY, n.y + NODE_H);
  }
  if (!isFinite(minX)) return;
  const pad = 60;
  view.zoom = Math.min(2, Math.min((w - pad * 2) / (maxX - minX), (h - pad * 2) / (maxY - minY)));
  view.x = (w - (maxX - minX) * view.zoom) / 2 - minX * view.zoom;
  view.y = (h - (maxY - minY) * view.zoom) / 2 - minY * view.zoom;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function draw(ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0b1020';
  ctx.fillRect(0, 0, w, h);

  // dot grid
  const gap = 24 * view.zoom;
  if (gap > 6) {
    ctx.fillStyle = '#1c2742';
    const ox = view.x % gap;
    const oy = view.y % gap;
    for (let x = ox; x < w; x += gap) for (let y = oy; y < h; y += gap) ctx.fillRect(x, y, 1.5, 1.5);
  }

  ctx.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, dpr * view.x, dpr * view.y);

  // edges
  ctx.strokeStyle = '#2f3d60';
  ctx.lineWidth = 1.5 / Math.min(view.zoom, 1);
  ctx.beginPath();
  for (const e of sim.edges) {
    const a = sim.nodes.get(e.source)!;
    const b = sim.nodes.get(e.target)!;
    ctx.moveTo(a.x + NODE_W, a.y + NODE_H / 2);
    ctx.lineTo(b.x, b.y + NODE_H / 2);
  }
  ctx.stroke();

  // nodes (level of detail: no text when zoomed far out)
  const showText = view.zoom > 0.35;
  for (const n of sim.nodes.values()) {
    const unhealthy = isUnhealthyInLb(sim, n);
    roundRect(ctx, n.x, n.y, NODE_W, NODE_H, 8);
    ctx.fillStyle = n.up ? '#121a2e' : '#2a1218';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = !n.up ? '#ef4444' : n.role === 'primary' ? '#a78bfa' : '#24304d';
    ctx.setLineDash(unhealthy ? [5, 4] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    if (showText) {
      ctx.fillStyle = '#dbe4f5';
      ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText(n.label, n.x + 10, n.y + 23, NODE_W - 20);
      if (!n.up) ctx.fillRect(n.x + 10, n.y + 19, Math.min(ctx.measureText(n.label).width, NODE_W - 20), 1);
      ctx.fillStyle = '#8292b3';
      ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText(nodeMeta(sim, n), n.x + 10, n.y + 40, NODE_W - 20);
    }
    // ports
    ctx.fillStyle = '#4b5d88';
    if (n.type !== 'users') {
      ctx.beginPath();
      ctx.arc(n.x, n.y + NODE_H / 2, PORT_R - 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(n.x + NODE_W, n.y + NODE_H / 2, PORT_R - 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  drawPackets(ctx, sim, view.zoom);

  // wire being dragged
  if (drag.kind === 'wire') {
    const a = sim.nodes.get(drag.from)!;
    const target = hitNode(drag.wx, drag.wy);
    const valid = target ? sim.canConnect(a.id, target.id) : null;
    ctx.strokeStyle = valid === null ? '#8292b3' : valid ? '#22c55e' : '#ef4444';
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(a.x + NODE_W, a.y + NODE_H / 2);
    ctx.lineTo(drag.wx, drag.wy);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [fps, fpsTick] = useFps();

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    fitView(canvas.clientWidth, canvas.clientHeight);

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      sim.step(dt);
      fpsTick();
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      draw(ctx, w, h, dpr);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const local = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      return { sx: e.clientX - r.left, sy: e.clientY - r.top };
    };

    const onDown = (e: MouseEvent) => {
      const { sx, sy } = local(e);
      const wp = toWorld(sx, sy);
      const port = hitOutPort(wp.x, wp.y);
      if (port) {
        drag = { kind: 'wire', from: port.id, wx: wp.x, wy: wp.y };
        return;
      }
      const n = hitNode(wp.x, wp.y);
      if (n) {
        drag = { kind: 'node', id: n.id, ox: wp.x - n.x, oy: wp.y - n.y, sx, sy, moved: false };
        return;
      }
      drag = { kind: 'pan', sx, sy, vx: view.x, vy: view.y };
    };

    const onMove = (e: MouseEvent) => {
      const { sx, sy } = local(e);
      const wp = toWorld(sx, sy);
      if (drag.kind === 'pan') {
        view.x = drag.vx + (sx - drag.sx);
        view.y = drag.vy + (sy - drag.sy);
      } else if (drag.kind === 'node') {
        if (Math.abs(sx - drag.sx) + Math.abs(sy - drag.sy) > 4) drag.moved = true;
        if (drag.moved) sim.moveNode(drag.id, wp.x - drag.ox, wp.y - drag.oy);
      } else if (drag.kind === 'wire') {
        drag.wx = wp.x;
        drag.wy = wp.y;
      } else {
        canvas.style.cursor = hitOutPort(wp.x, wp.y) ? 'crosshair' : hitNode(wp.x, wp.y) ? 'pointer' : 'grab';
      }
    };

    const onUp = (e: MouseEvent) => {
      const { sx, sy } = local(e);
      const wp = toWorld(sx, sy);
      if (drag.kind === 'node' && !drag.moved) sim.toggleNode(drag.id);
      if (drag.kind === 'wire') {
        const t = hitNode(wp.x, wp.y);
        if (t) sim.connect(drag.from, t.id);
      }
      drag = { kind: 'none' };
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { sx, sy } = local(e);
      const before = toWorld(sx, sy);
      view.zoom = Math.min(3, Math.max(0.05, view.zoom * Math.exp(-e.deltaY * 0.0015)));
      view.x = sx - before.x * view.zoom;
      view.y = sy - before.y * view.zoom;
    };

    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [fpsTick]);

  const rebuild = (servers: number) => {
    sim.buildDefault(servers);
    const c = canvasRef.current!;
    fitView(c.clientWidth, c.clientHeight);
  };

  const add = (type: NodeType) => {
    const c = canvasRef.current!;
    const p = toWorld(c.clientWidth / 2, c.clientHeight / 2);
    sim.addNode(type, p.x - NODE_W / 2, p.y - NODE_H / 2);
  };

  return (
    <div className="stage">
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
      <Hud
        sim={sim}
        title="B. Custom 2D canvas"
        fps={fps}
        onRebuild={rebuild}
        onAdd={add}
        hint="Click a node to kill/revive it. Drag nodes. Drag from a right port dot to another node to wire (green = valid). Scroll to zoom, drag background to pan. Text hides when zoomed far out."
      />
    </div>
  );
}
