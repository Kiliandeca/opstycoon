import {
  SIM_CONFIG,
  databaseList,
  findNode,
  isSql,
  missingDatabase,
  missingDatabaseError,
  websiteDatabaseLocations,
  websiteRequestRate,
  type NodeId,
  type ReadonlySimNode,
  type ReadonlySimState,
  type Vm,
} from '../../sim';
import { useEffect, useState } from 'react';
import { cx } from '../classNames';
import { nodesOnVm, sortedVms } from '../presenters/vmPresenter';
import { formatBytes, formatRate, formatUsers } from '../presenters/format';
import { appNeedsSentence, appTraitsSentence, presentNode } from '../presenters/nodePresenter';
import { useSimState, useSimulation } from '../simulation/hooks';
import { GroupCard } from './GroupCard';
import styles from './Inspector.module.css';
import { PinButton } from './PinButton';
import { DRAG_HANDLE } from './useDraggableCard';

interface Props {
  readonly selectedNodeId: NodeId | null;
  readonly onClose: () => void;
  /** A pinned card stays open when the selection changes (D061). */
  readonly pinned: boolean;
  readonly onTogglePin: () => void;
}

/**
 * Card with the details and actions of a node. The diagram shows it just right of the node
 * (D018); the player can drag it by its header and pin it (D061). Renders nothing when the node
 * doesn't exist.
 */
export function Inspector({ selectedNodeId, onClose, pinned, onTogglePin }: Props) {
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
      <NodeDetails state={state} node={node} onClose={onClose} pinned={pinned} onTogglePin={onTogglePin} />
    </aside>
  );
}

interface DetailsProps {
  readonly state: ReadonlySimState;
  readonly node: ReadonlySimNode;
  readonly onClose: () => void;
  readonly pinned: boolean;
  readonly onTogglePin: () => void;
}

function NodeDetails({ state, node, onClose, pinned, onTogglePin }: DetailsProps) {
  const simulation = useSimulation();
  const view = presentNode(state, node);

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
        {view.running ? 'Running' : 'Down'}
        {view.badges.filter((b) => b !== 'down').map((badge) => ` · ${badge}`)}
      </p>

      <dl className={styles.metrics}>
        <dt>Served</dt>
        <dd>{formatRate(node.metrics.servedPerSecond)}</dd>
        <dt>Forwarded</dt>
        <dd>{formatRate(node.metrics.forwardedPerSecond)}</dd>
        <dt>Failed</dt>
        <dd className={node.metrics.failedPerSecond > 0 ? styles.danger : undefined}>
          {formatRate(node.metrics.failedPerSecond)}
        </dd>
      </dl>

      {view.host && <HostControl state={state} node={node} host={view.host} />}
      {node.type === 'website' && (
        <section className={styles.section}>
          <h3 className={styles.heading}>Application</h3>
          <p className={styles.muted}>{appNeedsSentence(node.app)}</p>
          <p className={styles.muted}>{appTraitsSentence(node.traits)}</p>
        </section>
      )}
      {node.type === 'website' && <WebsiteDatabaseSection state={state} node={node} />}
      {node.type === 'website' && <UsersControl node={node} />}
      {node.type === 'website' && <TtlControl node={node} />}
      {node.type === 'appServer' && <AppSection state={state} node={node} />}
      {isSql(node) && <ClusterControl key={node.id} node={node} />}
      {isSql(node) && <DatabaseList state={state} node={node} />}
      {node.type === 'loadBalancer' && <BackendList state={state} backends={node.backends} />}

      <div className={styles.actions}>
        {isSql(node) && node.role === 'replica' && (
          <button
            type="button"
            className={styles.button}
            disabled={!view.running}
            title={
              !view.running
                ? 'Repair it first'
                : node.type === 'mysql'
                  ? 'Make this replica the source (STOP REPLICA; RESET REPLICA ALL)'
                  : 'Make this replica the primary (pg_ctl promote)'
            }
            onClick={() => simulation.dispatch({ type: 'promote', nodeId: node.id })}
          >
            Promote
          </button>
        )}
        {node.type !== 'website' && (
          <button
            type="button"
            className={styles.button}
            onClick={() => simulation.dispatch({ type: 'setNodeUp', nodeId: node.id, up: !node.up })}
          >
            {node.up ? 'Kill' : 'Repair'}
          </button>
        )}
        <button
          type="button"
          className={cx(styles.button, styles.dangerButton)}
          onClick={() => simulation.dispatch({ type: 'removeNode', nodeId: node.id })}
        >
          Delete
        </button>
      </div>
    </>
  );
}

/**
 * The VM it runs on (D033). Changing it moves the component, instantly for now (D037): a shortcut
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
      {!host.up ? (
        <p className={styles.danger}>
          {host.name} is down, so {node.label} is too.{' '}
          <button
            type="button"
            className={styles.button}
            onClick={() => simulation.dispatch({ type: 'setVmUp', vmId: host.id, up: true })}
          >
            Repair VM
          </button>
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

/** The website's number of users, which sets its traffic (D019). */
function UsersControl({ node }: { node: WebsiteView }) {
  const simulation = useSimulation();
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Users</h3>
      <input
        type="range"
        className={styles.slider}
        aria-label="Users"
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
      <p className={styles.muted}>
        {formatUsers(node.users)} · about {Math.round(websiteRequestRate(node))} req/s
      </p>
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
      <DnsOutageControl node={node} />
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
    <>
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
    </>
  );
}

type AppServerView = Extract<ReadonlySimNode, { type: 'appServer' }>;

/** The website whose application it runs (D021) and what that application needs (D051). */
function AppSection({ state, node }: { state: ReadonlySimState; node: AppServerView }) {
  const website = node.websiteId === null ? undefined : state.nodes.get(node.websiteId);
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Application</h3>
      {website?.type === 'website' ? (
        <>
          <p className={styles.status}>{website.label}</p>
          <p className={styles.muted}>{appNeedsSentence(website.app)}</p>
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

/** Where the website's database lives and how big it is (D052, D057). */
function WebsiteDatabaseSection({ state, node }: { state: ReadonlySimState; node: WebsiteView }) {
  const locations = websiteDatabaseLocations(state, node.id);
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>Database</h3>
      <p className={styles.status}>
        <code>{node.database.name}</code>
      </p>
      {!node.database.created ? (
        <p className={styles.muted}>
          Not created yet: it will be created on the first cluster its app servers reach.
        </p>
      ) : locations.length === 0 ? (
        <p className={styles.warningText}>Its app servers reach no cluster that holds it.</p>
      ) : (
        locations.map((location) => (
          <p key={location.cluster} className={styles.muted}>
            On cluster {location.cluster} · {formatBytes(location.bytes)}
          </p>
        ))
      )}
    </section>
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
            <li key={id} className={health.healthy ? styles.ok : styles.down}>
              <span>{state.nodes.get(id)?.label ?? id}</span>
              <span>
                {health.healthy ? 'healthy' : 'unhealthy'}
                {health.consecutiveFailures > 0 && ` (${health.consecutiveFailures} failed)`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
