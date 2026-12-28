import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type RefObject,
  type WheelEvent,
} from 'react';
import { techEntry } from '../../sim';
import { cx } from '../classNames';
import { setTechOnlyNext, useDebugActions, useTechOnlyNext } from '../displaySettings';
import {
  fitTechTree,
  presentTechTree,
  techCardTransform,
  TECH_THEME_COLOR,
  TECH_THEME_NAME,
  techLinkPath,
  techStateLabel,
  TECH_BOX,
  type TechNodeView,
} from '../presenters/techPresenter';
import { pointsText, presentTechPoints } from '../presenters/techPointsPresenter';
import { readViewport, writeViewport } from '../diagram/viewportMemory';
import { isSmallScreen } from '../smallScreen';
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
const clampZoom = (zoom: number, min: number = ZOOM.min) => Math.min(ZOOM.max, Math.max(min, zoom));

/** Where the player left the tree (D141), or its center at full size. */
function keptCamera(): Camera {
  const kept = readViewport('tech');
  // On a phone the whole tree can be further out than the buttons go on a big screen (D212).
  return kept ? { ...kept, zoom: clampZoom(kept.zoom, isSmallScreen() ? kept.zoom : ZOOM.min) } : HOME;
}

/**
 * The tech tab (D161 to D163): the global tech tree, radial (D162), at full size. Drag to move
 * around, scroll or use the buttons to zoom. Clicking an entry opens its card, where an upgrade is
 * unlocked for its price in tech points (D176).
 */
export function TechView() {
  const simulation = useSimulation();
  useSimRevision();
  const state = simulation.getState();
  const onlyNext = useTechOnlyNext();
  const tree = presentTechTree(state, { onlyNext });
  const techPoints = presentTechPoints(state);
  const byId = new Map(tree.nodes.map((node) => [node.id, node]));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [camera, setCamera] = useState<Camera>(keptCamera);
  const [nothingKept] = useState(() => readViewport('tech') === null);
  const viewRef = useRef<HTMLDivElement>(null);
  const pane = useSize(viewRef);
  // On a phone the tree opens whole, and fits again when the screen turns (D212).
  const home = pane && isSmallScreen() ? fitTechTree(tree.nodes, pane) : HOME;
  const homeRef = useRef(home);
  homeRef.current = home;
  const paneWidth = pane?.width ?? 0;
  const fittedWidth = useRef(0);
  useLayoutEffect(() => {
    if (paneWidth === 0) return;
    const fit = fittedWidth.current === 0 ? nothingKept : fittedWidth.current !== paneWidth;
    fittedWidth.current = paneWidth;
    if (fit && isSmallScreen()) setCamera(homeRef.current);
  }, [paneWidth, nothingKept]);
  const drag = useRef<{ x: number; y: number; camera: Camera; moved: boolean; techId: string | null } | null>(
    null,
  );
  // Kept at each zoom, and once a drag ends rather than on each of its steps.
  useEffect(() => {
    if (!drag.current) writeViewport('tech', camera);
  }, [camera]);
  const selected = selectedId === null ? undefined : byId.get(selectedId);

  const zoomAt = (factor: number, px = 0, py = 0) =>
    setCamera((cam) => {
      const zoom = clampZoom(cam.zoom * factor, Math.min(ZOOM.min, home.zoom));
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
  const endDrag = () => {
    drag.current = null;
    writeViewport('tech', camera);
  };
  const onPointerUp = () => {
    const start = drag.current;
    endDrag();
    // A click, not a drag: on an entry it opens its card, elsewhere it closes it.
    if (start && !start.moved) setSelectedId(start.techId);
  };

  return (
    <div ref={viewRef} className={styles.view}>
      <svg
        className={styles.canvas}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={endDrag}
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
        <span
          className={styles.points}
          title="Tech points: they rise slowly on their own, at half speed while a website is failing, and websites pay some at user milestones"
        >
          <strong>{pointsText(techPoints.balance)}</strong>
          <span className={cx(styles.rate, techPoints.firefighting && styles.firefighting)}>
            {techPoints.rate}
          </span>
        </span>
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
          <button type="button" onClick={() => setCamera(home)} title="Back to the center">
            Center
          </button>
        </div>
      </div>

      <div className={styles.legend}>
        <span>
          <i className={cx(styles.swatch, styles.swatchUnlocked)} /> Unlocked
        </span>
        <span>
          <i className={cx(styles.swatch, styles.swatchAvailable)} /> Can unlock
        </span>
        <span>
          <i className={cx(styles.swatch, styles.swatchLocked)} /> Locked
        </span>
        <span>
          <i className={cx(styles.swatch, styles.swatchPlanned)} /> Planned
        </span>
        <span className={styles.hint}>Drag to move around · scroll to zoom</span>
      </div>

      {selected && pane && (
        <TechCard
          node={selected}
          balance={techPoints.balance}
          transform={techCardTransform(selected, camera, pane)}
          parent={selected.parentId === null ? undefined : byId.get(selected.parentId)}
          onUnlock={() => simulation.dispatch({ type: 'unlockTech', techId: selected.id })}
          onUnlearn={() => simulation.dispatch({ type: 'unlearnTech', techId: selected.id })}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}

/** An element's size, kept up to date; null until it's first measured. */
function useSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } | null {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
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
      className={cx(
        styles.box,
        styles[node.state],
        selected && styles.selected,
        node.affordable && styles.affordable,
      )}
      style={{ '--accent': colorOf(node) } as CSSProperties}
      role="treeitem"
      aria-selected={selected}
      aria-label={`${node.name}: ${techStateLabel(node)}`}
    >
      <rect className={styles.boxBack} x={x} y={y} width={BOX.width} height={BOX.height} rx={9} />
      <rect className={styles.boxFace} x={x} y={y} width={BOX.width} height={BOX.height} rx={9} />
      <text className={styles.boxName} x={x + 11} y={y + 19}>
        {node.name}
      </text>
      <text className={styles.boxState} x={x + 11} y={y + 35}>
        {techStateLabel(node)}
      </text>
    </g>
  );
}

interface CardProps {
  readonly node: TechNodeView;
  readonly parent: TechNodeView | undefined;
  /** Tech points the player has. */
  readonly balance: number;
  /** Where it goes, next to its entry. */
  readonly transform: string;
  readonly onUnlock: () => void;
  readonly onUnlearn: () => void;
  readonly onClose: () => void;
}

/** An entry's card: what it does, and how to get it. */
function TechCard({ node, parent, balance, transform, onUnlock, onUnlearn, onClose }: CardProps) {
  const debug = useDebugActions();
  return (
    <aside
      className={styles.card}
      style={{ '--accent': colorOf(node), transform } as CSSProperties}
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
            <button type="button" className={styles.unlock} onClick={onUnlock} disabled={!node.affordable}>
              Unlock
            </button>
            <span className={styles.cardNote}>
              {pointsText(node.price)}
              {node.affordable ? '' : `, you have ${balance}`}
            </span>
          </>
        ) : node.state === 'unlocked' ? (
          <>
            <span className={styles.cardDone}>Unlocked</span>
            {/* A debug aid (D168), not in production builds. What starts unlocked can't be taken back. */}
            {debug && techEntry(node.id)?.status === 'upgrade' && (
              <button
                type="button"
                className={styles.unlearn}
                onClick={onUnlearn}
                title="Debug: take this upgrade back, with those after it"
              >
                Unlearn (debug)
              </button>
            )}
          </>
        ) : node.state === 'locked' ? (
          <span className={styles.cardNote}>
            Unlock {parent?.name ?? 'the one before'} first · {pointsText(node.price)}
          </span>
        ) : (
          <span className={styles.cardNote}>Planned: not in the game yet</span>
        )}
      </div>
    </aside>
  );
}
