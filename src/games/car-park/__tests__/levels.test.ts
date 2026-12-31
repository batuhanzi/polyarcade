import { describe, expect, it } from 'vitest';
import { LEVELS } from '../levels';
import { boxCorners, vehicleBoxes } from '../physics';
import { GROUP_SIZE, groupOf, LEVEL_COUNT } from '../progress';
import { createTry, hitsLayout, isInSpace, STEP } from '../sim';
import { replay } from './drive';
import { SOLUTIONS } from './solutions';

describe('Car Park levels', () => {
  it('has 20 levels in each of the 3 groups, all with their own name', () => {
    expect(LEVELS).toHaveLength(LEVEL_COUNT);
    expect(SOLUTIONS).toHaveLength(LEVEL_COUNT);
    expect(GROUP_SIZE).toBe(20);
    LEVELS.forEach((level, i) => expect(level.group).toBe(groupOf(i)));
    expect(new Set(LEVELS.map((l) => l.name)).size).toBe(LEVEL_COUNT);
  });

  it.each(LEVELS.map((level, i) => [i + 1, level.name, level] as const))(
    'level %i (%s) can be parked without a hit and within its target time',
    (n, _name, level) => {
      const st = replay(level, SOLUTIONS[n - 1]);
      expect(st.result).toBe('parked');
      expect(st.hits).toBe(0);
      // Room for a person, who is slower than the search
      expect(st.driven * STEP * 1.5).toBeLessThan(level.target);
    }
  );

  it.each(LEVELS.map((level, i) => [i + 1, level.name, level] as const))(
    'level %i (%s) is laid out well',
    (_n, _name, level) => {
      const { vehicle } = createTry(level);
      expect(hitsLayout(level, vehicleBoxes(vehicle, level.vehicle, 0.3))).toBe(false);
      expect(isInSpace(level, vehicle)).toBe(false);
      const inside = (p: { x: number; y: number }): boolean =>
        p.x > -0.1 && p.y > -0.1 && p.x < level.width + 0.1 && p.y < level.height + 0.1;
      for (const box of [level.space, ...level.stalls, ...level.solids, ...level.ice]) {
        expect(boxCorners(box).every(inside), JSON.stringify(box)).toBe(true);
      }
    }
  );
});
