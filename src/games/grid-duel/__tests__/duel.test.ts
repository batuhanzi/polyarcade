import { describe, expect, it } from 'vitest';
import {
  BOARD_SIZE,
  CARD_ROSTER,
  GAUNTLET_MATCHES,
  HAND_SIZE,
  TOTAL_GAUNTLET_MATCHES,
  calculateMatchPoints,
  chooseAiMove,
  countOwnership,
  createEmptyBoard,
  dealMatchHands,
  getCardPower,
  getMatchOutcome,
  isBoardFull,
  previewPlacement,
  resolvePlacement,
  type BoardCell,
  type CardEdges,
  type DuelCard,
} from '../duel-engine';

function makeCard(id: string, edges: CardEdges, tier: 1 | 2 | 3 = 1): DuelCard {
  return {
    id,
    name: 'Hex Core',
    edges,
    emblem: 'diamond',
    tier,
    colorIndex: 0,
  };
}

describe('Grid Duel — Directional Captures', () => {
  it('captures orthogonally adjacent enemy cards in all 4 directions (N, E, S, W) when strictly greater', () => {
    const board = createEmptyBoard();
    // Place 4 AI cards around center (index 4): N=1, E=5, S=7, W=3
    board[1] = { card: makeCard('n-foe', { N: 1, E: 1, S: 4, W: 1 }), owner: 'ai' };
    board[5] = { card: makeCard('e-foe', { N: 1, E: 1, S: 1, W: 5 }), owner: 'ai' };
    board[7] = { card: makeCard('s-foe', { N: 6, E: 1, S: 1, W: 1 }), owner: 'ai' };
    board[3] = { card: makeCard('w-foe', { N: 1, E: 3, S: 1, W: 1 }), owner: 'ai' };

    // Center card beats all 4 touching edges: N(5>4), E(6>5), S(7>6), W(4>3)
    const centerCard = makeCard('center', { N: 5, E: 6, S: 7, W: 4 });
    const result = resolvePlacement(board, 4, centerCard, 'player');

    expect(result.flips).toHaveLength(4);
    expect(result.flips.every((f) => f.reason === 'standard')).toBe(true);
    expect(result.board[1]?.owner).toBe('player');
    expect(result.board[5]?.owner).toBe('player');
    expect(result.board[7]?.owner).toBe('player');
    expect(result.board[3]?.owner).toBe('player');
    expect(result.board[4]?.owner).toBe('player');
  });

  it('does not capture when touching edge is equal (single match) or lower', () => {
    const board = createEmptyBoard();
    board[1] = { card: makeCard('n-tie', { N: 1, E: 1, S: 5, W: 1 }), owner: 'ai' };
    board[5] = { card: makeCard('e-strong', { N: 1, E: 1, S: 1, W: 8 }), owner: 'ai' };

    const centerCard = makeCard('center', { N: 5, E: 7, S: 2, W: 2 });
    const result = resolvePlacement(board, 4, centerCard, 'player');

    expect(result.flips).toHaveLength(0);
    expect(result.triggeredEqual).toBe(false);
    expect(result.board[1]?.owner).toBe('ai');
    expect(result.board[5]?.owner).toBe('ai');
  });

  it('previewPlacement matches resolvePlacement without mutating the source board', () => {
    const board = createEmptyBoard();
    board[1] = { card: makeCard('foe', { N: 2, E: 2, S: 3, W: 2 }), owner: 'ai' };
    const card = makeCard('attacker', { N: 8, E: 4, S: 4, W: 4 });

    const preview = previewPlacement(board, 4, card, 'player');
    expect(preview).not.toBeNull();
    expect(preview!.flips).toHaveLength(1);
    expect(preview!.comparisons).toHaveLength(1);
    expect(preview!.comparisons[0].outcome).toBe('capture');
    // Original board untouched
    expect(board[4]).toBeNull();
    expect(board[1]?.owner).toBe('ai');
  });
});

describe('Grid Duel — Equal / Plus & BFS Combo Cascades', () => {
  it('triggers Equal on 2+ matching touching edges and propagates Combo cascade via > only', () => {
    const board = createEmptyBoard();
    // Center (4) touches N(1) and W(3) with equal touching values (5 === 5, 4 === 4)
    // Cell 1 (N) has E=8 which beats cell 2's W=3 -> Combo wave 1!
    // Cell 2 has S=7 which beats cell 5's N=2 -> Combo wave 2!
    // Cell 5 has S=4 which TIES cell 8's N=4 -> must NOT flip in Combo (strictly > only)!
    board[1] = { card: makeCard('c1', { N: 2, E: 8, S: 5, W: 2 }), owner: 'ai' };
    board[3] = { card: makeCard('c3', { N: 2, E: 4, S: 2, W: 2 }), owner: 'ai' };
    board[2] = { card: makeCard('c2', { N: 2, E: 2, S: 7, W: 3 }), owner: 'ai' };
    board[5] = { card: makeCard('c5', { N: 2, E: 2, S: 4, W: 8 }), owner: 'ai' };
    board[8] = { card: makeCard('c8', { N: 4, E: 2, S: 2, W: 2 }), owner: 'ai' };

    const placed = makeCard('trigger', { N: 5, E: 1, S: 1, W: 4 });
    const result = resolvePlacement(board, 4, placed, 'player');

    expect(result.triggeredEqual).toBe(true);
    expect(result.comboCount).toBe(2); // cells 2 and 5
    expect(result.flips.map((f) => f.cellIndex)).toEqual([1, 3, 2, 5]);
    expect(result.board[1]?.owner).toBe('player');
    expect(result.board[3]?.owner).toBe('player');
    expect(result.board[2]?.owner).toBe('player');
    expect(result.board[5]?.owner).toBe('player');
    // Cell 8 tied with cell 5 (4 === 4) — Combo only propagates strictly `>`
    expect(result.board[8]?.owner).toBe('ai');
  });

  it('triggers Plus on 2+ equal touching sums and terminates cleanly on cyclic 3x3 boards', () => {
    const board = createEmptyBoard();
    // Fill every cell except center (4) with AI cards forming a full ring where
    // every neighbor beats the next neighbor clockwise (a cycle!)
    board[0] = { card: makeCard('c0', { N: 1, E: 9, S: 1, W: 1 }), owner: 'ai' };
    board[1] = { card: makeCard('c1', { N: 1, E: 9, S: 6, W: 1 }), owner: 'ai' }; // touching center: 4+6=10
    board[2] = { card: makeCard('c2', { N: 1, E: 1, S: 9, W: 1 }), owner: 'ai' };
    board[5] = { card: makeCard('c5', { N: 1, E: 1, S: 9, W: 7 }), owner: 'ai' }; // touching center: 3+7=10
    board[8] = { card: makeCard('c8', { N: 1, E: 1, S: 1, W: 9 }), owner: 'ai' };
    board[7] = { card: makeCard('c7', { N: 9, E: 1, S: 1, W: 9 }), owner: 'ai' };
    board[6] = { card: makeCard('c6', { N: 9, E: 1, S: 1, W: 1 }), owner: 'ai' };
    board[3] = { card: makeCard('c3', { N: 9, E: 9, S: 1, W: 1 }), owner: 'ai' };

    // Center card: N=4 (+6=10), E=3 (+7=10) -> Plus triggers on 1 & 5, cascading around the entire ring!
    const placed = makeCard('plus-center', { N: 4, E: 3, S: 1, W: 1 });
    const result = resolvePlacement(board, 4, placed, 'player');

    expect(result.triggeredPlus).toBe(true);
    // Every cell flipped at most once (zero infinite loops, max 8 flips on a 3x3 board)
    const uniqueFlipped = new Set(result.flips.map((f) => f.cellIndex));
    expect(uniqueFlipped.size).toBe(result.flips.length);
    expect(result.flips.length).toBeLessThanOrEqual(8);
    expect(result.flips.length).toBe(8);
    // All 9 cells now owned by player
    for (let i = 0; i < BOARD_SIZE; i++) {
      expect(result.board[i]?.owner).toBe('player');
    }
  });

  it('never flips already-owned friendly cards during Equal/Plus or Combo', () => {
    const board = createEmptyBoard();
    // Cell 1 is friendly (player), Cell 3 is enemy (ai). Both match touching edges (5 === 5, 5 === 5).
    board[1] = { card: makeCard('ally', { N: 2, E: 2, S: 5, W: 2 }), owner: 'player' };
    board[3] = { card: makeCard('enemy', { N: 2, E: 5, S: 2, W: 2 }), owner: 'ai' };

    const placed = makeCard('synergy', { N: 5, E: 2, S: 2, W: 5 });
    const result = resolvePlacement(board, 4, placed, 'player');

    expect(result.triggeredEqual).toBe(true);
    expect(result.flips).toHaveLength(1);
    expect(result.flips[0].cellIndex).toBe(3);
    expect(result.flips[0].reason).toBe('equal');
  });
});

describe('Grid Duel — Board Tally & Gauntlet Scoring', () => {
  it('tallies win, draw, and loss accurately when the 3x3 board is full', () => {
    const makeFullBoard = (playerCards: number): (BoardCell | null)[] => {
      const card = makeCard('dummy', { N: 4, E: 4, S: 4, W: 4 });
      return Array.from({ length: BOARD_SIZE }, (_, idx) => ({
        card,
        owner: idx < playerCards ? 'player' : 'ai',
      }));
    };

    // Player went first: played 5 cards (0 left in hand), AI played 4 cards (1 left in hand)
    const winBoard = makeFullBoard(6);
    expect(isBoardFull(winBoard)).toBe(true);
    const winCounts = countOwnership(winBoard, 0, 1);
    expect(winCounts.player).toBe(6);
    expect(winCounts.ai).toBe(4);
    expect(getMatchOutcome(winCounts)).toBe('win');

    const drawBoard = makeFullBoard(5);
    const drawCounts = countOwnership(drawBoard, 0, 1);
    expect(drawCounts.player).toBe(5);
    expect(drawCounts.ai).toBe(5);
    expect(getMatchOutcome(drawCounts)).toBe('draw');

    const lossBoard = makeFullBoard(4);
    const lossCounts = countOwnership(lossBoard, 0, 1);
    expect(lossCounts.player).toBe(4);
    expect(lossCounts.ai).toBe(6);
    expect(getMatchOutcome(lossCounts)).toBe('loss');

    const winScore = calculateMatchPoints(1, winCounts, 1, 2);
    expect(winScore.base).toBe(250);
    expect(winScore.marginBonus).toBe(80);
    expect(winScore.comboBonus).toBe(160);
    expect(winScore.total).toBe(490);
  });

  it('configures 5 escalating Gauntlet matches with the easiest opening first and balanced tier budgets', () => {
    expect(GAUNTLET_MATCHES).toHaveLength(TOTAL_GAUNTLET_MATCHES);
    // Answering the opponent is easier than opening
    expect(GAUNTLET_MATCHES[0].firstTurn).toBe('ai');

    const { playerHand, aiHand } = dealMatchHands(1, () => 0.42);
    expect(playerHand).toHaveLength(HAND_SIZE);
    expect(aiHand).toHaveLength(HAND_SIZE);

    for (const card of CARD_ROSTER) {
      const power = getCardPower(card);
      if (card.tier === 1) expect(power).toBeGreaterThanOrEqual(16);
      if (card.tier === 1) expect(power).toBeLessThanOrEqual(19);
      if (card.tier === 2) expect(power).toBeGreaterThanOrEqual(20);
      if (card.tier === 2) expect(power).toBeLessThanOrEqual(23);
      if (card.tier === 3) expect(power).toBeGreaterThanOrEqual(24);
      if (card.tier === 3) expect(power).toBeLessThanOrEqual(27);
    }
  });
});

describe('Grid Duel — AI Legal Moves & Capture Priority', () => {
  it('always returns a legal move and prioritizes capturing moves across all difficulties', () => {
    const board = createEmptyBoard();
    // Single player card at cell 0 with vulnerable East=2 and South=2
    board[0] = { card: makeCard('p0', { N: 5, E: 2, S: 2, W: 5 }), owner: 'player' };

    const aiHand = [
      makeCard('weak', { N: 1, E: 1, S: 1, W: 1 }),
      makeCard('capturer', { N: 2, E: 2, S: 2, W: 8 }), // placed at cell 1 captures cell 0!
    ];
    const playerHand = [makeCard('p-hand', { N: 3, E: 3, S: 3, W: 3 })];

    const tiers = ['novice', 'adept', 'tactician', 'strategist', 'grandmaster'] as const;
    for (const tier of tiers) {
      const move = chooseAiMove(board, aiHand, playerHand, tier, () => 0.5);
      expect(move.cardIndex).toBeGreaterThanOrEqual(0);
      expect(move.cardIndex).toBeLessThan(aiHand.length);
      expect(move.cellIndex).toBeGreaterThanOrEqual(0);
      expect(move.cellIndex).toBeLessThan(BOARD_SIZE);
      expect(board[move.cellIndex]).toBeNull();

      // Must choose the capturing play (card 1 at cell 1)
      expect({ tier, cardIndex: move.cardIndex, cellIndex: move.cellIndex }).toEqual({
        tier,
        cardIndex: 1,
        cellIndex: 1,
      });
    }
  });

  it('Grandmaster AI prefers a 2-flip capture over a 1-flip capture', () => {
    const board = createEmptyBoard();
    board[1] = { card: makeCard('p1', { N: 5, E: 5, S: 3, W: 5 }), owner: 'player' };
    board[3] = { card: makeCard('p3', { N: 5, E: 3, S: 5, W: 5 }), owner: 'player' };

    const aiHand = [
      makeCard('double-strike', { N: 8, E: 4, S: 4, W: 8 }), // at cell 4 flips BOTH 1 and 3!
      makeCard('single-strike', { N: 8, E: 2, S: 2, W: 2 }),
    ];
    const playerHand = [makeCard('p-low', { N: 1, E: 2, S: 1, W: 1 })];

    const move = chooseAiMove(board, aiHand, playerHand, 'grandmaster', () => 0.5);
    expect(move.cardIndex).toBe(0);
    expect(move.cellIndex).toBe(4);
  });
});
