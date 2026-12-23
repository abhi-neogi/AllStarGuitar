import { useEffect, useRef } from 'react';
import { acquireWakeLock, releaseWakeLock } from '../platform/wakeLock';

/** Pixels per second for speed levels 1..10. */
export const SCROLL_SPEEDS = [0, 6, 10, 15, 21, 28, 37, 48, 62, 80, 105];

/** Smoothly scrolls the page while `active`. Stops at the bottom and calls onEnd. */
export function useAutoScroll(active: boolean, speed: number, onEnd: () => void): void {
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  const speedRef = useRef(speed);
  speedRef.current = speed;

  useEffect(() => {
    if (!active) return;
    void acquireWakeLock();
    let raf = 0;
    let last = performance.now();
    let carry = 0;
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      carry += (SCROLL_SPEEDS[speedRef.current] ?? 20) * dt;
      const px = Math.floor(carry);
      if (px >= 1) {
        carry -= px;
        window.scrollBy(0, px);
      }
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom) {
        endRef.current();
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      void releaseWakeLock();
    };
  }, [active]);
}
