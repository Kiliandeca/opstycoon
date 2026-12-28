import { markChanged } from './changes';
import { SIM_CONFIG } from './config';
import type { VmSize } from './resources';
import type { DeepReadonly, SimState, VmSizeId } from './types';
import type { Result } from './vms';

/**
 * The global tech tree (D161, D162): what the ops team can do. A free tree: themes grow from one
 * root and split into sub-branches, and every upgrade has exactly one parent.
 *
 * Each entry is one of:
 * - `built`: already in the game, so unlocked from the start (the sandbox has no economy, D007);
 * - `upgrade`: designed and built, unlocked by a click for its price in tech points (D163, D176);
 * - `planned`: an idea shown for its place in the tree, not designed yet, so it can't be unlocked.
 */

export type TechTheme =
  | 'vms'
  | 'rollouts'
  | 'loadBalancer'
  | 'databases'
  | 'cache'
  | 'search'
  | 'observability'
  | 'groups';

export type TechStatus = 'built' | 'upgrade' | 'planned';

export interface TechEntry {
  readonly id: string;
  /** Its one parent (D162); null only for the root. */
  readonly parent: string | null;
  /** Null only for the root. */
  readonly theme: TechTheme | null;
  readonly name: string;
  readonly description: string;
  readonly status: TechStatus;
  /** Tech points it costs (D176); 0 for what isn't an upgrade. */
  readonly price: number;
  /**
   * Its ring around the root (D165): one further out than its parent, or its parent's own ring
   * for an entry that sits beside it. The root is 0.
   */
  readonly tier: number;
}

/** An entry as written: its tier comes from its parent's. */
type Draft = Omit<TechEntry, 'tier' | 'price'> & { readonly sameRing?: boolean };

/** The upgrades that change the engine today: the better rollouts (D189), continuous deployment (D198), the VM sizes (D164), auto reboot (D167) and groups (D193). */
export type UpgradeId =
  | 'rolloutGraceful'
  | 'rolloutStartFirst'
  | 'cd'
  | 'vmAutoReboot'
  | 'groups'
  | `vm${2 | 3 | 4 | 5 | 6}`
  | `vmMemory${1 | 2 | 3 | 4}`
  | `vmCompute${1 | 2 | 3 | 4}`;

/** The center the themes grow from: a plain dot, no name (no eras, D162, D163). */
export const TECH_ROOT = 'root';

/** The sizes, straight from the config: resources.ts imports this module through starts.ts. */
const VM_SIZES: readonly VmSize[] = SIM_CONFIG.resources.vmSizes;

const ROMAN = ['', '', ' II', ' III', ' IV', ' V', ' VI'] as const;
const FAMILY_NAME: Readonly<Record<VmSize['family'], string>> = {
  general: 'Virtual Machine',
  memory: 'Memory optimized',
  compute: 'Compute optimized',
};

/** In the tree's order: themes clockwise around the root, children in reading order. */
export const TECH_TREE: readonly TechEntry[] = withTiers([
  entry(TECH_ROOT, null, null, '', '', 'built'),

  entry('vms', TECH_ROOT, 'vms', 'Virtual Machine I', sizeText(VM_SIZES[0]), 'built'),
  ...sizeEntries(),
  entry('vmAutoReboot', 'vms', 'vms', 'Auto reboot', 'A VM that dies reboots on its own.', 'upgrade'),

  entry(
    'rolloutStopFirst',
    TECH_ROOT,
    'rollouts',
    'Rollout I',
    'An update or a move stops the component at once, then starts it. Down the whole time.',
    'built',
  ),
  entry(
    'rolloutGraceful',
    'rolloutStopFirst',
    'rollouts',
    'Rollout II',
    'Graceful stop: an update, a move or a stop first leaves the load balancer and finishes its pending requests. A move also installs before it stops.',
    'upgrade',
  ),
  entry(
    'rolloutStartFirst',
    'rolloutGraceful',
    'rollouts',
    'Rollout III',
    'An update or a move starts the new copy while the old one serves, then switches. No downtime, but it needs room for both.',
    'upgrade',
  ),
  entry(
    'cd',
    'rolloutGraceful',
    'rollouts',
    'Continuous deployment',
    'A website can update its app servers on its own, one at a time. Turn it on in its card.',
    'upgrade',
  ),

  entry(
    'loadBalancer',
    TECH_ROOT,
    'loadBalancer',
    'Load balancer',
    'Spread traffic over app servers, with health checks.',
    'built',
  ),
  entry(
    'lbRetries',
    'loadBalancer',
    'loadBalancer',
    'Retries',
    'Send a request that failed at a backend to another one.',
    'planned',
  ),

  entry(
    'redis',
    TECH_ROOT,
    'cache',
    'Redis cache',
    'Cache hot reads in memory, in front of the database.',
    'built',
  ),

  entry('search', TECH_ROOT, 'search', 'Search', 'An Elasticsearch cluster for full-text search.', 'built'),

  entry('databases', TECH_ROOT, 'databases', 'Databases', 'Postgres and MySQL clusters.', 'built'),
  entry(
    'dbReplicas',
    'databases',
    'databases',
    'Read replicas',
    'Replicas that stream changes from the primary.',
    'built',
  ),
  entry(
    'dbFailover',
    'dbReplicas',
    'databases',
    'Auto failover',
    'Promote a replica on its own when the primary dies.',
    'planned',
  ),
  entry(
    'dbManaged',
    'dbReplicas',
    'databases',
    'Managed database',
    'A database you buy instead of running it.',
    'planned',
  ),
  entry(
    'dbPooler',
    'databases',
    'databases',
    'Connection pooler',
    'Many app connections over few database ones.',
    'planned',
  ),

  entry('status', TECH_ROOT, 'observability', 'Status', 'Whether each component is up or down.', 'built'),
  entry(
    'metrics',
    'status',
    'observability',
    'Metrics',
    'CPU, memory and requests of each component.',
    'built',
  ),
  entry(
    'latency',
    'metrics',
    'observability',
    'Latency',
    'Latency and waiting lines of each component.',
    'built',
  ),
  entry('tracing', 'latency', 'observability', 'Tracing', 'Follow one request through every hop.', 'planned'),
  entry('alerts', 'metrics', 'observability', 'Alerts', 'Get told when something breaks.', 'planned'),
  entry('runbooks', 'alerts', 'observability', 'Runbooks', 'Automatic reactions to alerts.', 'planned'),

  entry(
    'groups',
    TECH_ROOT,
    'groups',
    'Groups',
    'Show identical components as one stack in the logical view.',
    'upgrade',
  ),
]);

const BY_ID = new Map(TECH_TREE.map((tech) => [tech.id, tech]));
const UPGRADES: ReadonlySet<string> = new Set(
  TECH_TREE.filter((tech) => tech.status === 'upgrade').map((tech) => tech.id),
);

/** What an entry costs, in tech points (D176). */
export function techPrice(id: string): number {
  return BY_ID.get(id)?.price ?? 0;
}

export function techEntry(id: string): TechEntry | undefined {
  return BY_ID.get(id);
}

/** An id the engine can store as unlocked: an upgrade of the tree. */
export function isUpgradeId(id: string): id is UpgradeId {
  return UPGRADES.has(id);
}

type TechView = DeepReadonly<Pick<SimState, 'unlocked'>>;

/** Built entries are unlocked from the start; upgrades once unlocked; planned ones never. */
export function isUnlocked(state: TechView, id: string): boolean {
  const tech = BY_ID.get(id);
  if (!tech) return false;
  if (tech.status === 'built') return true;
  return tech.status === 'upgrade' && state.unlocked.has(id as UpgradeId);
}

/** Whether an upgrade is within reach, its price aside: it is one, it isn't yet, and its parent is (D162). */
export function canUnlock(state: TechView, id: string): Result {
  const tech = BY_ID.get(id);
  if (!tech) return { ok: false, error: 'Unknown upgrade' };
  if (tech.status === 'planned') return { ok: false, error: 'Not available yet' };
  if (isUnlocked(state, id)) return { ok: false, error: 'Already unlocked' };
  if (tech.parent !== null && !isUnlocked(state, tech.parent)) {
    return { ok: false, error: `Unlock ${BY_ID.get(tech.parent)?.name ?? tech.parent} first` };
  }
  return { ok: true };
}

/** Unlock an upgrade at once, for its price in tech points (D176). */
export function unlockTech(state: SimState, id: string): Result {
  const check = canUnlock(state, id);
  if (!check.ok) return check;
  if (!isUpgradeId(id)) return check;
  const price = techPrice(id);
  if (state.techPoints < price) return { ok: false, error: 'Not enough tech points' };
  state.techPoints -= price;
  state.unlocked.add(id);
  markChanged(state);
  return check;
}

/**
 * Take an unlocked upgrade back, with every upgrade after it (D168): a debug aid. What the world
 * already has stays, such as a VM's size. Their price comes back, so they can be tried again.
 */
export function unlearnTech(state: SimState, id: string): Result {
  if (!isUpgradeId(id) || !state.unlocked.has(id)) return { ok: false, error: 'Not an unlocked upgrade' };
  state.unlocked.delete(id);
  state.techPoints += techPrice(id);
  for (const tech of TECH_TREE) if (tech.parent === id) unlearnTech(state, tech.id);
  markChanged(state);
  return { ok: true };
}

/** The tech entry that unlocks a VM size (D164): the first size comes with VMs themselves. */
export function sizeTechId(size: Pick<VmSize, 'family' | 'tier'>): string {
  if (size.family === 'general') return size.tier === 1 ? 'vms' : `vm${size.tier}`;
  return size.family === 'memory' ? `vmMemory${size.tier}` : `vmCompute${size.tier}`;
}

/** Whether a VM can be set to this size: its tech entry is unlocked (D164). */
export function isSizeUnlocked(state: TechView, sizeId: VmSizeId): boolean {
  const size = VM_SIZES.find((option) => option.id === sizeId);
  return size !== undefined && isUnlocked(state, sizeTechId(size));
}

/** How an update or a move goes (D155, D189): the best way unlocked. */
export type RolloutMode = 'stopFirst' | 'installFirst' | 'startFirst';

export function rolloutMode(state: TechView): RolloutMode {
  if (isUnlocked(state, 'rolloutStartFirst')) return 'startFirst';
  if (isUnlocked(state, 'rolloutGraceful')) return 'installFirst';
  return 'stopFirst';
}

function entry(
  id: string,
  parent: string | null,
  theme: TechTheme | null,
  name: string,
  description: string,
  status: TechStatus,
  options: { readonly sameRing?: boolean } = {},
): Draft {
  return { id, parent, theme, name, description, status, ...options };
}

/** An upgrade's price (D176): a VM size's by its family and tier, the others' by id. */
function priceOf(draft: Omit<Draft, 'sameRing'>): number {
  if (draft.status !== 'upgrade') return 0;
  const { prices, sizePrices } = SIM_CONFIG.tech;
  const size = VM_SIZES.find((option) => sizeTechId(option) === draft.id);
  const price = size
    ? sizePrices[size.family][size.tier - 1]
    : (prices as Readonly<Record<string, number>>)[draft.id];
  if (price === undefined) throw new Error(`No price for ${draft.id}`);
  return price;
}

/** Each entry's ring (D165): its parent's, plus one unless it sits on its parent's ring. */
function withTiers(drafts: readonly Draft[]): TechEntry[] {
  const tiers = new Map<string, number>();
  return drafts.map(({ sameRing, ...draft }) => {
    const parentTier = draft.parent === null ? -1 : (tiers.get(draft.parent) ?? 0);
    const tier = draft.parent === null ? 0 : parentTier + (sameRing ? 0 : 1);
    tiers.set(draft.id, tier);
    return { ...draft, tier, price: priceOf(draft) };
  });
}

/**
 * The VM branch (D164): Virtual Machine, then general purpose II to V; from VM II, memory
 * optimized I to IV and compute optimized I to IV. Each tier unlocks the next size.
 */
function sizeEntries(): Draft[] {
  const line = (family: VmSize['family']) => VM_SIZES.filter((size) => size.family === family);
  const general = line('general').filter((size) => size.tier > 1);
  const entries: Draft[] = [];
  const add = (size: VmSize, parent: string) => {
    // General purpose counts the first VM as I; the other lines start at their own first tier.
    const step = size.family === 'general' ? size.tier : size.tier === 1 ? 0 : size.tier;
    entries.push(
      entry(
        sizeTechId(size),
        parent,
        'vms',
        `${FAMILY_NAME[size.family]}${ROMAN[step] ?? ''}`,
        sizeText(size),
        'upgrade',
      ),
    );
  };
  // VM II, then from it the memory optimized line, the general line and the compute optimized
  // line, in that order around the circle, each one ring further out. Compute optimized I starts
  // at 4 vCPU, a way to VM III's vCPUs without VM III.
  const [second, ...rest] = general;
  if (!second) return entries;
  add(second, 'vms');
  for (const family of ['memory', 'general', 'compute'] as const) {
    let parent = sizeTechId(second);
    for (const size of family === 'general' ? rest : line(family)) {
      add(size, parent);
      parent = sizeTechId(size);
    }
  }
  return entries;
}

/** "2 vCPU, 8 GB": a placeholder; the owner writes the descriptions. */
function sizeText(size: VmSize | undefined): string {
  return size ? `${size.vcpus} vCPU, ${size.memoryMb / 1024} GB` : '';
}
