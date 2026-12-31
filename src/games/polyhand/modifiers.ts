import { formatMult } from './format';
import { t, type Text } from './tr';
import type { Card } from './deck';

export type HandRankId =
  | 'straight-flush'
  | 'four-of-a-kind'
  | 'full-house'
  | 'shape-flush'
  | 'color-flush'
  | 'straight'
  | 'three-of-a-kind'
  | 'two-pair'
  | 'pair'
  | 'high-card';

export type ModifierRarity = 'common' | 'uncommon' | 'rare';

export interface ModifierEffect {
  chips?: number;
  mult?: number;
  multFactor?: number;
  label: string;
}

export interface ScoringContext {
  playedCards: readonly Card[];
  scoredCards: readonly Card[];
  handRank: HandRankId;
  /** Number of hands remaining BEFORE this hand is consumed (1 = final hand of round). */
  handsRemaining: number;
  /** Number of discards remaining when this hand is played. */
  discardsRemaining: number;
  /** Player's current credits when this hand is played. */
  credits: number;
  /** Current round number (1-based). */
  round: number;
}

export interface ModifierDef {
  readonly id: string;
  readonly name: Text;
  readonly rarity: ModifierRarity;
  readonly cost: number;
  readonly shortTag: Text;
  readonly description: Text;
  readonly accentIndex: 0 | 1 | 2 | 3;
  readonly iconKind:
    | 'triangle'
    | 'circle'
    | 'square'
    | 'diamond'
    | 'even'
    | 'odd'
    | 'apex'
    | 'seed'
    | 'mono-color'
    | 'mono-shape'
    | 'rail'
    | 'twin'
    | 'surge'
    | 'spectrum'
    | 'echo'
    | 'spark'
    | 'cycle'
    | 'reserve'
    | 'dividend'
    | 'spread';
  readonly extraDiscards?: number;
  readonly extraHands?: number;
  readonly bonusCreditsOnClear?: number;
  /** Return card IDs that should re-trigger an additional time during card scoring. */
  readonly retriggerCardIds?: (scoredCards: readonly Card[], ctx: ScoringContext) => string[];
  /** Called once per scored card trigger. */
  readonly perCard?: (card: Card, ctx: ScoringContext) => ModifierEffect | null;
  /** Called once after all scored cards have triggered. */
  readonly onHand?: (ctx: ScoringContext) => ModifierEffect | null;
}

export const MAX_MODIFIER_SLOTS = 5;

export const MODIFIERS: readonly ModifierDef[] = [
  {
    id: 'tri-prism',
    name: 'Triangle Prism',
    rarity: 'common',
    cost: 4,
    shortTag: '+15c / ▲',
    description: '+15 Chips for each scored Triangle card.',
    accentIndex: 1,
    iconKind: 'triangle',
    perCard: (card) =>
      card.shape === 'triangle' ? { chips: 15, label: t('+{n} Chips', { n: 15 }) } : null,
  },
  {
    id: 'circle-halo',
    name: 'Circle Halo',
    rarity: 'common',
    cost: 4,
    shortTag: '+15c / ●',
    description: '+15 Chips for each scored Circle card.',
    accentIndex: 0,
    iconKind: 'circle',
    perCard: (card) =>
      card.shape === 'circle' ? { chips: 15, label: t('+{n} Chips', { n: 15 }) } : null,
  },
  {
    id: 'square-frame',
    name: 'Square Frame',
    rarity: 'common',
    cost: 4,
    shortTag: '+3m / ■',
    description: '+3 Mult for each scored Square card.',
    accentIndex: 2,
    iconKind: 'square',
    perCard: (card) =>
      card.shape === 'square' ? { mult: 3, label: t('+{n} Mult', { n: 3 }) } : null,
  },
  {
    id: 'diamond-cut',
    name: 'Diamond Cut',
    rarity: 'common',
    cost: 4,
    shortTag: '+3m / ◆',
    description: '+3 Mult for each scored Diamond card.',
    accentIndex: 3,
    iconKind: 'diamond',
    perCard: (card) =>
      card.shape === 'diamond' ? { mult: 3, label: t('+{n} Mult', { n: 3 }) } : null,
  },
  {
    id: 'even-echo',
    name: 'Even Echo',
    rarity: 'common',
    cost: 5,
    shortTag: '+4m / Even',
    description: '+4 Mult for each scored Even card (2, 4, 6, 8).',
    accentIndex: 0,
    iconKind: 'even',
    perCard: (card) =>
      card.value % 2 === 0 ? { mult: 4, label: t('+{n} Mult', { n: 4 }) } : null,
  },
  {
    id: 'odd-spark',
    name: 'Odd Spark',
    rarity: 'common',
    cost: 4,
    shortTag: '+12c / Odd',
    description: '+12 Chips for each scored Odd card (1, 3, 5, 7, 9).',
    accentIndex: 3,
    iconKind: 'odd',
    perCard: (card) =>
      card.value % 2 === 1 ? { chips: 12, label: t('+{n} Chips', { n: 12 }) } : null,
  },
  {
    id: 'apex-crown',
    name: 'Apex Crown',
    rarity: 'uncommon',
    cost: 5,
    shortTag: '+20c +2m / 7–9',
    description: '+20 Chips & +2 Mult for each scored 7, 8, or 9.',
    accentIndex: 3,
    iconKind: 'apex',
    perCard: (card) =>
      card.value >= 7 ? { chips: 20, mult: 2, label: t('+{c}c +{m}m', { c: 20, m: 2 }) } : null,
  },
  {
    id: 'underdog-seed',
    name: 'Underdog Seed',
    rarity: 'uncommon',
    cost: 5,
    shortTag: '+5m / 1–3',
    description: '+5 Mult for each scored 1, 2, or 3.',
    accentIndex: 2,
    iconKind: 'seed',
    perCard: (card) =>
      card.value <= 3 ? { mult: 5, label: t('+{n} Mult', { n: 5 }) } : null,
  },
  {
    id: 'mono-chroma',
    name: 'Monochrome Lens',
    rarity: 'rare',
    cost: 7,
    shortTag: '×2m Mono-Color',
    description: '×2 Mult when 3+ played cards all share the same Color.',
    accentIndex: 0,
    iconKind: 'mono-color',
    onHand: (ctx) => {
      if (ctx.playedCards.length < 3) return null;
      const firstColor = ctx.playedCards[0].colorIndex;
      const allSame = ctx.playedCards.every((c) => c.colorIndex === firstColor);
      return allSame ? { multFactor: 2, label: t('×{n} Mult', { n: formatMult(2) }) } : null;
    },
  },
  {
    id: 'mono-form',
    name: 'Pure Geometry',
    rarity: 'rare',
    cost: 7,
    shortTag: '×2m Mono-Shape',
    description: '×2 Mult when 3+ played cards all share the same Shape.',
    accentIndex: 1,
    iconKind: 'mono-shape',
    onHand: (ctx) => {
      if (ctx.playedCards.length < 3) return null;
      const firstShape = ctx.playedCards[0].shape;
      const allSame = ctx.playedCards.every((c) => c.shape === firstShape);
      return allSame ? { multFactor: 2, label: t('×{n} Mult', { n: formatMult(2) }) } : null;
    },
  },
  {
    id: 'vector-rail',
    name: 'Vector Rail',
    rarity: 'uncommon',
    cost: 5,
    shortTag: '+35c +4m Straight',
    description: '+35 Chips & +4 Mult on Straights and Straight Flushes.',
    accentIndex: 2,
    iconKind: 'rail',
    onHand: (ctx) =>
      ctx.handRank === 'straight' || ctx.handRank === 'straight-flush'
        ? { chips: 35, mult: 4, label: t('+{c}c +{m}m', { c: 35, m: 4 }) }
        : null,
  },
  {
    id: 'twin-engine',
    name: 'Twin Engine',
    rarity: 'common',
    cost: 4,
    shortTag: '+25c +3m Pairs',
    description: '+25 Chips & +3 Mult on Pair, Two Pair, Full House, or Quads.',
    accentIndex: 1,
    iconKind: 'twin',
    onHand: (ctx) =>
      ctx.handRank === 'pair' ||
      ctx.handRank === 'two-pair' ||
      ctx.handRank === 'full-house' ||
      ctx.handRank === 'four-of-a-kind'
        ? { chips: 25, mult: 3, label: t('+{c}c +{m}m', { c: 25, m: 3 }) }
        : null,
  },
  {
    id: 'chromatic-surge',
    name: 'Chromatic Surge',
    rarity: 'rare',
    cost: 6,
    shortTag: '×1.75m Flush',
    description: '×1.75 Mult on Color Flush, Shape Flush, or Straight Flush.',
    accentIndex: 0,
    iconKind: 'surge',
    onHand: (ctx) =>
      ctx.handRank === 'color-flush' ||
      ctx.handRank === 'shape-flush' ||
      ctx.handRank === 'straight-flush'
        ? { multFactor: 1.75, label: t('×{n} Mult', { n: formatMult(1.75) }) }
        : null,
  },
  {
    id: 'full-spectrum',
    name: 'Full Spectrum',
    rarity: 'uncommon',
    cost: 6,
    shortTag: '×1.5m 4 Colors',
    description: '×1.5 Mult when played hand contains all 4 Colors.',
    accentIndex: 3,
    iconKind: 'spectrum',
    onHand: (ctx) => {
      const colors = new Set(ctx.playedCards.map((c) => c.colorIndex));
      return colors.size === 4 ? { multFactor: 1.5, label: t('×{n} Mult', { n: formatMult(1.5) }) } : null;
    },
  },
  {
    id: 'echo-anchor',
    name: 'Echo Anchor',
    rarity: 'rare',
    cost: 7,
    shortTag: 'Re-trigger Low',
    description: 'Re-trigger the lowest-value scored card an extra time.',
    accentIndex: 1,
    iconKind: 'echo',
    retriggerCardIds: (scoredCards) => {
      if (scoredCards.length === 0) return [];
      let lowest = scoredCards[0];
      for (let i = 1; i < scoredCards.length; i++) {
        const c = scoredCards[i];
        if (
          c.value < lowest.value ||
          (c.value === lowest.value && c.shapeIndex < lowest.shapeIndex)
        ) {
          lowest = c;
        }
      }
      return [lowest.id];
    },
  },
  {
    id: 'final-spark',
    name: 'Final Spark',
    rarity: 'uncommon',
    cost: 6,
    shortTag: '×1.5m Last Hand',
    description: '×1.5 Mult on your final hand of the round.',
    accentIndex: 3,
    iconKind: 'spark',
    onHand: (ctx) =>
      ctx.handsRemaining === 1 ? { multFactor: 1.5, label: t('×{n} Mult', { n: formatMult(1.5) }) } : null,
  },
  {
    id: 'extra-cycle',
    name: 'Extra Cycle',
    rarity: 'common',
    cost: 5,
    shortTag: '+1 Discard/Rd',
    description: '+1 Discard every round.',
    accentIndex: 2,
    iconKind: 'cycle',
    extraDiscards: 1,
  },
  {
    id: 'reserve-bank',
    name: 'Reserve Bank',
    rarity: 'common',
    cost: 4,
    shortTag: '+15c / Discard',
    description: '+15 Chips for each unused Discard remaining.',
    accentIndex: 0,
    iconKind: 'reserve',
    onHand: (ctx) =>
      ctx.discardsRemaining > 0
        ? {
            chips: ctx.discardsRemaining * 15,
            label: t('+{n} Chips', { n: ctx.discardsRemaining * 15 }),
          }
        : null,
  },
  {
    id: 'golden-dividend',
    name: 'Golden Dividend',
    rarity: 'uncommon',
    cost: 5,
    shortTag: '+$2 & +2m/$4',
    description: '+$2 on round clear, and +2 Mult per $4 you hold.',
    accentIndex: 3,
    iconKind: 'dividend',
    bonusCreditsOnClear: 2,
    onHand: (ctx) => {
      const stacks = Math.floor(ctx.credits / 4);
      if (stacks <= 0) return null;
      const mult = stacks * 2;
      return { mult, label: t('+{n} Mult', { n: mult }) };
    },
  },
  {
    id: 'full-spread',
    name: 'Full Spread',
    rarity: 'common',
    cost: 4,
    shortTag: '+30c +2m 5-Card',
    description: '+30 Chips & +2 Mult whenever you play all 5 cards.',
    accentIndex: 2,
    iconKind: 'spread',
    onHand: (ctx) =>
      ctx.playedCards.length === 5
        ? { chips: 30, mult: 2, label: t('+{c}c +{m}m', { c: 30, m: 2 }) }
        : null,
  },
] as const;

const MODIFIER_MAP: ReadonlyMap<string, ModifierDef> = new Map(
  MODIFIERS.map((m) => [m.id, m])
);

export function getModifierById(id: string): ModifierDef | undefined {
  return MODIFIER_MAP.get(id);
}

/** 50% sell refund (floored, minimum $2). */
export function getModifierSellValue(mod: ModifierDef): number {
  return Math.max(2, Math.floor(mod.cost / 2));
}

export type ModifierCategory = 'Shape' | 'Value' | 'Hand' | 'Trigger' | 'Economy';

export function getModifierCategory(mod: ModifierDef): ModifierCategory {
  switch (mod.iconKind) {
    case 'triangle':
    case 'circle':
    case 'square':
    case 'diamond':
    case 'mono-shape':
      return 'Shape';
    case 'even':
    case 'odd':
    case 'apex':
    case 'seed':
      return 'Value';
    case 'echo':
    case 'spark':
      return 'Trigger';
    case 'cycle':
    case 'reserve':
    case 'dividend':
      return 'Economy';
    default:
      return 'Hand';
  }
}

export function getBonusDiscards(modifiers: readonly ModifierDef[]): number {
  return modifiers.reduce((sum, m) => sum + (m.extraDiscards ?? 0), 0);
}

export function getBonusHands(modifiers: readonly ModifierDef[]): number {
  return modifiers.reduce((sum, m) => sum + (m.extraHands ?? 0), 0);
}

export function getBonusClearCredits(modifiers: readonly ModifierDef[]): number {
  return modifiers.reduce((sum, m) => sum + (m.bonusCreditsOnClear ?? 0), 0);
}

/** Rolls `count` unique shop offers excluding already-owned and optionally excluded IDs. */
export function rollShopOffers(
  ownedIds: readonly string[],
  count = 3,
  excludeIds: readonly string[] = [],
  rng: () => number = Math.random
): ModifierDef[] {
  const ownedSet = new Set(ownedIds);
  const excludeSet = new Set(excludeIds);
  let pool = MODIFIERS.filter((m) => !ownedSet.has(m.id) && !excludeSet.has(m.id));
  if (pool.length < count) {
    pool = MODIFIERS.filter((m) => !ownedSet.has(m.id));
  }
  const shuffled = pool.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }
  return shuffled.slice(0, count);
}
