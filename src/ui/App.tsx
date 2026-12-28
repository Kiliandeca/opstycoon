import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isGameOver, type NodeId, type VmId } from '../sim';
import styles from './App.module.css';
import { BillingView } from './billing/BillingView';
import { DiagramView } from './diagram/DiagramView';
import { InfraView } from './diagram/InfraView';
import { ControlBar } from './panels/ControlBar';
import { GameOver } from './panels/GameOver';
import { HelpPopup } from './panels/HelpPopup';
import { MainMenu } from './menu/MainMenu';
import { openedGame, rememberOpened, type OpenGame } from './menu/openGame';
import { Inspector } from './panels/Inspector';
import { Palette } from './panels/Palette';
import { NewVmButton } from './panels/NewVmButton';
import { SpeedControls } from './panels/SpeedControls';
import { ViewTabs } from './panels/ViewTabs';
import { VmCard } from './panels/VmCard';
import { useOnWorldLoaded, useSimulation } from './simulation/hooks';
import { SimulationProvider } from './simulation/SimulationProvider';
import { TechView } from './tech/TechView';
import { readView, writeView } from './viewMemory';

/**
 * The logical view (components and wires), the infrastructure view (VMs), toggled (D033), and the
 * tech tree (D161 to D163), and the billing (D180).
 */
export type WorldView = 'logical' | 'infrastructure' | 'tech' | 'billing';

/**
 * The game opens on the main menu (D205). A reload goes straight back to the game this tab was
 * playing, on the view that was open (D028, D140).
 */
export function App() {
  const [game, setGame] = useState<OpenGame | null>(openedGame);
  const open = useCallback((next: OpenGame) => {
    rememberOpened(next.id);
    setGame(next);
  }, []);
  const exit = useCallback(() => {
    rememberOpened(null);
    setGame(null);
  }, []);
  if (!game) return <MainMenu onOpen={open} />;
  return (
    <SimulationProvider key={game.id} game={game} onExit={exit}>
      <Playing />
    </SimulationProvider>
  );
}

/** The game, and over it the end of it (D206), which leaves nothing behind it to click or type in. */
function Playing() {
  const over = useGameOver();
  const gameRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    gameRef.current?.toggleAttribute('inert', over);
  }, [over]);
  return (
    <>
      <div ref={gameRef}>
        <Game />
      </div>
      {over && <GameOver />}
    </>
  );
}

/** Re-renders only when the game ends or a world is loaded, not on every change. */
function useGameOver(): boolean {
  const simulation = useSimulation();
  return useSyncExternalStore(simulation.subscribe, () => isGameOver(simulation.getState()));
}

function Game() {
  // A reload comes back to the view that was open (D140).
  const [view, setViewState] = useState<WorldView>(readView);
  const setView = (next: WorldView) => {
    setViewState(next);
    writeView(next);
  };
  const [selectedNodeId, setSelectedNodeId] = useState<NodeId | null>(null);
  const [selectedVmId, setSelectedVmId] = useState<VmId | null>(null);
  // A component chip selected in the infrastructure view opens the component's card there (D108).
  const [selectedInfraNodeId, setSelectedInfraNodeId] = useState<NodeId | null>(null);
  const nodePins = usePins<NodeId>();
  const vmPins = usePins<VmId>();
  const infraNodePins = usePins<NodeId>();
  // A loaded world (save, Reset, Clear) closes the cards of the previous one (D029).
  useOnWorldLoaded(() => {
    setSelectedNodeId(null);
    setSelectedVmId(null);
    setSelectedInfraNodeId(null);
    nodePins.clear();
    vmPins.clear();
    infraNodePins.clear();
  });

  return (
    <div className={styles.layout}>
      <div className={styles.top}>
        <ControlBar onOpenBilling={() => setView('billing')} />
        <ViewTabs view={view} onViewChange={setView} />
      </div>
      <main className={styles.diagram}>
        {view === 'logical' ? (
          <DiagramView
            selectedNodeId={selectedNodeId}
            onSelectNode={setSelectedNodeId}
            pinnedNodeIds={nodePins.ids}
            renderCard={(nodeId) => (
              <Inspector
                selectedNodeId={nodeId}
                pinned={nodePins.ids.includes(nodeId)}
                onTogglePin={() => nodePins.toggle(nodeId)}
                onClose={() => {
                  nodePins.unpin(nodeId);
                  if (selectedNodeId === nodeId) setSelectedNodeId(null);
                }}
                onOpenVm={(vmId) => {
                  setView('infrastructure');
                  setSelectedVmId(vmId);
                }}
              />
            )}
          />
        ) : view === 'tech' ? (
          <TechView />
        ) : view === 'billing' ? (
          <BillingView />
        ) : (
          <InfraView
            selectedVmId={selectedVmId}
            onSelectVm={setSelectedVmId}
            pinnedVmIds={vmPins.ids}
            renderCard={(vmId) => (
              <VmCard
                selectedVmId={vmId}
                pinned={vmPins.ids.includes(vmId)}
                onTogglePin={() => vmPins.toggle(vmId)}
                onClose={() => {
                  vmPins.unpin(vmId);
                  if (selectedVmId === vmId) setSelectedVmId(null);
                }}
              />
            )}
            selectedNodeId={selectedInfraNodeId}
            onSelectNode={setSelectedInfraNodeId}
            pinnedNodeIds={infraNodePins.ids}
            renderNodeCard={(nodeId) => (
              <Inspector
                selectedNodeId={nodeId}
                pinned={infraNodePins.ids.includes(nodeId)}
                onTogglePin={() => infraNodePins.toggle(nodeId)}
                onClose={() => {
                  infraNodePins.unpin(nodeId);
                  if (selectedInfraNodeId === nodeId) setSelectedInfraNodeId(null);
                }}
                onOpenVm={setSelectedVmId}
              />
            )}
          />
        )}
        <div className={styles.helpDock}>
          <HelpPopup />
        </div>
        {(view === 'logical' || view === 'infrastructure') && (
          <div className={styles.paletteDock}>{view === 'logical' ? <Palette /> : <NewVmButton />}</div>
        )}
      </main>
      <footer className={styles.bottom}>
        <SpeedControls />
      </footer>
    </div>
  );
}

/** Ids whose card is pinned open (D061). Ids are never reused within a world. */
function usePins<Id>() {
  const [ids, setIds] = useState<readonly Id[]>([]);
  return {
    ids,
    toggle: (id: Id) =>
      setIds((previous) => (previous.includes(id) ? previous.filter((p) => p !== id) : [...previous, id])),
    unpin: (id: Id) => setIds((previous) => previous.filter((p) => p !== id)),
    clear: () => setIds([]),
  };
}
