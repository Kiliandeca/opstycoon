import { useRef, useState, type CSSProperties, type PointerEvent, type WheelEvent } from 'react';
import { cx } from '../classNames';
import { setTechOnlyNext, useTechOnlyNext } from '../displaySettings';
import {
  presentTechTree,
  TECH_THEME_COLOR,
  TECH_THEME_NAME,
  techLinkPath,
  techStateLabel,
  TECH_BOX,
  type TechNodeView,
} from '../presenters/techPresenter';
import { useSimRevision, useSimulation } from '../simulation/hooks';
import styles from './TechView.module.css';

/** Size of an entry's box, in tree units (pixels at zoom 1). */
const BOX = TECH_BOX;
const ZOOM = { min: 0.35, max: 2, step: 1.2 } as const;
const ROOT_COLOR = '#8292b3';
const ROOT_RADIUS = 9;

interface Camera {
  /** Where the root is, in screen pixels from the canvas's center. */
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

const HOME: Camera = { x: 0, y: 0, zoom: 1 };

/**
 * The tech tab (D161 to D163): the global tech tree, radial (D162), at full size. Drag to move
 * around, scroll or use the buttons to zoom. Clicking an entry opens its card, where an upgrade is
 * unlocked: free and instant while the game is a sandbox (D163).
 */
export function TechView() {
  const simulation = useSimulation();
  useSimRevision();
  const state = simulation.getState();
  const onlyNext = useTechOnlyNext();
  const tree = presentTechTree(state, { onlyNext });
  const byId = new Map(tree.nodes.map((node) => [node.id, node]));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [camera, setCamera] = useState<Camera>(HOME);
  const drag = useRef<{ x: number; y: number; camera: Camera; moved: boolean; techId: string | null } | null>(
    null,
  );
  const selected = selectedId === null ? undefined : byId.get(selectedId);

  const zoomAt = (factor: number, px = 0, py = 0) =>
    setCamera((cam) => {
      const zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, cam.zoom * factor));
      // Keep the point under the cursor where it is.
      const k = zoom / cam.zoom;
      return { zoom, x: px - (px - cam.x) * k, y: py - (py - cam.y) * k };
    });

  const onWheel = (event: WheelEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    zoomAt(
      event.deltaY < 0 ? ZOOM.step : 1 / ZOOM.step,
      event.clientX - rect.left - rect.width / 2,
      event.clientY - rect.top - rect.height / 2,
    );
  };
  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    // The entry under the pointer, read now: once captured, later events all target the canvas.
    const techId = (event.target as Element).closest('[data-tech-id]')?.getAttribute('data-tech-id') ?? null;
    drag.current = { x: event.clientX, y: event.clientY, camera, moved: false, techId };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const start = drag.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) start.moved = true;
    if (start.moved) setCamera({ ...start.camera, x: start.camera.x + dx, y: start.camera.y + dy });
  };
  const onPointerUp = () => {
    const start = drag.current;
    drag.current = null;
    // A click, not a drag: on an entry it opens its card, elsewhere it closes it.
    if (start && !start.moved) setSelectedId(start.techId);
  };

  return (
    <div className={styles.view}>
      <svg
        className={styles.canvas}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = null)}
        role="tree"
        aria-label="Tech tree"
      >
        {/* The root at the canvas's center: a nested svg puts its origin there. */}
        <svg x="50%" y="50%" overflow="visible">
          <g transform={`translate(${camera.x} ${camera.y}) scale(${camera.zoom})`}>
            {tree.rings.map((radius) => (
              <circle key={radius} className={styles.ring} r={radius} />
            ))}
            {tree.nodes.map((node) => {
              const parent = node.parentId === null ? undefined : byId.get(node.parentId);
              if (!parent) return null;
              return (
                <path
                  key={`link-${node.id}`}
                  className={cx(styles.link, parent.state !== 'unlocked' && styles.linkFaded)}
                  d={techLinkPath(parent, node)}
                  style={{ '--accent': colorOf(node) } as CSSProperties}
                />
              );
            })}
            {tree.nodes.map((node) =>
              // The center is a plain dot: where the themes grow from, nothing to unlock (D163).
              node.parentId === null ? (
                <circle key={node.id} className={styles.root} r={ROOT_RADIUS} />
              ) : (
                <TechBox key={node.id} node={node} selected={node.id === selectedId} />
              ),
            )}
          </g>
        </svg>
      </svg>

      <div className={styles.toolbar}>
        <label className={styles.option}>
          <input
            type="checkbox"
            checked={onlyNext}
            onChange={(event) => setTechOnlyNext(event.target.checked)}
          />
          Show only what&apos;s next
        </label>
        <div className={styles.zoom}>
          <button type="button" onClick={() => zoomAt(1 / ZOOM.step)} aria-label="Zoom out" title="Zoom out">
            −
          </button>
          <button type="button" onClick={() => zoomAt(ZOOM.step)} aria-label="Zoom in" title="Zoom in">
            +
          </button>
          <button type="button" onClick={() => setCamera(HOME)} title="Back to the center, at full size">
            Center
          </button>
        </div>
      </div>

      <div className={styles.legend}>
        <span>
          <i className={cx(styles.swatch, styles.swatchUnlocked)} /> Unlocked
        </span>
        <span>
          <i className={cx(styles.swatch, styles.swatchAvailable)} /> Free to unlock
        </span>
        <span>
          <i className={cx(styles.swatch, styles.swatchLocked)} /> Locked
        </span>
        <span>
          <i className={cx(styles.swatch, styles.swatchPlanned)} /> Planned
        </span>
        <span className={styles.hint}>Drag to move around · scroll to zoom</span>
      </div>

      {selected && (
        <TechCard
          node={selected}
          parent={selected.parentId === null ? undefined : byId.get(selected.parentId)}
          onUnlock={() => simulation.dispatch({ type: 'unlockTech', techId: selected.id })}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}

function colorOf(node: TechNodeView): string {
  return node.theme === null ? ROOT_COLOR : TECH_THEME_COLOR[node.theme];
}

function TechBox({ node, selected }: { node: TechNodeView; selected: boolean }) {
  const x = node.x - BOX.width / 2;
  const y = node.y - BOX.height / 2;
  return (
    <g
      data-tech-id={node.id}
      className={cx(styles.box, styles[node.state], selected && styles.selected)}
      style={{ '--accent': colorOf(node) } as CSSProperties}
      role="treeitem"
      aria-selected={selected}
      aria-label={`${node.name}: ${techStateLabel(node.state)}`}
    >
      <rect className={styles.boxBack} x={x} y={y} width={BOX.width} height={BOX.height} rx={9} />
      <rect className={styles.boxFace} x={x} y={y} width={BOX.width} height={BOX.height} rx={9} />
      <text className={styles.boxName} x={x + 11} y={y + 19}>
        {node.name}
      </text>
      <text className={styles.boxState} x={x + 11} y={y + 35}>
        {techStateLabel(node.state)}
      </text>
      {node.hiddenChildren > 0 && (
        <text className={styles.boxHidden} x={x + BOX.width - 10} y={y + 35} textAnchor="end">
          +{node.hiddenChildren}
        </text>
      )}
    </g>
  );
}

interface CardProps {
  readonly node: TechNodeView;
  readonly parent: TechNodeView | undefined;
  readonly onUnlock: () => void;
  readonly onClose: () => void;
}

/** An entry's card: what it does, and how to get it. */
function TechCard({ node, parent, onUnlock, onClose }: CardProps) {
  return (
    <aside
      className={styles.card}
      style={{ '--accent': colorOf(node) } as CSSProperties}
      aria-label={node.name}
    >
      <header className={styles.cardHeader}>
        <span className={styles.cardTheme}>{node.theme === null ? '' : TECH_THEME_NAME[node.theme]}</span>
        <button type="button" className={styles.cardClose} onClick={onClose} aria-label="Close" title="Close">
          ×
        </button>
      </header>
      <h2 className={styles.cardTitle}>{node.name}</h2>
      <p className={styles.cardText}>{node.description}</p>
      <div className={styles.cardFooter}>
        {node.state === 'available' ? (
          <>
            <button type="button" className={styles.unlock} onClick={onUnlock}>
              Unlock
            </button>
            <span className={styles.cardNote}>Free while the game is a sandbox</span>
          </>
        ) : node.state === 'unlocked' ? (
          <span className={styles.cardDone}>Unlocked</span>
        ) : node.state === 'locked' ? (
          <span className={styles.cardNote}>Unlock {parent?.name ?? 'the one before'} first</span>
        ) : (
          <span className={styles.cardNote}>Planned: not in the game yet</span>
        )}
      </div>
    </aside>
  );
}
