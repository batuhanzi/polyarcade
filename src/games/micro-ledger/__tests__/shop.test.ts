import { describe, expect, it } from 'vitest';
import {
  GENERATORS,
  applyCoreClick,
  applyOfflineProgress,
  autoBuy,
  buyShop,
  buyTech,
  canBuyShop,
  computeClickPower,
  computeTotalRate,
  createInitialState,
  getArtifactGoal,
  getBulkCost,
  getSealBalance,
  getTechCost,
  isTechUnlocked,
  performPrestige,
  quoteGeneratorBuy,
  resetCurrentRun,
  sanitizeState,
  tickEconomy,
  type LedgerState,
} from '../ledger-engine';
import { SEALS_PER_ARTIFACT, SHOP_ITEMS, getSealsSpent, type ShopId } from '../ledger-shop';

function withShop(levels: Partial<Record<ShopId, number>>, artifacts = 20): LedgerState {
  const state = createInitialState(1);
  state.artifacts = artifacts;
  Object.assign(state.shop, levels);
  return state;
}

describe('Micro Ledger shop', () => {
  it('has rising prices and opening levels, and a text for every level', () => {
    for (const def of SHOP_ITEMS) {
      expect(def.opensAt).toHaveLength(def.costs.length);
      for (let i = 0; i < def.costs.length; i++) {
        expect(def.costs[i]).toBeGreaterThanOrEqual(def.costs[i - 1] ?? 1);
        expect(def.opensAt[i]).toBeGreaterThanOrEqual(def.opensAt[i - 1] ?? 1);
        expect(def.effect(i + 1)).not.toMatch(/undefined|NaN/);
        expect(def.effect(i + 1)).not.toBe(i > 0 && def.effect(i));
      }
    }
  });

  it('pays Seals for every artifact of a prestige and spends them once', () => {
    const state = createInitialState(1);
    expect(getSealBalance(state)).toBe(0);
    expect(buyShop(state, 'auto-buy')).toBe(false);
    state.runEnergyEarned = getArtifactGoal(1);
    expect(performPrestige(state, 2)).toBe(2);
    expect(getSealBalance(state)).toBe(2 * SEALS_PER_ARTIFACT);
    expect(buyShop(state, 'auto-buy')).toBe(true);
    expect(getSealBalance(state)).toBe(2 * SEALS_PER_ARTIFACT - 1);
  });

  it('keeps upgrades closed until there are enough artifacts, and stops at the last level', () => {
    expect(canBuyShop(withShop({}, 3), 'memory')).toBe(false);
    expect(canBuyShop(withShop({}, 4), 'memory')).toBe(true);
    expect(canBuyShop(withShop({ memory: 2 }), 'memory')).toBe(false);
  });

  it('gives a head start on every run, the current one included', () => {
    const state = withShop({});
    state.owned.spark = 3;
    state.energy = 7;
    state.researched = ['pulse-amp'];
    for (const id of ['savings', 'memory', 'head-start', 'head-start'] as const) {
      expect(buyShop(state, id)).toBe(true);
    }
    expect(state.owned).toMatchObject({ spark: 10, prism: 10, conduit: 0 });
    expect(state.energy).toBe(507);
    expect(state.researched).toEqual(['pulse-amp', 'spark-coil']);

    state.runEnergyEarned = getArtifactGoal(20);
    expect(performPrestige(state, 2)).toBe(1);
    expect(state.owned).toMatchObject({ spark: 10, prism: 10, conduit: 0 });
    expect(state.energy).toBe(500);
    expect(state.runEnergyEarned).toBe(0);
    expect(state.researched).toEqual(['pulse-amp', 'spark-coil']);
  });

  it('never takes generators away with a head start', () => {
    const state = withShop({});
    state.owned.spark = 40;
    buyShop(state, 'head-start');
    expect(state.owned.spark).toBe(40);
  });

  it('keeps purchases and gives no Seals when only the run is reset', () => {
    const state = withShop({ pulse: 2, savings: 1 });
    state.runEnergyEarned = getArtifactGoal(25);
    const seals = getSealBalance(state);
    resetCurrentRun(state, 2);
    expect(getSealBalance(state)).toBe(seals);
    expect(state.shop).toMatchObject({ pulse: 2, savings: 1 });
    expect(state.energy).toBe(500);
  });

  it('only keeps technologies whose requirements are met without generators or by each other', () => {
    const state = withShop({ memory: 2 });
    resetCurrentRun(state, 2);
    expect(state.researched).toHaveLength(4);
    expect(isTechUnlocked(state, 'ledger-matrix')).toBe(true);
  });

  it('buys cheap generators by itself, without touching bigger savings', () => {
    const state = withShop({ 'auto-buy': 1 });
    state.energy = 1_000;
    expect(autoBuy(state)).toBe(false);
    state.energy = 1_500;
    expect(autoBuy(state)).toBe(true);
    expect(state.owned.spark).toBe(1);
    state.energy = 1e6;
    autoBuy(state);
    expect(state.owned.prism).toBe(0);
    state.shop['auto-buy'] = 2;
    autoBuy(state);
    expect(state.owned.prism).toBe(1);
    expect(autoBuy(withShop({}))).toBe(false);
  });

  it('discounts only ten or more, also for Max', () => {
    const state = withShop({ bulk: 2 });
    const [spark] = GENERATORS;
    const ten = getBulkCost(spark, 0, 10);
    expect(quoteGeneratorBuy(state, 'spark', '1').cost).toBe(spark.baseCost);
    expect(quoteGeneratorBuy(state, 'spark', '10').cost).toBeCloseTo(ten * 0.9, 8);
    // Ten are affordable only thanks to the discount
    state.energy = ten * 0.9 + 0.01;
    const max = quoteGeneratorBuy(state, 'spark', 'max');
    expect(max.count).toBe(10);
    expect(max.cost).toBeLessThanOrEqual(state.energy);
    state.energy = getBulkCost(spark, 0, 8);
    expect(quoteGeneratorBuy(state, 'spark', 'max')).toMatchObject({ count: 8, cost: state.energy });
  });

  it('makes technologies cheaper, pulses stronger and time away worth more', () => {
    const state = withShop({ research: 1, pulse: 3, away: 2 }, 0);
    expect(getTechCost(state, 'pulse-amp')).toBe(37.5);
    state.energy = 37.5;
    expect(buyTech(state, 'pulse-amp')).toBe(true);
    expect(state.energy).toBe(0);

    state.owned.spark = 10;
    expect(computeTotalRate(state)).toBe(10);
    expect(computeClickPower(state)).toBeCloseTo(2 + 0.5, 8);
    expect(applyOfflineProgress(state, 1 + 100_000_000)).toEqual({
      elapsedSec: 28_800,
      energyGained: 10 * 1.5 * 28_800,
    });
  });

  it('pulses by itself without counting as clicks or as rate', () => {
    const state = withShop({ 'auto-pulse': 2 }, 0);
    expect(tickEconomy(state, 3)).toBe(6);
    expect(state.runEnergyEarned).toBe(6);
    expect(state.totalClicks).toBe(0);
    expect(state.peakRate).toBe(0);
    applyCoreClick(state);
    expect(state.energy).toBe(7);
  });

  describe('saves', () => {
    const load = (shop: unknown, artifacts: number) =>
      sanitizeState({ ...createInitialState(1), artifacts, shop }, 1);

    it('gives the Seals of artifacts forged before there was a shop', () => {
      const { shop: _none, ...old } = { ...createInitialState(1), artifacts: 7, energy: 5 };
      const state = sanitizeState(old, 1);
      expect(state.artifacts).toBe(7);
      expect(state.energy).toBe(5);
      expect(getSealBalance(state)).toBe(7 * SEALS_PER_ARTIFACT);
    });

    it('keeps a valid shop through saving', () => {
      const state = withShop({ pulse: 3, away: 1 });
      expect(sanitizeState(JSON.parse(JSON.stringify(state)), 1).shop).toEqual(state.shop);
    });

    it('drops impossible levels and purchases that were never paid for', () => {
      const bad = { pulse: -1, away: 1.5, bulk: 99, memory: '2', research: NaN, savings: 1, x: 3 };
      const state = load(bad, 10);
      expect(getSealsSpent(state.shop)).toBe(1);
      expect(state.shop.savings).toBe(1);
      expect(getSealBalance(load({ pulse: 3, away: 2 }, 1))).toBe(SEALS_PER_ARTIFACT);
      for (const junk of [null, 5, 'x', []]) expect(getSealsSpent(load(junk, 10).shop)).toBe(0);
    });
  });
});
