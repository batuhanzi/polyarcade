import { formatFixed, formatInteger } from '../../core/i18n';
import {
  AUTO_BUY_SHARE,
  BULK_DISCOUNT_FROM,
  SHOP_MAP,
  createEmptyShop,
  getAutoBuyGenerators,
  getAutoPulses,
  getAwayFactor,
  getBulkPriceFactor,
  getHeadStart,
  getKeptTechs,
  getPulseShare,
  getSeals,
  getStartEnergy,
  getTechPriceFactor,
  sanitizeShop,
  type ShopId,
  type ShopLevels,
} from './ledger-shop';
import { t, type Text } from './tr';

export type GeneratorId = 'spark' | 'prism' | 'conduit' | 'reactor' | 'singularity';
export type BulkBuyMode = '1' | '10' | 'max';
export type TechId =
  | 'pulse-amp'
  | 'spark-coil'
  | 'prism-lens'
  | 'harmonic-tap'
  | 'conduit-bus'
  | 'reactor-core'
  | 'singularity-well'
  | 'ledger-matrix';

export interface GeneratorDef {
  readonly id: GeneratorId;
  readonly name: Text;
  readonly baseCost: number;
  readonly growth: number;
  readonly baseRate: number;
  readonly shapeIndex: number;
}

export interface TechRequirement {
  readonly techIds?: readonly TechId[];
  readonly generator?: { readonly id: GeneratorId; readonly minOwned: number };
}

export interface TechDef {
  readonly id: TechId;
  readonly name: Text;
  readonly effectLabel: Text;
  readonly cost: number;
  readonly requires: TechRequirement;
  readonly requiresLabel: Text;
}

export interface MilestoneProgress {
  readonly current: number;
  readonly next: number | null;
  readonly multiplier: number;
  readonly progress: number;
  readonly label: string;
}

export interface BulkQuote {
  readonly count: number;
  readonly cost: number;
  readonly affordable: boolean;
}

export interface PrestigePreview {
  readonly pendingArtifacts: number;
  readonly currentMultiplier: number;
  readonly nextMultiplier: number;
  readonly nextArtifactAt: number;
  readonly progressToNext: number;
}

export interface OfflineProgressResult {
  readonly elapsedSec: number;
  readonly energyGained: number;
}

export interface LedgerState {
  version: number;
  energy: number;
  runEnergyEarned: number;
  owned: Record<GeneratorId, number>;
  researched: TechId[];
  artifacts: number;
  prestiges: number;
  /** Permanent upgrades bought with Seals */
  shop: ShopLevels;
  peakRate: number;
  totalClicks: number;
  bulkMode: BulkBuyMode;
  savedAtMs: number;
}

/** Saves of another version are dropped: version 1 numbers do not fit the current prices */
export const STATE_VERSION = 2;
export const MAX_OFFLINE_SECONDS = 28_800; // 8 hours
export const OFFLINE_TOAST_MIN_SECONDS = 10;
/**
 * Pacing. The first artifact needs PRESTIGE_THRESHOLD energy in one run, and every further one
 * ARTIFACT_GROWTH times as much, on top of the multiplier those artifacts give. __tests__/pacing.test.ts holds the timings.
 */
export const PRESTIGE_THRESHOLD = 20_000_000;
export const ARTIFACT_GROWTH = 2.2;
export const ARTIFACT_BONUS = 0.1;
export const MAX_BULK_CAP = 10_000;

export const MILESTONE_THRESHOLDS: readonly number[] = [10, 25, 50, 100];

export const GENERATORS: readonly GeneratorDef[] = [
  { id: 'spark', name: 'Spark', baseCost: 15, growth: 1.15, baseRate: 0.5, shapeIndex: 0 },
  { id: 'prism', name: 'Prism', baseCost: 120, growth: 1.15, baseRate: 3.5, shapeIndex: 1 },
  { id: 'conduit', name: 'Conduit', baseCost: 1_100, growth: 1.15, baseRate: 24, shapeIndex: 2 },
  { id: 'reactor', name: 'Reactor', baseCost: 12_000, growth: 1.15, baseRate: 180, shapeIndex: 4 },
  {
    id: 'singularity',
    name: 'Singularity',
    baseCost: 150_000,
    growth: 1.15,
    baseRate: 1_450,
    shapeIndex: 5,
  },
];

export const GENERATOR_MAP: Readonly<Record<GeneratorId, GeneratorDef>> = {
  spark: GENERATORS[0],
  prism: GENERATORS[1],
  conduit: GENERATORS[2],
  reactor: GENERATORS[3],
  singularity: GENERATORS[4],
};

export const TECH_NODES: readonly TechDef[] = [
  {
    id: 'pulse-amp',
    name: 'Pulse Amp',
    effectLabel: '×2 Click',
    cost: 50,
    requires: {},
    requiresLabel: 'Available',
  },
  {
    id: 'spark-coil',
    name: 'Spark Coil',
    effectLabel: '×2 Spark',
    cost: 250,
    requires: { generator: { id: 'spark', minOwned: 5 } },
    requiresLabel: '5 Spark',
  },
  {
    id: 'prism-lens',
    name: 'Prism Lens',
    effectLabel: '×2 Prism',
    cost: 1_800,
    requires: { generator: { id: 'prism', minOwned: 5 } },
    requiresLabel: '5 Prism',
  },
  {
    id: 'harmonic-tap',
    name: 'Harmonic Tap',
    effectLabel: '+3% Rate/Click',
    cost: 4_500,
    requires: { techIds: ['pulse-amp'] },
    requiresLabel: 'Pulse Amp',
  },
  {
    id: 'conduit-bus',
    name: 'Conduit Bus',
    effectLabel: '×2 Conduit',
    cost: 18_000,
    requires: { generator: { id: 'conduit', minOwned: 5 } },
    requiresLabel: '5 Conduit',
  },
  {
    id: 'reactor-core',
    name: 'Reactor Core',
    effectLabel: '×2 Reactor',
    cost: 160_000,
    requires: { generator: { id: 'reactor', minOwned: 5 } },
    requiresLabel: '5 Reactor',
  },
  {
    id: 'singularity-well',
    name: 'Event Horizon',
    effectLabel: '×2 Singularity',
    cost: 1_800_000,
    requires: { generator: { id: 'singularity', minOwned: 3 } },
    requiresLabel: '3 Singularity',
  },
  {
    id: 'ledger-matrix',
    name: 'Ledger Matrix',
    effectLabel: '×1.5 All Output',
    cost: 75_000,
    requires: { techIds: ['spark-coil', 'prism-lens'] },
    requiresLabel: 'Spark + Prism',
  },
];

export const TECH_MAP: Readonly<Record<TechId, TechDef>> = {
  'pulse-amp': TECH_NODES[0],
  'spark-coil': TECH_NODES[1],
  'prism-lens': TECH_NODES[2],
  'harmonic-tap': TECH_NODES[3],
  'conduit-bus': TECH_NODES[4],
  'reactor-core': TECH_NODES[5],
  'singularity-well': TECH_NODES[6],
  'ledger-matrix': TECH_NODES[7],
};

const COMPACT_TIERS: readonly [number, string][] = [
  [1e18, 'Qi'],
  [1e15, 'Qa'],
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'K'],
];

export function formatCompact(value: number): string {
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
  if (abs === Math.floor(abs)) return `${sign}${abs.toFixed(0)}`;
  return `${sign}${formatFixed(abs, 1)}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return t('{s}s', { s: 0 });
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return m > 0 ? t('{h}h {m}m', { h, m }) : t('{h}h', { h });
  if (m > 0) return s > 0 ? t('{m}m {s}s', { m, s }) : t('{m}m', { m });
  return t('{s}s', { s });
}

export function createEmptyOwned(): Record<GeneratorId, number> {
  return {
    spark: 0,
    prism: 0,
    conduit: 0,
    reactor: 0,
    singularity: 0,
  };
}

export function createInitialState(nowMs = Date.now()): LedgerState {
  return {
    version: STATE_VERSION,
    energy: 0,
    runEnergyEarned: 0,
    owned: createEmptyOwned(),
    researched: [],
    artifacts: 0,
    prestiges: 0,
    shop: createEmptyShop(),
    peakRate: 0,
    totalClicks: 0,
    bulkMode: '1',
    savedAtMs: Number.isFinite(nowMs) ? nowMs : Date.now(),
  };
}

function safeNonNegNumber(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback;
  return value;
}

function safeNonNegInt(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback;
  return Math.floor(value);
}

export function sanitizeState(raw: unknown, nowMs = Date.now()): LedgerState {
  const base = createInitialState(nowMs);
  if (!raw || typeof raw !== 'object') return base;
  if ((raw as { version?: unknown }).version !== STATE_VERSION) return base;
  const obj = raw as Record<string, unknown>;

  const owned = createEmptyOwned();
  if (obj.owned && typeof obj.owned === 'object') {
    const rawOwned = obj.owned as Record<string, unknown>;
    for (const def of GENERATORS) {
      owned[def.id] = safeNonNegInt(rawOwned[def.id], 0);
    }
  }

  const validTechIds = new Set<string>(TECH_NODES.map((t) => t.id));
  const researched: TechId[] = [];
  if (Array.isArray(obj.researched)) {
    const seen = new Set<string>();
    for (const item of obj.researched) {
      if (typeof item === 'string' && validTechIds.has(item) && !seen.has(item)) {
        seen.add(item);
        researched.push(item as TechId);
      }
    }
  }

  const bulkMode: BulkBuyMode =
    obj.bulkMode === '1' || obj.bulkMode === '10' || obj.bulkMode === 'max' ? obj.bulkMode : '1';

  const savedAtMs =
    typeof obj.savedAtMs === 'number' && Number.isFinite(obj.savedAtMs) && obj.savedAtMs > 0
      ? obj.savedAtMs
      : nowMs;

  const artifacts = safeNonNegInt(obj.artifacts, 0);

  return {
    version: STATE_VERSION,
    energy: safeNonNegNumber(obj.energy, 0),
    runEnergyEarned: safeNonNegNumber(obj.runEnergyEarned, 0),
    owned,
    researched,
    artifacts,
    prestiges: safeNonNegInt(obj.prestiges, 0),
    shop: sanitizeShop(obj.shop, artifacts),
    peakRate: safeNonNegNumber(obj.peakRate, 0),
    totalClicks: safeNonNegInt(obj.totalClicks, 0),
    bulkMode,
    savedAtMs,
  };
}

export function getMilestoneMultiplier(owned: number): number {
  const count = safeNonNegInt(owned, 0);
  let mult = 1;
  for (const threshold of MILESTONE_THRESHOLDS) {
    if (count >= threshold) {
      mult *= 2;
    }
  }
  return mult;
}

export function getMilestoneProgress(owned: number): MilestoneProgress {
  const count = safeNonNegInt(owned, 0);
  const multiplier = getMilestoneMultiplier(count);
  for (const threshold of MILESTONE_THRESHOLDS) {
    if (count < threshold) {
      return {
        current: count,
        next: threshold,
        multiplier,
        progress: Math.min(1, count / threshold),
        label: `${count}/${threshold} → ×2`,
      };
    }
  }
  return {
    current: count,
    next: null,
    multiplier,
    progress: 1,
    label: t('MAX ×{n}', { n: multiplier }),
  };
}

export function getNextGeneratorCost(def: GeneratorDef, owned: number): number {
  const count = safeNonNegInt(owned, 0);
  return def.baseCost * Math.pow(def.growth, count);
}

/**
 * O(1) closed-form geometric series cost for buying `k` units starting from `owned`.
 */
export function getBulkCost(def: GeneratorDef, owned: number, k: number): number {
  const count = safeNonNegInt(k, 0);
  if (count <= 0) return 0;
  const nextCost = getNextGeneratorCost(def, owned);
  if (count === 1) return nextCost;
  const r = def.growth;
  return (nextCost * (Math.pow(r, count) - 1)) / (r - 1);
}

/**
 * O(1) closed-form max-affordable calculation using geometric series inverse.
 * Never uses a `while` loop; includes cap and floating-point overshoot guard.
 */
export function computeMaxAffordable(
  def: GeneratorDef,
  owned: number,
  currency: number,
  maxCap = MAX_BULK_CAP
): { count: number; cost: number } {
  if (!Number.isFinite(currency) || currency <= 0) {
    return { count: 0, cost: getNextGeneratorCost(def, owned) };
  }
  const nextCost = getNextGeneratorCost(def, owned);
  if (!Number.isFinite(nextCost) || nextCost <= 0 || currency < nextCost) {
    return { count: 0, cost: nextCost };
  }

  const r = def.growth;
  const ratio = 1 + (currency * (r - 1)) / nextCost;
  if (!Number.isFinite(ratio) || ratio <= 1) {
    return { count: 0, cost: nextCost };
  }

  let k = Math.floor(Math.log(ratio) / Math.log(r));
  if (!Number.isFinite(k) || k < 0) k = 0;
  if (k > maxCap) k = maxCap;

  let total = k > 0 ? getBulkCost(def, owned, k) : 0;

  // Floating-point overshoot guard (single-step correction, never a while loop)
  if (k > 0 && (!Number.isFinite(total) || total > currency)) {
    k -= 1;
    total = k > 0 ? getBulkCost(def, owned, k) : 0;
  }

  // Exact-boundary undershoot correction (e.g. currency equals exact bulk cost of k+1)
  if (k < maxCap) {
    const nextTotal = getBulkCost(def, owned, k + 1);
    if (Number.isFinite(nextTotal) && nextTotal <= currency) {
      k += 1;
      total = nextTotal;
    }
  }

  if (k <= 0) {
    return { count: 0, cost: nextCost };
  }

  return { count: k, cost: total };
}

export function quoteGeneratorBuy(
  state: LedgerState,
  genId: GeneratorId,
  mode: BulkBuyMode = state.bulkMode
): BulkQuote {
  const def = GENERATOR_MAP[genId];
  const owned = state.owned[genId] ?? 0;

  const factor = getBulkPriceFactor(state.shop);

  if (mode === 'max') {
    if (factor < 1) {
      const bulk = computeMaxAffordable(def, owned, state.energy / factor);
      if (bulk.count >= BULK_DISCOUNT_FROM) {
        return { count: bulk.count, cost: bulk.cost * factor, affordable: true };
      }
    }
    const maxInfo = computeMaxAffordable(def, owned, state.energy);
    if (maxInfo.count > 0) {
      return { count: maxInfo.count, cost: maxInfo.cost, affordable: true };
    }
    return { count: 1, cost: maxInfo.cost, affordable: false };
  }

  const count = mode === '10' ? 10 : 1;
  const cost = getBulkCost(def, owned, count) * (count >= BULK_DISCOUNT_FROM ? factor : 1);
  const affordable = Number.isFinite(cost) && state.energy >= cost;
  return { count, cost, affordable };
}

export function getPrestigeMultiplier(artifacts: number): number {
  const count = safeNonNegInt(artifacts, 0);
  return 1 + count * ARTIFACT_BONUS;
}

export function hasTech(state: LedgerState, techId: TechId): boolean {
  return state.researched.includes(techId);
}

export function isTechUnlocked(state: LedgerState, techId: TechId): boolean {
  const def = TECH_MAP[techId];
  if (def.requires.techIds) {
    for (const reqId of def.requires.techIds) {
      if (!hasTech(state, reqId)) return false;
    }
  }
  if (def.requires.generator) {
    const { id, minOwned } = def.requires.generator;
    if ((state.owned[id] ?? 0) < minOwned) return false;
  }
  return true;
}

export function getTechCost(state: LedgerState, techId: TechId): number {
  return TECH_MAP[techId].cost * getTechPriceFactor(state.shop);
}

export function canBuyTech(state: LedgerState, techId: TechId): boolean {
  if (hasTech(state, techId)) return false;
  if (!isTechUnlocked(state, techId)) return false;
  return Number.isFinite(state.energy) && state.energy >= getTechCost(state, techId);
}

export function getGeneratorTechMultiplier(state: LedgerState, genId: GeneratorId): number {
  let mult = 1;
  if (genId === 'spark' && hasTech(state, 'spark-coil')) mult *= 2;
  if (genId === 'prism' && hasTech(state, 'prism-lens')) mult *= 2;
  if (genId === 'conduit' && hasTech(state, 'conduit-bus')) mult *= 2;
  if (genId === 'reactor' && hasTech(state, 'reactor-core')) mult *= 2;
  if (genId === 'singularity' && hasTech(state, 'singularity-well')) mult *= 2;
  if (hasTech(state, 'ledger-matrix')) mult *= 1.5;
  return mult;
}

export function getGeneratorUnitRate(state: LedgerState, genId: GeneratorId): number {
  const def = GENERATOR_MAP[genId];
  const owned = state.owned[genId] ?? 0;
  const milestone = getMilestoneMultiplier(owned);
  const tech = getGeneratorTechMultiplier(state, genId);
  const prestige = getPrestigeMultiplier(state.artifacts);
  const rate = def.baseRate * milestone * tech * prestige;
  return Number.isFinite(rate) ? rate : 0;
}

export function getGeneratorTotalRate(state: LedgerState, genId: GeneratorId): number {
  const owned = state.owned[genId] ?? 0;
  if (owned <= 0) return 0;
  const total = getGeneratorUnitRate(state, genId) * owned;
  return Number.isFinite(total) ? total : 0;
}

export function computeTotalRate(state: LedgerState): number {
  let sum = 0;
  for (const def of GENERATORS) {
    sum += getGeneratorTotalRate(state, def.id);
  }
  return Number.isFinite(sum) ? sum : 0;
}

export function computeClickPower(state: LedgerState): number {
  let base = 1;
  if (hasTech(state, 'pulse-amp')) base *= 2;
  if (hasTech(state, 'ledger-matrix')) base *= 1.5;
  base *= getPrestigeMultiplier(state.artifacts);
  const share = (hasTech(state, 'harmonic-tap') ? 0.03 : 0) + getPulseShare(state.shop);
  if (share > 0) base += computeTotalRate(state) * share;
  return Number.isFinite(base) && base > 0 ? base : 1;
}

export function applyCoreClick(state: LedgerState): number {
  const gain = computeClickPower(state);
  if (Number.isFinite(gain) && gain > 0) {
    state.energy = safeNonNegNumber(state.energy + gain, state.energy);
    state.runEnergyEarned = safeNonNegNumber(state.runEnergyEarned + gain, state.runEnergyEarned);
    state.totalClicks += 1;
  }
  return gain;
}

export function buyGenerator(
  state: LedgerState,
  genId: GeneratorId,
  mode: BulkBuyMode = state.bulkMode
): { bought: number; cost: number; hitMilestone: boolean } {
  const quote = quoteGeneratorBuy(state, genId, mode);
  if (!quote.affordable || quote.count <= 0) {
    return { bought: 0, cost: quote.cost, hitMilestone: false };
  }

  const prevMult = getMilestoneMultiplier(state.owned[genId]);
  state.energy = Math.max(0, state.energy - quote.cost);
  state.owned[genId] += quote.count;
  const nextMult = getMilestoneMultiplier(state.owned[genId]);

  const rate = computeTotalRate(state);
  if (Number.isFinite(rate) && rate > state.peakRate) {
    state.peakRate = rate;
  }

  return {
    bought: quote.count,
    cost: quote.cost,
    hitMilestone: nextMult > prevMult,
  };
}

export function buyTech(state: LedgerState, techId: TechId): boolean {
  if (!canBuyTech(state, techId)) return false;
  state.energy = Math.max(0, state.energy - getTechCost(state, techId));
  state.researched.push(techId);

  const rate = computeTotalRate(state);
  if (Number.isFinite(rate) && rate > state.peakRate) {
    state.peakRate = rate;
  }

  return true;
}

/** Energy one run must earn to go from `artifacts` artifacts to the next */
export function getArtifactGoal(artifacts: number): number {
  const owned = safeNonNegInt(artifacts, 0);
  return PRESTIGE_THRESHOLD * getPrestigeMultiplier(owned) * Math.pow(ARTIFACT_GROWTH, owned);
}

/** Artifacts this run is worth on top of those already owned */
export function computePendingArtifacts(runEnergyEarned: number, artifacts: number): number {
  if (!Number.isFinite(runEnergyEarned)) return 0;
  const owned = safeNonNegInt(artifacts, 0);
  let pending = 0;
  while (runEnergyEarned >= getArtifactGoal(owned + pending)) pending++;
  return pending;
}

export function getPrestigePreview(state: LedgerState): PrestigePreview {
  const pendingArtifacts = computePendingArtifacts(state.runEnergyEarned, state.artifacts);
  const currentMultiplier = getPrestigeMultiplier(state.artifacts);
  const nextMultiplier = getPrestigeMultiplier(state.artifacts + pendingArtifacts);

  const reached = state.artifacts + pendingArtifacts;
  const prevTarget = pendingArtifacts === 0 ? 0 : getArtifactGoal(reached - 1);
  const nextArtifactAt = getArtifactGoal(reached);
  const span = Math.max(1, nextArtifactAt - prevTarget);
  const progressToNext = Math.max(
    0,
    Math.min(1, (Math.max(0, state.runEnergyEarned) - prevTarget) / span)
  );

  return {
    pendingArtifacts,
    currentMultiplier,
    nextMultiplier,
    nextArtifactAt,
    progressToNext,
  };
}

/** Gives the current run whatever the shop makes every run start with, as far as it lacks it */
function applyHeadStart(state: LedgerState): void {
  const { ids, count } = getHeadStart(state.shop);
  for (const id of ids) state.owned[id] = Math.max(state.owned[id], count);
  for (const tech of getKeptTechs(state.shop)) {
    if (!hasTech(state, tech)) state.researched.push(tech);
  }
}

function startRun(state: LedgerState): void {
  state.energy = getStartEnergy(state.shop);
  state.runEnergyEarned = 0;
  state.owned = createEmptyOwned();
  state.researched = [];
  applyHeadStart(state);
}

/** Seals left to spend in the permanent shop */
export function getSealBalance(state: LedgerState): number {
  return getSeals(state.artifacts, state.shop);
}

/** Price of the next level in Seals, or null when every level is owned */
export function getShopPrice(state: LedgerState, id: ShopId): number | null {
  return SHOP_MAP[id].costs[state.shop[id]] ?? null;
}

export function canBuyShop(state: LedgerState, id: ShopId): boolean {
  const price = getShopPrice(state, id);
  if (price === null || state.artifacts < SHOP_MAP[id].opensAt[state.shop[id]]) return false;
  return price <= getSealBalance(state);
}

/** What a run starts with also counts for the current run, so buying right after a reset is never too late */
export function buyShop(state: LedgerState, id: ShopId): boolean {
  if (!canBuyShop(state, id)) return false;
  const energyBefore = getStartEnergy(state.shop);
  state.shop[id] += 1;
  state.energy += getStartEnergy(state.shop) - energyBefore;
  applyHeadStart(state);
  state.peakRate = Math.max(state.peakRate, computeTotalRate(state));
  return true;
}

/** Automatic buyer: at most one of each generator per call. Returns true if it bought anything */
export function autoBuy(state: LedgerState): boolean {
  let bought = false;
  for (const id of getAutoBuyGenerators(state.shop)) {
    const cost = getNextGeneratorCost(GENERATOR_MAP[id], state.owned[id]);
    if (cost <= state.energy * AUTO_BUY_SHARE && buyGenerator(state, id, '1').bought > 0) {
      bought = true;
    }
  }
  return bought;
}

export function performPrestige(state: LedgerState, nowMs = Date.now()): number {
  const pending = computePendingArtifacts(state.runEnergyEarned, state.artifacts);
  if (pending <= 0) return 0;

  state.artifacts += pending;
  state.prestiges += 1;
  startRun(state);
  state.savedAtMs = Number.isFinite(nowMs) ? nowMs : Date.now();

  return pending;
}

export function resetCurrentRun(state: LedgerState, nowMs = Date.now()): void {
  startRun(state);
  state.savedAtMs = Number.isFinite(nowMs) ? nowMs : Date.now();
}

export function tickEconomy(state: LedgerState, dtSeconds: number): number {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return 0;
  const rate = computeTotalRate(state);
  const income = rate + getAutoPulses(state.shop) * computeClickPower(state);
  if (!Number.isFinite(income) || income <= 0) return 0;
  const gained = income * dtSeconds;
  if (!Number.isFinite(gained) || gained <= 0) return 0;
  state.energy = safeNonNegNumber(state.energy + gained, state.energy);
  state.runEnergyEarned = safeNonNegNumber(state.runEnergyEarned + gained, state.runEnergyEarned);
  if (rate > state.peakRate) {
    state.peakRate = rate;
  }
  return gained;
}

/**
 * Analytical offline elapsed time clamp: [0, 28800] seconds (0 to 8h max).
 * Guards against clock skew (negative delta) and NaN/Infinity inputs.
 */
export function clampOfflineSeconds(nowMs: number, savedAtMs: number): number {
  if (!Number.isFinite(nowMs) || !Number.isFinite(savedAtMs)) return 0;
  const deltaSec = (nowMs - savedAtMs) / 1000;
  if (!Number.isFinite(deltaSec) || deltaSec <= 0) return 0;
  return Math.min(deltaSec, MAX_OFFLINE_SECONDS);
}

export function computeOfflineProgress(state: LedgerState, nowMs: number): OfflineProgressResult {
  const elapsedSec = clampOfflineSeconds(nowMs, state.savedAtMs);
  if (elapsedSec <= 0) {
    return { elapsedSec: 0, energyGained: 0 };
  }
  const rate = computeTotalRate(state) * getAwayFactor(state.shop);
  const energyGained = Number.isFinite(rate) && rate > 0 ? rate * elapsedSec : 0;
  return {
    elapsedSec,
    energyGained: Number.isFinite(energyGained) ? energyGained : 0,
  };
}

export function applyOfflineProgress(state: LedgerState, nowMs: number): OfflineProgressResult {
  const result = computeOfflineProgress(state, nowMs);
  if (result.energyGained > 0) {
    state.energy = safeNonNegNumber(state.energy + result.energyGained, state.energy);
    state.runEnergyEarned = safeNonNegNumber(
      state.runEnergyEarned + result.energyGained,
      state.runEnergyEarned
    );
  }
  state.savedAtMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  return result;
}
