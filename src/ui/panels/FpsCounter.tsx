import { useEffect, useState } from 'react';
import { FpsMeter } from '../presenters/fpsMeter';
import { cx } from '../classNames';
import styles from './FpsCounter.module.css';

/** The browser's frame rate, to see whether the game gets slower. A dev aid. */
export function FpsCounter() {
  const [fps, setFps] = useState<number | null>(null);
  useEffect(() => {
    const meter = new FpsMeter();
    let frame = requestAnimationFrame(function tick(now) {
      const report = meter.frame(now);
      if (report !== null) setFps(report);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const slow = fps !== null && fps < 30;
  return (
    <span className={cx(styles.fps, slow && styles.slow)} title="Frames per second">
      {fps === null ? '–' : Math.round(fps)} fps
    </span>
  );
}
