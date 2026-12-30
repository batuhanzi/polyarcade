import { describe, expect, it } from 'vitest';
import { CHAMBERS } from '../chambers';
import { parseSavedState, recordClear, roundTime } from '../progress';

const NONE = CHAMBERS.map(() => null);

describe('saved state', () => {
  it('starts with only the first chamber and no bests', () => {
    for (const raw of [null, undefined, 'x', [], {}]) {
      expect(parseSavedState(raw)).toEqual({ pbTime: null, ghost: [], reached: 1, chamberBests: NONE });
    }
  });

  it('opens every chamber for an old save with a finished run', () => {
    const saved = parseSavedState({ pbTime: 88.4, ghost: [[0, 1.4, 2]] });
    expect(saved).toEqual({ pbTime: 88.4, ghost: [[0, 1, 2]], reached: 12, chamberBests: NONE });
    expect(parseSavedState({ pbTime: null, ghost: [] }).reached).toBe(1);
  });

  it('drops damaged fields and keeps the good ones', () => {
    const saved = parseSavedState({
      pbTime: -3,
      ghost: [[0, 1], 'x', [0, 1, 2]],
      reached: 99,
      chamberBests: [2.5, 'fast', -1, NaN, null, 0, 7, ...new Array(20).fill(1)],
    });
    expect(saved.pbTime).toBeNull();
    expect(saved.ghost).toEqual([[0, 1, 2]]);
    expect(saved.reached).toBe(12);
    expect(saved.chamberBests).toEqual([2.5, null, null, null, null, null, 7, 1, 1, 1, 1, 1]);
    for (const reached of [0, -4, 2.5, '7', NaN]) {
      expect(parseSavedState({ reached }).reached).toBe(1);
    }
    expect(parseSavedState({ reached: 7 }).reached).toBe(7);
  });
});

describe('clearing a chamber', () => {
  it('opens the next chamber and keeps only a faster time', () => {
    const first = recordClear(parseSavedState(null), 0, 3.2);
    expect(first.isNewBest).toBe(true);
    expect(first.saved.reached).toBe(2);
    expect(first.saved.chamberBests[0]).toBe(3.2);

    for (const time of [3.2, 4]) {
      const again = recordClear(first.saved, 0, time);
      expect(again.isNewBest).toBe(false);
      expect(again.saved).toEqual(first.saved);
    }
    expect(recordClear(first.saved, 0, 3.19).saved.chamberBests[0]).toBe(3.19);
  });

  it('never lowers the furthest chamber or passes the last one', () => {
    expect(recordClear(parseSavedState({ reached: 9 }), 2, 5).saved.reached).toBe(9);
    expect(recordClear(parseSavedState({ reached: 12 }), 11, 5).saved.reached).toBe(12);
  });

  it('leaves the best run and its ghost alone', () => {
    const saved = parseSavedState({ pbTime: 60, ghost: [[0, 1, 2]] });
    const next = recordClear(saved, 4, 1).saved;
    expect(next.pbTime).toBe(60);
    expect(next.ghost).toBe(saved.ghost);
  });

  it('rounds to hundredths and never to zero', () => {
    expect(roundTime(3.14159)).toBe(3.14);
    expect(roundTime(0.001)).toBe(0.01);
  });
});
