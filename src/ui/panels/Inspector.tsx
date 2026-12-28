import {
  SIM_CONFIG,
  databaseList,
  findNode,
  isSql,
  lineDetails,
  missingDatabase,
  missingDatabaseError,
  searchClusterView,
  searchNodeRole,
  shardCopiesOn,
  websiteRequestRate,
  canPromote,
  type IndexHealth,
  type NodeId,
  type ReadonlySimNode,
  type ReadonlySimState,
  type Vm,
  type VmId,
} from '../../sim';
import { Fragment, useEffect, useState } from 'react';
import { cx } from '../classNames';
import { nodesOnVm, sortedVms } from '../presenters/vmPresenter';
import { formatBytes, formatRate, formatUsers } from '../presenters/format';
import { latencySummary, latestLatencySample } from '../presenters/latencyPresenter';
import { formatLine, LINE_LABEL } from '../presenters/linePresenter';
import { presentIncome } from '../presenters/moneyPresenter';
import { milestoneText, websitePointsText } from '../presenters/techPointsPresenter';
import { formatVersion, presentCd, presentReleases } from '../presenters/releasePresenter';
import { presentUserTrend } from '../presenters/usersPresenter';
import { appProfile, appRequirements, presentNode, showsForwarded } from '../presenters/nodePresenter';
import { useDebugActions } from '../displaySettings';
import { useSimState, useSimulation } from '../simulation/hooks';
import { CardTabs, type CardTab } from './CardTabs';
import { ComponentUsage } from './ComponentUsage';
import { SoftwareSection } from './SoftwareSection';
import { UpdateButton } from './UpdateButton';
import { CpuPressureNotice } from './CpuPressureNotice';
import { GroupCard } from './GroupCard';
import { autoRebootSeconds, vmTransition } from '../presenters/startPresenter';
import styles from './Inspector.module.css';
import { PinButton } from './PinButton';
import { DRAG_HANDLE } from './useDraggableCard';
import { RestartActionButton } from './RestartActionButton';
import { KillButton } from './KillButton';
import { LatencyGraphs } from './LatencyGraphs';
import { RangeSelector } from './RangeSelector';
import { UsersGraph } from './UsersGraph';

interface Props {
  readonly selectedNodeId: NodeId | null;
  readonly onClose: () => void;
  /** A pinned card stays open when the selection changes (D061). */
  readonly pinned: boolean;
  readonly onTogglePin: () => void;
  /** Opens a VM's card in the infrastructure view, from a CPU pressure notice (D152). */
  readonly onOpenVm?: (vmId: VmId) => void;
}

/**
 * Card with the details and actions of a node. The diagram shows it just right of the node
 * (D018); the player can drag it by its header and pin it (D061). Renders nothing when the node
 * doesn't exist.
 */
export function Inspector({ selectedNodeId, onClose, pinned, onTogglePin, onOpenVm }: Props) {
  const state = useSimState();
  const node = findNode(state, selectedNodeId);
  const group = selectedNodeId === null ? undefined : state.groups.get(selectedNodeId);
  if (group) {
    return (
      <aside className={styles.inspector} aria-label="Inspector">
        <GroupCard state={state} group={group} onClose={onClose} pinned={pinned} onTogglePin={onTogglePin} />
      </aside>
    );
  }
  if (!node) return null;

  return (
    <aside className={styles.inspector} aria-label="Inspector">
      <NodeDetails
        key={node.id}
        state={state}
        node={node}
        onClose={onClose}
        pinned={pinned}
        onTogglePin={onTogglePin}
        onOpenVm={onOpenVm}
      />
    </aside>
  );
}

interface DetailsProps {
  readonly state: ReadonlySimState;
  readonly node: ReadonlySimNode;
  readonly onClose: () => void;
  readonly pinned: boolean;
  readonly onTogglePin: () => void;
  readonly onOpenVm?: (vmId: VmId) => void;
}

type WebsiteTab = 'overview' | 'usage' | 'dns';

const WEBSITE_TABS: readonly CardTab<WebsiteTab>[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'usage', label: 'Metrics' },
  { id: 'dns', label: 'DNS' },
];

/** An Elasticsearch card (D112): this node's own details, or its whole cluster's. */
type SearchTab = 'node' | 'cluster' | 'usage';

const SEARCH_TABS: readonly CardTab<SearchTab>[] = [
  { id: 'node', label: 'Node' },
  { id: 'cluster', label: 'Cluster' },
  { id: 'usage', label: 'Metrics' },
];

/** Any other component's card (D124): what it is and does, and what it uses. */
type ComponentTab = 'overview' | 'usage';

const COMPONENT_TABS: readonly CardTab<ComponentTab>[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'usage', label: 'Metrics' },
];

function NodeDetails({ state, node, onClose, pinned, onTogglePin, onOpenVm }: DetailsProps) {
  const simulation = useSimulation();
  const view = presentNode(state, node);
  const promotion = canPromote(state, node.id);
  const [websiteTab, setWebsiteTab] = useState<WebsiteTab>('overview');
  const [searchTab, setSearchTab] = useState<SearchTab>('node');
  const [componentTab, setComponentTab] = useState<ComponentTab>('overview');

  const metrics = (
    <dl className={styles.metrics}>
      {/* A website shows only the requests its users send (D143). */}
      {node.type === 'website' ? (
        <>
          <dt>Requests</dt>
          <dd>{formatRate(node.metrics.forwardedPerSecond)}</dd>
        </>
      ) : (
        <>
          <dt>Served</dt>
          <dd>{formatRate(node.metrics.servedPerSecond)}</dd>
        </>
      )}
      {showsForwarded(node.type) && (
        <>
          <dt>Forwarded</dt>
          <dd>{formatRate(node.metrics.forwardedPerSecond)}</dd>
        </>
      )}
      <dt>Failed</dt>
      <dd className={node.metrics.failedPerSecond > 0 ? styles.danger : undefined}>
        {formatRate(node.metrics.failedPerSecond)}
      </dd>
      {/* Its served requests' p50 and p95 over the last 10 s (D101). */}
      {node.type === 'website' && (
        <>
          <dt>Latency</dt>
          <dd>{latencySummary(latestLatencySample(state, node.id))}</dd>
        </>
      )}
      {/* Its waiting line (D130), or Elasticsearch's two, against their limits (D133). */}
      {lineDetails(state, node.id).map((line) => (
        <Fragment key={line.pool}>
          <dt>{LINE_LABEL[line.pool]}</dt>
          <dd>{formatLine(line)}</dd>
        </Fragment>
      ))}
    </dl>
  );

  return (
    <>
      <header className={styles.header} {...DRAG_HANDLE}>
        <h2 className={styles.heading}>{view.typeName}</h2>
        <div className={styles.headerButtons}>
          <PinButton pinned={pinned} onToggle={onTogglePin} />
          <button type="button" className={styles.close} aria-label="Close inspector" onClick={onClose}>
            ×
          </button>
        </div>
      </header>
      <p className={styles.title}>{view.title}</p>
      <p className={cx(styles.status, styles[view.tone])}>
        {view.running ? 'Running' : (view.startLabel ?? (node.stopped ? 'Stopped' : 'Down'))}
        {view.badges
          .filter((b) => b !== 'down' && b !== 'stopped' && b !== view.startLabel?.toLowerCase())
          .map((badge) => ` · ${badge}`)}
      </p>

      {node.type === 'website' ? (
        <CardTabs tabs={WEBSITE_TABS} active={websiteTab} onChange={setWebsiteTab}>
          {websiteTab === 'overview' ? (
            <>
              {metrics}
              <ReleasesSection state={state} node={node} />
              <ProfileSection node={node} />
              <UsersControl node={node} />
            </>
          ) : websiteTab === 'usage' ? (
            <>
              <RangeSelector />
              <UsersGraph state={state} website={node} />
              <LatencyGraphs state={state} nodeId={node.id} />
            </>
          ) : (
            <>
              <TtlControl node={node} />
              <DnsOutageControl node={node} />
            </>
          )}
        </CardTabs>
      ) : node.type === 'elasticsearch' ? (
        <CardTabs tabs={SEARCH_TABS} active={searchTab} onChange={setSearchTab}>
          {searchTab === 'node' ? (
            <>
              {metrics}
              <CpuPressureNotice state={state} nodeId={node.id} onOpenVm={onOpenVm} />
              {view.host && <HostControl state={state} node={node} host={view.host} />}
              <SoftwareSection state={state} node={node} />
              <SearchNodeSection state={state} nodeId={node.id} />
              <ShardList state={state} nodeId={node.id} />
            </>
          ) : searchTab === 'cluster' ? (
            <>
              <SearchClusterSection state={state} nodeId={node.id} />
              <IndexList state={state} nodeId={node.id} />
            </>
          ) : (
            <ComponentUsage state={state} nodeId={node.id} onOpenVm={onOpenVm} />
          )}
        </CardTabs>
      ) : (
        <CardTabs tabs={COMPONENT_TABS} active={componentTab} onChange={setComponentTab}>
          {componentTab === 'usage' ? (
            <ComponentUsage state={state} nodeId={node.id} onOpenVm={onOpenVm} />
          ) : (
            <>
              {metrics}
              <CpuPressureNotice state={state} nodeId={node.id} onOpenVm={onOpenVm} />
              {view.host && <HostControl state={state} node={node} host={view.host} />}
              <SoftwareSection state={state} node={node} />
              {node.type === 'appServer' && <AppSection state={state} node={node} />}
              {isSql(node) && <ClusterControl key={node.id} node={node} />}
              {isSql(node) && <DatabaseList state={state} node={node} />}
              {node.type === 'loadBalancer' && <BackendList state={state} backends={node.backends} />}
            </>
          )}
        </CardTabs>
      )}

      <div className={styles.actions}>
        <UpdateButton className={styles.button} node={node} />
        {isSql(node) && node.role === 'replica' && (
          <button
            type="button"
            className={styles.button}
            disabled={!promotion.ok}
            title={
              !promotion.ok
                ? promotion.error
                : node.type === 'mysql'
                  ? 'Make this replica the source (STOP REPLICA; RESET REPLICA ALL)'
                  : 'Make this replica the primary (pg_ctl promote)'
            }
            onClick={() => simulation.dispatch({ type: 'promote', nodeId: node.id })}
          >
            Promote
          </button>
        )}
        {node.type !== 'website' &&
          (node.up ? (
            <button
              type="button"
              className={styles.button}
              disabled={
                node.draining !== undefined && ['stop', 'remove', 'vm'].includes(node.draining.then.kind)
              }
              title="It stays down until you start it"
              onClick={() => simulation.dispatch({ type: 'stopNode', nodeId: node.id })}
            >
              Stop
            </button>
          ) : (
            <RestartActionButton
              className={styles.button}
              target={{ kind: 'node', id: node.id }}
              label={node.stopped ? 'Start' : 'Restart'}
            />
          ))}
        <button
          type="button"
          className={cx(styles.button, styles.dangerButton)}
          onClick={() => simulation.dispatch({ type: 'removeNode', nodeId: node.id })}
        >
          Delete
        </button>
        {node.type !== 'website' && node.up && (
          <KillButton command={{ type: 'setNodeUp', nodeId: node.id, up: false }} />
        )}
      </div>
    </>
  );
}

/**
 * The VM it runs on (D033). Changing it moves the component (D155, D189): a shortcut
 * for dragging it to another VM in the infrastructure view (D036).
 */
function HostControl({
  state,
  node,
  host,
}: {
  state: ReadonlySimState;
  node: ReadonlySimNode;
  host: Readonly<Vm>;
}) {
  const simulation = useSimulation();
  const others = nodesOnVm(state, host.id)
    .filter((other) => other.id !== node.id)
    .map((other) => other.label);
  const rebootsIn = autoRebootSeconds(host);
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Host</h3>
      <select
        className={styles.textInput}
        aria-label="Host VM"
        value={host.id}
        onChange={(event) => {
          simulation.dispatch({ type: 'setHost', nodeId: node.id, vmId: event.currentTarget.value });
        }}
      >
        {sortedVms(state).map((vm) => (
          <option key={vm.id} value={vm.id}>
            {vm.name}
            {vm.up ? '' : ' (down)'}
          </option>
        ))}
      </select>
      {host.booting || host.stopping ? (
        <p className={styles.muted}>
          {host.name} is {host.stopping ? 'stopping for a resize' : vmTransition(host)}: {node.label} starts
          once it's up.
        </p>
      ) : !host.up ? (
        <p className={styles.danger}>
          {host.name} {host.stopped ? 'is stopped' : host.failed ? 'failed' : 'is down'}, so {node.label} is
          down too.
          {rebootsIn !== null && ` It reboots on its own in ${rebootsIn}s.`}{' '}
          <RestartActionButton
            className={styles.button}
            target={{ kind: 'vm', id: host.id }}
            label={host.stopped ? 'Start VM' : 'Reboot VM'}
          />
        </p>
      ) : (
        <p className={styles.muted}>
          {others.length ? `Shares ${host.name} with ${others.join(', ')}.` : `Alone on ${host.name}.`}
        </p>
      )}
    </section>
  );
}

type WebsiteView = Extract<ReadonlySimNode, { type: 'website' }>;

/** Whether its app mostly reads or writes, and what that means (D057, D058). */
function ProfileSection({ node }: { node: WebsiteView }) {
  const profile = appProfile(node.traits);
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Profile</h3>
      <p className={styles.status}>{profile.kind}</p>
      <p className={styles.muted}>{profile.explanation}</p>
    </section>
  );
}

/** Its developers' latest release and which servers run it (D185). */
function ReleasesSection({ state, node }: { state: ReadonlySimState; node: WebsiteView }) {
  const simulation = useSimulation();
  const releases = presentReleases(state, node);
  const cd = presentCd(state, node);
  const debug = useDebugActions();
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Latest release</h3>
      <p className={styles.status}>
        <span className={styles.version}>{releases.latest}</span>
      </p>
      <p className={styles.muted}>{releases.running}</p>
      {releases.warning && <p className={styles.warningText}>{releases.warning}</p>}
      {cd && (
        <>
          <label className={styles.switchRow} title="Update its app servers one at a time at each release">
            <input
              type="checkbox"
              role="switch"
              className={styles.switch}
              checked={cd.on}
              onChange={(event) =>
                simulation.dispatch({
                  type: 'setAutoUpdate',
                  nodeId: node.id,
                  on: event.currentTarget.checked,
                })
              }
            />
            Continuous deployment
          </label>
          {cd.status && <p className={cd.paused ? styles.warningText : styles.muted}>{cd.status}</p>}
          {cd.outage && <p className={styles.warningText}>{cd.outage}</p>}
        </>
      )}
      {/* A debug aid (D187), not in production builds. */}
      {debug && (
        <button
          type="button"
          className={styles.debugButton}
          title="Its developers publish their next version now"
          onClick={() => simulation.dispatch({ type: 'publishRelease', nodeId: node.id })}
        >
          New release (debug)
        </button>
      )}
    </section>
  );
}

/** The website's users, which set its traffic (D019), and whether they come or go (D182). */
function UsersControl({ node }: { node: WebsiteView }) {
  const simulation = useSimulation();
  const debug = useDebugActions();
  const trend = presentUserTrend(simulation.getState(), node);
  const milestone = milestoneText(node);
  const earned = websitePointsText(simulation.getState(), node);
  const income = presentIncome(simulation.getState(), node);
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Users</h3>
      <p className={styles.muted}>
        {formatUsers(node.users)} · about {Math.round(websiteRequestRate(node))} req/s
      </p>
      <p className={trend.losing ? styles.warningText : styles.muted}>{trend.text}</p>
      <p className={styles.muted}>
        {income.earned} · {income.reason}
      </p>
      {earned && <p className={styles.muted}>{earned}</p>}
      {milestone && <p className={styles.muted}>{milestone}</p>}
      {/* A debug aid (D183), not in production builds: users come and go on their own. */}
      {debug && (
        <label className={styles.debug}>
          Set users (debug)
          <input
            type="range"
            className={styles.slider}
            aria-label="Set users (debug)"
            min={0}
            max={SIM_CONFIG.website.maxUsers}
            step={100}
            value={node.users}
            onChange={(event) =>
              simulation.dispatch({
                type: 'setWebsiteUsers',
                nodeId: node.id,
                users: Number(event.currentTarget.value),
              })
            }
          />
        </label>
      )}
    </section>
  );
}

/**
 * The website's DNS TTL, one of the presets (D044, D045). A change reaches each group of users at
 * its next cache refresh, and DNS time runs faster than the rest of the simulation.
 */
function TtlControl({ node }: { node: WebsiteView }) {
  const simulation = useSimulation();
  const presets: readonly number[] = SIM_CONFIG.dns.ttlPresets;
  const index = Math.max(0, presets.indexOf(node.ttlSeconds));
  const scale = SIM_CONFIG.dns.timeScale;
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>DNS TTL</h3>
      <input
        type="range"
        className={styles.slider}
        aria-label="DNS TTL"
        aria-valuetext={`${node.ttlSeconds} seconds`}
        min={0}
        max={presets.length - 1}
        step={1}
        value={index}
        onChange={(event) => {
          const ttlSeconds = presets[Number(event.currentTarget.value)];
          if (ttlSeconds !== undefined)
            simulation.dispatch({ type: 'setWebsiteTtl', nodeId: node.id, ttlSeconds });
        }}
      />
      <p className={styles.muted}>
        {node.ttlSeconds} s · DNS time runs {scale}× faster: record changes take up to{' '}
        {node.ttlSeconds / scale} s here
      </p>
    </section>
  );
}

/**
 * Start a DNS provider outage (D042, D043): it lasts a fixed time and ends on its own. Users whose
 * resolver still caches the records keep coming; the others can't resolve the name.
 */
function DnsOutageControl({ node }: { node: WebsiteView }) {
  const simulation = useSimulation();
  const down = node.dnsOutageRemaining > 0;
  const scale = SIM_CONFIG.dns.timeScale;
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>DNS provider</h3>
      <button
        type="button"
        className={cx(styles.button, styles.dangerButton)}
        disabled={down}
        onClick={() => simulation.dispatch({ type: 'startDnsOutage', nodeId: node.id })}
      >
        {down ? 'DNS provider down' : 'DNS provider outage'}
      </button>
      <p className={down ? styles.warningText : styles.muted}>
        {down
          ? `Back in ${Math.ceil(node.dnsOutageRemaining)} s (${Math.ceil(node.dnsOutageRemaining / scale)} s here). Users whose cache expires can't resolve ${node.label}.`
          : `Lasts ${SIM_CONFIG.dns.outageSeconds} s (${SIM_CONFIG.dns.outageSeconds / scale} s here) and ends on its own.`}
      </p>
    </section>
  );
}

type AppServerView = Extract<ReadonlySimNode, { type: 'appServer' }>;

/**
 * The website whose application it runs (D021), and each need of that application (D051) with
 * whether this server's wires meet it. Optional needs (a Redis cache) say so.
 */
function AppSection({ state, node }: { state: ReadonlySimState; node: AppServerView }) {
  const website = node.websiteId === null ? undefined : state.nodes.get(node.websiteId);
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Application</h3>
      {website?.type === 'website' ? (
        <>
          <p className={styles.status}>
            {website.label}{' '}
            <span className={styles.version}>{formatVersion(node.websiteId, node.release)}</span>
          </p>
          <h3 className={styles.heading}>Requirements</h3>
          <ul className={styles.requirements}>
            {appRequirements(state, node.id).map((requirement) => (
              <li key={requirement.name}>
                <span
                  className={cx(
                    styles.requirementMark,
                    requirement.met ? styles.ok : requirement.required ? styles.danger : styles.muted,
                  )}
                  aria-label={requirement.met ? 'Met' : 'Not met'}
                >
                  {requirement.met ? '✓' : requirement.required ? '✕' : '–'}
                </span>
                <span className={styles.requirementText}>
                  <span>
                    {requirement.name}
                    <span className={styles.muted}>
                      {requirement.required ? ' · required' : ' · optional'}
                    </span>
                  </span>
                  <span className={requirement.met || !requirement.required ? styles.muted : styles.danger}>
                    {requirement.detail}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <MissingDatabaseWarning state={state} appId={node.id} />
        </>
      ) : (
        <p className={styles.warningText}>None: its website was deleted, so it serves no traffic</p>
      )}
    </section>
  );
}

/**
 * Its website's database is on another cluster (D052): every query fails with the engine's real
 * error, because the data isn't there.
 */
function MissingDatabaseWarning({ state, appId }: { state: ReadonlySimState; appId: NodeId }) {
  const missing = missingDatabase(state, appId);
  if (!missing) return null;
  return (
    <>
      <p className={styles.danger}>
        Cluster {missing.cluster} doesn't have database {missing.name}: it lives on another cluster.
      </p>
      <code className={styles.errorLine}>{missingDatabaseError(missing.engine, missing.name)}</code>
    </>
  );
}

type SqlView = Extract<ReadonlySimNode, { type: 'postgres' | 'mysql' }>;

/**
 * The logical databases this node stores (D053, D054): the engine's built-in ones greyed out (D055),
 * then one per website, with its size. Read-only for now (D056).
 */
function DatabaseList({ state, node }: { state: ReadonlySimState; node: SqlView }) {
  const entries = databaseList(state, node.id);
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Databases</h3>
      <ul className={styles.databases}>
        {entries.map((entry) => (
          <li key={entry.name} className={entry.system ? styles.systemDatabase : undefined}>
            <span className={styles.databaseName}>
              <code>{entry.name}</code>
              {!entry.system && (
                <span className={styles.muted}>
                  {entry.websiteLabel ?? 'deleted website'}
                  {entry.websiteLabel !== null && !entry.inUse && ' · not in use'}
                </span>
              )}
            </span>
            <span className={styles.databaseSize}>
              {entry.bytes === null ? 'system' : formatBytes(entry.bytes)}
            </span>
          </li>
        ))}
      </ul>
      <p className={styles.muted}>Data grows {SIM_CONFIG.data.timeScale}× faster than real time.</p>
    </section>
  );
}

/** The node's cluster and its name. Membership comes from replication links; the name can be edited (D031). */
function ClusterControl({ node }: { node: SqlView }) {
  const simulation = useSimulation();
  const [draft, setDraft] = useState(node.cluster);
  const [error, setError] = useState<string | null>(null);

  // Follow changes made elsewhere (e.g. linking to another cluster).
  useEffect(() => setDraft(node.cluster), [node.cluster]);

  const apply = () => {
    const result = simulation.dispatch({ type: 'renameCluster', nodeId: node.id, name: draft });
    setError(result.ok ? null : result.error);
    if (!result.ok) setDraft(node.cluster);
  };

  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Cluster</h3>
      <input
        className={styles.textInput}
        aria-label="Cluster name"
        value={draft}
        spellCheck={false}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={apply}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setDraft(node.cluster);
            setError(null);
          }
        }}
      />
      <p className={error ? styles.danger : styles.muted}>
        {error ??
          `Drag the ◆ on the right of a node onto another ${node.type === 'mysql' ? 'MySQL' : 'Postgres'} to make it a replica. Delete a dashed line to detach a replica. Type to rename the cluster.`}
      </p>
    </section>
  );
}

const HEALTH_CLASS: Readonly<Record<IndexHealth, string | undefined>> = {
  green: styles.ok,
  yellow: styles.warning,
  red: styles.danger,
};

/**
 * The node's Elasticsearch cluster (D084, D085): its health, its elected master, and this node's
 * place in the voting configuration.
 */
function SearchClusterSection({ state, nodeId }: { state: ReadonlySimState; nodeId: NodeId }) {
  const cluster = searchClusterView(state, nodeId);
  if (!cluster) return null;
  const voters = cluster.votingConfig.length;
  const quorum = Math.floor(voters / 2) + 1;
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Cluster</h3>
      <p className={styles.status}>
        <code>{cluster.name}</code> · <span className={HEALTH_CLASS[cluster.health]}>{cluster.health}</span>
      </p>
      <p className={cluster.master === null ? styles.danger : styles.muted}>
        {cluster.master === null
          ? `No master: fewer than ${quorum} of its ${voters} voters are up. Indexing is rejected; searches still answer.`
          : `Master: ${cluster.masterLabel ?? cluster.master}. ${voters} ${voters === 1 ? 'node votes' : 'nodes vote'}; a master needs ${quorum}.`}
      </p>
      <p className={styles.muted}>
        Drag the ◆ on the right of a node onto another Elasticsearch node to make it join. Delete a dashed
        line to make a node leave.
      </p>
    </section>
  );
}

/** This node's place in its cluster (D112, Node tab): master, voter, or waiting to join. */
function SearchNodeSection({ state, nodeId }: { state: ReadonlySimState; nodeId: NodeId }) {
  const cluster = searchClusterView(state, nodeId);
  if (!cluster) return null;
  const role =
    cluster.master === nodeId
      ? 'Elected master: it holds the cluster state and decides where every copy goes.'
      : !cluster.members.includes(nodeId)
        ? cluster.master === null
          ? 'Waiting to join: the cluster has no master to accept it.'
          : 'Not in the cluster right now.'
        : cluster.votingConfig.includes(nodeId)
          ? 'Votes for the master.'
          : 'Not voting: the number of voters is kept odd.';
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>In the cluster</h3>
      <p className={styles.status}>
        <code>{cluster.name}</code> · <span className={HEALTH_CLASS[cluster.health]}>{cluster.health}</span>
      </p>
      <p className={styles.muted}>{role}</p>
    </section>
  );
}

/** The shard copies this node holds (D086): primary (P) or replica (R), and recovery progress. */
function ShardList({ state, nodeId }: { state: ReadonlySimState; nodeId: NodeId }) {
  const copies = shardCopiesOn(state, nodeId);
  const joined = searchNodeRole(state, nodeId)?.joined ?? false;
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Shards on this node</h3>
      {copies.length === 0 ? (
        <p className={styles.muted}>
          {joined
            ? 'None yet: indices are created when an app first uses them.'
            : 'None: it is not in the cluster. Back within a minute, it gets its copies back.'}
        </p>
      ) : (
        <ul className={styles.databases}>
          {copies.map((copy) => (
            <li key={copy.index}>
              <span className={styles.databaseName}>
                <code>
                  {copy.index} {copy.primary ? 'P' : 'R'}
                </code>
                <span className={copy.state === 'initializing' ? styles.warningText : styles.muted}>
                  {copy.primary ? 'primary' : 'replica'}
                  {copy.state === 'initializing' && ` · initializing ${Math.floor(copy.progress * 100)}%`}
                </span>
              </span>
              <span className={styles.databaseSize}>{formatBytes(copy.bytes)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The cluster's indices (D086, D087): health, size and number of replicas, which the player can
 * change. Copies with nowhere to go are unassigned; replicas lost with a node wait for it first.
 */
function IndexList({ state, nodeId }: { state: ReadonlySimState; nodeId: NodeId }) {
  const simulation = useSimulation();
  const cluster = searchClusterView(state, nodeId);
  if (!cluster || cluster.indices.length === 0) return null;
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Indices</h3>
      <ul className={styles.databases}>
        {cluster.indices.map((index) => (
          <li key={index.name}>
            <span className={styles.databaseName}>
              <code>{index.name}</code>
              <span className={styles.muted}>
                <span className={HEALTH_CLASS[index.health]}>{index.health}</span> ·{' '}
                {formatBytes(index.bytes)}
                {index.unassigned > 0 &&
                  ` · ${index.unassigned} unassigned${index.delayed ? ' (waiting for its node, 1 min)' : ''}`}
              </span>
            </span>
            <ReplicasStepper
              index={index.name}
              replicas={index.replicas}
              disabled={cluster.master === null}
              onChange={(replicas) =>
                simulation.dispatch({ type: 'setIndexReplicas', nodeId, index: index.name, replicas })
              }
            />
          </li>
        ))}
      </ul>
      <p className={styles.muted}>
        Green: every copy in place. Yellow: a replica is missing. Red: no primary, its requests fail.
      </p>
    </section>
  );
}

/** An index's `number_of_replicas`: − and + around the number, 0 to the maximum (D086). */
function ReplicasStepper({
  index,
  replicas,
  disabled,
  onChange,
}: {
  index: string;
  replicas: number;
  disabled: boolean;
  onChange: (replicas: number) => void;
}) {
  const max = SIM_CONFIG.search.maxReplicas;
  const title = disabled ? 'The cluster has no master: settings cannot change' : 'index.number_of_replicas';
  return (
    <span className={styles.stepper} role="group" aria-label={`Replicas of ${index}`} title={title}>
      <button
        type="button"
        className={styles.stepButton}
        aria-label={`One fewer replica of ${index}`}
        disabled={disabled || replicas <= 0}
        onClick={() => onChange(replicas - 1)}
      >
        −
      </button>
      <span className={styles.stepValue} aria-live="polite">
        {replicas} {replicas === 1 ? 'replica' : 'replicas'}
      </span>
      <button
        type="button"
        className={styles.stepButton}
        aria-label={`One more replica of ${index}`}
        disabled={disabled || replicas >= max}
        onClick={() => onChange(replicas + 1)}
      >
        +
      </button>
    </span>
  );
}

type Backends = Extract<ReadonlySimNode, { type: 'loadBalancer' }>['backends'];

function BackendList({ state, backends }: { state: ReadonlySimState; backends: Backends }) {
  const entries = Object.entries(backends);
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Health checks</h3>
      {entries.length === 0 ? (
        <p className={styles.muted}>No backends wired.</p>
      ) : (
        <ul className={styles.backends}>
          {entries.map(([id, health]) => (
            <li
              key={id}
              className={
                state.nodes.get(id)?.drained ? styles.starting : health.healthy ? styles.ok : styles.down
              }
            >
              <span>{state.nodes.get(id)?.label ?? id}</span>
              <span>
                {state.nodes.get(id)?.drained ? 'out' : health.healthy ? 'healthy' : 'unhealthy'}
                {health.consecutiveFailures > 0 && ` (${health.consecutiveFailures} failed)`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
