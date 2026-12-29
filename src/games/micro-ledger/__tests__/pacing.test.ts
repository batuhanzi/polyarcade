import { describe, expect, it } from 'vitest';
import { simulateRuns } from './pacing';

const MINUTE = 60;
const HOUR = 3600;

/** If one of these fails after a price or bonus change, the game has become a runaway or a wall. */
describe('Micro Ledger pacing', () => {
  it.each([3, 0.3])('makes every run longer than the last, at %s clicks per second', (clicks) => {
    const took = simulateRuns(14, clicks);
    expect(took[0] / MINUTE).toBeGreaterThan(8);
    expect(took[0] / MINUTE).toBeLessThan(16);
    for (let i = 1; i < took.length; i++) expect(took[i], `run ${i + 1}`).toBeGreaterThan(took[i - 1]);
    expect(took.reduce((a, b) => a + b)).toBeGreaterThan(40 * HOUR);
    expect(took[13]).toBeLessThan(72 * HOUR);
  });
});
