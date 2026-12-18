import { useStore, type ReactFlowState, type XYPosition } from '@xyflow/react';
import styles from './DiagramView.module.css';

/** Offset from the click point, in screen pixels, so the popup sits next to the cursor, not under it. */
const CURSOR_OFFSET = 14;

const selectTransform = (state: ReactFlowState) => state.transform;

interface Props {
  /** Where the wire was clicked, in diagram coordinates, so the popup stays on it when panning. */
  readonly point: XYPosition;
  /** Requests per second sent over this wire (D062), or null for a replication link. */
  readonly requestRate: number | null;
  /** EXPERIMENT (I-130): responses per second coming back over this wire, or null for a replication link. */
  readonly responseRate?: number | null;
  /** For a replication line: its stream rate in the engine's words, "WAL 6/s" or "binlog 6/s" (D095). */
  readonly streamText?: string | null;
  readonly onDelete: () => void;
  /** Why this wire can't be removed right now (e.g. a replication link an app needs), or null. */
  readonly refusal?: string | null;
}

/**
 * Small popup next to the cursor after clicking a wire: the requests per second it carries and a
 * "Delete link" button (D026, D062). Lives outside React Flow's layers so it stays above the
 * packet canvas.
 */
export function WirePopup({
  point,
  requestRate,
  responseRate = null,
  streamText = null,
  onDelete,
  refusal = null,
}: Props) {
  const [x, y, zoom] = useStore(selectTransform);
  const left = point.x * zoom + x + CURSOR_OFFSET;
  const top = point.y * zoom + y - CURSOR_OFFSET;

  return (
    <div
      className={styles.wirePopup}
      style={{ transform: `translate(${left}px, ${top}px) translateY(-100%)` }}
      role="dialog"
      aria-label="Link"
    >
      {requestRate !== null && (
        <span className={styles.wireRate}>
          {Math.round(requestRate)} req/s
          {responseRate !== null && ` · ${Math.round(responseRate)} resp/s`}
        </span>
      )}
      {streamText !== null && <span className={styles.wireRate}>{streamText}</span>}
      <button
        type="button"
        className={styles.wireDelete}
        title={refusal ?? undefined}
        disabled={refusal !== null}
        onClick={onDelete}
      >
        Delete link
      </button>
    </div>
  );
}
