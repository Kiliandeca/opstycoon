// Throwaway mini-simulation shared by both renderer prototypes.
// NOT the real engine. Just enough behavior to make packets meaningful:
// LB health checks (detection delay), Postgres failover (election timeout),
// Redis cache hit/miss. Packets are a visual sample of traffic (D008).

export type NodeType = 'users' | 'dns' | 'lb' | 'server' | 'redis' | 'postgres';
export type Role = 'primary' | 'replica';

export interface SimNode {
  id: string;
  type: NodeType;
  label: string;
  x: number;
  y: number;
  up: boolean;
  role?: Role;
  // LB view of each backend
  health?: Record<string, { healthy: boolean; fails: number; oks: number }>;
  rr?: number;
  okCount: number;
  failCount: number;
  okRate: number;
  failRate: number;
}

export interface SimEdge {
  id: string;
  source: string;
  target: string;
}

export type PacketKind = 'read' | 'write';
export type PacketState = 'moving' | 'done' | 'failed';

export interface Packet {
  id: number;
  from: string;
  to: string;
  t: number; // 0..1 progress along the hop
  kind: PacketKind;
  state: PacketState;
  fade: number; // seconds left of the end-of-life marker
  via?: string; // server that sent it to redis (for miss return)
  missReturn?: boolean;
}

export const NODE_W = 150;
export const NODE_H = 56;

const HOP_SECONDS = 0.45;
const HC_INTERVAL = 1; // LB health check every 1s
const HC_UNHEALTHY = 3; // 3 failed checks -> unhealthy (~3s detection)
const HC_HEALTHY = 2;
const ELECTION_TIMEOUT = 5; // seconds without primary before promotion
const CACHE_HIT = 0.8;
const WRITE_RATIO = 0.3;
const FADE_SECONDS = 0.6;

const CONNECT_RULES: Record<NodeType, NodeType[]> = {
  users: ['dns'],
  dns: ['lb', 'server'],
  lb: ['server'],
  server: ['redis', 'postgres'],
  redis: [],
  postgres: [],
};

export const TYPE_LABEL: Record<NodeType, string> = {
  users: 'Users',
  dns: 'Domain',
  lb: 'Load balancer',
  server: 'App server',
  redis: 'Redis',
  postgres: 'Postgres',
};

export class MiniSim {
  nodes = new Map<string, SimNode>();
  edges: SimEdge[] = [];
  packets: Packet[] = [];
  packetRate = 20; // visual packets per second
  time = 0;
  noPrimaryFor = 0;
  version = 0; // bumped on topology change
  globalOk = 0;
  globalFail = 0;
  globalOkRate = 0;
  globalFailRate = 0;

  private nextPacketId = 1;
  private nextNodeId = 1;
  private spawnAcc = 0;
  private hcAcc = 0;
  private rateAcc = 0;

  constructor(serverCount = 3) {
    this.buildDefault(serverCount);
  }

  buildDefault(serverCount: number) {
    this.nodes.clear();
    this.edges = [];
    this.packets = [];
    this.noPrimaryFor = 0;
    this.nextNodeId = 1;
    const spacing = 80;
    const rows = Math.min(serverCount, 15);
    const cols = Math.ceil(serverCount / rows);
    const mid = ((rows - 1) * spacing) / 2;
    const dataX = 700 + cols * 200 + 100;
    this.addNode('users', 0, mid, 'users');
    this.addNode('dns', 220, mid, 'dns');
    this.addNode('lb', 440, mid, 'lb');
    for (let i = 0; i < serverCount; i++) {
      const s = this.addNode('server', 700 + Math.floor(i / rows) * 200, (i % rows) * spacing);
      this.connect('lb', s.id);
    }
    this.addNode('redis', dataX, mid - 140, 'redis');
    const p1 = this.addNode('postgres', dataX, mid + 20, 'pg-1');
    p1.role = 'primary';
    p1.label = 'Postgres pg-1';
    const p2 = this.addNode('postgres', dataX, mid + 140, 'pg-2');
    p2.role = 'replica';
    p2.label = 'Postgres pg-2';
    this.connect('users', 'dns');
    this.connect('dns', 'lb');
    for (const n of this.nodes.values()) {
      if (n.type === 'server') {
        this.connect(n.id, 'redis');
        this.connect(n.id, 'pg-1');
        this.connect(n.id, 'pg-2');
      }
    }
    this.version++;
  }

  addNode(type: NodeType, x: number, y: number, id?: string): SimNode {
    const nid = id ?? `${type}-${this.nextNodeId++}`;
    const n: SimNode = {
      id: nid,
      type,
      label: type === 'server' ? `App ${nid.split('-')[1]}` : TYPE_LABEL[type],
      x,
      y,
      up: true,
      okCount: 0,
      failCount: 0,
      okRate: 0,
      failRate: 0,
    };
    if (type === 'lb') n.health = {};
    if (type === 'postgres') {
      const hasPrimary = [...this.nodes.values()].some((m) => m.type === 'postgres' && m.role === 'primary');
      n.role = hasPrimary ? 'replica' : 'primary';
      n.label = `Postgres ${nid}`;
    }
    this.nodes.set(nid, n);
    this.version++;
    return n;
  }

  canConnect(a: string, b: string): boolean {
    const na = this.nodes.get(a);
    const nb = this.nodes.get(b);
    if (!na || !nb || a === b) return false;
    if (this.edges.some((e) => e.source === a && e.target === b)) return false;
    return CONNECT_RULES[na.type].includes(nb.type);
  }

  connect(a: string, b: string): boolean {
    if (!this.canConnect(a, b)) return false;
    this.edges.push({ id: `${a}->${b}`, source: a, target: b });
    const na = this.nodes.get(a)!;
    if (na.type === 'lb') na.health![b] = { healthy: true, fails: 0, oks: 0 };
    this.version++;
    return true;
  }

  toggleNode(id: string) {
    const n = this.nodes.get(id);
    if (!n || n.type === 'users') return;
    n.up = !n.up;
    // A revived ex-primary rejoins as replica if someone else got promoted
    if (n.up && n.type === 'postgres' && n.role === 'primary') {
      const other = [...this.nodes.values()].find(
        (m) => m.id !== n.id && m.type === 'postgres' && m.role === 'primary' && m.up,
      );
      if (other) n.role = 'replica';
    }
    this.version++;
  }

  moveNode(id: string, x: number, y: number) {
    const n = this.nodes.get(id);
    if (n) {
      n.x = x;
      n.y = y;
    }
  }

  outgoing(id: string): SimNode[] {
    const out: SimNode[] = [];
    for (const e of this.edges) if (e.source === id) out.push(this.nodes.get(e.target)!);
    return out;
  }

  hasEdge(a: string, b: string) {
    return this.edges.some((e) => e.source === a && e.target === b);
  }

  /** Seconds left before a replica gets promoted, or null if not electing. */
  electionRemaining(): number | null {
    const pgs = [...this.nodes.values()].filter((n) => n.type === 'postgres');
    if (pgs.length === 0) return null;
    if (pgs.some((n) => n.role === 'primary' && n.up)) return null;
    return Math.max(0, ELECTION_TIMEOUT - this.noPrimaryFor);
  }

  step(dt: number) {
    this.time += dt;

    // LB health checks
    this.hcAcc += dt;
    while (this.hcAcc >= HC_INTERVAL) {
      this.hcAcc -= HC_INTERVAL;
      for (const lb of this.nodes.values()) {
        if (lb.type !== 'lb' || !lb.up) continue;
        for (const [sid, h] of Object.entries(lb.health!)) {
          const s = this.nodes.get(sid);
          if (s?.up) {
            h.fails = 0;
            h.oks++;
            if (h.oks >= HC_HEALTHY) h.healthy = true;
          } else {
            h.oks = 0;
            h.fails++;
            if (h.fails >= HC_UNHEALTHY) h.healthy = false;
          }
        }
      }
    }

    // Postgres failover
    const pgs = [...this.nodes.values()].filter((n) => n.type === 'postgres');
    if (pgs.length && !pgs.some((n) => n.role === 'primary' && n.up)) {
      this.noPrimaryFor += dt;
      if (this.noPrimaryFor >= ELECTION_TIMEOUT) {
        const candidate = pgs.find((n) => n.up && n.role === 'replica');
        if (candidate) {
          for (const p of pgs) if (p.role === 'primary') p.role = 'replica';
          candidate.role = 'primary';
          this.noPrimaryFor = 0;
          this.version++;
        }
      }
    } else {
      this.noPrimaryFor = 0;
    }

    // Spawn packets from every users node
    this.spawnAcc += dt * this.packetRate;
    const sources = [...this.nodes.values()].filter((n) => n.type === 'users');
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      for (const src of sources) {
        const next = this.outgoing(src.id)[0];
        if (!next) continue;
        this.packets.push({
          id: this.nextPacketId++,
          from: src.id,
          to: next.id,
          t: 0,
          kind: Math.random() < WRITE_RATIO ? 'write' : 'read',
          state: 'moving',
          fade: 0,
        });
      }
    }

    // Move packets
    for (const p of this.packets) {
      if (p.state !== 'moving') {
        p.fade -= dt;
        continue;
      }
      p.t += dt / HOP_SECONDS;
      if (p.t >= 1) this.arrive(p);
    }
    this.packets = this.packets.filter((p) => p.state === 'moving' || p.fade > 0);

    // Rates, once per second
    this.rateAcc += dt;
    if (this.rateAcc >= 1) {
      for (const n of this.nodes.values()) {
        n.okRate = n.okCount / this.rateAcc;
        n.failRate = n.failCount / this.rateAcc;
        n.okCount = 0;
        n.failCount = 0;
      }
      this.globalOkRate = this.globalOk / this.rateAcc;
      this.globalFailRate = this.globalFail / this.rateAcc;
      this.globalOk = 0;
      this.globalFail = 0;
      this.rateAcc = 0;
    }
  }

  private finish(p: Packet, at: SimNode, ok: boolean) {
    p.state = ok ? 'done' : 'failed';
    p.from = at.id;
    p.to = at.id;
    p.t = 1;
    p.fade = FADE_SECONDS;
    if (ok) {
      at.okCount++;
      this.globalOk++;
    } else {
      at.failCount++;
      this.globalFail++;
    }
  }

  private hop(p: Packet, from: SimNode, to: SimNode) {
    p.from = from.id;
    p.to = to.id;
    p.t = 0;
    from.okCount++;
  }

  private arrive(p: Packet) {
    const n = this.nodes.get(p.to);
    if (!n) {
      p.state = 'failed';
      p.fade = 0;
      return;
    }
    if (!n.up) return this.finish(p, n, false);

    switch (n.type) {
      case 'users':
        return this.finish(p, n, false);
      case 'dns': {
        const next = this.outgoing(n.id)[0];
        return next ? this.hop(p, n, next) : this.finish(p, n, false);
      }
      case 'lb': {
        const backends = this.outgoing(n.id).filter((s) => n.health![s.id]?.healthy ?? true);
        if (!backends.length) return this.finish(p, n, false);
        n.rr = ((n.rr ?? 0) + 1) % backends.length;
        return this.hop(p, n, backends[n.rr]);
      }
      case 'server': {
        const out = this.outgoing(n.id);
        const redis = out.find((m) => m.type === 'redis');
        const pgs = out.filter((m) => m.type === 'postgres');
        if (p.kind === 'read' && redis && !p.missReturn) {
          p.via = n.id;
          return this.hop(p, n, redis);
        }
        p.missReturn = false;
        // The app knows the current topology (abstracted service discovery)
        const primary = pgs.find((m) => m.role === 'primary');
        const replica = pgs.find((m) => m.role === 'replica' && m.up);
        const target = p.kind === 'read' ? (replica ?? primary) : primary;
        return target ? this.hop(p, n, target) : this.finish(p, n, false);
      }
      case 'redis': {
        if (Math.random() < CACHE_HIT) return this.finish(p, n, true);
        const back = p.via ? this.nodes.get(p.via) : undefined;
        if (!back) return this.finish(p, n, false);
        p.missReturn = true;
        return this.hop(p, n, back);
      }
      case 'postgres':
        if (p.kind === 'write' && n.role !== 'primary') return this.finish(p, n, false);
        return this.finish(p, n, true);
    }
  }
}

/** Screen-independent hop geometry: start and end points of a packet hop. */
export function hopPoints(sim: MiniSim, from: SimNode, to: SimNode) {
  if (from.id === to.id) {
    const c = { x: from.x + NODE_W / 2, y: from.y + NODE_H / 2 };
    return { ax: c.x, ay: c.y, bx: c.x, by: c.y };
  }
  if (sim.hasEdge(from.id, to.id)) {
    return { ax: from.x + NODE_W, ay: from.y + NODE_H / 2, bx: to.x, by: to.y + NODE_H / 2 };
  }
  // reverse travel along an edge (e.g. cache miss going back to the server)
  return { ax: from.x, ay: from.y + NODE_H / 2, bx: to.x + NODE_W, by: to.y + NODE_H / 2 };
}

export function packetColor(p: Packet): string {
  if (p.state === 'failed') return '#ef4444';
  if (p.state === 'done') return '#22c55e';
  return p.kind === 'write' ? '#f59e0b' : '#38bdf8';
}

export function packetPosition(sim: MiniSim, p: Packet): { x: number; y: number } | null {
  const a = sim.nodes.get(p.from);
  const b = sim.nodes.get(p.to);
  if (!a || !b) return null;
  const { ax, ay, bx, by } = hopPoints(sim, a, b);
  const t = Math.min(1, p.t);
  return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t };
}
