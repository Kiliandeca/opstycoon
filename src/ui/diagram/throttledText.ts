/**
 * A hover text that changes at most once per interval (D154): a waiting gauge's count can flip
 * between 99 and 100 every frame, too fast to read. A new subject (another gauge, or the same one
 * hovered again) shows its text at once.
 */
export class ThrottledText {
  private key: string | undefined;
  private text = '';
  private shownAt = 0;

  constructor(private readonly intervalMs: number) {}

  /** The text to show now for `key`, given its latest `text` and the time in milliseconds. */
  next(key: string, text: string, nowMs: number): string {
    if (key !== this.key || nowMs - this.shownAt >= this.intervalMs) {
      this.key = key;
      this.text = text;
      this.shownAt = nowMs;
    }
    return this.text;
  }

  /** Nothing hovered: the next subject shows its text at once. */
  reset(): void {
    this.key = undefined;
  }
}
