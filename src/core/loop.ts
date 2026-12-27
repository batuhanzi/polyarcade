export interface GameLoop {
  start: () => void;
  stop: () => void;
  isRunning: () => boolean;
}

export function createGameLoop(
  onTick: (dt: number, now: number) => void,
  maxDt = 0.05
): GameLoop {
  let running = false;
  let rafId = 0;
  let lastTime = 0;

  const frame = (now: number): void => {
    if (!running) return;
    const rawDt = (now - lastTime) / 1000;
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0), maxDt);
    onTick(dt, now);
    if (running) {
      rafId = requestAnimationFrame(frame);
    }
  };

  return {
    start() {
      if (running) return;
      running = true;
      lastTime = performance.now();
      rafId = requestAnimationFrame(frame);
    },
    stop() {
      if (!running) return;
      running = false;
      cancelAnimationFrame(rafId);
      rafId = 0;
    },
    isRunning() {
      return running;
    },
  };
}
