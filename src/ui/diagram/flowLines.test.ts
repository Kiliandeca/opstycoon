import { describe, expect, it } from 'vitest';
import { SIM_CONFIG, type Packet, type ReadonlySimState, type RequestKind } from '../../sim';
import {
  FLOW_LINE_MIN_WIDTH,
  FLOW_LINE_ON_RPS,
  FLOW_LINE_PX_PER_DOUBLING,
  FlowTracker,
  flowLineWidths,
  lineDrawOrder,
} from './flowLines';

const packets = (count: number, kind: RequestKind): Packet[] =>
  Array.from({ length: count }, (_, id) => ({
    id,
    kind,
    websiteId: 'website',
    from: 'a',
    to: 'b',
    progress: 0.5,
    cacheMissed: false,
    returnPath: [],
    response: false,
  }));

const stateAt = (time: number, list: Packet[]) =>
  ({
    time,
    packets: list,
    groups: new Map(),
    nodes: new Map(),
    revision: time,
  }) as unknown as ReadonlySimState;

describe('flow lines (experiment)', () => {
  it('measures the rate from packets in flight and switches busy hops to lines', () => {
    const tracker = new FlowTracker();
    const inFlight = Math.ceil(FLOW_LINE_ON_RPS * SIM_CONFIG.hopSeconds) + 4;
    const state = stateAt(1, [...packets(inFlight, 'read'), ...packets(4, 'write')]);
    const flows = tracker.update(state);
    const hop = flows.get('a->b');
    expect(hop?.rates.read).toBeCloseTo(inFlight / SIM_CONFIG.hopSeconds);
    expect(hop?.asLines).toBe(true);
    expect(FlowTracker.isLineHop(flows, state, 'a', 'b')).toBe(true);
  });

  it('keeps quiet hops as packets', () => {
    const flows = new FlowTracker().update(stateAt(1, packets(3, 'read')));
    expect(flows.get('a->b')?.asLines).toBe(false);
  });

  it('draws the smaller rate last, so it stays on top', () => {
    expect(lineDrawOrder({ read: 80, write: 20 })).toEqual(['read', 'write']);
    expect(lineDrawOrder({ read: 10, write: 50 })).toEqual(['write', 'read']);
  });

  it('starts the main line at packet width, grows it on a log scale, keeps the other proportional', () => {
    const packet = 7;
    expect(flowLineWidths({ read: FLOW_LINE_ON_RPS * 0.7, write: 5 }, packet).read).toBe(packet);
    const busy = flowLineWidths({ read: FLOW_LINE_ON_RPS * 4, write: FLOW_LINE_ON_RPS }, packet);
    expect(busy.read).toBeCloseTo(packet + 2 * FLOW_LINE_PX_PER_DOUBLING);
    expect(busy.write).toBeCloseTo(busy.read / 4);
    // Writes can be the main line too, and a tiny share stays visible.
    const writeHeavy = flowLineWidths({ read: 1, write: FLOW_LINE_ON_RPS * 2 }, packet);
    expect(writeHeavy.write).toBeCloseTo(packet + FLOW_LINE_PX_PER_DOUBLING);
    expect(writeHeavy.read).toBe(FLOW_LINE_MIN_WIDTH);
  });
});
