import { MiniSim, SimNode, packetColor, packetPosition } from './sim';

const FADE_SECONDS = 0.6;

/** Draw packets in world coordinates. The caller sets the view transform on ctx. */
export function drawPackets(ctx: CanvasRenderingContext2D, sim: MiniSim, zoom: number) {
  const r = Math.max(2.2, 3.5 / Math.max(zoom, 0.5)) ;
  for (const p of sim.packets) {
    const pos = packetPosition(sim, p);
    if (!pos) continue;
    ctx.fillStyle = packetColor(p);
    ctx.strokeStyle = packetColor(p);
    if (p.state === 'moving') {
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const k = Math.max(0, p.fade / FADE_SECONDS);
      ctx.globalAlpha = k;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r + (1 - k) * 14, 0, Math.PI * 2);
      ctx.stroke();
      if (p.state === 'failed') {
        const s = 5;
        ctx.beginPath();
        ctx.moveTo(pos.x - s, pos.y - s);
        ctx.lineTo(pos.x + s, pos.y + s);
        ctx.moveTo(pos.x + s, pos.y - s);
        ctx.lineTo(pos.x - s, pos.y + s);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }
}

/** Short status line for a node, shared by both renderers. */
export function nodeMeta(sim: MiniSim, n: SimNode): string {
  if (!n.up) return 'DOWN (click to revive)';
  const parts: string[] = [];
  if (n.role) parts.push(n.role);
  if (isUnhealthyInLb(sim, n)) parts.push('LB: unhealthy');
  if (n.type === 'lb') {
    const h = Object.values(n.health ?? {});
    parts.push(`${h.filter((x) => x.healthy).length}/${h.length} healthy`);
  }
  parts.push(`${n.okRate.toFixed(0)}/s`);
  if (n.failRate > 0) parts.push(`✖${n.failRate.toFixed(0)}`);
  return parts.join(' · ');
}

export function isUnhealthyInLb(sim: MiniSim, n: SimNode): boolean {
  if (n.type !== 'server') return false;
  for (const lb of sim.nodes.values()) {
    if (lb.type === 'lb' && lb.health?.[n.id] && !lb.health[n.id].healthy) return true;
  }
  return false;
}
