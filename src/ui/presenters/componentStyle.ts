import type { ComponentType, Protocol } from '../../sim';

/** Visual identity of each component type: a short tag and an accent color. */
export const COMPONENT_STYLE: Readonly<Record<ComponentType, { tag: string; accent: string }>> = {
  website: { tag: 'WEB', accent: '#2dd4bf' },
  loadBalancer: { tag: 'LB', accent: '#60a5fa' },
  appServer: { tag: 'APP', accent: '#a3e635' },
  /** Redis's logo red (2024 brand). */
  redis: { tag: 'RDS', accent: '#ff4438' },
  /** PostgreSQL's logo blue. */
  postgres: { tag: 'PG', accent: '#336791' },
  mysql: { tag: 'MY', accent: '#fb923c' },
  /** Elastic's yellow, from the Elasticsearch logo. */
  elasticsearch: { tag: 'ES', accent: '#fec514' },
};

/** The bottom bar's Database tile, which offers every data store: SQL engines, Redis, Elasticsearch (D093). */
export const DATABASE_TILE_STYLE = { tag: 'DB', accent: '#c084fc' } as const;

/** Data stores on the Database tile (D093), in its popup's order. */
export const DATABASE_TYPES = ['postgres', 'mysql', 'redis', 'elasticsearch'] as const;

export type PortShape = 'circle' | 'square' | 'triangle';

/**
 * Color of a cluster's lines, the diamond that starts them and the packets on them: SQL replication
 * (D095, D081: Postgres blue, MySQL orange) and Elasticsearch's cluster (D084): each one's accent.
 */
export function replicationColor(engine: 'postgres' | 'mysql' | 'elasticsearch'): string {
  return COMPONENT_STYLE[engine].accent;
}

/**
 * Port shapes are shared by family, not one per protocol (D032): there won't be a shape for every
 * protocol. Within a family, the color tells protocols apart, and wiring still checks the exact
 * protocol. The triangle (D024) is kept for a future family; the diamond is the replication link
 * (D031), drawn apart from ports.
 */
export type PortFamily = 'request' | 'dataStore';

export const FAMILY_SHAPE: Readonly<Record<PortFamily, PortShape>> = {
  request: 'circle',
  dataStore: 'square',
};

/**
 * How each protocol's inputs and outputs look (D023, D032). Colors reuse the accent of the
 * component that speaks the protocol.
 */
export const PROTOCOL_STYLE: Readonly<
  Record<Protocol, { family: PortFamily; shape: PortShape; color: string; label: string }>
> = {
  http: { family: 'request', shape: FAMILY_SHAPE.request, color: '#5b6d99', label: 'HTTP' },
  postgres: {
    family: 'dataStore',
    shape: FAMILY_SHAPE.dataStore,
    color: COMPONENT_STYLE.postgres.accent,
    label: 'Postgres',
  },
  mysql: {
    family: 'dataStore',
    shape: FAMILY_SHAPE.dataStore,
    color: COMPONENT_STYLE.mysql.accent,
    label: 'MySQL',
  },
  redis: {
    family: 'dataStore',
    shape: FAMILY_SHAPE.dataStore,
    color: COMPONENT_STYLE.redis.accent,
    label: 'Redis',
  },
  elasticsearch: {
    family: 'dataStore',
    shape: FAMILY_SHAPE.dataStore,
    color: COMPONENT_STYLE.elasticsearch.accent,
    label: 'Elasticsearch REST API',
  },
};
