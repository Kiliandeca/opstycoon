import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { COMPONENT_TYPES, getDefinition, lbLayerName, type ReadonlySimState } from '../../sim';
import { startComponentDrag, type ComponentDrag } from '../dragAndDrop';
import { COMPONENT_STYLE, DATABASE_TILE_STYLE, DATABASE_TYPES } from '../presenters/componentStyle';
import { appNeedsText } from '../presenters/nodePresenter';
import { useSimState } from '../simulation/hooks';
import styles from './Palette.module.css';

/** How long the "drag it" tip stays after a click (D049). */
const TIP_MS = 2000;

/** One thing a tile can place. */
interface Choice {
  readonly key: string;
  readonly drag: ComponentDrag;
  readonly name: string;
  readonly tooltip: string;
}

/** Tag and accent of what a choice places. */
const styleOf = (choice: Choice) => COMPONENT_STYLE[choice.drag.componentType];

/**
 * A tile of the bar. With one choice it is dragged directly; with several, clicking it opens a
 * popup above it, and the choice is dragged from there (D047).
 */
interface Tile {
  readonly key: string;
  readonly tag: string;
  readonly accent: string;
  readonly name: string;
  readonly tooltip: string;
  readonly choices: readonly Choice[];
}

/**
 * The tiles to show, one per component type. App servers have a choice per website (D021); without
 * a website there is no app server tile. Load balancers have a choice per layer (D047). Every data
 * store (Postgres, MySQL, Redis, Elasticsearch) is a choice of one Database tile (D093).
 */
function tilesFor(state: ReadonlySimState): Tile[] {
  const tiles: Tile[] = [];
  for (const componentType of COMPONENT_TYPES) {
    // On the Database tile, with Postgres (D093).
    if (componentType !== 'postgres' && (DATABASE_TYPES as readonly string[]).includes(componentType))
      continue;
    const definition = getDefinition(componentType);
    let style: { tag: string; accent: string } = COMPONENT_STYLE[componentType];
    const single = (name: string): Choice => ({
      key: componentType,
      drag: { componentType },
      name,
      tooltip: `${definition.displayName}: ${definition.description}`,
    });
    let choices: Choice[];
    let name: string = definition.displayName;
    if (componentType === 'website') {
      name = 'New website';
      choices = [single(name)];
    } else if (componentType === 'loadBalancer') {
      choices = ([4, 7] as const).map((layer) => ({
        key: `loadBalancer:${layer}`,
        drag: { componentType, layer },
        name: `Layer ${layer}`,
        tooltip:
          layer === 7
            ? `${lbLayerName(7)}: reads HTTP and routes each request to the app servers of its website (Host), like nginx or AWS ALB. Can sit in front of other load balancers.`
            : `${lbLayerName(4)}: forwards TCP connections without reading them, like AWS NLB or HAProxy mode tcp. Can't route by website. Can sit in front of other load balancers.`,
      }));
    } else if (componentType === 'appServer') {
      choices = [];
      for (const node of state.nodes.values()) {
        if (node.type !== 'website') continue;
        choices.push({
          key: `appServer:${node.id}`,
          drag: { componentType, websiteId: node.id },
          name: node.label,
          tooltip: `App server running ${node.label} (${appNeedsText(node.app)}): ${definition.description}`,
        });
      }
      if (choices.length === 0) continue;
      if (choices.length === 1 && choices[0]) name = choices[0].name;
    } else if (componentType === 'postgres') {
      name = 'Database';
      style = DATABASE_TILE_STYLE;
      choices = DATABASE_TYPES.map((type) => {
        const typeDefinition = getDefinition(type);
        return {
          key: type,
          drag: { componentType: type },
          // A soft hyphen lets a long name wrap as "Elastic-" / "search" instead of mid-letter.
          name: type === 'elasticsearch' ? 'Elastic\u00adsearch' : typeDefinition.displayName,
          tooltip: `${typeDefinition.displayName}: ${typeDefinition.description}`,
        };
      });
    } else {
      choices = [single(name)];
    }
    const tooltip =
      choices.length === 1 && choices[0]
        ? choices[0].tooltip
        : `${name}: click to pick which one, then drag it`;
    tiles.push({ key: componentType, ...style, name, tooltip, choices });
  }
  return tiles;
}

/** Let a long domain wrap before its extension ("metroleaf" / ".app") rather than mid-word. */
function withDomainBreak(name: string): ReactNode {
  const dot = name.indexOf('.');
  if (dot <= 0) return name;
  return (
    <>
      {name.slice(0, dot)}
      <wbr />
      {name.slice(dot)}
    </>
  );
}

/**
 * Floating bar of component tiles at the bottom of the diagram (D015).
 * Drag a tile onto the diagram to add the component. Everything is free in the sandbox (D007).
 */
export function Palette() {
  const tiles = tilesFor(useSimState());
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [tipKey, setTipKey] = useState<string | null>(null);
  const barRef = useRef<HTMLUListElement>(null);

  // A click without a drag shows a short "drag it" tip on what was clicked (D049).
  useEffect(() => {
    if (tipKey === null) return;
    const timer = setTimeout(() => setTipKey(null), TIP_MS);
    return () => clearTimeout(timer);
  }, [tipKey]);
  const tip = (key: string) =>
    tipKey === key ? <span className={styles.tip}>Drag it onto the diagram</span> : null;

  // Close the popup on Escape or a click anywhere outside the bar.
  useEffect(() => {
    if (openKey === null) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!barRef.current?.contains(event.target as Node)) setOpenKey(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenKey(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openKey]);

  // A tile that no longer has several choices (e.g. a website was deleted) closes its popup.
  const open = tiles.find((tile) => tile.key === openKey && tile.choices.length > 1);

  return (
    <ul ref={barRef} className={styles.palette} aria-label="Components: drag onto the diagram">
      {tiles.map((tile) => {
        const { tag, accent } = tile;
        const style = { '--accent': accent } as CSSProperties;
        const [only] = tile.choices;
        if (tile.choices.length === 1 && only) {
          return (
            <li
              key={tile.key}
              className={styles.tile}
              style={style}
              draggable
              onDragStart={(event) => {
                setTipKey(null);
                startComponentDrag(event, only.drag);
              }}
              onClick={() => setTipKey(tile.key)}
              title={tile.tooltip}
            >
              <span className={styles.tag}>{tag}</span>
              <span className={styles.name}>{withDomainBreak(tile.name)}</span>
              {tip(tile.key)}
            </li>
          );
        }
        const isOpen = open?.key === tile.key;
        return (
          <li
            key={tile.key}
            className={styles.tile}
            style={{ ...style, cursor: 'pointer' }}
            title={tile.tooltip}
            // Dragging it can't place anything yet: open the choices instead, to drag one (D049).
            draggable
            onDragStart={(event) => {
              if (event.target !== event.currentTarget) return;
              event.preventDefault();
              setOpenKey(tile.key);
            }}
          >
            <button
              type="button"
              className={styles.tileButton}
              aria-expanded={isOpen}
              onClick={() => setOpenKey(isOpen ? null : tile.key)}
            >
              <span className={styles.tag}>{tag}</span>
              <span className={styles.name}>{withDomainBreak(tile.name)}</span>
              <span className={styles.more} aria-hidden>
                {isOpen ? '▾' : '▴'}
              </span>
            </button>
            {isOpen && (
              <ul className={styles.choices} aria-label={`${tile.name}: drag one onto the diagram`}>
                {tile.choices.map((choice) => (
                  <li
                    key={choice.key}
                    className={styles.choice}
                    style={{ '--accent': styleOf(choice).accent } as CSSProperties}
                    draggable
                    onDragStart={(event) => {
                      event.stopPropagation();
                      setTipKey(null);
                      startComponentDrag(event, choice.drag);
                    }}
                    onDragEnd={() => setOpenKey(null)}
                    onClick={() => setTipKey(choice.key)}
                    title={choice.tooltip}
                  >
                    <span className={styles.tag}>{styleOf(choice).tag}</span>
                    <span className={styles.name}>{withDomainBreak(choice.name)}</span>
                    {tip(choice.key)}
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
