import type { ComponentType, Protocol } from '../../sim';

/** Visual identity of each component type: a short tag and an accent color. */
export const COMPONENT_STYLE: Readonly<Record<ComponentType, { tag: string; accent: string }>> = {
  website: { tag: 'WEB', accent: '#2dd4bf' },
  loadBalancer: { tag: 'LB', accent: '#60a5fa' },
  appServer: { tag: 'APP', accent: '#a3e635' },
  redis: { tag: 'RDS', accent: '#f87171' },
  postgres: { tag: 'PG', accent: '#a78bfa' },
  mysql: { tag: 'MY', accent: '#fb923c' },
};

/** The bottom bar's SQL tile, which offers every SQL engine (D051). */
export const SQL_TILE_STYLE = { tag: 'SQL', accent: '#c084fc' } as const;

export type PortShape = 'circle' | 'square' | 'triangle';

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
};
