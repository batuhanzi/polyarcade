import { describe, expect, it } from 'vitest';
import {
  MAX_OFFLINE_SECONDS,
  MAX_VISIBLE_DRONES,
  SECTOR_COST_GROWTH,
  SECTOR_INCOME_GROWTH,
  SECTOR_TWISTS,
  STATE_VERSION,
  computeCometReward,
  computeFleetMetrics,
  computeOfflineGain,
  computeSteadyStateRate,
  createInitialSaveState,
  executeSectorJump,
  formatCompactNumber,
  getBeamPower,
  getCargoCapacity,
  getCometSpawnInterval,
  getFleetTier,
  getFleetTierMultiplier,
  getFlightSpeed,
  getSectorJumpPreview,
  getSectorJumpThreshold,
  getSectorMultiplier,
  getSectorTwist,
  getUpgradeCost,
  getVisibleDroneCount,
  purchaseUpgrade,
  resetCurrentSector,
  sanitizeSaveState,
  type UpgradeKey,
} from '../miner-engine';

/** What the sector's twist does to the income of a new fleet, sector multiplier left out */
function startFactor(sector: number): number {
  const rate = (s: number): number =>
    computeSteadyStateRate({ ...createInitialSaveState(1), sector: s }) / getSectorMultiplier(s);
  return rate(sector) / rate(1);
}

describe('Orbit Miner — Economy, Upgrades, Prestige & Offline Engine', () => {
  describe('Steady-state drone throughput formula', () => {
    it('returns a positive finite baseline rate for initial starter state', () => {
      const state = createInitialSaveState(1000);
      const rate = computeSteadyStateRate(state);
      expect(Number.isFinite(rate)).toBe(true);
      expect(rate).toBeGreaterThan(0);
    });

    it('strictly increases rate when upgrading Drones, Beam Power, Thrusters, or Cargo Bay', () => {
      const base = createInitialSaveState(1000);
      const baseRate = computeSteadyStateRate(base);

      const moreDrones = { ...base, upgrades: { ...base.upgrades, drones: 2 } };
      expect(computeSteadyStateRate(moreDrones)).toBeCloseTo(baseRate * 2, 6);

      const moreBeam = { ...base, upgrades: { ...base.upgrades, beamPower: 1 } };
      expect(computeSteadyStateRate(moreBeam)).toBeGreaterThan(baseRate);

      const moreSpeed = { ...base, upgrades: { ...base.upgrades, thrusterSpeed: 1 } };
      expect(computeSteadyStateRate(moreSpeed)).toBeGreaterThan(baseRate);

      const moreCargo = { ...base, upgrades: { ...base.upgrades, cargoBay: 1 } };
      expect(computeSteadyStateRate(moreCargo)).toBeGreaterThan(baseRate);
    });

    it('caps visible drones at 16 and applies fleet tier scaling above 16 drones', () => {
      expect(getVisibleDroneCount(1)).toBe(1);
      expect(getVisibleDroneCount(16)).toBe(MAX_VISIBLE_DRONES);
      expect(getVisibleDroneCount(24)).toBe(MAX_VISIBLE_DRONES);

      expect(getFleetTier(1)).toBe(1);
      expect(getFleetTier(16)).toBe(1);
      expect(getFleetTier(17)).toBe(2);
      expect(getFleetTier(33)).toBe(3);

      expect(getFleetTierMultiplier(16)).toBe(1);
      expect(getFleetTierMultiplier(17)).toBeCloseTo(1.25, 6);

      const s16 = createInitialSaveState(1000);
      s16.upgrades.drones = 16;
      const s17 = createInitialSaveState(1000);
      s17.upgrades.drones = 17;

      const m16 = computeFleetMetrics(s16);
      const m17 = computeFleetMetrics(s17);
      expect(m17.totalRate).toBeCloseTo(m16.perDroneRate * 17 * 1.25, 6);
    });
  });

  describe('Upgrade cost curves & purchases', () => {
    it('grows upgrade costs monotonically across all 5 upgrade tracks', () => {
      const keys = ['drones', 'beamPower', 'thrusterSpeed', 'cargoBay', 'cometScanner'] as const;
      for (const key of keys) {
        const startLv = key === 'drones' ? 1 : 0;
        let prev = getUpgradeCost(key, startLv);
        expect(prev).toBeGreaterThan(0);
        for (let lv = startLv + 1; lv <= startLv + 8; lv++) {
          const next = getUpgradeCost(key, lv);
          expect(next).toBeGreaterThan(prev);
          prev = next;
        }
      }
    });

    it('deducts crystals, increments level, and updates peakRate on purchase', () => {
      const state = createInitialSaveState(1000);
      const cost = getUpgradeCost('beamPower', 0);
      state.crystals = cost - 1;
      expect(purchaseUpgrade(state, 'beamPower')).toBe(false);
      expect(state.upgrades.beamPower).toBe(0);

      state.crystals = cost + 5;
      expect(purchaseUpgrade(state, 'beamPower')).toBe(true);
      expect(state.upgrades.beamPower).toBe(1);
      expect(state.crystals).toBe(5);
      expect(state.peakRate).toBeGreaterThan(0);
    });

    it('raises prices with the sector, for the shown price and the purchase alike', () => {
      const state = createInitialSaveState(1000);
      state.sector = 3;
      const cost = getUpgradeCost('beamPower', 0, 3);
      expect(cost).toBe(Math.floor(getUpgradeCost('beamPower', 0) * SECTOR_COST_GROWTH ** 2));
      state.crystals = cost - 1;
      expect(purchaseUpgrade(state, 'beamPower')).toBe(false);
      state.crystals = cost;
      expect(purchaseUpgrade(state, 'beamPower')).toBe(true);
      expect(SECTOR_COST_GROWTH).toBeLessThanOrEqual(SECTOR_INCOME_GROWTH);
    });

    it('starts over from a save made before the rebalance', () => {
      const old = { ...createInitialSaveState(1), version: 1, crystals: 1e12, sector: 40 };
      expect(sanitizeSaveState(old, 5000)).toEqual(createInitialSaveState(5000));
    });

    it('improves comet frequency and reward with Comet Scanner upgrades', () => {
      const state = createInitialSaveState(1000);
      const baseInterval = getCometSpawnInterval(0);
      const upInterval = getCometSpawnInterval(3);
      expect(upInterval).toBeLessThan(baseInterval);
      expect(getCometSpawnInterval(100)).toBeGreaterThanOrEqual(5.5);

      const baseReward = computeCometReward(state);
      state.upgrades.cometScanner = 2;
      expect(computeCometReward(state)).toBeGreaterThan(baseReward);
    });
  });

  describe('Sector Jump prestige multiplier', () => {
    it('scales sector multiplier and jump threshold exponentially', () => {
      expect(getSectorMultiplier(1)).toBe(1);
      expect(getSectorMultiplier(2)).toBeCloseTo(2.2, 6);
      expect(getSectorMultiplier(3)).toBeCloseTo(4.84, 6);
      expect(getSectorJumpThreshold(2)).toBeGreaterThan(getSectorJumpThreshold(1));
    });

    it('blocks Sector Jump until threshold is met, then resets sector fleet and multiplies rate', () => {
      const state = createInitialSaveState(1000);
      const threshold = getSectorJumpThreshold(1);

      state.sectorCrystalsEarned = threshold - 1;
      expect(getSectorJumpPreview(state).canJump).toBe(false);
      expect(executeSectorJump(state, 2000)).toBe(false);
      expect(state.sector).toBe(1);

      state.crystals = 500;
      state.sectorCrystalsEarned = threshold;
      state.totalCrystalsEarned = threshold;
      state.upgrades.drones = 6;
      state.upgrades.beamPower = 4;

      const baseStarterRate = computeSteadyStateRate(createInitialSaveState(1000));
      expect(executeSectorJump(state, 3000)).toBe(true);
      expect(state.sector).toBe(2);
      expect(state.crystals).toBe(0);
      expect(state.sectorCrystalsEarned).toBe(0);
      expect(state.upgrades.drones).toBe(1);
      expect(state.upgrades.beamPower).toBe(0);
      expect(state.totalCrystalsEarned).toBe(threshold);
      expect(computeSteadyStateRate(state)).toBeCloseTo(
        baseStarterRate * 2.2 * startFactor(2),
        6
      );
    });

    it('resetCurrentSector preserves sector multiplier and lifetime stats', () => {
      const state = createInitialSaveState(1000);
      state.sector = 3;
      state.crystals = 250;
      state.sectorCrystalsEarned = 250;
      state.totalCrystalsEarned = 9000;
      state.upgrades.drones = 5;

      resetCurrentSector(state, 5000);
      expect(state.sector).toBe(3);
      expect(state.crystals).toBe(0);
      expect(state.sectorCrystalsEarned).toBe(0);
      expect(state.upgrades.drones).toBe(1);
      expect(state.totalCrystalsEarned).toBe(9000);
    });
  });

  describe('Sector twists', () => {
    const inSector = (sector: number) => ({ ...createInitialSaveState(1), sector });
    const sectorOf = (id: string) => 2 + SECTOR_TWISTS.findIndex((t) => t.id === id);

    it('gives every sector after the first a twist, never the same twice in a row', () => {
      expect(getSectorTwist(1)).toBeNull();
      expect(getSectorTwist(2)?.id).toBe('rich-ore');
      for (let s = 2; s < 40; s++) {
        expect(getSectorTwist(s)).not.toBeNull();
        expect(getSectorTwist(s)).not.toBe(getSectorTwist(s + 1));
      }
      expect(new Set(SECTOR_TWISTS.map((t) => t.id)).size).toBe(SECTOR_TWISTS.length);
    });

    it('applies ore, speed, beam, cargo and unloading to the rate', () => {
      const plain = computeFleetMetrics(createInitialSaveState(1));
      const rich = computeFleetMetrics(inSector(sectorOf('rich-ore')));
      expect(rich.flightSpeed).toBeCloseTo(plain.flightSpeed / 2, 6);
      expect(rich.totalRate).toBeCloseTo(
        (rich.cargoCapacity / rich.cycleTimeSec) * rich.sectorMultiplier * 1.25,
        6
      );
      const hard = computeFleetMetrics(inSector(sectorOf('hard-rock')));
      expect(hard.mineTimeSec).toBeCloseTo(plain.mineTimeSec / 0.4, 6);
      const wind = computeFleetMetrics(inSector(sectorOf('solar-wind')));
      expect(wind.cargoCapacity).toBeCloseTo(plain.cargoCapacity * 0.6, 6);
      const dock = computeFleetMetrics(inSector(sectorOf('slow-dock')));
      expect(dock.cycleTimeSec).toBeCloseTo(plain.cycleTimeSec - plain.unloadSec + 4, 6);
    });

    it('applies price changes to the shown price and the purchase alike', () => {
      const sector = sectorOf('drone-sale');
      const plain = 15 * SECTOR_COST_GROWTH ** (sector - 1);
      const cost = getUpgradeCost('drones', 1, sector);
      expect(cost).toBe(Math.floor(plain / 3));
      const state = { ...inSector(sector), crystals: cost - 1 };
      expect(purchaseUpgrade(state, 'drones')).toBe(false);
      state.crystals = cost;
      expect(purchaseUpgrade(state, 'drones')).toBe(true);
    });

    it('sends twice as many, smaller comets in a comet shower', () => {
      const sector = sectorOf('comet-shower');
      for (const level of [0, 4, 30]) {
        expect(getCometSpawnInterval(level, sector)).toBeCloseTo(getCometSpawnInterval(level) / 2, 6);
      }
      const state = inSector(sector);
      state.upgrades.drones = 10;
      expect(computeCometReward(state)).toBe(Math.round(computeSteadyStateRate(state) * 3 * 0.75));
    });

    it('changes which purchases pay off fastest', () => {
      const firstBuys = (sector: number): string => {
        const state = inSector(sector);
        const keys: UpgradeKey[] = ['drones', 'beamPower', 'thrusterSpeed', 'cargoBay'];
        let order = '';
        for (let i = 0; i < 10; i++) {
          const payback = (key: UpgradeKey): number => {
            const before = computeSteadyStateRate(state);
            const upgrades = { ...state.upgrades, [key]: state.upgrades[key] + 1 };
            const gain = computeSteadyStateRate({ ...state, upgrades }) - before;
            return getUpgradeCost(key, state.upgrades[key], sector) / gain;
          };
          const best = keys.reduce((a, b) => (payback(b) < payback(a) ? b : a));
          state.upgrades[best]++;
          order += best[0];
        }
        return order;
      };
      const usual = firstBuys(1);
      const count = (order: string, letter: string) => order.split(letter).length - 1;
      expect(count(firstBuys(sectorOf('drone-sale')), 'd')).toBeGreaterThan(count(usual, 'd'));
      expect(count(firstBuys(sectorOf('drone-shortage')), 'd')).toBeLessThan(count(usual, 'd'));
      expect(count(firstBuys(sectorOf('solar-wind')), 't')).toBeGreaterThan(count(usual, 't'));
      expect(count(firstBuys(sectorOf('rich-ore')), 't')).toBeGreaterThan(count(usual, 't'));
      expect(count(firstBuys(sectorOf('hard-rock')), 'b')).toBeGreaterThan(count(usual, 'b'));
      expect(count(firstBuys(sectorOf('slow-dock')), 'c')).toBeGreaterThan(count(usual, 'c'));
    });

    it('keeps a save from before the twists as it was', () => {
      const old = { ...createInitialSaveState(1), sector: 5, crystals: 77, sectorCrystalsEarned: 900 };
      const state = sanitizeSaveState(old, 5);
      expect(state).toMatchObject({ sector: 5, crystals: 77, sectorCrystalsEarned: 900 });
      expect(state.twistSeen).toBeUndefined();
      expect(sanitizeSaveState({ ...old, twistSeen: 5 }, 5).twistSeen).toBe(5);
      expect(sanitizeSaveState({ ...old, twistSeen: 'x' }, 5).twistSeen).toBeUndefined();
    });
  });

  describe('Analytical offline progress clamping & guards', () => {
    it('returns zero gain for negative or zero elapsed time', () => {
      expect(computeOfflineGain(5000, 4000, 10)).toEqual({
        elapsedSec: 0,
        gained: 0,
        clamped: false,
      });
      expect(computeOfflineGain(5000, 5000, 10)).toEqual({
        elapsedSec: 0,
        gained: 0,
        clamped: false,
      });
    });

    it('computes exact analytical gain for normal elapsed durations', () => {
      const res = computeOfflineGain(1_000_000, 1_000_000 + 120_000, 5.5);
      expect(res.clamped).toBe(false);
      expect(res.elapsedSec).toBe(120);
      expect(res.gained).toBeCloseTo(660, 6);
    });

    it('strictly clamps elapsed durations greater than 8 hours (28800s)', () => {
      const tenHoursMs = 10 * 3600 * 1000;
      const res = computeOfflineGain(1_000_000, 1_000_000 + tenHoursMs, 4);
      expect(res.clamped).toBe(true);
      expect(res.elapsedSec).toBe(MAX_OFFLINE_SECONDS);
      expect(res.gained).toBeCloseTo(MAX_OFFLINE_SECONDS * 4, 6);
    });

    it('safely guards against NaN, Infinity, and negative rates', () => {
      expect(computeOfflineGain(Number.NaN, 5000, 10).gained).toBe(0);
      expect(computeOfflineGain(1000, Number.NaN, 10).gained).toBe(0);
      expect(computeOfflineGain(1000, 5000, Number.NaN).gained).toBe(0);
      expect(computeOfflineGain(1000, Number.POSITIVE_INFINITY, 10).gained).toBe(0);
      expect(computeOfflineGain(1000, 5000, Number.POSITIVE_INFINITY).gained).toBe(0);
      expect(computeOfflineGain(1000, 5000, -5).gained).toBe(0);
    });

    it('sanitizes corrupted save payloads safely', () => {
      const sanitized = sanitizeSaveState(
        {
          version: STATE_VERSION,
          crystals: Number.NaN,
          sector: -3,
          upgrades: { drones: 0, beamPower: -2, thrusterSpeed: Number.POSITIVE_INFINITY },
          peakRate: -10,
        },
        9999
      );
      expect(sanitized.crystals).toBe(0);
      expect(sanitized.sector).toBe(1);
      expect(sanitized.upgrades.drones).toBe(1);
      expect(sanitized.upgrades.beamPower).toBe(0);
      expect(sanitized.upgrades.thrusterSpeed).toBe(0);
      expect(sanitized.peakRate).toBe(0);
      expect(formatCompactNumber(Number.NaN)).toBe('0');
      expect(getBeamPower(0)).toBeGreaterThan(0);
      expect(getFlightSpeed(0)).toBeGreaterThan(0);
      expect(getCargoCapacity(0)).toBeGreaterThan(0);
    });
  });
});
