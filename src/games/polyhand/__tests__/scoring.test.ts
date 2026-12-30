import { describe, expect, it } from 'vitest';
import {
  DECK_VALUES,
  SHAPES,
  createDeck,
  drawCards,
  getCardById,
  getCardPlaces,
  sortCards,
  type Card,
} from '../deck';
import {
  MODIFIERS,
  getBonusDiscards,
  getModifierById,
  getModifierSellValue,
  rollShopOffers,
} from '../modifiers';
import {
  HAND_RANKS,
  ROUND_TARGETS,
  evaluateHand,
  getRoundClearReward,
  getRoundTarget,
  scoreHand,
} from '../scoring';

function mustCard(id: string): Card {
  const c = getCardById(id);
  if (!c) throw new Error(`Missing card ${id}`);
  return c;
}

function mustMod(id: string) {
  const m = getModifierById(id);
  if (!m) throw new Error(`Missing modifier ${id}`);
  return m;
}

describe('PolyHand 36-Card Latin-Square Deck', () => {
  it('contains exactly 36 unique cards obeying the Latin-square color invariant', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(36);

    const uniqueIds = new Set(deck.map((c) => c.id));
    expect(uniqueIds.size).toBe(36);

    const shapeCounts = new Map<string, number>();
    const colorCounts = new Map<number, number>();
    const valueCounts = new Map<number, number>();
    const valueColors = new Map<number, Set<number>>();

    for (const card of deck) {
      expect(card.colorIndex).toBe((card.shapeIndex + card.value - 1) % 4);
      shapeCounts.set(card.shape, (shapeCounts.get(card.shape) ?? 0) + 1);
      colorCounts.set(card.colorIndex, (colorCounts.get(card.colorIndex) ?? 0) + 1);
      valueCounts.set(card.value, (valueCounts.get(card.value) ?? 0) + 1);
      const set = valueColors.get(card.value) ?? new Set<number>();
      set.add(card.colorIndex);
      valueColors.set(card.value, set);
    }

    for (const shape of SHAPES) {
      expect(shapeCounts.get(shape)).toBe(9);
    }
    for (let color = 0; color < 4; color++) {
      expect(colorCounts.get(color)).toBe(9);
    }
    for (const val of DECK_VALUES) {
      expect(valueCounts.get(val)).toBe(4);
      expect(valueColors.get(val)?.size).toBe(4);
    }
  });

  it('reshuffles discard pile smoothly when draw pile runs dry mid-draw', () => {
    const deck = createDeck();
    const drawPile = deck.slice(0, 2);
    const discardPile = deck.slice(2, 8);

    const res = drawCards(drawPile, discardPile, 5, () => 0.42);
    expect(res.drawn).toHaveLength(5);
    expect(res.reshuffled).toBe(true);
    expect(res.discardPile).toHaveLength(0);
    expect(res.drawPile).toHaveLength(3);

    // No duplicates across drawn + remaining drawPile
    const allIds = new Set([...res.drawn, ...res.drawPile].map((c) => c.id));
    expect(allIds.size).toBe(8);
  });

  it('handles complete deck exhaustion without softlocking', () => {
    const deck = createDeck();
    const res = drawCards(deck.slice(0, 1), deck.slice(1, 2), 5, () => 0.1);
    expect(res.drawn).toHaveLength(2);
    expect(res.reshuffled).toBe(true);
    expect(res.drawPile).toHaveLength(0);
    expect(res.discardPile).toHaveLength(0);
  });

  it('sorts cards deterministically by value, shape, and color', () => {
    const sample = [
      mustCard('diamond-2'),
      mustCard('circle-9'),
      mustCard('square-5'),
      mustCard('triangle-9'),
    ];

    const byVal = sortCards(sample, 'value');
    expect(byVal.map((c) => c.id)).toEqual([
      'circle-9',
      'triangle-9',
      'square-5',
      'diamond-2',
    ]);

    const byShape = sortCards(sample, 'shape');
    expect(byShape.map((c) => c.shape)).toEqual([
      'circle',
      'triangle',
      'square',
      'diamond',
    ]);

    const byColor = sortCards(sample, 'color');
    for (let i = 1; i < byColor.length; i++) {
      expect(byColor[i].colorIndex).toBeGreaterThanOrEqual(byColor[i - 1].colorIndex);
    }
  });
});

describe('PolyHand Hand Evaluation & Priority Ordering', () => {
  it('defines all 10 hand ranks in strictly descending priority order', () => {
    expect(HAND_RANKS.map((r) => r.id)).toEqual([
      'straight-flush',
      'four-of-a-kind',
      'shape-flush',
      'color-flush',
      'full-house',
      'straight',
      'three-of-a-kind',
      'two-pair',
      'pair',
      'high-card',
    ]);
    for (let i = 1; i < HAND_RANKS.length; i++) {
      expect(HAND_RANKS[i - 1].priority).toBeGreaterThan(HAND_RANKS[i].priority);
    }
  });

  it('pays more for the rarer of any two five-card hands', () => {
    const deck = createDeck();
    const count = new Map<string, number>();
    for (let a = 0; a < 36; a++)
      for (let b = a + 1; b < 36; b++)
        for (let c = b + 1; c < 36; c++)
          for (let d = c + 1; d < 36; d++)
            for (let e = d + 1; e < 36; e++) {
              const id = evaluateHand([deck[a], deck[b], deck[c], deck[d], deck[e]]).rank.id;
              count.set(id, (count.get(id) ?? 0) + 1);
            }

    expect(count.get('shape-flush')).toBe(count.get('color-flush'));
    // High Card is left out: it is what remains, and rarer than a Pair
    const ranks = HAND_RANKS.filter((r) => r.id !== 'high-card');
    for (let i = 1; i < ranks.length; i++) {
      const [rare, common] = [ranks[i - 1], ranks[i]];
      const [n, m] = [count.get(rare.id)!, count.get(common.id)!];
      expect(n).toBeLessThanOrEqual(m);
      const pays = (r: typeof rare): number => r.baseChips * r.baseMult;
      if (n === m) expect(pays(rare)).toBe(pays(common));
      else expect(pays(rare)).toBeGreaterThan(pays(common));
    }
  }, 30_000);

  it('identifies Shape Straight Flush above Shape Flush and Straight', () => {
    const cards = [
      mustCard('circle-1'),
      mustCard('circle-2'),
      mustCard('circle-3'),
      mustCard('circle-4'),
      mustCard('circle-5'),
    ];
    const evalRes = evaluateHand(cards);
    expect(evalRes.rank.id).toBe('straight-flush');
    expect(evalRes.scoredCards).toHaveLength(5);
  });

  it('identifies Color Straight Flush above Color Flush and Straight', () => {
    // All colorIndex 0: (0+1-1)%4=0, (3+2-1)%4=0, (2+3-1)%4=0, (1+4-1)%4=0, (0+5-1)%4=0
    const cards = [
      mustCard('circle-1'),
      mustCard('diamond-2'),
      mustCard('square-3'),
      mustCard('triangle-4'),
      mustCard('circle-5'),
    ];
    expect(new Set(cards.map((c) => c.colorIndex)).size).toBe(1);
    const evalRes = evaluateHand(cards);
    expect(evalRes.rank.id).toBe('straight-flush');
    expect(evalRes.scoredCards).toHaveLength(5);
  });

  it('identifies Four of a Kind and scores only the 4 matching cards', () => {
    const cards = [
      mustCard('circle-7'),
      mustCard('triangle-7'),
      mustCard('square-7'),
      mustCard('diamond-7'),
      mustCard('circle-2'),
    ];
    const evalRes = evaluateHand(cards);
    expect(evalRes.rank.id).toBe('four-of-a-kind');
    expect(evalRes.scoredCards).toHaveLength(4);
    expect(evalRes.scoredCards.every((c) => c.value === 7)).toBe(true);
  });

  it('identifies Full House above Three of a Kind and Pair', () => {
    const cards = [
      mustCard('circle-8'),
      mustCard('triangle-8'),
      mustCard('square-8'),
      mustCard('circle-3'),
      mustCard('diamond-3'),
    ];
    const evalRes = evaluateHand(cards);
    expect(evalRes.rank.id).toBe('full-house');
    expect(evalRes.scoredCards).toHaveLength(5);
  });

  it('identifies Shape Flush (5 same shape, non-consecutive)', () => {
    const cards = [
      mustCard('triangle-1'),
      mustCard('triangle-3'),
      mustCard('triangle-5'),
      mustCard('triangle-7'),
      mustCard('triangle-9'),
    ];
    const evalRes = evaluateHand(cards);
    expect(evalRes.rank.id).toBe('shape-flush');
    expect(evalRes.scoredCards).toHaveLength(5);
  });

  it('identifies Color Flush (5 same color, non-consecutive)', () => {
    // Color 0 cards: circle-1, circle-5, circle-9, triangle-4, square-3 (values 1,3,4,5,9 -> not straight)
    const cards = [
      mustCard('circle-1'),
      mustCard('square-3'),
      mustCard('triangle-4'),
      mustCard('circle-5'),
      mustCard('circle-9'),
    ];
    expect(new Set(cards.map((c) => c.colorIndex)).size).toBe(1);
    const evalRes = evaluateHand(cards);
    expect(evalRes.rank.id).toBe('color-flush');
    expect(evalRes.scoredCards).toHaveLength(5);
  });

  it('identifies Straight (5 consecutive values, mixed shapes & colors)', () => {
    const cards = [
      mustCard('circle-2'),
      mustCard('triangle-3'),
      mustCard('square-4'),
      mustCard('diamond-5'),
      mustCard('circle-6'),
    ];
    const evalRes = evaluateHand(cards);
    expect(evalRes.rank.id).toBe('straight');
    expect(evalRes.scoredCards).toHaveLength(5);
  });

  it('identifies Three of a Kind and scores only the 3 matching cards', () => {
    const cards = [
      mustCard('circle-6'),
      mustCard('triangle-6'),
      mustCard('square-6'),
      mustCard('diamond-2'),
      mustCard('circle-9'),
    ];
    const evalRes = evaluateHand(cards);
    expect(evalRes.rank.id).toBe('three-of-a-kind');
    expect(evalRes.scoredCards).toHaveLength(3);
  });

  it('identifies Two Pair and scores only the 4 paired cards', () => {
    const cards = [
      mustCard('circle-5'),
      mustCard('triangle-5'),
      mustCard('square-2'),
      mustCard('diamond-2'),
      mustCard('circle-9'),
    ];
    const evalRes = evaluateHand(cards);
    expect(evalRes.rank.id).toBe('two-pair');
    expect(evalRes.scoredCards).toHaveLength(4);
  });

  it('identifies Pair and scores only the 2 paired cards', () => {
    const cards = [
      mustCard('circle-4'),
      mustCard('diamond-4'),
      mustCard('square-9'),
      mustCard('triangle-1'),
    ];
    const evalRes = evaluateHand(cards);
    expect(evalRes.rank.id).toBe('pair');
    expect(evalRes.scoredCards).toHaveLength(2);
  });

  it('identifies High Card and scores only the highest value card', () => {
    const cards = [
      mustCard('circle-2'),
      mustCard('triangle-5'),
      mustCard('square-8'),
    ];
    const evalRes = evaluateHand(cards);
    expect(evalRes.rank.id).toBe('high-card');
    expect(evalRes.scoredCards).toHaveLength(1);
    expect(evalRes.scoredCards[0].id).toBe('square-8');
  });
});

describe('PolyHand Modifiers & Score Breakdown', () => {
  it('provides at least 15 unique modifiers with valid 50% sell refunds', () => {
    expect(MODIFIERS.length).toBeGreaterThanOrEqual(15);
    const ids = new Set(MODIFIERS.map((m) => m.id));
    expect(ids.size).toBe(MODIFIERS.length);
    for (const m of MODIFIERS) {
      expect(m.cost).toBeGreaterThanOrEqual(4);
      expect(getModifierSellValue(m)).toBe(Math.max(2, Math.floor(m.cost / 2)));
    }
  });

  it('applies per-card chip & mult modifiers accurately', () => {
    // Pair of 4s: triangle-4 (even + triangle) and square-4 (even + square)
    const cards = [mustCard('triangle-4'), mustCard('square-4')];
    const mods = [mustMod('tri-prism'), mustMod('square-frame'), mustMod('even-echo')];

    const res = scoreHand(cards, mods);
    // Base Pair: 15 chips, 2 mult
    // Cards: +4, +4 => +8 chips (23)
    // tri-prism on triangle-4: +15 chips (38)
    // even-echo on triangle-4: +4 mult (6)
    // square-frame on square-4: +3 mult (9)
    // even-echo on square-4: +4 mult (13)
    expect(res.finalChips).toBe(38);
    expect(res.finalMult).toBe(13);
    expect(res.total).toBe(38 * 13);
    expect(res.triggeredModifierIds).toEqual(
      expect.arrayContaining(['tri-prism', 'square-frame', 'even-echo'])
    );
  });

  it('applies multiplicative hand modifiers (Mono-Color, Flush Surge, Final Spark)', () => {
    const cards = [
      mustCard('circle-1'),
      mustCard('square-3'),
      mustCard('triangle-4'),
      mustCard('circle-5'),
      mustCard('circle-9'),
    ];
    const mods = [
      mustMod('mono-chroma'),
      mustMod('chromatic-surge'),
      mustMod('final-spark'),
    ];

    const res = scoreHand(cards, mods, { handsRemaining: 1 });
    // Color Flush: base 55 chips, 5 mult
    // Card values: 1+3+4+5+9 = 22 => 77 chips
    // Mult: 5 * 2 (mono-chroma) = 10 * 1.75 (chromatic-surge) = 17.5 * 1.5 (final-spark) = 26.25
    expect(res.evaluation.rank.id).toBe('color-flush');
    expect(res.finalChips).toBe(77);
    expect(res.finalMult).toBe(26.25);
    expect(res.total).toBe(Math.round(77 * 26.25));
  });

  it('re-triggers the lowest scored card and re-fires per-card modifiers with Echo Anchor', () => {
    // Two Pair: 2s (circle-2, triangle-2) and 8s (square-8, diamond-8)
    // Lowest card with tie-break shapeIndex: circle-2 (shapeIndex 0 < triangle shapeIndex 1)
    const cards = [
      mustCard('circle-2'),
      mustCard('triangle-2'),
      mustCard('square-8'),
      mustCard('diamond-8'),
    ];
    const mods = [mustMod('echo-anchor'), mustMod('circle-halo'), mustMod('even-echo')];

    const res = scoreHand(cards, mods);
    // Base Two Pair: 25 chips, 2 mult
    // Normal cards: 2+2+8+8 = +20 chips; Echo circle-2: +2 chips => +22
    // circle-halo triggers TWICE on circle-2: +30 chips => total chips = 25 + 22 + 30 = 77
    // even-echo triggers 5 times (4 cards + 1 retrigger): +20 mult => total mult = 2 + 20 = 22
    expect(res.finalChips).toBe(77);
    expect(res.finalMult).toBe(22);
    expect(res.total).toBe(77 * 22);
    expect(res.steps.some((s) => s.isRetrigger && s.cardId === 'circle-2')).toBe(true);
  });

  it('computes passive discards, round targets, clear rewards, and non-duplicate shop rolls', () => {
    expect(getBonusDiscards([mustMod('extra-cycle')])).toBe(1);
    expect(ROUND_TARGETS).toEqual([120, 260, 480, 950, 1850, 3400, 5800, 9200]);
    expect(getRoundTarget(1)).toBe(120);
    expect(getRoundTarget(8)).toBe(9200);
    expect(getRoundTarget(9)).toBeGreaterThan(9200);
    expect(getRoundTarget(10)).toBeGreaterThan(getRoundTarget(9));

    const reward = getRoundClearReward(1, 2, 2);
    expect(reward).toEqual({ base: 5, handsBonus: 2, modifierBonus: 2, total: 9 });

    const owned = ['tri-prism', 'mono-chroma'];
    const offers = rollShopOffers(owned, 3, [], () => 0.37);
    expect(offers).toHaveLength(3);
    expect(new Set(offers.map((o) => o.id)).size).toBe(3);
    for (const o of offers) {
      expect(owned).not.toContain(o.id);
    }
  });

  it('tells where each of the 36 cards is', () => {
    const { drawn, drawPile } = drawCards(createDeck(), [], 8);
    const places = getCardPlaces(drawPile.slice(0, 20), drawn);
    const count = (place: string) => [...places.values()].filter((p) => p === place).length;
    expect([count('deck'), count('hand'), count('gone')]).toEqual([20, 8, 8]);
    expect(places.get(drawn[0].id)).toBe('hand');
  });
});
