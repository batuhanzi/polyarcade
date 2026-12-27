import { describe, expect, it } from 'vitest';
import {
  DECK_SIZE,
  MAX_RECYCLES,
  PYRAMID_CARD_COUNT,
  PYRAMID_ROWS,
  STOCK_CARD_COUNT,
  clearPair,
  clearSoloTen,
  countPyramidRemaining,
  createDeal,
  createDeck,
  drawFromStock,
  findValidMoves,
  isCardExposed,
  isDeadlocked,
  isPyramidCleared,
  undoMove,
  type Card,
  type CardValue,
  type PyramidGrid,
} from '../pyramid-engine';

function makeCard(value: CardValue, idx = 0): Card {
  return { id: `test-${value}-${idx}`, value, suit: 'circle' };
}

function emptyPyramid(): PyramidGrid {
  const grid: PyramidGrid = [];
  for (let r = 0; r < PYRAMID_ROWS; r++) {
    grid.push(new Array<Card | null>(r + 1).fill(null));
  }
  return grid;
}

describe('Pyramid Pulse — 52-Card Deck Parity Invariants', () => {
  it('builds an exact 52-card Sum-to-10 deck with balanced pairs', () => {
    const deck = createDeck();
    expect(deck.length).toBe(DECK_SIZE);

    const counts = new Map<CardValue, number>();
    const ids = new Set<string>();
    for (const card of deck) {
      ids.add(card.id);
      counts.set(card.value, (counts.get(card.value) ?? 0) + 1);
    }

    expect(ids.size).toBe(DECK_SIZE);

    for (const v of [1, 2, 3, 4, 6, 7, 8, 9] as CardValue[]) {
      expect(counts.get(v)).toBe(5);
    }
    expect(counts.get(5)).toBe(6);
    expect(counts.get(10)).toBe(6);

    // Every complementary pair count matches exactly
    expect(counts.get(1)).toBe(counts.get(9));
    expect(counts.get(2)).toBe(counts.get(8));
    expect(counts.get(3)).toBe(counts.get(7));
    expect(counts.get(4)).toBe(counts.get(6));
    expect((counts.get(5) ?? 0) % 2).toBe(0);
  });

  it('deals 28 cards into the 7-row pyramid and 24 cards into Stock', () => {
    const state = createDeal({ deal: 1 });
    expect(state.pyramid.length).toBe(PYRAMID_ROWS);
    for (let r = 0; r < PYRAMID_ROWS; r++) {
      expect(state.pyramid[r].length).toBe(r + 1);
    }
    expect(countPyramidRemaining(state.pyramid)).toBe(PYRAMID_CARD_COUNT);
    expect(state.stock.length).toBe(STOCK_CARD_COUNT);
    expect(state.waste.length).toBe(0);
    expect(state.recyclesLeft).toBe(MAX_RECYCLES);
  });
});

describe('Pyramid Pulse — 28-Card Occlusion Math', () => {
  it('exposes only row 6 initially and uncovers parent iff BOTH children are null', () => {
    const state = createDeal({ deal: 1 });

    // Rows 0..5 are all covered initially
    for (let r = 0; r < PYRAMID_ROWS - 1; r++) {
      for (let c = 0; c <= r; c++) {
        expect(isCardExposed(state.pyramid, r, c)).toBe(false);
      }
    }
    // Row 6 is all exposed initially
    for (let c = 0; c < PYRAMID_ROWS; c++) {
      expect(isCardExposed(state.pyramid, 6, c)).toBe(true);
    }

    // Removing only left child (6, 2) keeps (5, 2) covered
    state.pyramid[6][2] = null;
    expect(isCardExposed(state.pyramid, 5, 2)).toBe(false);

    // Removing right child (6, 3) exposes (5, 2), while (5, 1) and (5, 3) remain covered
    state.pyramid[6][3] = null;
    expect(isCardExposed(state.pyramid, 5, 2)).toBe(true);
    expect(isCardExposed(state.pyramid, 5, 1)).toBe(false);
    expect(isCardExposed(state.pyramid, 5, 3)).toBe(false);

    // Cleared slot is never exposed
    expect(isCardExposed(state.pyramid, 6, 2)).toBe(false);
    // Out-of-bounds is never exposed
    expect(isCardExposed(state.pyramid, -1, 0)).toBe(false);
    expect(isCardExposed(state.pyramid, 3, 4)).toBe(false);
  });
});

describe('Pyramid Pulse — Matching, Solo-10, Waste Pairing & Recycles', () => {
  it('auto-clears exposed 10s on single click and blocks covered 10s', () => {
    const state = createDeal({ deal: 1 });
    state.pyramid = emptyPyramid();
    state.pyramid[5][0] = makeCard(10, 1);
    state.pyramid[6][0] = makeCard(10, 2);
    state.pyramid[6][1] = makeCard(4, 3);

    // Covered 10 at (5,0) cannot be cleared
    const blocked = clearSoloTen(state, { zone: 'pyramid', row: 5, col: 0 });
    expect(blocked.ok).toBe(false);

    // Exposed 10 at (6,0) clears immediately
    const cleared = clearSoloTen(state, { zone: 'pyramid', row: 6, col: 0 });
    expect(cleared.ok).toBe(true);
    expect(state.pyramid[6][0]).toBeNull();
    expect(state.streak).toBe(1);
    expect(state.score).toBe(100);

    // Exposed Waste-top 10 also auto-clears
    state.waste.push(makeCard(10, 4));
    const wasteTen = clearSoloTen(state, { zone: 'waste' });
    expect(wasteTen.ok).toBe(true);
    expect(state.waste.length).toBe(0);
    expect(state.streak).toBe(2);
    expect(state.score).toBe(300); // 100*1 + 100*2
  });

  it('clears exposed pyramid+pyramid and pyramid+waste pairs summing to 10', () => {
    const state = createDeal({ deal: 1 });
    state.pyramid = emptyPyramid();
    state.pyramid[6][0] = makeCard(3, 1);
    state.pyramid[6][1] = makeCard(7, 2);
    state.pyramid[6][2] = makeCard(6, 3);
    state.waste = [makeCard(4, 4)];

    // Invalid pair (3 + 6 = 9) rejected
    const bad = clearPair(
      state,
      { zone: 'pyramid', row: 6, col: 0 },
      { zone: 'pyramid', row: 6, col: 2 },
    );
    expect(bad.ok).toBe(false);

    // Same card paired with itself (even if 5) rejected
    state.pyramid[6][3] = makeCard(5, 5);
    const selfPair = clearPair(
      state,
      { zone: 'pyramid', row: 6, col: 3 },
      { zone: 'pyramid', row: 6, col: 3 },
    );
    expect(selfPair.ok).toBe(false);

    // Valid pyramid+pyramid pair (3 + 7 = 10)
    const goodPyr = clearPair(
      state,
      { zone: 'pyramid', row: 6, col: 0 },
      { zone: 'pyramid', row: 6, col: 1 },
    );
    expect(goodPyr.ok).toBe(true);
    expect(state.pyramid[6][0]).toBeNull();
    expect(state.pyramid[6][1]).toBeNull();
    expect(state.streak).toBe(1);

    // Valid pyramid+waste pair (6 + 4 = 10)
    const goodWaste = clearPair(
      state,
      { zone: 'pyramid', row: 6, col: 2 },
      { zone: 'waste' },
    );
    expect(goodWaste.ok).toBe(true);
    expect(state.pyramid[6][2]).toBeNull();
    expect(state.waste.length).toBe(0);
    expect(state.streak).toBe(2);
  });

  it('enforces the 2-recycle Stock cap and preserves draw order on recycle', () => {
    const state = createDeal({ deal: 1 });
    state.pyramid = emptyPyramid();
    state.pyramid[6][0] = makeCard(1, 1);
    state.stock = [makeCard(2, 2), makeCard(3, 3)]; // top is 3, then 2
    state.waste = [];
    state.recyclesLeft = MAX_RECYCLES;

    // Draw both cards
    expect(drawFromStock(state).ok).toBe(true);
    expect(state.waste[state.waste.length - 1].value).toBe(3);
    expect(drawFromStock(state).ok).toBe(true);
    expect(state.waste[state.waste.length - 1].value).toBe(2);
    expect(state.stock.length).toBe(0);

    // Recycle #1
    const r1 = drawFromStock(state);
    expect(r1.ok).toBe(true);
    expect(r1.recycled).toBe(true);
    expect(state.recyclesLeft).toBe(1);
    expect(state.waste.length).toBe(0);

    // Order preserved: top of stock is 3 again
    drawFromStock(state);
    expect(state.waste[state.waste.length - 1].value).toBe(3);
    drawFromStock(state);
    expect(state.waste[state.waste.length - 1].value).toBe(2);

    // Recycle #2
    const r2 = drawFromStock(state);
    expect(r2.ok).toBe(true);
    expect(r2.recycled).toBe(true);
    expect(state.recyclesLeft).toBe(0);

    // Drain stock again -> no 3rd recycle allowed (and becomes deadlocked)
    drawFromStock(state);
    drawFromStock(state);
    const r3 = drawFromStock(state);
    expect(r3.ok).toBe(false);
    expect(state.recyclesLeft).toBe(0);
  });
});

describe('Pyramid Pulse — Atomic Undo, Deadlock & Pyramid Clear', () => {
  it('atomically restores pyramid, stock, waste, recyclesLeft, streak, and score on Undo', () => {
    const state = createDeal({ deal: 1 });
    state.pyramid = emptyPyramid();
    state.pyramid[6][0] = makeCard(10, 1);
    state.pyramid[6][1] = makeCard(4, 2);
    state.pyramid[6][2] = makeCard(6, 3);
    state.stock = [makeCard(2, 4)];
    state.waste = [];
    state.recyclesLeft = 2;

    // Move 1: solo 10 -> streak 1, score 100
    clearSoloTen(state, { zone: 'pyramid', row: 6, col: 0 });
    expect(state.score).toBe(100);
    expect(state.streak).toBe(1);

    // Move 2: pair 4+6 -> streak 2, score 100 + 200 + clear bonus (1000 + 25 + 500 + 200 = 1725)
    const move2 = clearPair(
      state,
      { zone: 'pyramid', row: 6, col: 1 },
      { zone: 'pyramid', row: 6, col: 2 },
    );
    expect(move2.ok).toBe(true);
    expect(move2.pointsAwarded).toBe(200);
    expect(state.score).toBe(2025);
    expect(state.streak).toBe(2);
    expect(state.status).toBe('cleared');

    // Undo Move 2: reverts clear bonus, score, streak, cards, and status atomically
    expect(undoMove(state)).toBe(true);
    expect(state.score).toBe(100);
    expect(state.streak).toBe(1);
    expect(state.status).toBe('playing');
    expect(state.pyramid[6][1]?.value).toBe(4);
    expect(state.pyramid[6][2]?.value).toBe(6);

    // Draw from stock + recycle -> Undo restores recyclesLeft and streak atomically
    drawFromStock(state);
    expect(state.streak).toBe(0);
    expect(state.stock.length).toBe(0);
    expect(state.waste.length).toBe(1);

    drawFromStock(state); // recycle
    expect(state.recyclesLeft).toBe(1);
    expect(state.stock.length).toBe(1);
    expect(state.waste.length).toBe(0);

    expect(undoMove(state)).toBe(true);
    expect(state.recyclesLeft).toBe(2);
    expect(state.stock.length).toBe(0);
    expect(state.waste.length).toBe(1);

    expect(undoMove(state)).toBe(true);
    expect(state.streak).toBe(1);
    expect(state.stock.length).toBe(1);
    expect(state.waste.length).toBe(0);

    // Undo Move 1 -> back to 0 score, 0 streak
    expect(undoMove(state)).toBe(true);
    expect(state.score).toBe(0);
    expect(state.streak).toBe(0);
    expect(state.pyramid[6][0]?.value).toBe(10);
    expect(undoMove(state)).toBe(false);
  });

  it('detects deadlock only when no valid moves AND no stock/recycles remain', () => {
    const state = createDeal({ deal: 1 });
    state.pyramid = emptyPyramid();
    state.pyramid[6][0] = makeCard(2, 1);
    state.pyramid[6][1] = makeCard(3, 2);
    state.stock = [makeCard(4, 3)];
    state.waste = [];
    state.recyclesLeft = 0;

    // Not deadlocked yet because stock has 1 card
    expect(findValidMoves(state).length).toBe(0);
    expect(isDeadlocked(state)).toBe(false);

    // Drawing the last card (4) still leaves no sum-to-10 pairs and 0 recycles -> deadlock!
    const drawRes = drawFromStock(state);
    expect(drawRes.ok).toBe(true);
    expect(drawRes.deadlocked).toBe(true);
    expect(state.status).toBe('deadlock');
    expect(isDeadlocked(state)).toBe(true);
  });

  it('detects pyramid clear, awards clear bonus, and supports continuous-score Next Deal', () => {
    const state = createDeal({ deal: 2, carryScore: 500 });
    state.pyramid = emptyPyramid();
    state.pyramid[0][0] = makeCard(10, 1); // peak card!
    state.stock = [makeCard(1, 2), makeCard(2, 3)];
    state.recyclesLeft = 2;

    const res = clearSoloTen(state, { zone: 'pyramid', row: 0, col: 0 });
    expect(res.ok).toBe(true);
    expect(res.dealCleared).toBe(true);
    expect(isPyramidCleared(state.pyramid)).toBe(true);
    expect(state.status).toBe('cleared');
    expect(res.clearBreakdown).not.toBeNull();
    // Peak row bonus = 60 -> base 160 * 1 = 160
    // Clear bonus = 1000 + 2*25 + 2*250 + 2*200 = 1950
    expect(res.clearBreakdown!.totalBonus).toBe(1950);
    expect(state.score).toBe(500 + 160 + 1950);

    // Next Deal keeps continuous score
    const next = createDeal({ deal: state.deal + 1, carryScore: state.score });
    expect(next.deal).toBe(3);
    expect(next.score).toBe(state.score);
    expect(countPyramidRemaining(next.pyramid)).toBe(PYRAMID_CARD_COUNT);
  });
});
