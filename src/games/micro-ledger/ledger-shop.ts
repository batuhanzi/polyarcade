import type { GeneratorId, TechId } from './ledger-engine';

export type ShopId =
  | 'auto-buy'
  | 'pulse'
  | 'bulk'
  | 'away'
  | 'savings'
  | 'memory'
  | 'head-start'
  | 'research'
  | 'auto-pulse';

export type ShopLevels = Record<ShopId, number>;

export interface ShopDef {
  readonly id: ShopId;
  readonly name: string;
  /** Price in Seals of each level */
  readonly costs: readonly number[];
  /** Artifacts needed for each level: the first runs are too close in length for the strong ones */
  readonly opensAt: readonly number[];
  /** What the upgrade does at `level`, from 1 */
  readonly effect: (level: number) => string;
}

/** Seals for every artifact, those of older saves included */
export const SEALS_PER_ARTIFACT = 2;
/** The automatic buyer only spends this share of the energy, so it never holds up a bigger purchase */
export const AUTO_BUY_SHARE = 0.01;
export const BULK_DISCOUNT_FROM = 10;

const AUTO_BUY: readonly (readonly GeneratorId[])[] = [
  [],
  ['spark'],
  ['spark', 'prism', 'conduit', 'reactor', 'singularity'],
];
const HEAD_START: readonly GeneratorId[] = ['spark', 'prism', 'conduit'];
const HEAD_START_COUNT = 10;
const HEAD_START_NAMES = ['10 Sparks', '10 Prisms', '10 Conduits'];
/** Technologies kept through a reset. Each needs only earlier ones or generators. */
const KEPT_TECHS: readonly (readonly TechId[])[] = [
  [],
  ['pulse-amp', 'spark-coil'],
  ['pulse-amp', 'spark-coil', 'prism-lens', 'harmonic-tap'],
];
const START_ENERGY = [0, 500, 25_000];
const PULSE_SHARE = [0, 0.01, 0.03, 0.05];
const TECH_DISCOUNT = [0, 0.25, 0.5];
const BULK_DISCOUNT = [0, 0.05, 0.1];
const AWAY_BONUS = [0, 0.25, 0.5];

const percent = (share: number): string => `${Math.round(share * 100)}%`;
const list = (names: readonly string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

export const SHOP_ITEMS: readonly ShopDef[] = [
  {
    id: 'auto-buy',
    name: 'Auto-buyer',
    costs: [1, 1],
    opensAt: [1, 2],
    effect: (l) =>
      `Buys ${l === 1 ? 'Sparks' : 'every generator'} by itself when one costs less than ${percent(AUTO_BUY_SHARE)} of your energy`,
  },
  {
    id: 'pulse',
    name: 'Strong pulse',
    costs: [1, 1, 2],
    opensAt: [1, 3, 5],
    effect: (l) => `Each pulse also gives ${percent(PULSE_SHARE[l])} of your rate`,
  },
  {
    id: 'bulk',
    name: 'Bulk discount',
    costs: [1, 2],
    opensAt: [3, 6],
    effect: (l) =>
      `Buying ${BULK_DISCOUNT_FROM} or more of a generator at once costs ${percent(BULK_DISCOUNT[l])} less`,
  },
  {
    id: 'away',
    name: 'Night shift',
    costs: [1, 2],
    opensAt: [1, 2],
    effect: (l) => `Earn ${percent(AWAY_BONUS[l])} more while away (8 hours at most)`,
  },
  {
    id: 'savings',
    name: 'Savings',
    costs: [1, 2],
    opensAt: [5, 7],
    effect: (l) => `Start every run with ${START_ENERGY[l].toLocaleString('en-US')} energy`,
  },
  {
    id: 'memory',
    name: 'Memory',
    costs: [1, 2],
    opensAt: [4, 7],
    effect: (l) =>
      `Resets keep ${list(['Pulse Amp', 'Spark Coil', 'Prism Lens', 'Harmonic Tap'].slice(0, l * 2))}`,
  },
  {
    id: 'head-start',
    name: 'Head start',
    costs: [1, 1, 2],
    opensAt: [5, 7, 8],
    effect: (l) => `Start every run with ${list(HEAD_START_NAMES.slice(0, l))}`,
  },
  {
    id: 'research',
    name: 'Cheap research',
    costs: [1, 2],
    opensAt: [6, 7],
    effect: (l) => `Technologies cost ${percent(TECH_DISCOUNT[l])} less`,
  },
  {
    id: 'auto-pulse',
    name: 'Auto pulse',
    costs: [1, 2],
    opensAt: [4, 7],
    effect: (l) => `The core pulses by itself ${l === 1 ? 'once' : 'twice'} a second`,
  },
];

export const SHOP_MAP = Object.fromEntries(SHOP_ITEMS.map((d) => [d.id, d])) as Readonly<
  Record<ShopId, ShopDef>
>;

export function createEmptyShop(): ShopLevels {
  return Object.fromEntries(SHOP_ITEMS.map((d) => [d.id, 0])) as ShopLevels;
}

export function getSealsSpent(shop: ShopLevels): number {
  let spent = 0;
  for (const def of SHOP_ITEMS) {
    for (let i = 0; i < shop[def.id]; i++) spent += def.costs[i];
  }
  return spent;
}

/**
 * Every artifact is worth the same number of Seals, so the balance follows from the artifacts and the
 * purchases and is never saved: older saves get their Seals and it can't disagree with them.
 */
export function getSeals(artifacts: number, shop: ShopLevels): number {
  return artifacts * SEALS_PER_ARTIFACT - getSealsSpent(shop);
}

/** Impossible levels count as not bought; purchases the artifacts can't have paid for are undone */
export function sanitizeShop(raw: unknown, artifacts: number): ShopLevels {
  const shop = createEmptyShop();
  if (!raw || typeof raw !== 'object') return shop;
  for (const def of SHOP_ITEMS) {
    const level = (raw as Record<string, unknown>)[def.id];
    if (Number.isInteger(level) && (level as number) > 0 && (level as number) <= def.costs.length) {
      shop[def.id] = level as number;
    }
  }
  return getSeals(artifacts, shop) < 0 ? createEmptyShop() : shop;
}

/** Generators every run starts with, at least */
export const getHeadStart = (shop: ShopLevels): { ids: readonly GeneratorId[]; count: number } => ({
  ids: HEAD_START.slice(0, shop['head-start']),
  count: HEAD_START_COUNT,
});
export const getStartEnergy = (shop: ShopLevels): number => START_ENERGY[shop.savings];
export const getKeptTechs = (shop: ShopLevels): readonly TechId[] => KEPT_TECHS[shop.memory];
export const getAutoBuyGenerators = (shop: ShopLevels): readonly GeneratorId[] =>
  AUTO_BUY[shop['auto-buy']];
export const getPulseShare = (shop: ShopLevels): number => PULSE_SHARE[shop.pulse];
export const getAutoPulses = (shop: ShopLevels): number => shop['auto-pulse'];
export const getTechPriceFactor = (shop: ShopLevels): number => 1 - TECH_DISCOUNT[shop.research];
export const getBulkPriceFactor = (shop: ShopLevels): number => 1 - BULK_DISCOUNT[shop.bulk];
export const getAwayFactor = (shop: ShopLevels): number => 1 + AWAY_BONUS[shop.away];
