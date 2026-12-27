import { markChanged } from '../changes';
import { clearWorld } from '../state';
import { milestonePassed } from '../systems/techPoints';
import { connect, createNode, link } from '../topology';
import type {
  VmSizeId,
  AppNeeds,
  AppTraits,
  ComponentType,
  LbLayer,
  NodeId,
  Position,
  SimState,
  SqlRole,
  VmId,
} from '../types';
import { createVm } from '../vms';
import { isSql } from '../clusters';

export interface ScenarioNode {
  readonly id: NodeId;
  readonly type: ComponentType;
  readonly position: Position;
  readonly label?: string;
  readonly role?: SqlRole;
  /** Users of a website node. */
  readonly users?: number;
  /** What a website's application needs (D051). Omitted: drawn at random. */
  readonly app?: AppNeeds;
  /** A website's application traits (D057). Omitted: drawn at random. */
  readonly traits?: AppTraits;
  /** Website an app server runs (D021). */
  readonly websiteId?: NodeId;
  /** Layer of a load balancer (D047). Default 7. */
  readonly layer?: LbLayer;
  /** Cluster name of a SQL node (membership comes from `links`). */
  readonly cluster?: string;
  /** VM it runs on (an id from `vms`). Omitted: a VM of its own. Ignored for a website. */
  readonly vm?: VmId;
}

export interface ScenarioVm {
  readonly id: VmId;
  readonly name?: string;
  readonly position: Position;
  /** Omitted: the default size, the smallest (D164). */
  readonly size?: VmSizeId;
}

/** A starting topology the player can load. */
export interface Scenario {
  readonly name: string;
  /** VMs created before the nodes (D033). */
  readonly vms?: readonly ScenarioVm[];
  readonly nodes: readonly ScenarioNode[];
  readonly edges: readonly (readonly [source: NodeId, target: NodeId])[];
  /** SQL replication links (D031): [a member of the cluster, node that joins it]. */
  readonly links?: readonly (readonly [source: NodeId, target: NodeId])[];
}

/** Replace the current world with the scenario's topology. Throws if the scenario is invalid. */
export function loadScenario(state: SimState, scenario: Scenario): void {
  clearWorld(state);
  state.worldGeneration++;
  for (const vm of scenario.vms ?? []) createVm(state, vm);
  for (const spec of scenario.nodes) {
    if (spec.vm !== undefined && !state.vms.has(spec.vm)) {
      throw new Error(`Scenario "${scenario.name}": ${spec.id} runs on unknown VM ${spec.vm}`);
    }
    const node = createNode(state, spec.type, spec.position, {
      id: spec.id,
      label: spec.label,
      websiteId: spec.websiteId,
      layer: spec.layer,
      app: spec.app,
      traits: spec.traits,
      vmId: spec.vm,
    });
    if (spec.cluster && isSql(node)) node.cluster = spec.cluster;
    if (spec.role && isSql(node)) node.role = spec.role;
    if (spec.users !== undefined && node.type === 'website') {
      node.users = spec.users;
      // The users a world starts with are not an achievement.
      node.milestone = milestonePassed(spec.users);
    }
  }
  for (const [source, target] of scenario.links ?? []) {
    const result = link(state, source, target);
    if (!result.ok) throw new Error(`Scenario "${scenario.name}": ${source} <-> ${target}: ${result.error}`);
  }
  for (const [source, target] of scenario.edges) {
    const result = connect(state, source, target);
    if (!result.ok) throw new Error(`Scenario "${scenario.name}": ${source} -> ${target}: ${result.error}`);
  }
  markChanged(state);
}
