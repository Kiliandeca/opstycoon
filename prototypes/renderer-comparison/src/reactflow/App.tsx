// Prototype A: React Flow for nodes/edges/editing + a canvas overlay for packets.
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Background,
  Connection,
  Edge,
  Handle,
  Node,
  NodeChange,
  NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  applyNodeChanges,
  useReactFlow,
} from '@xyflow/react';
import { MiniSim, NodeType } from '../shared/sim';
import { drawPackets, isUnhealthyInLb, nodeMeta } from '../shared/draw';
import { Hud, useFps } from '../shared/Hud';

const sim = new MiniSim(3);

type InfraData = { tick: number };
type InfraNode = Node<InfraData, 'infra'>;

const InfraNodeView = memo(function InfraNodeView({ id }: NodeProps<InfraNode>) {
  const n = sim.nodes.get(id);
  if (!n) return null;
  const cls = ['infra-node', !n.up && 'down', n.role === 'primary' && 'primary', isUnhealthyInLb(sim, n) && 'unhealthy']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={cls}>
      {n.type !== 'users' && <Handle type="target" position={Position.Left} />}
      <div className="label">{n.label}</div>
      <div className="meta">{nodeMeta(sim, n)}</div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
});

const nodeTypes = { infra: InfraNodeView };

function buildNodes(tick: number): InfraNode[] {
  return [...sim.nodes.values()].map((n) => ({
    id: n.id,
    type: 'infra',
    position: { x: n.x, y: n.y },
    data: { tick },
  }));
}

/** Keep React Flow's own node fields (selection, measured size, dragging); only refresh data + topology. */
function syncNodes(prev: InfraNode[], tick: number): InfraNode[] {
  const byId = new Map(prev.map((n) => [n.id, n]));
  return [...sim.nodes.values()].map((n) => {
    const old = byId.get(n.id);
    return old ? { ...old, data: { tick } } : { id: n.id, type: 'infra', position: { x: n.x, y: n.y }, data: { tick } };
  });
}

function buildEdges(): Edge[] {
  return sim.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    type: 'straight',
    style: { stroke: '#2f3d60', strokeWidth: 1.5 },
  }));
}

function Flow() {
  const [nodes, setNodes] = useState<InfraNode[]>(() => buildNodes(0));
  const [edges, setEdges] = useState<Edge[]>(() => buildEdges());
  const [fps, fpsTick] = useFps();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rf = useReactFlow();

  const onNodesChange = useCallback((changes: NodeChange<InfraNode>[]) => {
    for (const c of changes) {
      if (c.type === 'position' && c.position) sim.moveNode(c.id, c.position.x, c.position.y);
    }
    setNodes((ns) => applyNodeChanges(changes, ns));
  }, []);

  const onConnect = useCallback((c: Connection) => {
    if (sim.connect(c.source, c.target)) setEdges(buildEdges());
  }, []);

  // Simulation + packet overlay loop
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    let seenVersion = sim.version;
    let tick = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      sim.step(dt);
      fpsTick();

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
          canvas.width = w * dpr;
          canvas.height = h * dpr;
        }
        const ctx = canvas.getContext('2d')!;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const vp = rf.getViewport();
        ctx.setTransform(dpr * vp.zoom, 0, 0, dpr * vp.zoom, dpr * vp.x, dpr * vp.y);
        drawPackets(ctx, sim, vp.zoom);
      }

      // Push node status to React at 4 Hz (not every frame)
      if (now - lastUi > 250) {
        lastUi = now;
        tick++;
        if (sim.version !== seenVersion) {
          seenVersion = sim.version;
          setEdges(buildEdges());
        }
        const t = tick;
        setNodes((prev) => syncNodes(prev, t));
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [rf, fpsTick]);

  const rebuild = (servers: number) => {
    sim.buildDefault(servers);
    setNodes(buildNodes(0));
    setEdges(buildEdges());
    setTimeout(() => rf.fitView({ padding: 0.1 }), 50);
  };

  const add = (type: NodeType) => {
    const p = rf.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
    sim.addNode(type, p.x, p.y);
    setNodes((prev) => syncNodes(prev, 0));
  };

  return (
    <div className="stage">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onConnect={onConnect}
        isValidConnection={(c) => sim.canConnect(c.source, c.target)}
        onNodeClick={(_, node) => sim.toggleNode(node.id)}
        deleteKeyCode={null}
        fitView
        fitViewOptions={{ padding: 0.1 }}
        minZoom={0.05}
        colorMode="dark"
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#1c2742" gap={24} />
      </ReactFlow>
      <canvas
        ref={canvasRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 5 }}
      />
      <Hud
        sim={sim}
        title="A. React Flow + packet overlay"
        fps={fps}
        onRebuild={rebuild}
        onAdd={add}
        hint="Click a node to kill/revive it. Drag nodes. Drag from a right handle to a left handle to wire (only valid connections allowed). Scroll to zoom, drag background to pan."
      />
    </div>
  );
}

export function App() {
  return (
    <ReactFlowProvider>
      <Flow />
    </ReactFlowProvider>
  );
}
