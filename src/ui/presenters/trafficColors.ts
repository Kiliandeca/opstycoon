/** Packet colors and the failure pulse color, shared by the diagram's traffic layer and the legend. */
export const TRAFFIC_COLORS = {
  read: '#38bdf8',
  write: '#f59e0b',
  failed: '#ef4444',
} as const;

export const TRAFFIC_LEGEND = (Object.keys(TRAFFIC_COLORS) as (keyof typeof TRAFFIC_COLORS)[]).map(
  (label) => ({
    label,
    color: TRAFFIC_COLORS[label],
  }),
);
