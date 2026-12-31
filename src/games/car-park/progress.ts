import { GROUPS, type Group } from './sim';

export const LEVEL_COUNT = 60;
export const GROUP_SIZE = LEVEL_COUNT / GROUPS.length;
export const MAX_STARS = LEVEL_COUNT * 3;

/** The best result of a finished level; `time` is in seconds */
export interface LevelBest {
  readonly stars: number;
  readonly time: number;
}

export interface Progress {
  readonly bests: readonly (LevelBest | null)[];
  /** The level played last, to open the level list there */
  readonly last: number;
}

export const NO_PROGRESS: Progress = { bests: Array<null>(LEVEL_COUNT).fill(null), last: 0 };

/** Saved data may be missing, old or damaged */
export function readProgress(raw: unknown): Progress {
  const data = (raw ?? {}) as { bests?: unknown; last?: unknown };
  const list: unknown[] = Array.isArray(data.bests) ? data.bests : [];
  const bests = NO_PROGRESS.bests.map((_, i): LevelBest | null => {
    const { stars, time } = (list[i] ?? {}) as { stars?: unknown; time?: unknown };
    return (stars === 1 || stars === 2 || stars === 3) && typeof time === 'number' && time > 0 && Number.isFinite(time)
      ? { stars, time }
      : null;
  });
  const last = Number(data.last);
  const ok = Number.isInteger(last) && last >= 0 && last < LEVEL_COUNT;
  return { bests, last: ok && isOpen(bests, last) ? last : 0 };
}

/** One star for parking, one for no hits, one for beating the target time */
export const starsFor = (hits: number, time: number, target: number): number =>
  1 + Number(hits === 0) + Number(time <= target);

/** Stars of different tries do not add up: the best try counts */
export function withResult(p: Progress, index: number, result: LevelBest): Progress {
  const old = p.bests[index];
  const best = old
    ? { stars: Math.max(old.stars, result.stars), time: Math.min(old.time, result.time) }
    : result;
  return { bests: p.bests.map((b, i) => (i === index ? best : b)), last: index };
}

export const totalStars = (bests: Progress['bests']): number => bests.reduce((sum, b) => sum + (b?.stars ?? 0), 0);

export const groupOf = (index: number): Group => GROUPS[Math.floor(index / GROUP_SIZE)];

/** The first level of each group is always open; finishing one opens the next */
export const isOpen = (bests: Progress['bests'], index: number): boolean =>
  index % GROUP_SIZE === 0 || bests[index] !== null || bests[index - 1] !== null;

/** Where to go on in a group: its first unfinished level, or its first if all are done */
export function nextInGroup(bests: Progress['bests'], group: number): number {
  const from = group * GROUP_SIZE;
  const i = bests.slice(from, from + GROUP_SIZE).indexOf(null);
  return from + Math.max(0, i);
}
