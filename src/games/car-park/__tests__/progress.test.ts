import { describe, expect, it } from 'vitest';
import {
  GROUP_SIZE,
  isOpen,
  LEVEL_COUNT,
  nextInGroup,
  NO_PROGRESS,
  readProgress,
  starsFor,
  totalStars,
  withResult,
} from '../progress';

describe('Car Park progress', () => {
  it('gives a star for parking, for no hits and for beating the target time', () => {
    expect(starsFor(0, 10, 20)).toBe(3);
    expect(starsFor(0, 20.1, 20)).toBe(2);
    expect(starsFor(1, 10, 20)).toBe(2);
    expect(starsFor(2, 30, 20)).toBe(1);
  });

  it('keeps the best stars and time of a level and never adds stars of different tries', () => {
    let p = withResult(NO_PROGRESS, 0, { stars: 2, time: 30 });
    p = withResult(p, 0, { stars: 1, time: 12 });
    expect(p.bests[0]).toEqual({ stars: 2, time: 12 });
    p = withResult(p, 1, { stars: 3, time: 9 });
    expect(totalStars(p.bests)).toBe(5);
    expect(p.last).toBe(1);
  });

  it('opens the first level of every group, and the others in order', () => {
    const open = (bests = NO_PROGRESS.bests): number[] =>
      Array.from({ length: LEVEL_COUNT }, (_, i) => i).filter((i) => isOpen(bests, i));
    expect(open()).toEqual([0, 20, 40]);
    const p = withResult(NO_PROGRESS, 20, { stars: 1, time: 50 });
    expect(open(p.bests)).toEqual([0, 20, 21, 40]);
    // The last level of a group does not open one in the next group by itself
    const last = withResult(NO_PROGRESS, 19, { stars: 1, time: 50 });
    expect(isOpen(last.bests, 21)).toBe(false);
  });

  it('goes on at the first unfinished level of a group', () => {
    expect(nextInGroup(NO_PROGRESS.bests, 1)).toBe(20);
    const p = withResult(NO_PROGRESS, 20, { stars: 1, time: 50 });
    expect(nextInGroup(p.bests, 1)).toBe(21);
    const all = NO_PROGRESS.bests.map(() => ({ stars: 3, time: 5 }));
    expect(nextInGroup(all, 2)).toBe(2 * GROUP_SIZE);
  });

  it('survives missing and damaged saves', () => {
    for (const raw of [null, 5, 'x', {}, { bests: 'no' }, { bests: [{ stars: 9, time: 1 }, { stars: 2 }], last: 99 }]) {
      expect(readProgress(raw)).toEqual(NO_PROGRESS);
    }
    expect(readProgress({ bests: [], last: 7 }).last).toBe(0); // not open yet
    const p = withResult(NO_PROGRESS, 0, { stars: 3, time: 8 });
    expect(readProgress(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
});
