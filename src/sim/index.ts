// Public API of the simulation engine. UI code imports from here only.
export { Simulation, type SimulationOptions } from './simulation';
export type { Command, CommandResult } from './commands';
export { SIM_CONFIG } from './config';
export { COMPONENT_TYPES, getDefinition, outputProtocols } from './components/registry';
export { lbLayerName } from './components/loadBalancer';
export { canConnect, canLink, canUnlink, hasEdge } from './topology';
export {
  canGroup,
  canLinkEnds,
  canWire,
  clusterOfNode,
  GROUPABLE_TYPES,
  groupOrigin,
  wireEnds,
} from './groups';
export { groupOfNode } from './groupMembership';
export { canAddReplica, replicaToRemove } from './replicas';
export { isSql, replicationLinks, SQL_TYPES, type ReplicationLink } from './clusters';
export { websiteRequestRate } from './systems/traffic';
export { lineDetails, lineFullness, type LineDetails } from './systems/queues';
export {
  bytesPerWrite,
  databaseList,
  missingDatabase,
  missingDatabaseError,
  websiteDatabaseLocations,
  writeRatioOf,
  type DatabaseListEntry,
  type MissingDatabase,
  type WebsiteDatabaseLocation,
} from './databases';
export { cdOutage, cdStatus, type CdStatus, type CdTrouble } from './systems/cd';
export { staleRecords, type StaleRecord } from './systems/dns';
export {
  isElasticsearch,
  searchClusterView,
  searchNodeRole,
  shardCopiesOn,
  type IndexHealth,
  type SearchClusterView,
  type SearchIndexEntry,
  type SearchNodeRole,
  type ShardCopyEntry,
} from './search';
export { canRemoveVm, canSetHost, isRunning, randomHosts, VM_GRID } from './vms';
export {
  cpuCores,
  footprintMb,
  memoryProfile,
  VM_SIZES,
  vmSize,
  vmSizeLabel,
  vmUsage,
  type MemoryProfile,
  type NodeUsage,
  type VmSize,
  type VmUsage,
} from './resources';
export {
  availability,
  databaseClusterStatus,
  databaseClusters,
  findNode,
  isMarkedUnhealthy,
  nodeOutputs,
} from './selectors';
export type { DatabaseClusterStatus, NamedClusterStatus } from './selectors';
export type { Scenario, ScenarioNode } from './scenarios/scenario';
export { menuScenario } from './scenarios/menu';
export { newGameScenario } from './scenarios/newGame';
export { basicScenario, emptyScenario, starterScenario } from './scenarios/starter';
export { SAVE_VERSION, parseSave, type ParseResult, type SaveFile } from './save';
export { encodeHistory, parseHistory, type HistorySave } from './historySave';
export type * from './types';
export { canPromote } from './promotion';
export { isLaunched, isWaitingToRestart, relocationProgress, startProgress, startSeconds } from './starts';
export {
  isFirefighting,
  milestonePassed,
  nextMilestone,
  techPointRate,
  websitePointRate,
} from './systems/techPoints';
export {
  canUnlock,
  isSizeUnlocked,
  isUnlocked,
  rolloutMode,
  sizeTechId,
  TECH_ROOT,
  TECH_TREE,
  techEntry,
  techPrice,
  type RolloutMode,
  type TechEntry,
  type TechStatus,
  type TechTheme,
} from './techTree';
export { costTypes } from './systems/billing';
export {
  canAffordResize,
  canAffordVm,
  incomePerMinute,
  incomeTier,
  isBilled,
  isGameOver,
  nextProviderStop,
  serverCostPerMinute,
  vmCostPerMinute,
  websiteAvailability,
  websiteIncomePerMinute,
} from './systems/money';
export {
  isFeatureRelease,
  mismatchFailShare,
  pendingRelease,
  releasesBehind,
  servingReleases,
  websiteRelease,
} from './systems/releases';
export { canDeploy, canRunBeside } from './systems/deploys';
export { crashesPerMinute, isSoftware, softwareBehind } from './software';
export { isUpdatingBeside } from './starts';
export { recentFailedShare, userChangePerMinute } from './systems/users';
