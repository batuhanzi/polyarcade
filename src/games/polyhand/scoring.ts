import { t, type Text } from './tr';
import type { BossDef } from './bosses';
import type { Card } from './deck';
import type { HandRankId, ModifierDef, ScoringContext } from './modifiers';

export interface HandRankDef {
  readonly id: HandRankId;
  readonly priority: number;
  readonly name: Text;
  readonly baseChips: number;
  readonly baseMult: number;
  readonly description: Text;
}

/**
 * Ranked hand table ordered from highest priority (10) to lowest (1).
 * Highest matching rank always wins.
 */
export const HAND_RANKS: readonly HandRankDef[] = [
  {
    id: 'straight-flush',
    priority: 10,
    name: 'Straight Flush',
    baseChips: 100,
    baseMult: 8,
    description: '5 consecutive values with all 5 same Shape or same Color.',
  },
  {
    id: 'four-of-a-kind',
    priority: 9,
    name: 'Four of a Kind',
    baseChips: 75,
    baseMult: 7,
    description: '4 cards sharing the same value.',
  },
  {
    id: 'shape-flush',
    priority: 8,
    name: 'Shape Flush',
    baseChips: 55,
    baseMult: 5,
    description: '5 cards sharing the same geometric Shape.',
  },
  {
    id: 'color-flush',
    priority: 7,
    name: 'Color Flush',
    baseChips: 55,
    baseMult: 5,
    description: '5 cards sharing the same Color.',
  },
  {
    id: 'full-house',
    priority: 6,
    name: 'Full House',
    baseChips: 45,
    baseMult: 4,
    description: '3 cards of one value plus 2 cards of another value.',
  },
  {
    id: 'straight',
    priority: 5,
    name: 'Straight',
    baseChips: 35,
    baseMult: 4,
    description: '5 cards with consecutive values (e.g., 3-4-5-6-7).',
  },
  {
    id: 'three-of-a-kind',
    priority: 4,
    name: 'Three of a Kind',
    baseChips: 30,
    baseMult: 3,
    description: '3 cards sharing the same value.',
  },
  {
    id: 'two-pair',
    priority: 3,
    name: 'Two Pair',
    baseChips: 25,
    baseMult: 2,
    description: 'Two different pairs of matching values.',
  },
  {
    id: 'pair',
    priority: 2,
    name: 'Pair',
    baseChips: 15,
    baseMult: 2,
    description: '2 cards sharing the same value.',
  },
  {
    id: 'high-card',
    priority: 1,
    name: 'High Card',
    baseChips: 10,
    baseMult: 1,
    description: 'No combo — scores your single highest-value card.',
  },
] as const;

const RANK_MAP: ReadonlyMap<HandRankId, HandRankDef> = new Map(
  HAND_RANKS.map((r) => [r.id, r])
);

export function getHandRankDef(id: HandRankId): HandRankDef {
  const def = RANK_MAP.get(id);
  if (!def) {
    throw new Error(`Unknown hand rank: ${id}`);
  }
  return def;
}

export interface HandEvaluation {
  rank: HandRankDef;
  scoredCards: Card[];
}

function isStraightFive(cards: readonly Card[]): boolean {
  if (cards.length !== 5) return false;
  const values = cards.map((c) => c.value).sort((a, b) => a - b);
  for (let i = 1; i < values.length; i++) {
    if (values[i] !== values[i - 1] + 1) {
      return false;
    }
  }
  return true;
}

function isShapeFlushFive(cards: readonly Card[]): boolean {
  if (cards.length !== 5) return false;
  const first = cards[0].shape;
  return cards.every((c) => c.shape === first);
}

function isColorFlushFive(cards: readonly Card[]): boolean {
  if (cards.length !== 5) return false;
  const first = cards[0].colorIndex;
  return cards.every((c) => c.colorIndex === first);
}

/**
 * Evaluates 1–5 played cards against the 10-rank hierarchy.
 * Preserves the input card ordering within `scoredCards`.
 */
export function evaluateHand(cards: readonly Card[]): HandEvaluation {
  if (cards.length === 0) {
    return {
      rank: getHandRankDef('high-card'),
      scoredCards: [],
    };
  }

  const byValue = new Map<number, Card[]>();
  for (const card of cards) {
    const group = byValue.get(card.value);
    if (group) {
      group.push(card);
    } else {
      byValue.set(card.value, [card]);
    }
  }

  const groups = Array.from(byValue.entries()).sort((a, b) => {
    if (b[1].length !== a[1].length) return b[1].length - a[1].length;
    return b[0] - a[0];
  });

  const straight = isStraightFive(cards);
  const shapeFlush = isShapeFlushFive(cards);
  const colorFlush = isColorFlushFive(cards);

  // 1. Straight Flush
  if (straight && (shapeFlush || colorFlush)) {
    return {
      rank: getHandRankDef('straight-flush'),
      scoredCards: cards.slice(),
    };
  }

  // 2. Four of a Kind
  if (groups[0][1].length === 4) {
    const quadValue = groups[0][0];
    return {
      rank: getHandRankDef('four-of-a-kind'),
      scoredCards: cards.filter((c) => c.value === quadValue),
    };
  }

  // 3. Shape Flush
  if (shapeFlush) {
    return {
      rank: getHandRankDef('shape-flush'),
      scoredCards: cards.slice(),
    };
  }

  // 4. Color Flush
  if (colorFlush) {
    return {
      rank: getHandRankDef('color-flush'),
      scoredCards: cards.slice(),
    };
  }

  // 5. Full House
  if (groups.length >= 2 && groups[0][1].length === 3 && groups[1][1].length === 2) {
    return {
      rank: getHandRankDef('full-house'),
      scoredCards: cards.slice(),
    };
  }

  // 6. Straight
  if (straight) {
    return {
      rank: getHandRankDef('straight'),
      scoredCards: cards.slice(),
    };
  }

  // 7. Three of a Kind
  if (groups[0][1].length === 3) {
    const tripValue = groups[0][0];
    return {
      rank: getHandRankDef('three-of-a-kind'),
      scoredCards: cards.filter((c) => c.value === tripValue),
    };
  }

  // 8. Two Pair
  if (groups.length >= 2 && groups[0][1].length === 2 && groups[1][1].length === 2) {
    const pairValues = new Set([groups[0][0], groups[1][0]]);
    return {
      rank: getHandRankDef('two-pair'),
      scoredCards: cards.filter((c) => pairValues.has(c.value)),
    };
  }

  // 9. Pair
  if (groups[0][1].length === 2) {
    const pairValue = groups[0][0];
    return {
      rank: getHandRankDef('pair'),
      scoredCards: cards.filter((c) => c.value === pairValue),
    };
  }

  // 10. High Card (highest value; tie-break by lowest shapeIndex for determinism)
  let highest = cards[0];
  for (let i = 1; i < cards.length; i++) {
    const c = cards[i];
    if (
      c.value > highest.value ||
      (c.value === highest.value && c.shapeIndex < highest.shapeIndex)
    ) {
      highest = c;
    }
  }
  return {
    rank: getHandRankDef('high-card'),
    scoredCards: [highest],
  };
}

export interface ScoreStep {
  readonly kind: 'base' | 'card' | 'card-mod' | 'hand-mod' | 'boss';
  readonly cardId?: string;
  readonly modifierId?: string;
  readonly label: string;
  readonly chipsDelta: number;
  readonly multDelta: number;
  readonly multFactor: number;
  readonly chipsAfter: number;
  readonly multAfter: number;
  readonly isRetrigger?: boolean;
}

export interface ScoreBreakdown {
  readonly evaluation: HandEvaluation;
  readonly baseChips: number;
  readonly baseMult: number;
  readonly finalChips: number;
  readonly finalMult: number;
  readonly total: number;
  readonly steps: ScoreStep[];
  readonly triggeredModifierIds: string[];
  /** The round's boss lowers this hand's score. */
  readonly bossHit: boolean;
}

export interface ScoreOptions {
  handsRemaining?: number;
  discardsRemaining?: number;
  credits?: number;
  round?: number;
  boss?: BossDef | null;
  /** Ranks of the hands already played this round. */
  ranksPlayed?: readonly HandRankId[];
}

function roundMult(val: number): number {
  return Math.round(val * 100) / 100;
}

/**
 * Evaluates played cards and applies all active modifiers in deterministic slot order,
 * producing step-by-step trigger events for animated UI scoring.
 */
export function scoreHand(
  playedCards: readonly Card[],
  modifiers: readonly ModifierDef[],
  opts: ScoreOptions = {}
): ScoreBreakdown {
  const evaluation = evaluateHand(playedCards);
  let chips = evaluation.rank.baseChips;
  let mult = evaluation.rank.baseMult;

  const steps: ScoreStep[] = [
    {
      kind: 'base',
      label: t(evaluation.rank.name),
      chipsDelta: chips,
      multDelta: mult,
      multFactor: 1,
      chipsAfter: chips,
      multAfter: mult,
    },
  ];

  const triggeredSet = new Set<string>();

  if (playedCards.length === 0) {
    return {
      evaluation,
      baseChips: chips,
      baseMult: mult,
      finalChips: chips,
      finalMult: mult,
      total: 0,
      steps,
      triggeredModifierIds: [],
      bossHit: false,
    };
  }

  const ctx: ScoringContext = {
    playedCards,
    scoredCards: evaluation.scoredCards,
    handRank: evaluation.rank.id,
    handsRemaining: opts.handsRemaining ?? 4,
    discardsRemaining: opts.discardsRemaining ?? 3,
    credits: opts.credits ?? 0,
    round: opts.round ?? 1,
  };

  const boss = opts.boss ?? null;
  const isMuted = (card: Card): boolean => card.shape === boss?.mutedShape;
  let bossHit = evaluation.scoredCards.some(isMuted);

  // Collect per-card retrigger sources
  const retriggerSources = new Map<string, string[]>();
  for (const mod of modifiers) {
    if (!mod.retriggerCardIds) continue;
    const ids = mod.retriggerCardIds(evaluation.scoredCards, ctx);
    for (const id of ids) {
      const list = retriggerSources.get(id);
      if (list) {
        list.push(mod.id);
      } else {
        retriggerSources.set(id, [mod.id]);
      }
      triggeredSet.add(mod.id);
    }
  }

  // Score each contributing card (+ retriggers) and per-card modifiers
  for (const card of evaluation.scoredCards) {
    const muted = isMuted(card);
    const value = muted ? 0 : card.value;
    const sources = retriggerSources.get(card.id) ?? [];
    const totalTriggers = 1 + sources.length;

    for (let pass = 0; pass < totalTriggers; pass++) {
      const isRetrigger = pass > 0;
      const retriggerModId = isRetrigger ? sources[pass - 1] : undefined;

      chips += value;
      steps.push({
        kind: 'card',
        cardId: card.id,
        modifierId: retriggerModId,
        label: muted ? t('No chips') : isRetrigger ? t('Echo +{n}', { n: value }) : `+${value}`,
        chipsDelta: value,
        multDelta: 0,
        multFactor: 1,
        chipsAfter: chips,
        multAfter: mult,
        isRetrigger,
      });

      for (const mod of modifiers) {
        if (!mod.perCard) continue;
        const effect = mod.perCard(card, ctx);
        if (!effect) continue;

        const chipsDelta = muted ? 0 : (effect.chips ?? 0);
        const multDelta = effect.mult ?? 0;
        const multFactor = effect.multFactor ?? 1;
        if (chipsDelta === 0 && multDelta === 0 && multFactor === 1) continue;

        chips += chipsDelta;
        mult = roundMult((mult + multDelta) * multFactor);
        triggeredSet.add(mod.id);

        steps.push({
          kind: 'card-mod',
          cardId: card.id,
          modifierId: mod.id,
          label: muted && effect.chips ? t('+{n} Mult', { n: multDelta }) : effect.label,
          chipsDelta,
          multDelta,
          multFactor,
          chipsAfter: chips,
          multAfter: mult,
          isRetrigger,
        });
      }
    }
  }

  // Hand-level modifiers in slot order
  for (const mod of modifiers) {
    if (!mod.onHand) continue;
    const effect = mod.onHand(ctx);
    if (!effect) continue;

    const chipsDelta = effect.chips ?? 0;
    const multDelta = effect.mult ?? 0;
    const multFactor = effect.multFactor ?? 1;

    chips += chipsDelta;
    mult = roundMult((mult + multDelta) * multFactor);
    triggeredSet.add(mod.id);

    steps.push({
      kind: 'hand-mod',
      modifierId: mod.id,
      label: effect.label,
      chipsDelta,
      multDelta,
      multFactor,
      chipsAfter: chips,
      multAfter: mult,
    });
  }

  if (
    boss?.halves?.({
      handRank: evaluation.rank.id,
      scoredCount: evaluation.scoredCards.length,
      ranksPlayed: opts.ranksPlayed ?? [],
    })
  ) {
    bossHit = true;
    mult = roundMult(mult / 2);
    steps.push({
      kind: 'boss',
      label: t('Half score'),
      chipsDelta: 0,
      multDelta: 0,
      multFactor: 0.5,
      chipsAfter: chips,
      multAfter: mult,
    });
  }

  const finalChips = Math.round(chips);
  const finalMult = roundMult(mult);
  const total = Math.round(finalChips * finalMult);

  return {
    evaluation,
    baseChips: evaluation.rank.baseChips,
    baseMult: evaluation.rank.baseMult,
    finalChips,
    finalMult,
    total,
    steps,
    triggeredModifierIds: Array.from(triggeredSet),
    bossHit,
  };
}

/** Out of reach from round 4 or 5 on without modifiers; good shopping wins about 3 runs in 4 */
export const ROUND_TARGETS: readonly number[] = [
  120, 260, 480, 950, 1850, 3400, 5800, 9200,
] as const;

export const VICTORY_ROUND = ROUND_TARGETS.length;

/** Returns target chips for round (1-based). Scales exponentially beyond Round 8 for Endless mode. */
export function getRoundTarget(round: number): number {
  const r = Math.max(1, Math.floor(round));
  if (r <= ROUND_TARGETS.length) {
    return ROUND_TARGETS[r - 1];
  }
  const endlessStep = r - ROUND_TARGETS.length;
  const raw = ROUND_TARGETS[ROUND_TARGETS.length - 1] * Math.pow(1.48, endlessStep);
  return Math.round(raw / 50) * 50;
}

/** Credits awarded for clearing a round, including unused hands bonus and modifier dividends. */
export function getRoundClearReward(
  round: number,
  handsRemaining: number,
  bonusClearCredits: number
): { base: number; handsBonus: number; modifierBonus: number; total: number } {
  const base = round <= 3 ? 5 : round <= 6 ? 6 : 7;
  const handsBonus = Math.max(0, handsRemaining);
  const modifierBonus = Math.max(0, bonusClearCredits);
  return {
    base,
    handsBonus,
    modifierBonus,
    total: base + handsBonus + modifierBonus,
  };
}
