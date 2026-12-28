import { useEffect, useMemo, useRef, useState } from 'react';
import { cx } from '../classNames';
import { DiagramView } from '../diagram/DiagramView';
import { InfraView } from '../diagram/InfraView';
import { GameLoop } from '../simulation/gameLoop';
import { SimulationContext } from '../simulation/SimulationContext';
import { Autoplay, createMenuSimulation } from './autoplay';
import styles from './MainMenu.module.css';

/** How long each view shows before the other. */
const VIEW_MS = 18_000;
/** Matches the fade in MainMenu.module.css. */
const FADE_MS = 900;
/** Game seconds played before it shows, so requests are already everywhere. */
const WARMUP_SECONDS = 6;

const NONE: readonly string[] = [];
const ignore = () => {};
const noCard = () => null;

/**
 * The game behind the main menu (D205): the real engine and the real views, on a late-game world a
 * scripted player looks after. It drifts slowly and alternates between the two views. It stands
 * still for those who ask their system for less motion.
 */
export function MenuBackground() {
  const [still] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [runtime] = useState(() => {
    const simulation = createMenuSimulation(Math.floor(Math.random() * 2 ** 31));
    for (let second = 0; second < WARMUP_SECONDS; second++) simulation.advance(1);
    const loop = new GameLoop(simulation);
    if (still) loop.setSpeed(0);
    return { simulation, loop, autoplay: new Autoplay(simulation) };
  });
  const [view, setView] = useState<'logical' | 'infrastructure'>('logical');
  const [hidden, setHidden] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Only to look at: no focus, no clicks, nothing for a screen reader.
    stageRef.current?.setAttribute('inert', '');
  }, []);

  useEffect(() => {
    const { loop, autoplay } = runtime;
    const stopPlaying = loop.onFrame(() => autoplay.step());
    loop.start();
    return () => {
      stopPlaying();
      loop.stop();
    };
  }, [runtime]);

  useEffect(() => {
    if (still) return;
    let swap: number | undefined;
    const interval = window.setInterval(() => {
      setHidden(true);
      swap = window.setTimeout(() => {
        setView((previous) => (previous === 'logical' ? 'infrastructure' : 'logical'));
        setHidden(false);
      }, FADE_MS);
    }, VIEW_MS);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(swap);
    };
  }, [still]);

  const context = useMemo(
    () => ({
      simulation: runtime.simulation,
      loop: runtime.loop,
      speed: runtime.loop.getSpeed(),
      setSpeed: ignore,
      exitToMenu: ignore,
    }),
    [runtime],
  );

  return (
    <SimulationContext.Provider value={context}>
      <div ref={stageRef} className={cx(styles.stage, hidden && styles.hidden)} aria-hidden="true">
        <div className={styles.drift}>
          {view === 'logical' ? (
            <DiagramView
              showcase
              selectedNodeId={null}
              onSelectNode={ignore}
              pinnedNodeIds={NONE}
              renderCard={noCard}
            />
          ) : (
            <InfraView
              showcase
              selectedVmId={null}
              onSelectVm={ignore}
              pinnedVmIds={NONE}
              renderCard={noCard}
              selectedNodeId={null}
              onSelectNode={ignore}
              pinnedNodeIds={NONE}
              renderNodeCard={noCard}
            />
          )}
        </div>
      </div>
    </SimulationContext.Provider>
  );
}
