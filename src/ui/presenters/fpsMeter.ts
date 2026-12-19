/** How often the frame rate is reported, in ms: long enough to read, short enough to react. */
export const FPS_REPORT_MS = 500;

/**
 * Counts browser frames and reports frames per second every `FPS_REPORT_MS`. A dev aid to see
 * whether the game gets slower; not part of the game.
 */
export class FpsMeter {
  private frames = 0;
  private since: number | null = null;

  /** Count a frame drawn at `now` (ms); returns the frame rate when a report is due, else null. */
  frame(now: number): number | null {
    if (this.since === null) {
      this.since = now;
      return null;
    }
    this.frames++;
    const elapsed = now - this.since;
    if (elapsed < FPS_REPORT_MS) return null;
    const fps = (this.frames * 1000) / elapsed;
    this.frames = 0;
    this.since = now;
    return fps;
  }
}
