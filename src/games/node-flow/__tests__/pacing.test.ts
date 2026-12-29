import { describe, expect, it } from 'vitest';
import { simulateRuns } from './pacing';

const MINUTE = 60;
const HOUR = 3600;

/** If one of these fails after a price or bonus change, the game has become a runaway or a wall. */
describe('Node Flow pacing', () => {
  it.each([1, 2, 3])('makes every run longer than the last, at %s times the needed effort', (ahead) => {
    const took = simulateRuns(12, ahead);
    expect(took[0] / MINUTE).toBeGreaterThan(6);
    expect(took[0] / MINUTE).toBeLessThan(16);
    for (let i = 1; i < took.length; i++) expect(took[i], `run ${i + 1}`).toBeGreaterThan(took[i - 1]);
  });

  it('lasts for many hours even when prestiging as early as possible', () => {
    const took = simulateRuns(16);
    expect(took.reduce((a, b) => a + b)).toBeGreaterThan(20 * HOUR);
    expect(took[15]).toBeLessThan(48 * HOUR);
  });
});
