import { describe, expect, it } from 'vitest';
import { simulateSectors } from './pacing';

const MINUTE = 60;
const HOUR = 3600;

/** If one of these fails after a price or bonus change, the game has become a runaway or a wall. */
describe('Orbit Miner pacing', () => {
  it('makes every sector longer than the last, over days of play', () => {
    const took = simulateSectors(16, false);
    expect(took[0] / MINUTE).toBeGreaterThan(8);
    expect(took[0] / MINUTE).toBeLessThan(15);
    for (let i = 1; i < took.length; i++) expect(took[i], `run ${i + 1}`).toBeGreaterThan(took[i - 1]);
    expect(took.reduce((a, b) => a + b)).toBeGreaterThan(40 * HOUR);
    expect(took[15]).toBeLessThan(48 * HOUR);
  });

  it('rewards catching comets without making the drones pointless', () => {
    const idle = simulateSectors(12, false);
    simulateSectors(12, true).forEach((sec, i, all) => {
      expect(sec).toBeLessThan(idle[i]);
      expect(sec).toBeGreaterThan(idle[i] / 3);
      if (i > 0) expect(sec).toBeGreaterThan(all[i - 1]);
    });
  });
});
