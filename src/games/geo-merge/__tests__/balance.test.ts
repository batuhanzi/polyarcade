import { describe, expect, it } from 'vitest';
import { planningAim, randomAim, simulateGame, type Aim } from './simulate';

const median = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** Same seeds and same pace, so only the aim differs */
const play = (aim: Aim) => {
  const games = [101, 102, 103, 104, 105].map((seed) => simulateGame(aim, 0.6, seed, 360));
  return {
    score: median(games.map((g) => g.score)),
    perDrop: median(games.map((g) => g.score / g.drops)),
  };
};

describe('geo-merge balance', () => {
  it('pays planned drops clearly more than random ones', () => {
    const random = play(randomAim);
    const planned = play(planningAim);
    expect(random.score).toBeGreaterThan(3000);
    expect(planned.score / random.score).toBeGreaterThan(3);
    // Not only by surviving longer: each drop is worth more too
    expect(planned.perDrop / random.perDrop).toBeGreaterThan(1.5);
  }, 120_000);
});
