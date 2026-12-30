import { CHAMBERS } from './chambers';
import type { GhostSample } from './physics';

export interface SavedGravityFlipState {
  pbTime: number | null;
  ghost: GhostSample[];
  /** How many chambers can be practiced: the furthest one ever entered, counted from 1 */
  reached: number;
  /**
   * Best seconds per chamber, from runs and practice alike. A chamber always starts at rest on its
   * spawn point with its lasers at zero, and the clock keeps running after a slip, so both compare.
   */
  chamberBests: (number | null)[];
}

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

export function parseSavedState(raw: unknown): SavedGravityFlipState {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pbTime = isTime(data.pbTime) ? data.pbTime : null;

  const ghost: GhostSample[] = [];
  if (Array.isArray(data.ghost)) {
    for (const item of data.ghost) {
      if (
        Array.isArray(item) &&
        item.length === 3 &&
        typeof item[0] === 'number' &&
        typeof item[1] === 'number' &&
        typeof item[2] === 'number'
      ) {
        ghost.push([Math.round(item[0]), Math.round(item[1]), Math.round(item[2])]);
      }
    }
  }

  const bests: unknown[] = Array.isArray(data.chamberBests) ? data.chamberBests : [];
  const chamberBests = CHAMBERS.map((_, i) => {
    const best = bests[i];
    return isTime(best) ? best : null;
  });

  // Saves from before practice have no `reached`, but a finished run went through every chamber
  const stored = Number.isInteger(data.reached) ? (data.reached as number) : 1;
  const reached =
    pbTime !== null ? CHAMBERS.length : Math.min(CHAMBERS.length, Math.max(1, stored));

  return { pbTime, ghost, reached, chamberBests };
}

export const roundTime = (seconds: number): number =>
  Math.max(0.01, Number(seconds.toFixed(2)));

/** Clearing a chamber opens the next one for practice and may set the chamber's best */
export function recordClear(
  saved: SavedGravityFlipState,
  chamberIdx: number,
  seconds: number
): { saved: SavedGravityFlipState; isNewBest: boolean } {
  const previous = saved.chamberBests[chamberIdx];
  const isNewBest = previous === null || seconds < previous;
  return {
    isNewBest,
    saved: {
      ...saved,
      reached: Math.max(saved.reached, Math.min(CHAMBERS.length, chamberIdx + 2)),
      chamberBests: isNewBest
        ? saved.chamberBests.map((best, i) => (i === chamberIdx ? seconds : best))
        : saved.chamberBests,
    },
  };
}
