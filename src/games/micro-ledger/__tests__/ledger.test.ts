import { describe, expect, it } from 'vitest';
import {
  GENERATORS,
  GENERATOR_MAP,
  MAX_BULK_CAP,
  MAX_OFFLINE_SECONDS,
  ARTIFACT_BONUS,
  PRESTIGE_THRESHOLD,
  STATE_VERSION,
  TECH_NODES,
  applyOfflineProgress,
  buyGenerator,
  buyTech,
  canBuyTech,
  clampOfflineSeconds,
  computeClickPower,
  computeMaxAffordable,
  computeOfflineProgress,
  computePendingArtifacts,
  computeTotalRate,
  createInitialState,
  formatCompact,
  getArtifactGoal,
  getBulkCost,
  getMilestoneMultiplier,
  getMilestoneProgress,
  getNextGeneratorCost,
  getPrestigeMultiplier,
  getPrestigePreview,
  isTechUnlocked,
  performPrestige,
  quoteGeneratorBuy,
  sanitizeState,
} from '../ledger-engine';

describe('Micro Ledger — Economy Engine', () => {
  describe('O(1) closed-form geometric series bulk-buy', () => {
    it('matches exact iterative sum for ×1 and ×10 purchases', () => {
      const spark = GENERATOR_MAP.spark;
      expect(getBulkCost(spark, 0, 1)).toBeCloseTo(spark.baseCost, 10);

      let iterativeSum = 0;
      for (let i = 0; i < 10; i++) {
        iterativeSum += getNextGeneratorCost(spark, 5 + i);
      }
      expect(getBulkCost(spark, 5, 10)).toBeCloseTo(iterativeSum, 8);
    });

    it('computes exact Max affordable count without overshooting currency', () => {
      const prism = GENERATOR_MAP.prism;
      const exactCostFor17 = getBulkCost(prism, 3, 17);

      // Exact currency for 17 should afford 17
      const exactRes = computeMaxAffordable(prism, 3, exactCostFor17);
      expect(exactRes.count).toBe(17);
      expect(exactRes.cost).toBeLessThanOrEqual(exactCostFor17 + 1e-9);

      // Slightly below exact cost for 17 must afford 16 (overshoot safety)
      const belowRes = computeMaxAffordable(prism, 3, exactCostFor17 - 1e-4);
      expect(belowRes.count).toBe(16);
      expect(belowRes.cost).toBeLessThanOrEqual(exactCostFor17 - 1e-4);
    });

    it('handles zero, negative, NaN, Infinity, and massive currency safely', () => {
      const spark = GENERATOR_MAP.spark;
      expect(computeMaxAffordable(spark, 0, 0).count).toBe(0);
      expect(computeMaxAffordable(spark, 0, -500).count).toBe(0);
      expect(computeMaxAffordable(spark, 0, Number.NaN).count).toBe(0);
      expect(computeMaxAffordable(spark, 0, Number.POSITIVE_INFINITY).count).toBe(0);
      expect(computeMaxAffordable(spark, 0, spark.baseCost - 0.01).count).toBe(0);

      // Huge finite currency is capped cleanly at MAX_BULK_CAP
      const capped = computeMaxAffordable(spark, 0, 1e200, 500);
      expect(capped.count).toBeLessThanOrEqual(500);
      expect(capped.count).toBeLessThanOrEqual(MAX_BULK_CAP);
    });

    it('quotes ×1, ×10, and Max accurately and deducts exact cost on buyGenerator', () => {
      const state = createInitialState(1_000_000);
      const cost10 = getBulkCost(GENERATOR_MAP.spark, 0, 10);
      state.energy = cost10 + 50;

      const q1 = quoteGeneratorBuy(state, 'spark', '1');
      expect(q1.count).toBe(1);
      expect(q1.affordable).toBe(true);

      const q10 = quoteGeneratorBuy(state, 'spark', '10');
      expect(q10.count).toBe(10);
      expect(q10.affordable).toBe(true);
      expect(q10.cost).toBeCloseTo(cost10, 8);

      const qMax = quoteGeneratorBuy(state, 'spark', 'max');
      expect(qMax.count).toBeGreaterThanOrEqual(10);
      expect(qMax.cost).toBeLessThanOrEqual(state.energy);

      const res = buyGenerator(state, 'spark', '10');
      expect(res.bought).toBe(10);
      expect(res.hitMilestone).toBe(true);
      expect(state.owned.spark).toBe(10);
      expect(state.energy).toBeCloseTo(50, 6);
    });
  });

  describe('Milestone synergy multipliers', () => {
    it('applies ×2 at 10, 25, 50, and 100 owned', () => {
      expect(getMilestoneMultiplier(0)).toBe(1);
      expect(getMilestoneMultiplier(9)).toBe(1);
      expect(getMilestoneMultiplier(10)).toBe(2);
      expect(getMilestoneMultiplier(24)).toBe(2);
      expect(getMilestoneMultiplier(25)).toBe(4);
      expect(getMilestoneMultiplier(49)).toBe(4);
      expect(getMilestoneMultiplier(50)).toBe(8);
      expect(getMilestoneMultiplier(99)).toBe(8);
      expect(getMilestoneMultiplier(100)).toBe(16);
      expect(getMilestoneMultiplier(250)).toBe(16);
    });

    it('formats milestone progress labels accurately', () => {
      const p7 = getMilestoneProgress(7);
      expect(p7.next).toBe(10);
      expect(p7.label).toBe('7/10 → ×2');
      expect(p7.progress).toBeCloseTo(0.7, 5);

      const pMax = getMilestoneProgress(100);
      expect(pMax.next).toBeNull();
      expect(pMax.label).toBe('MAX ×16');
      expect(pMax.progress).toBe(1);
    });
  });

  describe('8-node research tech tree preconditions & effects', () => {
    it('defines 5 generators and 8 tech nodes', () => {
      expect(GENERATORS).toHaveLength(5);
      expect(TECH_NODES).toHaveLength(8);
    });

    it('enforces generator and prerequisite tech unlock conditions', () => {
      const state = createInitialState(1_000_000);
      state.energy = 1_000_000;

      // pulse-amp has no requirements
      expect(isTechUnlocked(state, 'pulse-amp')).toBe(true);
      expect(canBuyTech(state, 'pulse-amp')).toBe(true);

      // harmonic-tap requires pulse-amp
      expect(isTechUnlocked(state, 'harmonic-tap')).toBe(false);
      expect(buyTech(state, 'harmonic-tap')).toBe(false);

      expect(buyTech(state, 'pulse-amp')).toBe(true);
      expect(computeClickPower(state)).toBe(2);
      expect(isTechUnlocked(state, 'harmonic-tap')).toBe(true);

      // spark-coil requires 5 Spark
      expect(isTechUnlocked(state, 'spark-coil')).toBe(false);
      state.owned.spark = 5;
      expect(isTechUnlocked(state, 'spark-coil')).toBe(true);

      const rateBefore = computeTotalRate(state);
      expect(buyTech(state, 'spark-coil')).toBe(true);
      expect(computeTotalRate(state)).toBeCloseTo(rateBefore * 2, 8);

      // ledger-matrix requires both spark-coil AND prism-lens
      expect(isTechUnlocked(state, 'ledger-matrix')).toBe(false);
      state.owned.prism = 5;
      expect(buyTech(state, 'prism-lens')).toBe(true);
      expect(isTechUnlocked(state, 'ledger-matrix')).toBe(true);
      const rateBeforeMatrix = computeTotalRate(state);
      expect(buyTech(state, 'ledger-matrix')).toBe(true);
      expect(computeTotalRate(state)).toBeCloseTo(rateBeforeMatrix * 1.5, 8);
    });
  });

  describe('Prestige artifact formula & reset', () => {
    it('computes pending artifacts and permanent multipliers accurately', () => {
      expect(getArtifactGoal(0)).toBe(PRESTIGE_THRESHOLD);
      expect(computePendingArtifacts(0, 0)).toBe(0);
      expect(computePendingArtifacts(PRESTIGE_THRESHOLD - 1, 0)).toBe(0);
      expect(computePendingArtifacts(PRESTIGE_THRESHOLD, 0)).toBe(1);
      expect(computePendingArtifacts(getArtifactGoal(1), 0)).toBe(2);
      expect(computePendingArtifacts(getArtifactGoal(2), 0)).toBe(3);
      expect(computePendingArtifacts(Number.NaN, 0)).toBe(0);
      expect(computePendingArtifacts(Number.POSITIVE_INFINITY, 0)).toBe(0);
      expect(computePendingArtifacts(-100_000, 0)).toBe(0);

      // Artifacts already owned raise the goal
      expect(computePendingArtifacts(getArtifactGoal(5) - 1, 5)).toBe(0);
      expect(computePendingArtifacts(getArtifactGoal(5), 5)).toBe(1);

      expect(getPrestigeMultiplier(0)).toBe(1);
      expect(getPrestigeMultiplier(4)).toBeCloseTo(1 + 4 * ARTIFACT_BONUS, 8);
    });

    it('resets run state while preserving permanent artifacts & multiplier', () => {
      const state = createInitialState(1_000_000);
      state.energy = 100_000;
      state.runEnergyEarned = getArtifactGoal(1); // 2 artifacts
      state.owned.spark = 12;
      state.researched = ['pulse-amp'];

      const preview = getPrestigePreview(state);
      expect(preview.pendingArtifacts).toBe(2);
      expect(preview.currentMultiplier).toBe(1);
      expect(preview.nextMultiplier).toBeCloseTo(1 + 2 * ARTIFACT_BONUS, 8);
      expect(preview.nextArtifactAt).toBe(getArtifactGoal(2));
      expect(preview.progressToNext).toBe(0);

      const gained = performPrestige(state, 2_000_000);
      expect(gained).toBe(2);
      expect(state.artifacts).toBe(2);
      expect(state.prestiges).toBe(1);
      expect(state.energy).toBe(0);
      expect(state.runEnergyEarned).toBe(0);
      expect(state.owned.spark).toBe(0);
      expect(state.researched).toHaveLength(0);
      expect(computeClickPower(state)).toBeCloseTo(1 + 2 * ARTIFACT_BONUS, 8);
    });
  });

  it('starts over from a save made before the rebalance', () => {
    const old = { ...createInitialState(1), version: 1, energy: 1e12, artifacts: 5000 };
    expect(sanitizeState(old, 5000)).toEqual(createInitialState(5000));
  });

  describe('Analytical offline clamping & NaN/clock-skew guards', () => {
    it('clamps offline duration strictly to [0, 28800] seconds', () => {
      const base = 1_700_000_000_000;

      // Negative clock skew
      expect(clampOfflineSeconds(base - 60_000, base)).toBe(0);
      // Zero delta
      expect(clampOfflineSeconds(base, base)).toBe(0);
      // Normal 30 minutes
      expect(clampOfflineSeconds(base + 1_800_000, base)).toBe(1800);
      // Exceeds 8 hours -> clamped to 28800s
      expect(clampOfflineSeconds(base + 100_000_000, base)).toBe(MAX_OFFLINE_SECONDS);
      // NaN / Infinity guards
      expect(clampOfflineSeconds(Number.NaN, base)).toBe(0);
      expect(clampOfflineSeconds(base, Number.NaN)).toBe(0);
      expect(clampOfflineSeconds(Number.POSITIVE_INFINITY, base)).toBe(0);
    });

    it('grants analytical offline energy and sanitizes corrupted saves', () => {
      const base = 1_700_000_000_000;
      const state = createInitialState(base);
      state.owned.spark = 10; // 10 * 0.5 * 2 (milestone) = 10/s
      expect(computeTotalRate(state)).toBe(10);

      const preview = computeOfflineProgress(state, base + 60_000);
      expect(preview.elapsedSec).toBe(60);
      expect(preview.energyGained).toBeCloseTo(600, 6);

      const applied = applyOfflineProgress(state, base + 36_000_000); // 10h -> clamped to 8h
      expect(applied.elapsedSec).toBe(MAX_OFFLINE_SECONDS);
      expect(applied.energyGained).toBeCloseTo(10 * MAX_OFFLINE_SECONDS, 4);
      expect(state.energy).toBeCloseTo(10 * MAX_OFFLINE_SECONDS, 4);

      // Corrupted state sanitization
      const clean = sanitizeState(
        {
          version: STATE_VERSION,
          energy: Number.NaN,
          runEnergyEarned: -999,
          owned: { spark: Number.POSITIVE_INFINITY, prism: -4, conduit: 3.9 },
          researched: ['pulse-amp', 'invalid-tech', 'pulse-amp'],
          artifacts: Number.NaN,
          peakRate: Number.POSITIVE_INFINITY,
          bulkMode: 'invalid',
          savedAtMs: Number.NaN,
        },
        base
      );
      expect(clean.energy).toBe(0);
      expect(clean.runEnergyEarned).toBe(0);
      expect(clean.owned.spark).toBe(0);
      expect(clean.owned.prism).toBe(0);
      expect(clean.owned.conduit).toBe(3);
      expect(clean.researched).toEqual(['pulse-amp']);
      expect(clean.artifacts).toBe(0);
      expect(clean.peakRate).toBe(0);
      expect(clean.bulkMode).toBe('1');
      expect(clean.savedAtMs).toBe(base);

      expect(formatCompact(Number.NaN)).toBe('0');
      expect(formatCompact(Number.POSITIVE_INFINITY)).toBe('0');
      expect(formatCompact(1_500_000)).toBe('1.5M');
    });
  });
});
