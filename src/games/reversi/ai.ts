import { replay } from './game';
import { DIRECTIONS, SQUARES, squareName, type Position } from './rules';
import type { Text } from './tr';

interface LevelDef {
  name: Text;
  description: Text;
  depth: number;
  /** Plays the rest of the game out exactly once this few squares are empty */
  solveAt: number;
  timeMs: number;
  /** Chance of a completely random move */
  blunder: number;
  /** Random error added to each move's score */
  noise: number;
  /** Extra score for taking a corner at once; the estimate alone is happy to leave it for later */
  cornerBonus?: number;
  /** Only counts discs, the classic beginner's mistake */
  greedy?: boolean;
}

export const LEVELS: readonly LevelDef[] = [
  { name: 'Beginner', description: 'Grabs discs and gives corners away', depth: 1, solveAt: 0, timeMs: 300, blunder: 0.3, noise: 300, greedy: true },
  { name: 'Casual', description: 'Likes corners, thinks one move ahead', depth: 1, solveAt: 0, timeMs: 300, blunder: 0.14, noise: 450, cornerBonus: 700 },
  { name: 'Steady', description: 'Rarely gives a corner away', depth: 2, solveAt: 6, timeMs: 600, blunder: 0.05, noise: 400, cornerBonus: 500 },
  { name: 'Skilled', description: 'Plans ahead and plays a sharp ending', depth: 3, solveAt: 8, timeMs: 1000, blunder: 0, noise: 200, cornerBonus: 300 },
  { name: 'Expert', description: 'Thinks up to 1.5 seconds a move', depth: 60, solveAt: 16, timeMs: 1500, blunder: 0, noise: 0 },
];

/** A final result outweighs any estimate, and more discs is a better win */
const DISC = 10_000;
/** The strongest levels vary their play for this many plies, within this margin of the best move */
const OPENING_PLIES = 8;
const OPENING_NOISE = 250;

// ===========================================================================
// Evaluation
// ===========================================================================
export const FEATURES = 9;
/** Rows: 60, 45, 30, 15 and 0 empty squares; blended in between.
 *  Columns: moves, frontier, corners, X-squares, C-squares, safe edge, other edge, discs, tempo.
 *  Fitted to the final disc difference of self-played games; 100 is about one disc. */
export const WEIGHTS: number[][] = [
  [30, 45, 1390, -1120, -265, 445, 35, -35, -265],
  [30, 45, 1390, -1120, -265, 445, 35, -35, -265],
  [42, 53, 780, -930, 0, 215, 20, -28, -285],
  [170, 18, 480, -510, -90, 105, -50, 18, -160],
  [495, 13, 150, 0, -60, 50, -80, 100, 95],
];

const CORNERS = [11, 18, 81, 88];
/** Steps along the two edges leaving each corner; their sum leads to the X-square */
const CORNER_STEPS = [[1, 10], [-1, 10], [1, -10], [-1, -10]];
const INNER_EDGE = [13, 14, 15, 16, 83, 84, 85, 86, 31, 41, 51, 61, 38, 48, 58, 68];

/** What the estimate is made of, as black minus white (moves and tempo included). */
export const features = new Float64Array(FEATURES);

/** Fills `features`. Returns false if the game is over: neither side can move. */
export function measure(pos: Position, empties: readonly number[]): boolean {
  const { board } = pos;
  let blackMoves = 0;
  let whiteMoves = 0;
  let frontier = 0;
  for (let e = 0; e < empties.length; e++) {
    const sq = empties[e];
    if (board[sq] !== 0) continue;
    let black = 0;
    let white = 0;
    for (let i = 0; i < 8; i++) {
      const d = DIRECTIONS[i];
      const next = board[sq + d];
      if (next !== 1 && next !== -1) continue;
      frontier -= next; // discs next to an empty square give the other side moves
      if (next === 1 ? white : black) continue;
      let at = sq + d + d;
      while (board[at] === next) at += d;
      if (board[at] === -next) {
        if (next === 1) white = 1;
        else black = 1;
      }
    }
    blackMoves += black;
    whiteMoves += white;
  }

  let corners = 0;
  let xSquares = 0;
  let cSquares = 0;
  let safeEdge = 0;
  for (let i = 0; i < 4; i++) {
    const corner = CORNERS[i];
    const [a, b] = CORNER_STEPS[i];
    const owner = board[corner];
    if (owner === 0) {
      xSquares += board[corner + a + b];
      cSquares += board[corner + a] + board[corner + b];
      continue;
    }
    corners += owner;
    for (let n = 1; n < 7 && board[corner + a * n] === owner; n++) safeEdge += owner;
    for (let n = 1; n < 7 && board[corner + b * n] === owner; n++) safeEdge += owner;
  }
  let edge = 0;
  for (let i = 0; i < INNER_EDGE.length; i++) edge += board[INNER_EDGE[i]];

  features[0] = blackMoves - whiteMoves;
  features[1] = frontier;
  features[2] = corners;
  features[3] = xSquares;
  features[4] = cSquares;
  features[5] = safeEdge;
  features[6] = edge;
  features[7] = pos.balance;
  features[8] = pos.turn;
  return blackMoves + whiteMoves > 0;
}

/** Score for the side to move. */
export function evaluate(pos: Position, empties: readonly number[] = SQUARES): number {
  if (!measure(pos, empties)) return pos.balance * pos.turn * DISC;
  const row = Math.min(3.999, Math.max(0, 60 - pos.empties) / 15);
  const from = WEIGHTS[Math.floor(row)];
  const to = WEIGHTS[Math.floor(row) + 1];
  const blend = row - Math.floor(row);
  let score = 0;
  for (let i = 0; i < FEATURES; i++) {
    score += features[i] * (from[i] + (to[i] - from[i]) * blend);
  }
  return Math.round(score * pos.turn);
}

// ===========================================================================
// Search
// ===========================================================================
class OutOfTime extends Error {}

const TT_SIZE = 1 << 18;
const EXACT = 1;
const LOWER = 2;
const UPPER = 3;

/** First guess at how good a square is: corners first, squares next to a corner last */
const SQUARE_VALUE = (() => {
  const quarter = [
    [90, -20, 10, 8],
    [-20, -50, -4, -3],
    [10, -4, 3, 1],
    [8, -3, 1, 0],
  ];
  const out = new Int8Array(100);
  for (const sq of SQUARES) {
    const row = Math.floor(sq / 10) - 1;
    const col = (sq % 10) - 1;
    out[sq] = quarter[Math.min(row, 7 - row)][Math.min(col, 7 - col)];
  }
  return out;
})();

export class Search {
  private readonly ttKey = new Int32Array(TT_SIZE);
  private readonly ttScore = new Int32Array(TT_SIZE);
  private readonly ttMove = new Int8Array(TT_SIZE);
  private readonly ttDepth = new Int8Array(TT_SIZE);
  private readonly ttKind = new Int8Array(TT_SIZE);
  /** Empty squares of the root position, likely good ones first; the search never needs others */
  private readonly empties: number[];
  nodes = 0;

  constructor(
    private readonly pos: Position,
    private readonly deadline: number
  ) {
    this.empties = SQUARES.filter((sq) => pos.board[sq] === 0).sort(
      (a, b) => SQUARE_VALUE[b] - SQUARE_VALUE[a]
    );
  }

  /** How many moves the side to move has */
  private mobility(): number {
    let n = 0;
    for (const sq of this.empties) if (this.pos.isLegal(sq)) n++;
    return n;
  }

  /** Legal moves, best guesses first: the remembered move, then those that leave few replies. */
  private order(ttMove: number): number[] {
    const { pos } = this;
    const scored: number[] = [];
    for (const sq of this.empties) {
      if (pos.play(sq) === 0) continue;
      const score = sq === ttMove ? 10_000 : SQUARE_VALUE[sq] - this.mobility() * 8;
      pos.undo();
      scored.push((score + 1000) * 100 + sq);
    }
    scored.sort((a, b) => b - a);
    return scored.map((s) => s % 100);
  }

  /** Alpha-beta. With depth >= empty squares the result is exact: DISC per disc of difference. */
  negamax(depth: number, alphaIn: number, beta: number, passed: boolean): number {
    const { pos } = this;
    if ((++this.nodes & 1023) === 0 && performance.now() > this.deadline) throw new OutOfTime();
    if (pos.empties === 0) return pos.balance * pos.turn * DISC;
    if (depth <= 0) return evaluate(pos, this.empties);

    let alpha = alphaIn;
    let ttMove = 0;
    const remember = depth >= 3;
    const slot = pos.lo & (TT_SIZE - 1);
    if (remember && this.ttKind[slot] && this.ttKey[slot] === pos.hi) {
      ttMove = this.ttMove[slot];
      const kind = this.ttKind[slot];
      const s = this.ttScore[slot];
      if (
        this.ttDepth[slot] >= depth &&
        (kind === EXACT || (kind === LOWER && s >= beta) || (kind === UPPER && s <= alpha))
      ) {
        return s;
      }
    }

    let best = -Infinity;
    let bestMove = 0;
    const list = remember ? this.order(ttMove) : this.empties;
    for (let i = 0; i < list.length; i++) {
      const sq = list[i];
      if (pos.board[sq] !== 0 || pos.play(sq) === 0) continue;
      let score: number;
      if (best === -Infinity) {
        score = -this.negamax(depth - 1, -beta, -alpha, false);
      } else {
        score = -this.negamax(depth - 1, -alpha - 1, -alpha, false);
        if (score > alpha && score < beta) score = -this.negamax(depth - 1, -beta, -alpha, false);
      }
      pos.undo();
      if (score > best) {
        best = score;
        bestMove = sq;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    if (bestMove === 0) {
      if (passed) return pos.balance * pos.turn * DISC;
      pos.pass();
      const score = -this.negamax(depth, -beta, -alphaIn, true);
      pos.pass();
      return score;
    }

    if (remember) {
      this.ttKey[slot] = pos.hi;
      this.ttMove[slot] = bestMove;
      this.ttScore[slot] = best;
      this.ttDepth[slot] = depth;
      this.ttKind[slot] = best >= beta ? LOWER : best > alphaIn ? EXACT : UPPER;
    }
    return best;
  }

  scoreRootMove(sq: number, depth: number, alpha: number): number {
    this.pos.play(sq);
    const score = -this.negamax(depth - 1, -Infinity, -alpha, false);
    this.pos.undo();
    return score;
  }
}

/**
 * Picks the computer's move for a game given as its list of moves.
 * Returns null only if there is no legal move.
 */
export function chooseMove(
  moves: readonly string[],
  level: number,
  rng: () => number = Math.random,
  timeMs?: number
): string | null {
  const def = LEVELS[Math.max(1, Math.min(LEVELS.length, level)) - 1];
  const pos = replay(moves)?.position;
  if (!pos) return null;
  let order = pos.legalMoves();
  if (order.length === 0) return null;
  if (order.length === 1) return squareName(order[0]);
  const randomMove = (): string => squareName(order[Math.floor(rng() * order.length)]);
  // The four first moves are mirror images of each other
  if (moves.length === 0 || rng() < def.blunder) return randomMove();

  // Random error; triangular, so small errors are more likely
  const noisy = (score: number, size: number): number => score + (rng() + rng() - 1) * size;
  if (def.greedy) {
    const flips = order.map((sq) => {
      const n = pos.play(sq);
      pos.undo();
      return noisy(n * 100, def.noise);
    });
    return squareName(order[flips.indexOf(Math.max(...flips))]);
  }

  const search = new Search(pos, performance.now() + (timeMs ?? def.timeMs));
  const solve = pos.empties <= def.solveAt;
  const opening = moves.length < OPENING_PLIES;
  const noise = solve ? 0 : Math.max(def.noise, opening ? OPENING_NOISE : 0);
  // Varied play needs the exact score of every move, which is slower, so it looks less far
  const maxDepth = Math.min(pos.empties, noise > 0 ? Math.min(def.depth, 6) : def.depth);

  let best = order[0];
  try {
    for (let depth = 1; ; ) {
      let alpha = -Infinity;
      let roundBest = order[0];
      for (const sq of order) {
        const exact = search.scoreRootMove(sq, depth, noise > 0 ? -Infinity : alpha);
        const extra = CORNERS.includes(sq) ? (def.cornerBonus ?? 0) : 0;
        const score = noise > 0 ? noisy(exact, noise) + extra : exact;
        if (score > alpha) {
          alpha = score;
          roundBest = sq;
          // A better move found before time runs out is still worth playing
          if (noise === 0) best = sq;
        }
      }
      best = roundBest;
      order = [best, ...order.filter((sq) => sq !== best)];
      if (depth >= pos.empties) break;
      // Close to the end, skip from a good first guess to playing the game out
      if (solve && depth >= Math.min(maxDepth, 7)) depth = pos.empties;
      else if (depth < maxDepth) depth++;
      else break;
    }
  } catch (err) {
    if (!(err instanceof OutOfTime)) throw err;
  }
  return squareName(best);
}
