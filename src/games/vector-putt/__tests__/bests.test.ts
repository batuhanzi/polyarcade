import { describe, expect, it } from 'vitest';
import { readHoleBests, withHoleBest } from '../bests';

const LIMITS = [7, 7, 8];

describe('Vector Putt — hole bests', () => {
  it('starts empty without a usable save', () => {
    for (const saved of [null, undefined, 5, 'x', [], {}, { holeBests: 'x' }, { holeBests: {} }]) {
      expect(readHoleBests(saved, LIMITS)).toEqual([null, null, null]);
    }
  });

  it('keeps valid values and drops the rest one by one', () => {
    expect(readHoleBests({ holeBests: [1, null, 8] }, LIMITS)).toEqual([1, null, 8]);
    expect(readHoleBests({ holeBests: [0, 2.5, 9] }, LIMITS)).toEqual([null, null, null]);
    expect(readHoleBests({ holeBests: ['2', 3] }, LIMITS)).toEqual([null, 3, null]);
    expect(readHoleBests({ holeBests: [2, 2, 2, 2] }, LIMITS)).toEqual([2, 2, 2]);
  });

  it('takes the first result and then only fewer strokes, for that hole alone', () => {
    const first = withHoleBest([null, 2, null], 0, 4)!;
    expect(first).toEqual([4, 2, null]);
    expect(withHoleBest(first, 0, 4)).toBeNull();
    expect(withHoleBest(first, 0, 5)).toBeNull();
    expect(withHoleBest(first, 0, 3)).toEqual([3, 2, null]);
    expect(first).toEqual([4, 2, null]);
  });
});
