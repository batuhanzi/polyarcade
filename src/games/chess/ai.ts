import {
  BISHOP,
  KING,
  KNIGHT,
  PAWN,
  Position,
  QUEEN,
  ROOK,
  moveFrom,
  movePromotion,
  moveTo,
  moveToUci,
  type Color,
  type Move,
} from './rules';
import type { Text } from './tr';

export interface LevelDef {
  name: Text;
  description: Text;
  /** Deepest full-width search, in half-moves */
  depth: number;
  /** Time limit; the best move so far is played when it runs out */
  timeMs: number;
  /** Random centipawns added per move, so weaker levels misjudge positions */
  noise: number;
  /** Chance of playing any legal move at all */
  blunder: number;
  /** Extra centipawns for winning material right now, so the noise does not hide a free piece */
  grab: number;
}

export const LEVELS: readonly LevelDef[] = [
  { name: 'Beginner', description: 'Makes plenty of mistakes', depth: 1, timeMs: 500, noise: 160, blunder: 0.2, grab: 0 },
  { name: 'Casual', description: 'Takes free pieces, misses tactics', depth: 2, timeMs: 800, noise: 110, blunder: 0.12, grab: 130 },
  { name: 'Steady', description: 'Punishes simple blunders', depth: 3, timeMs: 1200, noise: 60, blunder: 0.06, grab: 60 },
  { name: 'Skilled', description: 'Plans a few moves ahead', depth: 4, timeMs: 1500, noise: 35, blunder: 0.04, grab: 30 },
  { name: 'Expert', description: 'Plays its best every move', depth: 40, timeMs: 2000, noise: 0, blunder: 0, grab: 0 },
];

const MATE = 100_000;
const MATE_ZONE = MATE - 1000;
const VALUE = [0, 100, 320, 330, 500, 900, 0];
const MAX_PLY = 64;

// Piece-square tables from White's side, a8 first (Tomasz Michniewski's "simplified evaluation")
// prettier-ignore
const TABLES: Record<number, readonly number[]> = {
  [PAWN]: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  [KNIGHT]: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  [BISHOP]: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  [ROOK]: [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
  ],
  [QUEEN]: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  [KING]: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
  ],
};
// prettier-ignore
const KING_ENDGAME = [
  -50, -40, -30, -20, -20, -30, -40, -50,
  -30, -20, -10, 0, 0, -10, -20, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -30, 0, 0, 0, 0, -30, -30,
  -50, -30, -30, -30, -30, -30, -30, -50,
];
const PASSED_BONUS = [0, 5, 10, 20, 40, 70, 120, 0];

const tableIndex = (sq: number, color: number): number =>
  (color > 0 ? 7 - (sq >> 4) : sq >> 4) * 8 + (sq & 7);

const pawnRanks = { w: new Int8Array(10), b: new Int8Array(10) };

/** Score in centipawns for the side to move. */
export function evaluate(pos: Position): number {
  const { board } = pos;
  // Rearmost pawn of each colour per file (index 1-8), used to spot passed pawns
  pawnRanks.w.fill(8);
  pawnRanks.b.fill(-1);
  const pawns: number[] = [];
  let score = 0;
  let phase = 0;
  let bishopsW = 0;
  let bishopsB = 0;

  for (let sq = 0; sq < 120; sq++) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const piece = board[sq];
    if (piece === 0) continue;
    const color = piece > 0 ? 1 : -1;
    const type = piece * color;
    if (type === KING) continue;
    score += color * (VALUE[type] + TABLES[type][tableIndex(sq, color)]);
    if (type === PAWN) {
      const file = (sq & 7) + 1;
      const rank = sq >> 4;
      if (color > 0) pawnRanks.w[file] = Math.min(pawnRanks.w[file], rank);
      else pawnRanks.b[file] = Math.max(pawnRanks.b[file], rank);
      pawns.push(sq);
    } else {
      phase += type === QUEEN ? 4 : type === ROOK ? 2 : 1;
      if (type === BISHOP) {
        if (color > 0) bishopsW++;
        else bishopsB++;
      }
    }
  }
  if (bishopsW > 1) score += 30;
  if (bishopsB > 1) score -= 30;

  for (const sq of pawns) {
    const file = (sq & 7) + 1;
    const rank = sq >> 4;
    if (board[sq] > 0) {
      const { b, w } = pawnRanks;
      if (b[file - 1] <= rank && b[file] <= rank && b[file + 1] <= rank) score += PASSED_BONUS[rank];
      if (w[file] < rank) score -= 12; // doubled
      if (w[file - 1] === 8 && w[file + 1] === 8) score -= 12; // isolated
    } else {
      const { b, w } = pawnRanks;
      if (w[file - 1] >= rank && w[file] >= rank && w[file + 1] >= rank) {
        score -= PASSED_BONUS[7 - rank];
      }
      if (b[file] > rank) score += 12;
      if (b[file - 1] === -1 && b[file + 1] === -1) score += 12;
    }
  }

  const middle = Math.min(1, phase / 24);
  const king = (color: Color): number => {
    const i = tableIndex(pos.kingSquare(color), color);
    return TABLES[KING][i] * middle + KING_ENDGAME[i] * (1 - middle);
  };
  score += king(1) - king(-1);

  // With few pieces left, drive the losing king to the edge and bring the other king closer
  if (phase <= 8 && Math.abs(score) > 300) {
    const winner: Color = score > 0 ? 1 : -1;
    const loser = pos.kingSquare(-winner as Color);
    const own = pos.kingSquare(winner);
    const edge = Math.abs((loser & 7) - 3.5) + Math.abs((loser >> 4) - 3.5);
    const apart = Math.abs((loser & 7) - (own & 7)) + Math.abs((loser >> 4) - (own >> 4));
    score += winner * (edge * 10 + (14 - apart) * 4);
  }
  return Math.round(score * pos.turn) + 10;
}

const TT_SIZE = 1 << 18;
const TT_MASK = TT_SIZE - 1;
const EXACT = 1;
const LOWER = 2;
const UPPER = 3;

class OutOfTime extends Error {}

class Search {
  private nodes = 0;
  private readonly ttKey = new Int32Array(TT_SIZE);
  private readonly ttMove = new Int32Array(TT_SIZE);
  private readonly ttScore = new Int32Array(TT_SIZE);
  private readonly ttDepth = new Int8Array(TT_SIZE);
  private readonly ttKind = new Uint8Array(TT_SIZE);
  private readonly killers = new Int32Array(MAX_PLY * 2);
  private readonly history = new Int32Array(128 * 128);

  constructor(
    private readonly pos: Position,
    /** Keys of every position so far, extended along the line being searched */
    private readonly path: number[],
    private readonly deadline: number
  ) {}

  private tick(): void {
    if ((++this.nodes & 1023) === 0 && performance.now() > this.deadline) throw new OutOfTime();
  }

  private isDraw(): boolean {
    const { pos, path } = this;
    if (pos.halfmove >= 100 || pos.isInsufficientMaterial()) return true;
    const { key } = pos;
    // path ends with the current position; only reversible moves can repeat it
    const oldest = Math.max(0, path.length - 1 - pos.halfmove);
    for (let i = path.length - 3; i >= oldest; i -= 2) {
      if (path[i] === key) return true;
    }
    return false;
  }

  private order(moves: Move[], first: Move, ply: number): Move[] {
    const { board } = this.pos;
    const scored = moves.map((m) => {
      let s: number;
      const victim = Math.abs(board[moveTo(m)]);
      if (m === first) s = 1e9;
      else if (victim) s = 1e6 + VALUE[victim] * 10 - VALUE[Math.abs(board[moveFrom(m)])];
      else if (movePromotion(m)) s = 9e5 + movePromotion(m);
      else if (m === this.killers[ply * 2]) s = 8e5;
      else if (m === this.killers[ply * 2 + 1]) s = 7e5;
      else s = this.history[moveFrom(m) * 128 + moveTo(m)];
      return { m, s };
    });
    scored.sort((a, b) => b.s - a.s);
    return scored.map((x) => x.m);
  }

  /** Follows captures until the position is quiet, so exchanges are not cut off halfway. */
  private quiesce(alpha: number, beta: number, ply: number): number {
    this.tick();
    const { pos } = this;
    const stand = evaluate(pos);
    if (stand >= beta || ply >= MAX_PLY - 1) return stand;
    let best = stand;
    let a = Math.max(alpha, stand);
    for (const m of this.order(pos.pseudoMoves(true), 0, ply)) {
      const gain = VALUE[Math.abs(pos.board[moveTo(m)]) || PAWN];
      if (!movePromotion(m) && stand + gain + 200 < a) continue;
      if (!pos.play(m)) continue;
      const score = -this.quiesce(-beta, -a, ply + 1);
      pos.undo();
      if (score > best) best = score;
      if (score > a) a = score;
      if (a >= beta) break;
    }
    return best;
  }

  negamax(depth: number, alphaIn: number, beta: number, ply: number, allowNull = true): number {
    const { pos } = this;
    if (ply > 0 && this.isDraw()) return 0;
    const checked = pos.inCheck();
    if (checked) depth++;
    if (depth <= 0 || ply >= MAX_PLY - 1) return this.quiesce(alphaIn, beta, ply);
    this.tick();

    let alpha = alphaIn;
    const slot = pos.lo & TT_MASK;
    let ttMove = 0;
    if (this.ttKind[slot] && this.ttKey[slot] === pos.hi) {
      ttMove = this.ttMove[slot];
      if (this.ttDepth[slot] >= depth && ply > 0) {
        // Mate scores are stored relative to the node
        let s = this.ttScore[slot];
        if (s > MATE_ZONE) s -= ply;
        else if (s < -MATE_ZONE) s += ply;
        const kind = this.ttKind[slot];
        if (kind === EXACT || (kind === LOWER && s >= beta) || (kind === UPPER && s <= alpha)) {
          return s;
        }
      }
    }

    if (allowNull && !checked && depth >= 3 && ply > 0 && this.hasPieces() && evaluate(pos) >= beta) {
      const saved = pos.playNull();
      this.path.push(pos.key);
      const score = -this.negamax(depth - 3, -beta, -beta + 1, ply + 1, false);
      this.path.pop();
      pos.undoNull(saved);
      if (score >= beta) return score > MATE_ZONE ? beta : score;
    }

    let best = -Infinity;
    let bestMove = 0;
    let count = 0;
    for (const m of this.order(pos.pseudoMoves(), ttMove, ply)) {
      const quiet = !pos.isCapture(m) && !movePromotion(m);
      if (!pos.play(m)) continue;
      this.path.push(pos.key);
      count++;
      let score: number;
      if (count === 1) {
        score = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
      } else {
        const reduce = quiet && !checked && depth >= 3 && count > 4 ? (count > 12 ? 2 : 1) : 0;
        score = -this.negamax(depth - 1 - reduce, -alpha - 1, -alpha, ply + 1);
        if (score > alpha && (reduce > 0 || score < beta)) {
          score = -this.negamax(depth - 1, -beta, -alpha, ply + 1);
        }
      }
      this.path.pop();
      pos.undo();

      if (score > best) {
        best = score;
        bestMove = m;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (quiet) {
          if (this.killers[ply * 2] !== m) {
            this.killers[ply * 2 + 1] = this.killers[ply * 2];
            this.killers[ply * 2] = m;
          }
          this.history[moveFrom(m) * 128 + moveTo(m)] += depth * depth;
        }
        break;
      }
    }
    if (count === 0) return checked ? -MATE + ply : 0;

    this.ttKey[slot] = pos.hi;
    this.ttMove[slot] = bestMove;
    this.ttScore[slot] = best > MATE_ZONE ? best + ply : best < -MATE_ZONE ? best - ply : best;
    this.ttDepth[slot] = Math.min(depth, 100);
    this.ttKind[slot] = best >= beta ? LOWER : best > alphaIn ? EXACT : UPPER;
    return best;
  }

  private hasPieces(): boolean {
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) continue;
      const p = this.pos.board[sq] * this.pos.turn;
      if (p >= KNIGHT && p <= QUEEN) return true;
    }
    return false;
  }

  /** Exact score of one root move at the given depth */
  scoreRootMove(move: Move, depth: number, alpha: number): number {
    this.pos.play(move);
    this.path.push(this.pos.key);
    const score = -this.negamax(depth - 1, -Infinity, -alpha, 1);
    this.path.pop();
    this.pos.undo();
    return score;
  }
}

/** Good first moves, so games against the strongest levels do not all start the same way */
const OPENINGS: Record<string, readonly string[]> = {
  '': ['e2e4', 'd2d4', 'g1f3', 'c2c4'],
  e2e4: ['e7e5', 'c7c5', 'e7e6', 'c7c6'],
  d2d4: ['d7d5', 'g8f6', 'e7e6'],
  g1f3: ['d7d5', 'g8f6'],
  c2c4: ['e7e5', 'g8f6', 'c7c5'],
};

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
  const pos = new Position();
  const path = [pos.key];
  for (const uci of moves) {
    const move = pos.legalMoves().find((m) => moveToUci(m) === uci);
    if (move === undefined) return null;
    pos.play(move);
    path.push(pos.key);
  }
  const legal = pos.legalMoves();
  if (legal.length === 0) return null;

  const book = OPENINGS[moves.join(' ')];
  if (book) return book[Math.floor(rng() * book.length)];
  if (rng() < def.blunder) return moveToUci(legal[Math.floor(rng() * legal.length)]);

  const deadline = performance.now() + (timeMs ?? def.timeMs);
  // A copy, because running out of time leaves the searched position mid-line
  const makeSearch = (): Search => new Search(replay(moves), path.slice(), deadline);

  if (def.noise > 0) {
    const search = makeSearch();
    let best = legal[0];
    let bestScore = -Infinity;
    try {
      // Moves that win at least a minor piece even after the recaptures. A quiet move that could
      // still win it next turn searches to the same score, so these need a push to stand out.
      const before = evaluate(pos);
      const wins = new Set(
        def.grab > 0
          ? legal.filter(
              (m) => pos.board[moveTo(m)] !== 0 && search.scoreRootMove(m, 1, -Infinity) > before + 200
            )
          : []
      );
      for (let depth = 1; depth <= def.depth; depth++) {
        let roundBest = legal[0];
        let roundScore = -Infinity;
        for (const m of legal) {
          const exact = search.scoreRootMove(m, depth, -Infinity);
          // Triangular noise, but none on a mate it has seen, so it plays the quickest one
          const score =
            Math.abs(exact) > MATE_ZONE
              ? exact
              : exact + (rng() + rng() - 1) * def.noise + (wins.has(m) ? def.grab : 0);
          if (score > roundScore) {
            roundScore = score;
            roundBest = m;
          }
        }
        best = roundBest;
        bestScore = roundScore;
        if (bestScore > MATE_ZONE) break;
      }
    } catch (err) {
      if (!(err instanceof OutOfTime)) throw err;
    }
    return moveToUci(best);
  }

  const search = makeSearch();
  let order = legal.slice();
  let best = order[0];
  try {
    for (let depth = 1; depth <= def.depth; depth++) {
      let alpha = -Infinity;
      let roundBest = order[0];
      for (const m of order) {
        const score = search.scoreRootMove(m, depth, alpha);
        if (score > alpha) {
          alpha = score;
          roundBest = m;
          // A better move found before time runs out is still worth playing
          best = m;
        }
      }
      best = roundBest;
      order = [best, ...order.filter((m) => m !== best)];
      if (Math.abs(alpha) > MATE_ZONE || legal.length === 1) break;
    }
  } catch (err) {
    if (!(err instanceof OutOfTime)) throw err;
  }
  return moveToUci(best);
}

function replay(moves: readonly string[]): Position {
  const pos = new Position();
  for (const uci of moves) pos.play(pos.legalMoves().find((m) => moveToUci(m) === uci)!);
  return pos;
}

