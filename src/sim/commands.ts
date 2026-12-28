import { restoreSave, type SaveFile } from './save';
import { restoreHistory, type HistorySave } from './historySave';
import { loadScenario, type Scenario } from './scenarios/scenario';
import {
  group,
  leaveGroup,
  linkEnds,
  moveGroup,
  renameGroup,
  setGroupExpanded,
  ungroup,
  unlinkNode,
  unwire,
  wire,
} from './groups';
import {
  createNode,
  moveNode,
  removeNode,
  renameCluster,
  setIndexReplicas,
  setNodeUp,
  setWebsiteTtl,
  setWebsiteUsers,
  stopNode,
  type Result,
} from './topology';
import type {
  AppNeeds,
  ComponentType,
  EdgeId,
  GroupId,
  LbLayer,
  NodeId,
  Position,
  SimState,
  VmId,
  VmSizeId,
} from './types';
import { SIM_CONFIG } from './config';
import { Rng } from './rng';
import { startDnsOutage } from './systems/dns';
import { runOomKiller } from './resources';
import { beginStart } from './starts';
import { addReplica, canAddReplica, removeReplica } from './replicas';
import { isSizeUnlocked, unlearnTech, unlockTech } from './techTree';
import { promote } from './promotion';
import { deployRelease } from './systems/deploys';
import { setAutoUpdate } from './systems/cd';
import { publishNow } from './systems/releases';
import { canAffordVm } from './systems/money';
import {
  createVm,
  moveVm,
  randomHosts,
  removeVm,
  renameVm,
  setHost,
  setVmSize,
  setVmUp,
  stopVm,
} from './vms';

/**
 * Everything the player can do to the world. The UI never mutates state directly; it dispatches
 * commands between ticks, which keeps the simulation deterministic and replayable.
 */
export type Command =
  | {
      readonly type: 'addNode';
      readonly componentType: ComponentType;
      readonly position: Position;
      /** Required for an app server: the website it runs (D021). */
      readonly websiteId?: NodeId;
      /** Load balancer: its layer (D047). Default 7. */
      readonly layer?: LbLayer;
      /** Website: what its application needs (D051). Omitted: drawn at random, as in the sandbox. */
      readonly app?: AppNeeds;
      /**
       * VM to run on, picked in the host picker (D035), 'new' for a new VM, or 'random' for a random
       * running VM, or a new one if none is running (D050). Required for every
       * component but a website, which runs on no VM (D039).
       */
      readonly host?: VmId | 'new' | 'random';
      /** The size of a 'new' VM (D200), the smallest by default. Ignored for another host. */
      readonly size?: VmSizeId;
    }
  | { readonly type: 'removeNode'; readonly nodeId: NodeId }
  | { readonly type: 'moveNode'; readonly nodeId: NodeId; readonly position: Position }
  /**
   * A wire. Either end may be a group, or a node of one: the wire then goes to every member (D065).
   */
  | { readonly type: 'connect'; readonly source: NodeId | GroupId; readonly target: NodeId | GroupId }
  /** Node `target` joins the cluster of `source` (a node or a group, D096), as a replica of its primary (D031). */
  | { readonly type: 'link'; readonly source: NodeId | GroupId; readonly target: NodeId }
  /** A SQL node leaves its cluster (its replication line is deleted). */
  | { readonly type: 'unlink'; readonly nodeId: NodeId }
  /** Delete a wire; a group's wire goes from every member (D065). */
  | { readonly type: 'disconnect'; readonly edgeId: EdgeId }
  /** Group nodes and groups into one (D068); groups merge (D074). Members must be identical (D064). */
  | { readonly type: 'group'; readonly items: readonly (NodeId | GroupId)[] }
  | { readonly type: 'ungroup'; readonly groupId: GroupId }
  /** Add a member to a group, on a VM picked as for `addNode` (D194). */
  | {
      readonly type: 'addReplica';
      readonly groupId: GroupId;
      readonly host: string;
      readonly size?: VmSizeId;
      readonly position: Position;
    }
  /** Remove a member of a group, the one `replicaToRemove` names (D194). */
  | { readonly type: 'removeReplica'; readonly groupId: GroupId }
  /** A member leaves its group, keeping its wires (D070). */
  | { readonly type: 'leaveGroup'; readonly nodeId: NodeId }
  | { readonly type: 'renameGroup'; readonly groupId: GroupId; readonly name: string }
  | { readonly type: 'setGroupExpanded'; readonly groupId: GroupId; readonly expanded: boolean }
  /** Move a whole group: its members' top-left corner goes to `position`. */
  | { readonly type: 'moveGroup'; readonly groupId: GroupId; readonly position: Position }
  | { readonly type: 'setNodeUp'; readonly nodeId: NodeId; readonly up: boolean }
  /** Stop a component on purpose (D187); `setNodeUp` starts it. */
  | { readonly type: 'stopNode'; readonly nodeId: NodeId }
  | { readonly type: 'setWebsiteUsers'; readonly nodeId: NodeId; readonly users: number }
  /** Update an app server to its website's latest release (D185), or a component to its software's (D203). */
  | { readonly type: 'deployRelease'; readonly nodeId: NodeId }
  /** A website's app servers update on their own, with the CD upgrade (D198). */
  | { readonly type: 'setAutoUpdate'; readonly nodeId: NodeId; readonly on: boolean }
  /** Debug: a website's developers (D187), or a component's software (D203), publish their next release now. */
  | { readonly type: 'publishRelease'; readonly nodeId: NodeId }
  /** A website's DNS TTL, one of the presets (D044). */
  | { readonly type: 'setWebsiteTtl'; readonly nodeId: NodeId; readonly ttlSeconds: number }
  /** Its DNS provider goes down for a fixed time (D042, D043). */
  | { readonly type: 'startDnsOutage'; readonly nodeId: NodeId }
  | { readonly type: 'renameCluster'; readonly nodeId: NodeId; readonly name: string }
  /** An Elasticsearch index's number of replicas (D086), set from one of its cluster's nodes. */
  | {
      readonly type: 'setIndexReplicas';
      readonly nodeId: NodeId;
      readonly index: string;
      readonly replicas: number;
    }
  /** Manual failover or switchover: make a SQL replica its cluster's primary (D031). */
  | { readonly type: 'promote'; readonly nodeId: NodeId }
  /** An empty VM, ready to receive components (D038). Placed in a free slot when no position is given. */
  | { readonly type: 'createVm'; readonly position?: Position }
  | { readonly type: 'renameVm'; readonly vmId: VmId; readonly name: string }
  | { readonly type: 'moveVm'; readonly vmId: VmId; readonly position: Position }
  /** Kill or repair a VM: everything on it stops or comes back (D038). */
  | { readonly type: 'setVmUp'; readonly vmId: VmId; readonly up: boolean }
  /** Stop a VM on purpose (D187); `setVmUp` starts it. */
  | { readonly type: 'stopVm'; readonly vmId: VmId }
  | { readonly type: 'setVmSize'; readonly vmId: VmId; readonly size: VmSizeId }
  /** Delete an empty VM (D038). */
  | { readonly type: 'removeVm'; readonly vmId: VmId }
  /** Move a component to another VM (D155), the best way unlocked (D163). */
  | { readonly type: 'setHost'; readonly nodeId: NodeId; readonly vmId: VmId }
  /** Unlock an upgrade of the tech tree (D161 to D163), for its price in tech points (D176). */
  | { readonly type: 'unlockTech'; readonly techId: string }
  /** Debug: take back an unlocked upgrade and those after it (D168). */
  | { readonly type: 'unlearnTech'; readonly techId: string }
  | { readonly type: 'loadScenario'; readonly scenario: Scenario }
  | { readonly type: 'loadSave'; readonly save: SaveFile }
  /** Put back the graphs' history stored beside the autosave, right after loading it (D147). */
  | { readonly type: 'restoreHistory'; readonly history: HistorySave };

export type CommandResult = Result;

export function applyCommand(state: SimState, command: Command): CommandResult {
  const result = runCommand(state, command);
  // A command can put a VM over its memory (a component placed, moved or repaired, a smaller
  // size): the OOM killer acts at once, so memory never shows past 100% (D107).
  runOomKiller(state);
  return result;
}

function runCommand(state: SimState, command: Command): CommandResult {
  switch (command.type) {
    case 'addNode': {
      if (command.componentType === 'appServer') {
        const website = command.websiteId === undefined ? undefined : state.nodes.get(command.websiteId);
        if (website?.type !== 'website')
          return { ok: false, error: 'An app server runs a website: pick one' };
      }
      let vmId: VmId | undefined;
      if (command.componentType !== 'website') {
        const host = pickHost(state, command.host, command.size);
        if (!host.ok) return host;
        vmId = host.vmId;
      }
      const node = createNode(state, command.componentType, command.position, {
        websiteId: command.websiteId,
        layer: command.layer,
        app: command.app,
        vmId,
      });
      // A new component installs, then starts before it's ready (D111, D156). Scenarios and saves
      // load running worlds.
      beginStart(state, node, 'start', { install: true });
      return { ok: true };
    }
    case 'removeNode':
      return removeNode(state, command.nodeId);
    case 'moveNode':
      return moveNode(state, command.nodeId, command.position);
    case 'connect':
      return wire(state, command.source, command.target);
    case 'link':
      return linkEnds(state, command.source, command.target);
    case 'unlink':
      return unlinkNode(state, command.nodeId);
    case 'disconnect':
      return unwire(state, command.edgeId);
    case 'group':
      return group(state, command.items);
    case 'addReplica': {
      const check = canAddReplica(state, command.groupId);
      if (!check.ok) return check;
      const host = pickHost(state, command.host, command.size);
      return host.ok ? addReplica(state, command.groupId, command.position, host.vmId) : host;
    }
    case 'removeReplica':
      return removeReplica(state, command.groupId);
    case 'ungroup':
      return ungroup(state, command.groupId);
    case 'leaveGroup':
      return leaveGroup(state, command.nodeId);
    case 'renameGroup':
      return renameGroup(state, command.groupId, command.name);
    case 'setGroupExpanded':
      return setGroupExpanded(state, command.groupId, command.expanded);
    case 'moveGroup':
      return moveGroup(state, command.groupId, command.position);
    case 'setNodeUp':
      return setNodeUp(state, command.nodeId, command.up);
    case 'publishRelease':
      return publishNow(state, command.nodeId);
    case 'stopNode':
      return stopNode(state, command.nodeId);
    case 'stopVm':
      return stopVm(state, command.vmId);
    case 'deployRelease':
      return deployRelease(state, command.nodeId);
    case 'setAutoUpdate':
      return setAutoUpdate(state, command.nodeId, command.on);
    case 'setWebsiteUsers':
      return setWebsiteUsers(state, command.nodeId, command.users);
    case 'setWebsiteTtl':
      return setWebsiteTtl(state, command.nodeId, command.ttlSeconds);
    case 'startDnsOutage':
      return startDnsOutage(state, command.nodeId);
    case 'renameCluster':
      return renameCluster(state, command.nodeId, command.name);
    case 'promote':
      return promote(state, command.nodeId);
    case 'setIndexReplicas':
      return setIndexReplicas(state, command.nodeId, command.index, command.replicas);
    case 'createVm': {
      const affordable = canAffordVm(state, SIM_CONFIG.resources.defaultVmSize);
      if (!affordable.ok) return affordable;
      createVm(state, { position: command.position, boot: true });
      return { ok: true };
    }
    case 'renameVm':
      return renameVm(state, command.vmId, command.name);
    case 'moveVm':
      return moveVm(state, command.vmId, command.position);
    case 'setVmUp':
      // Nothing to kill before it exists (D201).
      if (!command.up && state.vms.get(command.vmId)?.booting?.provisioning !== undefined)
        return { ok: false, error: 'It is still being provisioned' };
      return setVmUp(state, command.vmId, command.up);
    case 'setVmSize':
      return setVmSize(state, command.vmId, command.size);
    case 'removeVm':
      return removeVm(state, command.vmId);
    case 'setHost':
      return setHost(state, command.nodeId, command.vmId);
    case 'unlockTech':
      return unlockTech(state, command.techId);
    case 'unlearnTech':
      return unlearnTech(state, command.techId);
    case 'loadScenario':
      loadScenario(state, command.scenario);
      return { ok: true };
    case 'loadSave':
      restoreSave(state, command.save);
      return { ok: true };
    case 'restoreHistory':
      restoreHistory(state, command.history);
      return { ok: true };
  }
}

/**
 * The VM a new component goes to (D035, D050), created here when it's a new one, with the size picked
 * (D200). In debt, a new one can't be had (D179). Call it last, once nothing else can refuse.
 */
function pickHost(
  state: SimState,
  host: string | undefined,
  size: VmSizeId | undefined,
): { readonly ok: true; readonly vmId: VmId } | { readonly ok: false; readonly error: string } {
  if (host === undefined) return { ok: false, error: 'Pick a VM to run it on' };
  const vmId = host === 'random' ? randomRunningVm(state) : host === 'new' ? undefined : host;
  if (vmId !== undefined)
    return state.vms.has(vmId) ? { ok: true, vmId } : { ok: false, error: 'Unknown VM' };
  // 'random' with no VM running gets the smallest one.
  const newSize = (host === 'new' ? size : undefined) ?? SIM_CONFIG.resources.defaultVmSize;
  if (!SIM_CONFIG.resources.vmSizes.some((known) => known.id === newSize))
    return { ok: false, error: 'Unknown VM size' };
  if (!isSizeUnlocked(state, newSize)) return { ok: false, error: 'Unlock this size in the Tech tab first' };
  const affordable = canAffordVm(state, newSize);
  return affordable.ok ? { ok: true, vmId: createVm(state, { size: newSize, boot: true }).id } : affordable;
}

/** A random VM of `randomHosts`, drawn with the world's seeded RNG; undefined (a new VM) without any (D050). */
function randomRunningVm(state: SimState): VmId | undefined {
  const hosts = randomHosts(state);
  if (hosts.length === 0) return undefined;
  return hosts[new Rng(state.rng).int(hosts.length)]?.id;
}
