export interface Thinker<Req, Move> {
  /** Starts thinking about a position; drops any earlier request. */
  ask: (request: Req, onMove: (move: Move) => void) => void;
  /** Drops the current request. Its answer never arrives. */
  stop: () => void;
}

/**
 * Runs a computer player in a Web Worker so the page never freezes.
 * `createWorker` must contain `new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })`
 * in the game's own file, or Vite cannot bundle it. The worker answers each message with one move.
 */
export function createThinker<Req, Move>(opts: {
  createWorker: () => Worker;
  /** Used on the page itself if the worker cannot start; keep it short */
  fallback: (request: Req) => Move;
  /** The computer waits at least this long, so its move is easy to follow */
  minMs: number;
}): Thinker<Req, Move> {
  let worker: Worker | null = null;
  let timer: number | null = null;

  const stop = (): void => {
    worker?.terminate();
    worker = null;
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
  };

  return {
    stop,
    ask(request, onMove) {
      stop();
      const startedAt = performance.now();
      const answer = (move: Move): void => {
        stop();
        timer = window.setTimeout(
          () => {
            timer = null;
            onMove(move);
          },
          Math.max(0, opts.minMs - (performance.now() - startedAt))
        );
      };
      const thinkHere = (): void => answer(opts.fallback(request));
      try {
        worker = opts.createWorker();
        worker.onmessage = (e: MessageEvent<Move>) => answer(e.data);
        worker.onerror = thinkHere;
        worker.postMessage(request);
      } catch {
        thinkHere();
      }
    },
  };
}
