import { formatFixed, formatInteger } from '../../core/i18n';
import { t, type Text } from './tr';
/**
 * Orbit Miner — Pure Economy, Upgrade, Prestige & Offline Progress Engine.
 * Zero DOM/Canvas dependencies so all formulas are deterministic and unit-tested.
 */

export type UpgradeKey =
  | 'drones'
  | 'beamPower'
  | 'thrusterSpeed'
  | 'cargoBay'
  | 'cometScanner';

export interface MinerUpgrades {
  /** Total drone count (starts at 1; up to 16 visible + fleet tier scaling above 16) */
  drones: number;
  beamPower: number;
  thrusterSpeed: number;
  cargoBay: number;
  cometScanner: number;
}

export interface OrbitMinerSaveState {
  version: typeof STATE_VERSION;
  crystals: number;
  sectorCrystalsEarned: number;
  totalCrystalsEarned: number;
  sector: number;
  upgrades: MinerUpgrades;
  peakRate: number;
  cometsCaught: number;
  savedAtMs: number;
  /** Last sector whose twist was announced; missing in saves from before the twists */
  twistSeen?: number;
}

export interface SectorTwist {
  id: string;
  name: Text;
  /** One line with the good and the bad side; must agree with the factors below */
  text: Text;
  /** Factors on the normal value; left out means unchanged */
  ore?: number;
  beam?: number;
  speed?: number;
  cargo?: number;
  cost?: Partial<Record<UpgradeKey, number>>;
  /** How many times as often comets come */
  cometRate?: number;
  cometValue?: number;
  unloadSec?: number;
}

export interface OfflineGainResult {
  elapsedSec: number;
  gained: number;
  clamped: boolean;
}

export interface SectorJumpPreview {
  canJump: boolean;
  currentSector: number;
  nextSector: number;
  currentMultiplier: number;
  nextMultiplier: number;
  threshold: number;
  earnedInSector: number;
  progress: number;
}

export interface FleetMetrics {
  visibleDrones: number;
  fleetTier: number;
  fleetTierMultiplier: number;
  beamPower: number;
  flightSpeed: number;
  cargoCapacity: number;
  roundTripSec: number;
  mineTimeSec: number;
  unloadSec: number;
  cycleTimeSec: number;
  perDroneRate: number;
  sectorMultiplier: number;
  oreMultiplier: number;
  totalRate: number;
}

/** Saves of another version are dropped: version 1 numbers do not fit the current prices */
export const STATE_VERSION = 2;
export const MAX_VISIBLE_DRONES = 16;
export const MAX_OFFLINE_SECONDS = 28800; // 8 hours strict cap
export const MIN_OFFLINE_TOAST_SECONDS = 10;
export const NOMINAL_ORBIT_RADIUS = 190; // Reference px radius for analytical cycle math
export const UNLOAD_PAUSE_SEC = 0.25;

export const UPGRADE_BASE_COSTS: Readonly<Record<UpgradeKey, number>> = {
  drones: 15,
  beamPower: 20,
  thrusterSpeed: 25,
  cargoBay: 30,
  cometScanner: 45,
};

export const UPGRADE_COST_GROWTH: Readonly<Record<UpgradeKey, number>> = {
  drones: 1.55,
  beamPower: 1.6,
  thrusterSpeed: 1.6,
  cargoBay: 1.62,
  cometScanner: 1.58,
};

/**
 * Pacing. Prices rise with the sector, a little less than income does, so each sector starts
 * faster but its much larger goal takes longer. __tests__/pacing.test.ts holds the timings.
 */
export const SECTOR_INCOME_GROWTH = 2.2;
export const SECTOR_COST_GROWTH = 2.2;
export const SECTOR_GOAL_BASE = 300_000;
export const SECTOR_GOAL_GROWTH = 5;

/** Each one makes a different upgrade the best buy. Sector 2 has the first; after the last they repeat. */
export const SECTOR_TWISTS: readonly SectorTwist[] = [
  {
    id: 'rich-ore',
    name: 'Rich ore',
    text: 'Ore is worth 25% more, but drones fly half as fast.',
    ore: 1.25,
    speed: 0.5,
  },
  {
    id: 'comet-shower',
    name: 'Comet shower',
    text: 'Comets come twice as often but pay 25% less, and ore is worth 10% less.',
    ore: 0.9,
    cometRate: 2,
    cometValue: 0.75,
  },
  {
    id: 'drone-sale',
    name: 'Drone sale',
    text: 'Drones cost a third, but other upgrades cost 50% more.',
    cost: { drones: 1 / 3, beamPower: 1.5, thrusterSpeed: 1.5, cargoBay: 1.5, cometScanner: 1.5 },
  },
  {
    id: 'hard-rock',
    name: 'Hard rock',
    text: 'Ore is worth twice as much, but beams cut 60% slower.',
    ore: 2,
    beam: 0.4,
  },
  {
    id: 'solar-wind',
    name: 'Solar wind',
    text: 'Thrusters cost 90% less, but drones carry 40% less.',
    cost: { thrusterSpeed: 0.1 },
    cargo: 0.6,
  },
  {
    id: 'drone-shortage',
    name: 'Drone shortage',
    text: 'Drones cost three times as much, but other upgrades cost a third less.',
    cost: {
      drones: 3,
      beamPower: 2 / 3,
      thrusterSpeed: 2 / 3,
      cargoBay: 2 / 3,
      cometScanner: 2 / 3,
    },
  },
  {
    id: 'slow-dock',
    name: 'Slow dock',
    text: 'Ore is worth 2.5 times as much, but unloading takes 4 seconds.',
    ore: 2.5,
    unloadSec: 4,
  },
];

/** The same for everyone; sector 1 has none */
export function getSectorTwist(sector: number): SectorTwist | null {
  const s = safeInt(sector, 1, 1);
  return s < 2 ? null : SECTOR_TWISTS[(s - 2) % SECTOR_TWISTS.length];
}

const COMPACT_TIERS: readonly [number, string][] = [
  [1e18, 'Qi'],
  [1e15, 'Qa'],
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'K'],
];

export function createInitialUpgrades(): MinerUpgrades {
  return {
    drones: 1,
    beamPower: 0,
    thrusterSpeed: 0,
    cargoBay: 0,
    cometScanner: 0,
  };
}

export function createInitialSaveState(nowMs: number = Date.now()): OrbitMinerSaveState {
  const safeNow = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
  return {
    version: STATE_VERSION,
    crystals: 0,
    sectorCrystalsEarned: 0,
    totalCrystalsEarned: 0,
    sector: 1,
    upgrades: createInitialUpgrades(),
    peakRate: 0,
    cometsCaught: 0,
    savedAtMs: safeNow,
  };
}

function safeNonNeg(v: unknown, fallback = 0): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return fallback;
  return v;
}

function safeInt(v: unknown, min: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.floor(v));
}

export function sanitizeSaveState(
  raw: unknown,
  nowMs: number = Date.now()
): OrbitMinerSaveState {
  const fresh = createInitialSaveState(nowMs);
  if (!raw || typeof raw !== 'object') return fresh;
  if ((raw as { version?: unknown }).version !== STATE_VERSION) return fresh;

  const r = raw as Partial<OrbitMinerSaveState>;
  const rawUp = (r.upgrades && typeof r.upgrades === 'object'
    ? r.upgrades
    : {}) as Partial<MinerUpgrades>;

  const state: OrbitMinerSaveState = {
    version: STATE_VERSION,
    crystals: safeNonNeg(r.crystals, 0),
    sectorCrystalsEarned: safeNonNeg(r.sectorCrystalsEarned, 0),
    totalCrystalsEarned: safeNonNeg(r.totalCrystalsEarned, 0),
    sector: safeInt(r.sector, 1, 1),
    upgrades: {
      drones: safeInt(rawUp.drones, 1, 1),
      beamPower: safeInt(rawUp.beamPower, 0, 0),
      thrusterSpeed: safeInt(rawUp.thrusterSpeed, 0, 0),
      cargoBay: safeInt(rawUp.cargoBay, 0, 0),
      cometScanner: safeInt(rawUp.cometScanner, 0, 0),
    },
    peakRate: safeNonNeg(r.peakRate, 0),
    cometsCaught: safeInt(r.cometsCaught, 0, 0),
    savedAtMs: safeNonNeg(r.savedAtMs, fresh.savedAtMs),
  };

  if (typeof r.twistSeen === 'number') state.twistSeen = safeInt(r.twistSeen, 0, 0);

  if (state.totalCrystalsEarned < state.sectorCrystalsEarned) {
    state.totalCrystalsEarned = state.sectorCrystalsEarned;
  }

  return state;
}

/**
 * Cost to buy the next level of an upgrade.
 * Note: `drones` starts at level 1 (so buying drone #2 uses exponent 0).
 */
export function getUpgradeCost(key: UpgradeKey, currentLevel: number, sector = 1): number {
  const twistCost = getSectorTwist(sector)?.cost?.[key] ?? 1;
  const base =
    UPGRADE_BASE_COSTS[key] * twistCost * Math.pow(SECTOR_COST_GROWTH, safeInt(sector, 1, 1) - 1);
  if (!Number.isFinite(currentLevel)) return base;
  const growth = UPGRADE_COST_GROWTH[key];
  const exp = key === 'drones' ? Math.max(0, Math.floor(currentLevel) - 1) : Math.max(0, Math.floor(currentLevel));
  const raw = base * Math.pow(growth, exp);
  if (!Number.isFinite(raw)) return Number.MAX_SAFE_INTEGER;
  return Math.floor(raw);
}

/** Fleet tier increases every 16 drones (1..16 = Tier 1, 17..32 = Tier 2, etc.) */
export function getFleetTier(droneCount: number): number {
  const safe = safeInt(droneCount, 1, 1);
  return Math.floor((safe - 1) / MAX_VISIBLE_DRONES) + 1;
}

export function getVisibleDroneCount(droneCount: number): number {
  const safe = safeInt(droneCount, 1, 1);
  return Math.min(MAX_VISIBLE_DRONES, safe);
}

export function getFleetTierMultiplier(droneCount: number): number {
  const tier = getFleetTier(droneCount);
  return Math.pow(1.25, tier - 1);
}

export function getBeamPower(level: number): number {
  const lv = safeInt(level, 0, 0);
  return 2.5 * Math.pow(1.24, lv);
}

export function getFlightSpeed(level: number): number {
  const lv = safeInt(level, 0, 0);
  return 135 * Math.pow(1.12, lv);
}

export function getCargoCapacity(level: number): number {
  const lv = safeInt(level, 0, 0);
  return 8 * Math.pow(1.24, lv);
}

export function getCometSpawnInterval(level: number, sector = 1): number {
  const lv = safeInt(level, 0, 0);
  return Math.max(8, 18 * Math.pow(0.88, lv)) / (getSectorTwist(sector)?.cometRate ?? 1);
}

export function getCometValueMultiplier(level: number, sector = 1): number {
  const lv = safeInt(level, 0, 0);
  return (1 + 0.12 * lv) * (getSectorTwist(sector)?.cometValue ?? 1);
}

/** Permanent sector prestige multiplier: Sector 1 = 1x, Sector 2 = 2.2x, Sector 3 = 4.84x... */
export function getSectorMultiplier(sector: number): number {
  const s = safeInt(sector, 1, 1);
  return Math.pow(SECTOR_INCOME_GROWTH, s - 1);
}

/** Crystals required in the current sector to unlock Sector Jump */
export function getSectorJumpThreshold(sector: number): number {
  const s = safeInt(sector, 1, 1);
  const raw = SECTOR_GOAL_BASE * Math.pow(SECTOR_GOAL_GROWTH, s - 1);
  if (!Number.isFinite(raw)) return Number.MAX_SAFE_INTEGER;
  return Math.floor(raw);
}

/**
 * Full analytical breakdown of autonomous drone fleet steady-state throughput.
 */
export function computeFleetMetrics(state: OrbitMinerSaveState): FleetMetrics {
  const drones = safeInt(state.upgrades.drones, 1, 1);
  const visibleDrones = getVisibleDroneCount(drones);
  const fleetTier = getFleetTier(drones);
  const fleetTierMultiplier = getFleetTierMultiplier(drones);
  const twist = getSectorTwist(state.sector);
  const beamPower = getBeamPower(state.upgrades.beamPower) * (twist?.beam ?? 1);
  const flightSpeed = getFlightSpeed(state.upgrades.thrusterSpeed) * (twist?.speed ?? 1);
  const cargoCapacity = getCargoCapacity(state.upgrades.cargoBay) * (twist?.cargo ?? 1);
  const unloadSec = twist?.unloadSec ?? UNLOAD_PAUSE_SEC;
  const oreMultiplier = twist?.ore ?? 1;
  const sectorMultiplier = getSectorMultiplier(state.sector);

  const roundTripSec = (2 * NOMINAL_ORBIT_RADIUS) / flightSpeed;
  const mineTimeSec = cargoCapacity / beamPower;
  const cycleTimeSec = roundTripSec + mineTimeSec + unloadSec;
  const perDroneRate = cycleTimeSec > 0 ? cargoCapacity / cycleTimeSec : 0;
  const rawTotal = perDroneRate * drones * fleetTierMultiplier * sectorMultiplier * oreMultiplier;
  const totalRate = Number.isFinite(rawTotal) && rawTotal >= 0 ? rawTotal : 0;

  return {
    visibleDrones,
    fleetTier,
    fleetTierMultiplier,
    beamPower,
    flightSpeed,
    cargoCapacity,
    roundTripSec,
    mineTimeSec,
    unloadSec,
    cycleTimeSec,
    perDroneRate,
    sectorMultiplier,
    oreMultiplier,
    totalRate,
  };
}

/**
 * Analytical steady-state crystal harvest rate (crystals / second).
 */
export function computeSteadyStateRate(state: OrbitMinerSaveState): number {
  return computeFleetMetrics(state).totalRate;
}

/**
 * Reward for intercepting a golden comet. Scales with steady-state rate and Comet Scanner level.
 */
export function computeCometReward(state: OrbitMinerSaveState): number {
  const rate = computeSteadyStateRate(state);
  const scannerMult = getCometValueMultiplier(state.upgrades.cometScanner, state.sector);
  const base = Math.max(12 * getSectorMultiplier(state.sector), rate * 3);
  const reward = base * scannerMult;
  return Number.isFinite(reward) && reward > 0 ? Math.round(reward) : 12;
}

/**
 * Analytical offline crystal gain, strictly clamped to [0, 28800] seconds (8 hours max),
 * with full NaN / Infinity / negative guards. Never frame-simulates elapsed time.
 */
export function computeOfflineGain(
  savedAtMs: number,
  nowMs: number,
  ratePerSec: number
): OfflineGainResult {
  if (
    !Number.isFinite(savedAtMs) ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(ratePerSec) ||
    ratePerSec <= 0
  ) {
    return { elapsedSec: 0, gained: 0, clamped: false };
  }

  const rawSec = (nowMs - savedAtMs) / 1000;
  if (!Number.isFinite(rawSec) || rawSec <= 0) {
    return { elapsedSec: 0, gained: 0, clamped: false };
  }

  const clamped = rawSec > MAX_OFFLINE_SECONDS;
  const elapsedSec = clamped ? MAX_OFFLINE_SECONDS : rawSec;
  const gained = elapsedSec * ratePerSec;

  if (!Number.isFinite(gained) || gained <= 0) {
    return { elapsedSec: 0, gained: 0, clamped: false };
  }

  return { elapsedSec, gained, clamped };
}

/**
 * Live preview for Sector Jump prestige button and modal.
 */
export function getSectorJumpPreview(state: OrbitMinerSaveState): SectorJumpPreview {
  const currentSector = safeInt(state.sector, 1, 1);
  const nextSector = currentSector + 1;
  const currentMultiplier = getSectorMultiplier(currentSector);
  const nextMultiplier = getSectorMultiplier(nextSector);
  const threshold = getSectorJumpThreshold(currentSector);
  const earnedInSector = safeNonNeg(state.sectorCrystalsEarned, 0);
  const progress = threshold > 0 ? Math.min(1, earnedInSector / threshold) : 1;

  return {
    canJump: earnedInSector >= threshold,
    currentSector,
    nextSector,
    currentMultiplier,
    nextMultiplier,
    threshold,
    earnedInSector,
    progress,
  };
}

/**
 * Attempts to buy 1 level of `key`. Mutates `state` in place and returns true if purchased.
 */
export function purchaseUpgrade(state: OrbitMinerSaveState, key: UpgradeKey): boolean {
  const cost = getUpgradeCost(key, state.upgrades[key], state.sector);
  if (!Number.isFinite(cost) || state.crystals < cost) return false;
  state.crystals = Math.max(0, state.crystals - cost);
  state.upgrades[key] += 1;
  const rate = computeSteadyStateRate(state);
  if (rate > state.peakRate) {
    state.peakRate = rate;
  }
  return true;
}

/**
 * Executes a Sector Jump prestige if eligible. Returns true on success.
 */
export function executeSectorJump(
  state: OrbitMinerSaveState,
  nowMs: number = Date.now()
): boolean {
  const preview = getSectorJumpPreview(state);
  if (!preview.canJump) return false;

  state.sector = preview.nextSector;
  state.crystals = 0;
  state.sectorCrystalsEarned = 0;
  state.upgrades = createInitialUpgrades();
  state.savedAtMs = Number.isFinite(nowMs) ? nowMs : state.savedAtMs;

  const rate = computeSteadyStateRate(state);
  if (rate > state.peakRate) {
    state.peakRate = rate;
  }
  return true;
}

/**
 * Resets only the current sector (keeps sector number, multiplier, lifetime stats & peakRate).
 */
export function resetCurrentSector(
  state: OrbitMinerSaveState,
  nowMs: number = Date.now()
): void {
  state.crystals = 0;
  state.sectorCrystalsEarned = 0;
  state.upgrades = createInitialUpgrades();
  state.savedAtMs = Number.isFinite(nowMs) ? nowMs : state.savedAtMs;
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e21) {
    return `${sign}${abs.toExponential(1).replace('+', '')}`;
  }
  for (const [threshold, suffix] of COMPACT_TIERS) {
    if (abs >= threshold) {
      return `${sign}${formatFixed(abs / threshold, 1)}${suffix}`;
    }
  }
  if (abs >= 100) return `${sign}${formatInteger(Math.floor(abs))}`;
  if (abs >= 10) return `${sign}${Math.floor(abs)}`;
  return `${sign}${formatFixed(abs, abs % 1 === 0 ? 0 : 1)}`;
}

export function formatMultiplier(value: number, decimals: number): string {
  return value < 1000 ? formatFixed(value, decimals) : formatCompactNumber(value);
}

export function formatCompactRateLocal(value: number): string {
  if (!Number.isFinite(value)) return t('{n}/s', { n: 0 });
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e21) {
    return t('{n}/s', { n: `${sign}${abs.toExponential(1).replace('+', '')}` });
  }
  for (const [threshold, suffix] of COMPACT_TIERS) {
    if (abs >= threshold) {
      return t('{n}/s', { n: `${sign}${formatFixed(abs / threshold, 1)}${suffix}` });
    }
  }
  return t('{n}/s', { n: `${sign}${formatFixed(abs, abs % 1 === 0 ? 0 : 1)}` });
}

export function formatElapsedDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return t('{s}s', { s: 0 });
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) return t('{h}h {m}m', { h: hrs, m: mins });
  if (mins > 0) return t('{m}m {s}s', { m: mins, s: secs });
  return t('{s}s', { s: secs });
}
