import { describe, expect, it } from 'vitest';
import { SHOP_ITEMS, createEmptyShop, type ShopId } from '../ledger-shop';
import { simulateRunWith, simulateRuns } from './pacing';

const MINUTE = 60;
const HOUR = 3600;

/** Every shop upgrade once, for a player at the keyboard and for one who mostly looks in */
const PLANS: Record<string, readonly ShopId[]> = {
  active: [
    'auto-buy', 'pulse', 'auto-buy', 'pulse', 'bulk', 'auto-pulse', 'memory', 'savings', 'head-start', 'pulse',
    'research', 'auto-pulse', 'bulk', 'savings', 'head-start', 'memory', 'research', 'head-start', 'away', 'away',
  ],
  idle: [
    'auto-buy', 'away', 'auto-buy', 'away', 'bulk', 'auto-pulse', 'memory', 'savings', 'head-start', 'pulse',
    'pulse', 'research', 'auto-pulse', 'bulk', 'savings', 'head-start', 'memory', 'research', 'head-start', 'pulse',
  ],
};

const expectRising = (took: readonly number[]): void => {
  for (let i = 1; i < took.length; i++) expect(took[i], `run ${i + 1}`).toBeGreaterThan(took[i - 1]);
};

/** If one of these fails after a price or bonus change, the game has become a runaway or a wall. */
describe('Micro Ledger pacing', () => {
  it.each([3, 0.3])('makes every run longer than the last, at %s clicks per second', (clicks) => {
    const took = simulateRuns(14, clicks);
    expect(took[0] / MINUTE).toBeGreaterThan(8);
    expect(took[0] / MINUTE).toBeLessThan(16);
    expectRising(took);
    expect(took.reduce((a, b) => a + b)).toBeGreaterThan(40 * HOUR);
    expect(took[13]).toBeLessThan(72 * HOUR);
  });

  describe.each(Object.entries(PLANS))('with the shop, %s plan', (_name, plan) => {
    it.each([3, 0.3])('stays rising but shorter, at %s clicks per second', (clicks) => {
      const plain = simulateRuns(16, clicks);
      const took = simulateRuns(16, clicks, plan);
      expect(took[0]).toBe(plain[0]);
      expectRising(took);
      for (let i = 1; i < took.length; i++) expect(took[i]).toBeLessThan(plain[i]);
      for (let i = 7; i < took.length; i++) expect(took[i] / plain[i]).toBeGreaterThan(0.65);
      expect(took[13] / plain[13]).toBeLessThan(0.85);
    });
  });

  it.each([3, 0.3])(
    'saving up can never make a run shorter than the last, at %s clicks per second',
    (clicks) => {
      const plain = simulateRuns(10, clicks);
      for (let artifacts = 1; artifacts < 10; artifacts++) {
        const shop = createEmptyShop();
        for (const def of SHOP_ITEMS) shop[def.id] = def.opensAt.filter((n) => n <= artifacts).length;
        const took = simulateRunWith(artifacts, shop, clicks);
        expect(took, `after ${artifacts}`).toBeGreaterThan(plain[artifacts - 1]);
      }
    }
  );
});
