import { useCallback, useEffect, useState } from 'react';
import { MiniSim, NodeType, TYPE_LABEL } from './sim';

interface Props {
  sim: MiniSim;
  title: string;
  fps: number;
  onRebuild: (servers: number) => void;
  onAdd: (type: NodeType) => void;
  hint: string;
}

const ADDABLE: NodeType[] = ['server', 'lb', 'redis', 'postgres', 'dns', 'users'];

export function Hud({ sim, title, fps, onRebuild, onAdd, hint }: Props) {
  const [, force] = useState(0);
  const [servers, setServers] = useState(3);
  const [rate, setRate] = useState(sim.packetRate);

  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), 250);
    return () => clearInterval(t);
  }, []);

  const election = sim.electionRemaining();
  const killRandomServer = () => {
    const ups = [...sim.nodes.values()].filter((n) => n.type === 'server' && n.up);
    if (ups.length) sim.toggleNode(ups[Math.floor(Math.random() * ups.length)].id);
  };
  const killPrimary = () => {
    const p = [...sim.nodes.values()].find((n) => n.type === 'postgres' && n.role === 'primary' && n.up);
    if (p) sim.toggleNode(p.id);
  };

  return (
    <div className="hud">
      <div className="hud-title">
        {title} <a href="/">↩ back</a>
      </div>
      <div className="hud-row">
        <b>{fps}</b> fps · <b>{sim.packets.length}</b> packets · <b>{sim.nodes.size}</b> nodes ·{' '}
        <b>{sim.edges.length}</b> edges
      </div>
      <div className="hud-row">
        <span className="ok">✔ {sim.globalOkRate.toFixed(0)}/s</span>{' '}
        <span className="fail">✖ {sim.globalFailRate.toFixed(0)}/s</span>
        {election !== null && <span className="warn"> · DB primary down, promoting replica in {election.toFixed(1)}s</span>}
      </div>
      <label className="hud-row">
        Packet rate: {rate}/s
        <input
          type="range"
          min={1}
          max={400}
          value={rate}
          onChange={(e) => {
            const v = Number(e.target.value);
            setRate(v);
            sim.packetRate = v;
          }}
        />
      </label>
      <label className="hud-row">
        App servers (rebuild): {servers}
        <input type="range" min={1} max={200} value={servers} onChange={(e) => setServers(Number(e.target.value))} />
        <button onClick={() => onRebuild(servers)}>Rebuild</button>
      </label>
      <div className="hud-row">
        <button onClick={killRandomServer}>Kill a server</button>
        <button onClick={killPrimary}>Kill DB primary</button>
      </div>
      <div className="hud-row">
        Add:{' '}
        {ADDABLE.map((t) => (
          <button key={t} onClick={() => onAdd(t)}>
            {TYPE_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="hud-legend">
        <span style={{ color: '#38bdf8' }}>● read</span> <span style={{ color: '#f59e0b' }}>● write</span>{' '}
        <span style={{ color: '#22c55e' }}>● served</span> <span style={{ color: '#ef4444' }}>● failed</span>
      </div>
      <div className="hud-hint">{hint}</div>
    </div>
  );
}

export function useFps(): [number, () => void] {
  const [fps, setFps] = useState(0);
  const [state] = useState(() => ({ frames: 0, last: performance.now() }));
  const tick = useCallback(() => {
    state.frames++;
    const now = performance.now();
    if (now - state.last >= 500) {
      setFps(Math.round((state.frames * 1000) / (now - state.last)));
      state.frames = 0;
      state.last = now;
    }
  }, [state]);
  return [fps, tick];
}
