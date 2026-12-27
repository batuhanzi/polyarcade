export type SuitType = 'circle' | 'triangle' | 'square' | 'diamond';

export type CardValue = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export interface Card {
  readonly id: string;
  readonly value: CardValue;
  readonly suit: SuitType;
}

export type PyramidGrid = (Card | null)[][];

export type CardRef =
  | { readonly zone: 'pyramid'; readonly row: number; readonly col: number }
  | { readonly zone: 'waste' };

export type ValidMove =
  | { readonly kind: 'solo10'; readonly a: CardRef }
  | { readonly kind: 'pair'; readonly a: CardRef; readonly b: CardRef };

export type GameStatus = 'playing' | 'cleared' | 'deadlock';

export interface UndoSnapshot {
  readonly pyramid: PyramidGrid;
  readonly stock: Card[];
  readonly waste: Card[];
  readonly recyclesLeft: number;
  readonly streak: number;
  readonly maxStreak: number;
  readonly score: number;
  readonly moves: number;
  readonly clearedCount: number;
  readonly status: GameStatus;
}

export interface ClearBreakdown {
  readonly pyramidBonus: number;
  readonly stockBonus: number;
  readonly recycleBonus: number;
  readonly dealBonus: number;
  readonly totalBonus: number;
}

export interface PyramidState {
  deal: number;
  pyramid: PyramidGrid;
  stock: Card[];
  waste: Card[];
  recyclesLeft: number;
  streak: number;
  maxStreak: number;
  score: number;
  moves: number;
  clearedCount: number;
  status: GameStatus;
  undoStack: UndoSnapshot[];
  lastClearBreakdown: ClearBreakdown | null;
}

export interface ActionResult {
  readonly ok: boolean;
  readonly pointsAwarded: number;
  readonly clearedCards: readonly Card[];
  readonly dealCleared: boolean;
  readonly deadlocked: boolean;
  readonly clearBreakdown: ClearBreakdown | null;
}

export const PYRAMID_ROWS = 7;
export const PYRAMID_CARD_COUNT = 28;
export const STOCK_CARD_COUNT = 24;
export const DECK_SIZE = 52;
export const TARGET_SUM = 10;
export const MAX_RECYCLES = 2;

export const SUITS: readonly SuitType[] = ['circle', 'triangle', 'square', 'diamond'];

const PAIR_VALUES: readonly CardValue[] = [1, 2, 3, 4, 6, 7, 8, 9];

/**
 * Exact 52-card Sum-to-10 deck:
 * - 5 copies each of {1, 2, 3, 4, 6, 7, 8, 9} = 40 cards (20 exact sum-to-10 pairs)
 * - 6 copies of 5 = 6 cards (3 exact 5+5 pairs)
 * - 6 copies of 10 = 6 cards (6 solo clears)
 * Total = 52 cards (28 pyramid + 24 stock).
 */
export function createDeck(): Card[] {
  const deck: Card[] = [];
  let seq = 0;

  for (const value of PAIR_VALUES) {
    for (let copy = 0; copy < 5; copy++) {
      const suit = SUITS[(value + copy) % SUITS.length];
      deck.push({ id: `c-${value}-${copy}-${seq++}`, value, suit });
    }
  }

  for (let copy = 0; copy < 6; copy++) {
    const suit = SUITS[(5 + copy) % SUITS.length];
    deck.push({ id: `c-5-${copy}-${seq++}`, value: 5, suit });
  }

  for (let copy = 0; copy < 6; copy++) {
    const suit = SUITS[(10 + copy) % SUITS.length];
    deck.push({ id: `c-10-${copy}-${seq++}`, value: 10, suit });
  }

  return deck;
}

export function shuffleDeck(cards: readonly Card[], rng: () => number = Math.random): Card[] {
  const copy = [...cards];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function clonePyramid(pyramid: PyramidGrid): PyramidGrid {
  return pyramid.map((row) => [...row]);
}

/**
 * Row 6 is always exposed when occupied.
 * Rows 0..5 are exposed iff both (row+1, col) and (row+1, col+1) are cleared (null).
 */
export function isCardExposed(pyramid: PyramidGrid, row: number, col: number): boolean {
  if (row < 0 || row >= PYRAMID_ROWS || col < 0 || col > row) return false;
  if (pyramid[row][col] === null) return false;
  if (row === PYRAMID_ROWS - 1) return true;
  return pyramid[row + 1][col] === null && pyramid[row + 1][col + 1] === null;
}

export function isPyramidCleared(pyramid: PyramidGrid): boolean {
  for (let r = 0; r < PYRAMID_ROWS; r++) {
    for (let c = 0; c <= r; c++) {
      if (pyramid[r][c] !== null) return false;
    }
  }
  return true;
}

export function countPyramidRemaining(pyramid: PyramidGrid): number {
  let count = 0;
  for (let r = 0; r < PYRAMID_ROWS; r++) {
    for (let c = 0; c <= r; c++) {
      if (pyramid[r][c] !== null) count++;
    }
  }
  return count;
}

export function cardRefsEqual(a: CardRef | null, b: CardRef | null): boolean {
  if (!a || !b) return false;
  if (a.zone !== b.zone) return false;
  if (a.zone === 'waste' && b.zone === 'waste') return true;
  if (a.zone === 'pyramid' && b.zone === 'pyramid') {
    return a.row === b.row && a.col === b.col;
  }
  return false;
}

export function getCardAt(state: PyramidState, ref: CardRef): Card | null {
  if (ref.zone === 'waste') {
    return state.waste.length > 0 ? state.waste[state.waste.length - 1] : null;
  }
  if (ref.row < 0 || ref.row >= PYRAMID_ROWS || ref.col < 0 || ref.col > ref.row) {
    return null;
  }
  return state.pyramid[ref.row][ref.col];
}

export function isRefExposed(state: PyramidState, ref: CardRef): boolean {
  if (ref.zone === 'waste') {
    return state.waste.length > 0;
  }
  return isCardExposed(state.pyramid, ref.row, ref.col);
}

export function canDrawOrRecycle(state: PyramidState): boolean {
  if (state.stock.length > 0) return true;
  return state.waste.length > 0 && state.recyclesLeft > 0;
}

/**
 * Lists all exposed cards (pyramid + waste top) and finds every valid solo-10
 * or sum-to-10 pair move, ordered with pyramid-priority moves first for hints.
 */
export function findValidMoves(state: PyramidState): ValidMove[] {
  const exposed: { ref: CardRef; card: Card }[] = [];

  for (let r = 0; r < PYRAMID_ROWS; r++) {
    for (let c = 0; c <= r; c++) {
      const card = state.pyramid[r][c];
      if (card && isCardExposed(state.pyramid, r, c)) {
        exposed.push({ ref: { zone: 'pyramid', row: r, col: c }, card });
      }
    }
  }

  if (state.waste.length > 0) {
    exposed.push({
      ref: { zone: 'waste' },
      card: state.waste[state.waste.length - 1],
    });
  }

  const moves: ValidMove[] = [];

  for (let i = 0; i < exposed.length; i++) {
    if (exposed[i].card.value === TARGET_SUM) {
      moves.push({ kind: 'solo10', a: exposed[i].ref });
    }
  }

  for (let i = 0; i < exposed.length; i++) {
    for (let j = i + 1; j < exposed.length; j++) {
      if (exposed[i].card.value + exposed[j].card.value === TARGET_SUM) {
        moves.push({ kind: 'pair', a: exposed[i].ref, b: exposed[j].ref });
      }
    }
  }

  // Prioritize pyramid-only clears (higher rows first) over waste-assisted clears
  const scorePriority = (m: ValidMove): number => {
    if (m.kind === 'solo10') {
      return m.a.zone === 'pyramid' ? 200 + (PYRAMID_ROWS - m.a.row) * 10 : 50;
    }
    const aPyr = m.a.zone === 'pyramid';
    const bPyr = m.b.zone === 'pyramid';
    if (aPyr && bPyr) {
      return 150 + (PYRAMID_ROWS - m.a.row) * 5 + (PYRAMID_ROWS - m.b.row) * 5;
    }
    const pyrRow = aPyr ? m.a.row : bPyr ? m.b.row : PYRAMID_ROWS;
    return 80 + (PYRAMID_ROWS - pyrRow) * 5;
  };

  moves.sort((x, y) => scorePriority(y) - scorePriority(x));
  return moves;
}

export function isDeadlocked(state: PyramidState): boolean {
  if (isPyramidCleared(state.pyramid)) return false;
  if (findValidMoves(state).length > 0) return false;
  return !canDrawOrRecycle(state);
}

export function createDeal(
  options: {
    deal?: number;
    carryScore?: number;
    rng?: () => number;
    deck?: readonly Card[];
  } = {},
): PyramidState {
  const deal = options.deal ?? 1;
  const carryScore = options.carryScore ?? 0;
  const cards = options.deck ? [...options.deck] : shuffleDeck(createDeck(), options.rng);

  const pyramid: PyramidGrid = [];
  let idx = 0;
  for (let r = 0; r < PYRAMID_ROWS; r++) {
    const row: (Card | null)[] = [];
    for (let c = 0; c <= r; c++) {
      row.push(cards[idx++] ?? null);
    }
    pyramid.push(row);
  }

  const stock = cards.slice(idx);

  const state: PyramidState = {
    deal,
    pyramid,
    stock,
    waste: [],
    recyclesLeft: MAX_RECYCLES,
    streak: 0,
    maxStreak: 0,
    score: carryScore,
    moves: 0,
    clearedCount: 0,
    status: 'playing',
    undoStack: [],
    lastClearBreakdown: null,
  };

  if (isPyramidCleared(state.pyramid)) {
    state.status = 'cleared';
  } else if (isDeadlocked(state)) {
    state.status = 'deadlock';
  }

  return state;
}

function captureSnapshot(state: PyramidState): UndoSnapshot {
  return {
    pyramid: clonePyramid(state.pyramid),
    stock: [...state.stock],
    waste: [...state.waste],
    recyclesLeft: state.recyclesLeft,
    streak: state.streak,
    maxStreak: state.maxStreak,
    score: state.score,
    moves: state.moves,
    clearedCount: state.clearedCount,
    status: state.status,
  };
}

function removeCardAt(state: PyramidState, ref: CardRef): Card | null {
  if (ref.zone === 'waste') {
    return state.waste.pop() ?? null;
  }
  const card = state.pyramid[ref.row][ref.col];
  state.pyramid[ref.row][ref.col] = null;
  return card;
}

function rowBonusForRef(ref: CardRef): number {
  if (ref.zone !== 'pyramid') return 0;
  return (PYRAMID_ROWS - 1 - ref.row) * 10;
}

function computeClearBreakdown(state: PyramidState): ClearBreakdown {
  const pyramidBonus = 1000;
  const stockBonus = state.stock.length * 25;
  const recycleBonus = state.recyclesLeft * 250;
  const dealBonus = state.deal * 200;
  return {
    pyramidBonus,
    stockBonus,
    recycleBonus,
    dealBonus,
    totalBonus: pyramidBonus + stockBonus + recycleBonus + dealBonus,
  };
}

function finalizePostMoveStatus(state: PyramidState): {
  dealCleared: boolean;
  deadlocked: boolean;
  clearBreakdown: ClearBreakdown | null;
} {
  if (isPyramidCleared(state.pyramid)) {
    const breakdown = computeClearBreakdown(state);
    state.score += breakdown.totalBonus;
    state.status = 'cleared';
    state.lastClearBreakdown = breakdown;
    return { dealCleared: true, deadlocked: false, clearBreakdown: breakdown };
  }

  state.lastClearBreakdown = null;
  if (isDeadlocked(state)) {
    state.status = 'deadlock';
    return { dealCleared: false, deadlocked: true, clearBreakdown: null };
  }

  state.status = 'playing';
  return { dealCleared: false, deadlocked: false, clearBreakdown: null };
}

const NOOP_RESULT: ActionResult = {
  ok: false,
  pointsAwarded: 0,
  clearedCards: [],
  dealCleared: false,
  deadlocked: false,
  clearBreakdown: null,
};

/**
 * Single-click auto-clear for any exposed 10 (pyramid or Waste top).
 */
export function clearSoloTen(state: PyramidState, ref: CardRef): ActionResult {
  if (state.status !== 'playing') return NOOP_RESULT;
  if (!isRefExposed(state, ref)) return NOOP_RESULT;
  const card = getCardAt(state, ref);
  if (!card || card.value !== TARGET_SUM) return NOOP_RESULT;

  state.undoStack.push(captureSnapshot(state));

  const removed = removeCardAt(state, ref);
  if (!removed) return NOOP_RESULT;

  state.streak += 1;
  if (state.streak > state.maxStreak) state.maxStreak = state.streak;
  state.moves += 1;
  if (ref.zone === 'pyramid') state.clearedCount += 1;

  const basePoints = 100 + rowBonusForRef(ref);
  const pointsAwarded = basePoints * state.streak;
  state.score += pointsAwarded;

  const post = finalizePostMoveStatus(state);

  return {
    ok: true,
    pointsAwarded,
    clearedCards: [removed],
    dealCleared: post.dealCleared,
    deadlocked: post.deadlocked,
    clearBreakdown: post.clearBreakdown,
  };
}

/**
 * Clears two distinct exposed cards (pyramid+pyramid or pyramid+waste) summing to 10.
 */
export function clearPair(state: PyramidState, refA: CardRef, refB: CardRef): ActionResult {
  if (state.status !== 'playing') return NOOP_RESULT;
  if (cardRefsEqual(refA, refB)) return NOOP_RESULT;
  if (!isRefExposed(state, refA) || !isRefExposed(state, refB)) return NOOP_RESULT;

  const cardA = getCardAt(state, refA);
  const cardB = getCardAt(state, refB);
  if (!cardA || !cardB) return NOOP_RESULT;
  if (cardA.value + cardB.value !== TARGET_SUM) return NOOP_RESULT;

  state.undoStack.push(captureSnapshot(state));

  const removedA = removeCardAt(state, refA);
  const removedB = removeCardAt(state, refB);
  if (!removedA || !removedB) return NOOP_RESULT;

  state.streak += 1;
  if (state.streak > state.maxStreak) state.maxStreak = state.streak;
  state.moves += 1;
  if (refA.zone === 'pyramid') state.clearedCount += 1;
  if (refB.zone === 'pyramid') state.clearedCount += 1;

  const basePoints = 100 + rowBonusForRef(refA) + rowBonusForRef(refB);
  const pointsAwarded = basePoints * state.streak;
  state.score += pointsAwarded;

  const post = finalizePostMoveStatus(state);

  return {
    ok: true,
    pointsAwarded,
    clearedCards: [removedA, removedB],
    dealCleared: post.dealCleared,
    deadlocked: post.deadlocked,
    clearBreakdown: post.clearBreakdown,
  };
}

/**
 * Draws the top card from Stock onto Waste, or recycles Waste back to Stock
 * if Stock is empty and recyclesLeft > 0. Resets active clear streak.
 */
export function drawFromStock(state: PyramidState): {
  ok: boolean;
  recycled: boolean;
  deadlocked: boolean;
} {
  if (state.status !== 'playing') {
    return { ok: false, recycled: false, deadlocked: false };
  }

  if (state.stock.length > 0) {
    state.undoStack.push(captureSnapshot(state));
    const card = state.stock.pop()!;
    state.waste.push(card);
    state.streak = 0;
    state.moves += 1;
    const post = finalizePostMoveStatus(state);
    return { ok: true, recycled: false, deadlocked: post.deadlocked };
  }

  if (state.waste.length > 0 && state.recyclesLeft > 0) {
    state.undoStack.push(captureSnapshot(state));
    state.stock = [...state.waste].reverse();
    state.waste = [];
    state.recyclesLeft -= 1;
    state.streak = 0;
    state.moves += 1;
    const post = finalizePostMoveStatus(state);
    return { ok: true, recycled: true, deadlocked: post.deadlocked };
  }

  return { ok: false, recycled: false, deadlocked: isDeadlocked(state) };
}

/**
 * Atomic Undo: restores pyramid, stock, waste, recyclesLeft, streak, maxStreak,
 * score, moves, clearedCount, and status together so Undo cannot farm streak/score.
 */
export function undoMove(state: PyramidState): boolean {
  const snap = state.undoStack.pop();
  if (!snap) return false;

  state.pyramid = clonePyramid(snap.pyramid);
  state.stock = [...snap.stock];
  state.waste = [...snap.waste];
  state.recyclesLeft = snap.recyclesLeft;
  state.streak = snap.streak;
  state.maxStreak = snap.maxStreak;
  state.score = snap.score;
  state.moves = snap.moves;
  state.clearedCount = snap.clearedCount;
  state.status = snap.status;
  state.lastClearBreakdown = null;
  return true;
}
