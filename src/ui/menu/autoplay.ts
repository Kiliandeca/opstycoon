import { canDeploy, menuScenario, Simulation, TECH_TREE, type NodeId, type VmId } from '../../sim';

/** Game seconds between two things that go wrong, or are released, behind the menu. */
export const SHOW_EVERY_SECONDS = 12;
/** How long the scripted player takes to react to something broken. */
const REACTION_SECONDS = 2;
const START_USERS = 2000;

type Show = (simulation: Simulation) => void;

/** A late-game world with everything unlocked, for behind the main menu (D205). */
export function createMenuSimulation(seed: number): Simulation {
  const simulation = new Simulation({ seed, scenario: menuScenario });
  const save = simulation.save();
  const unlocked = TECH_TREE.flatMap((tech) => (tech.status === 'upgrade' ? [tech.id] : []));
  simulation.dispatch({
    type: 'loadSave',
    save: { ...save, world: { ...save.world, unlocked: unlocked as typeof save.world.unlocked, money: 1e9 } },
  });
  for (const node of simulation.getState().nodes.values())
    if (node.type === 'website') simulation.dispatch({ type: 'setAutoUpdate', nodeId: node.id, on: true });
  return simulation;
}

/**
 * The scripted player behind the main menu (D205). It only sends commands, as a player would: every
 * `SHOW_EVERY_SECONDS` a server goes down or a website releases a version, and what breaks is
 * repaired: Auto reboot and Continuous deployment do their part, the rest is clicked here.
 */
export class Autoplay {
  private nextShow = 4;
  private shows = 0;
  private readonly brokenSince = new Map<NodeId, number>();

  constructor(private readonly simulation: Simulation) {}

  /** Call it often: it acts when it's time. */
  step(): void {
    const { time } = this.simulation.getState();
    this.repair(time);
    if (time < this.nextShow) return;
    this.nextShow = time + SHOW_EVERY_SECONDS;
    SHOWS[this.shows++ % SHOWS.length]?.(this.simulation);
    this.keepUsers();
  }

  private repair(time: number): void {
    const state = this.simulation.getState();
    for (const node of state.nodes.values()) {
      if (node.type === 'website') continue;
      const headless =
        (node.type === 'postgres' || node.type === 'mysql') &&
        node.role === 'replica' &&
        ![...state.nodes.values()].some(
          (other) =>
            other.type === node.type &&
            other.cluster === node.cluster &&
            other.role === 'primary' &&
            other.up &&
            (other.vmId === null || state.vms.get(other.vmId)?.up),
        );
      if (node.up && !headless) {
        this.brokenSince.delete(node.id);
        // Databases, caches and load balancers: updated as soon as a version is out.
        if (node.type !== 'appServer' && canDeploy(state, node.id).ok)
          this.simulation.dispatch({ type: 'deployRelease', nodeId: node.id });
        continue;
      }
      const since = this.brokenSince.get(node.id) ?? time;
      this.brokenSince.set(node.id, since);
      if (time - since < REACTION_SECONDS) continue;
      this.brokenSince.delete(node.id);
      this.simulation.dispatch(
        node.up ? { type: 'promote', nodeId: node.id } : { type: 'setNodeUp', nodeId: node.id, up: true },
      );
    }
  }

  /** Websites that work well grow without end: the menu may stay open for hours. */
  private keepUsers(): void {
    for (const node of this.simulation.getState().nodes.values())
      if (node.type === 'website' && Math.abs(node.users / START_USERS - 1) > 0.3)
        this.simulation.dispatch({ type: 'setWebsiteUsers', nodeId: node.id, users: START_USERS });
  }
}

const killVm =
  (vmId: VmId): Show =>
  (simulation) =>
    simulation.dispatch({ type: 'setVmUp', vmId, up: false });

const release =
  (nodeId: NodeId): Show =>
  (simulation) =>
    simulation.dispatch({ type: 'publishRelease', nodeId });

/** Whichever database of the cluster is the primary now: its replica takes over. */
const killPrimary =
  (...ids: readonly NodeId[]): Show =>
  (simulation) => {
    const { nodes } = simulation.getState();
    const primary = ids.find((id) => {
      const node = nodes.get(id);
      return (node?.type === 'postgres' || node?.type === 'mysql') && node.role === 'primary';
    });
    const vmId = primary === undefined ? null : nodes.get(primary)?.vmId;
    if (vmId) simulation.dispatch({ type: 'setVmUp', vmId, up: false });
  };

const SHOWS: readonly Show[] = [
  killVm('vm-app-2'),
  release('website'),
  killPrimary('pg-1', 'pg-2'),
  release('website-3'),
  killVm('vm-app-7'),
  killPrimary('my-1', 'my-2'),
  release('website-2'),
  killVm('vm-es-2'),
];
