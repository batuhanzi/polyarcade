import { CELLS, COLS, FourDropGame } from './game';
import type { Text } from './tr';

export interface LevelDef {
  name: Text;
  description: Text;
  /** Moves looked ahead after its own; forced replies do not count */
  depth: number;
  timeMs: number;
  /** Largest random amount added to a move's score */
  noise: number;
  /** Chance of a careless move, which can even miss four in a row (see chooseColumn) */
  blunder: number;
}

export const LEVELS: readonly LevelDef[] = [
  { name: 'Beginner', description: 'Misses wins and forgets to block', depth: 0, timeMs: 300, noise: 60, blunder: 0.4 },
  { name: 'Casual', description: 'Takes a win, but can miss a block', depth: 1, timeMs: 500, noise: 30, blunder: 0.15 },
  { name: 'Steady', description: 'Always blocks and sets simple traps', depth: 3, timeMs: 800, noise: 12, blunder: 0.08 },
  { name: 'Skilled', description: 'Plans several moves ahead', depth: 6, timeMs: 1200, noise: 10, blunder: 0.02 },
  { name: 'Expert', description: 'Plays its best every move', depth: CELLS, timeMs: 1600, noise: 0, blunder: 0 },
];

/*
 * Positions are bitboards of 7 bits per column: six cells from the bottom up and an always-empty
 * top bit that stops lines from wrapping. JavaScript bit operations are 32-bit, so each board is
 * two numbers: `lo` holds columns 0-3 (28 bits) and `hi` columns 4-6 (21 bits).
 */
const HI = 0x1fffff;
const COLUMN = 0b0111111;
/** The same row or rows in every column: a 7-bit pattern repeated */
const everyColumn = (bits: number): number => bits * 0b1_0000001_0000001_0000001;
const BOTTOM = everyColumn(1);
const BOARD = everyColumn(COLUMN);
const ODD_ROWS = everyColumn(0b0010101);
const EVEN_ROWS = everyColumn(0b0101010);

const WIN = 10_000;
/** Scores beyond this are wins or losses at a known move */
const WIN_ZONE = WIN - 100;
const CENTRE_FIRST = [3, 2, 4, 1, 5, 0, 6];

const EXACT = 0;
const LOWER = 1;
const UPPER = 2;

class OutOfTime extends Error {}

function bitCount(n: number): number {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return Math.imul((n + (n >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/** Result of findFours; module-level because the search calls it millions of times */
let foursLo = 0;
let foursHi = 0;

/** Finds the empty cells that would complete four in a row for the given discs. */
function findFours(lo: number, hi: number, takenLo: number, takenHi: number): void {
  // Upwards. The empty top bit keeps this from reaching the next column.
  let outLo = (lo << 1) & (lo << 2) & (lo << 3);
  let outHi = (hi << 1) & (hi << 2) & (hi << 3);
  // Falling diagonal, row, rising diagonal
  for (let d = 6; d <= 8; d++) {
    const upLo = lo << d;
    const upHi = (hi << d) | (lo >>> (28 - d));
    const downLo = (lo >>> d) | (hi << (28 - d));
    const downHi = hi >>> d;
    const up2Lo = upLo & (lo << (2 * d));
    const up2Hi = upHi & ((hi << (2 * d)) | (lo >>> (28 - 2 * d)));
    const down2Lo = downLo & ((lo >>> (2 * d)) | (hi << (28 - 2 * d)));
    const down2Hi = downHi & (hi >>> (2 * d));
    outLo |= up2Lo & (downLo | (lo << (3 * d)));
    outHi |= up2Hi & (downHi | (hi << (3 * d)) | (lo >>> (28 - 3 * d)));
    outLo |= down2Lo & (upLo | (lo >>> (3 * d)) | (hi << (28 - 3 * d)));
    outHi |= down2Hi & (upHi | (hi >>> (3 * d)));
  }
  foursLo = outLo & BOARD & ~takenLo;
  foursHi = outHi & BOARD & HI & ~takenHi;
}

/**
 * Value of open threes. When the board fills up, Yellow is the one who gets to play in odd rows
 * and Purple in even rows, so a gap in such a row is worth much more.
 */
const threatValue = (lo: number, hi: number, good: number, bad: number): number =>
  14 * (bitCount(lo & good) + bitCount(hi & good)) + 5 * (bitCount(lo & bad) + bitCount(hi & bad));

/** Discs near the middle are part of more lines */
const placeValue = (lo: number, hi: number): number =>
  3 * bitCount(lo & (COLUMN << 21)) +
  2 * (bitCount(lo & (COLUMN << 14)) + bitCount(hi & COLUMN)) +
  bitCount(lo & (COLUMN << 7)) +
  bitCount(hi & (COLUMN << 7));

/** Looks ahead from one position. `me` is always the side to move, `all` every disc. */
class Search {
  private readonly tableMask: number;
  private readonly keyLo: Int32Array;
  private readonly keyHi: Int32Array;
  private readonly score: Int16Array;
  private readonly depth: Int8Array;
  /** Score kind, and the best column shifted left by 2 */
  private readonly info: Uint8Array;
  private readonly history = new Int32Array(2 * COLS * 8);
  /** Move list per ply, to avoid allocating arrays */
  private readonly cols = new Int8Array((CELLS + 1) * COLS);
  private readonly ranks = new Float64Array((CELLS + 1) * COLS);
  private nodes = 0;

  constructor(
    private readonly deadline: number,
    tableBits: number
  ) {
    const size = 1 << tableBits;
    this.tableMask = size - 1;
    this.keyLo = new Int32Array(size);
    this.keyHi = new Int32Array(size);
    this.score = new Int16Array(size);
    this.depth = new Int8Array(size);
    this.info = new Uint8Array(size);
  }

  /** Score for the side to move. Wins count down from WIN, so sooner is better. */
  negamax(
    meLo: number, meHi: number, allLo: number, allHi: number,
    ply: number, depth: number, alpha: number, beta: number
  ): number {
    if ((++this.nodes & 2047) === 0 && performance.now() > this.deadline) throw new OutOfTime();
    if (ply === CELLS) return 0;

    let canLo = (allLo + BOTTOM) & BOARD;
    let canHi = (allHi + (BOTTOM & HI)) & BOARD & HI;
    findFours(meLo, meHi, allLo, allHi);
    const mineLo = foursLo;
    const mineHi = foursHi;
    if ((mineLo & canLo) | (mineHi & canHi)) return WIN - (ply + 1);

    findFours(allLo ^ meLo, allHi ^ meHi, allLo, allHi);
    const theirsLo = foursLo;
    const theirsHi = foursHi;
    const blockLo = theirsLo & canLo;
    const blockHi = theirsHi & canHi;
    const isForced = (blockLo | blockHi) !== 0;
    if (isForced) {
      if (bitCount(blockLo) + bitCount(blockHi) > 1) return -WIN + ply + 2;
      canLo = blockLo;
      canHi = blockHi;
    }
    // Never play directly below a cell that wins for the other side
    canLo &= ~(theirsLo >>> 1);
    canHi &= ~(theirsHi >>> 1);
    if ((canLo | canHi) === 0) return -WIN + ply + 2;

    // A forced reply does not use up depth
    if (isForced) depth++;
    if (depth <= 0) {
      const yellowMoves = ply % 2 === 0;
      return (
        threatValue(mineLo, mineHi, yellowMoves ? ODD_ROWS : EVEN_ROWS, yellowMoves ? EVEN_ROWS : ODD_ROWS) -
        threatValue(theirsLo, theirsHi, yellowMoves ? EVEN_ROWS : ODD_ROWS, yellowMoves ? ODD_ROWS : EVEN_ROWS) +
        placeValue(meLo, meHi) -
        placeValue(allLo ^ meLo, allHi ^ meHi)
      );
    }

    // My discs plus the outline of the column tops identify a position
    const keyLo = meLo + allLo + BOTTOM;
    const keyHi = meHi + allHi + BOTTOM;
    const hash = Math.imul(keyLo, 0x9e3779b1) ^ Math.imul(keyHi, 0x85ebca6b);
    const slot = (hash ^ (hash >>> 15)) & this.tableMask;
    let tableCol = -1;
    if (this.keyLo[slot] === keyLo && this.keyHi[slot] === keyHi) {
      tableCol = this.info[slot] >> 2;
      if (this.depth[slot] >= depth) {
        const s = this.score[slot];
        const kind = this.info[slot] & 3;
        if (kind === EXACT || (kind === LOWER && s >= beta) || (kind === UPPER && s <= alpha)) return s;
      }
    }

    // Best move of an earlier search first, then moves that make threats or caused cut-offs
    const first = ply * COLS;
    const side = (ply & 1) * COLS * 8;
    let count = 0;
    for (const col of CENTRE_FIRST) {
      const bitLo = col < 4 ? canLo & (COLUMN << (7 * col)) : 0;
      const bitHi = col < 4 ? 0 : canHi & (COLUMN << (7 * (col - 4)));
      if ((bitLo | bitHi) === 0) continue;
      let rank = this.history[side + this.cellOf(col, bitLo | bitHi)];
      if (col === tableCol) rank = Infinity;
      else if (depth > 2) {
        findFours(meLo | bitLo, meHi | bitHi, allLo, allHi);
        rank += (bitCount(foursLo) + bitCount(foursHi)) * 1e8;
      }
      let i = first + count++;
      for (; i > first && this.ranks[i - 1] < rank; i--) {
        this.cols[i] = this.cols[i - 1];
        this.ranks[i] = this.ranks[i - 1];
      }
      this.cols[i] = col;
      this.ranks[i] = rank;
    }

    const alphaIn = alpha;
    let best = -Infinity;
    let bestCol = 0;
    for (let i = first; i < first + count; i++) {
      const col = this.cols[i];
      const bitLo = col < 4 ? canLo & (COLUMN << (7 * col)) : 0;
      const bitHi = col < 4 ? 0 : canHi & (COLUMN << (7 * (col - 4)));
      const theirLo = allLo ^ meLo;
      const theirHi = allHi ^ meHi;
      let score: number;
      if (i === first) {
        score = -this.negamax(theirLo, theirHi, allLo | bitLo, allHi | bitHi, ply + 1, depth - 1, -beta, -alpha);
      } else {
        score = -this.negamax(theirLo, theirHi, allLo | bitLo, allHi | bitHi, ply + 1, depth - 1, -alpha - 1, -alpha);
        if (score > alpha && score < beta) {
          score = -this.negamax(theirLo, theirHi, allLo | bitLo, allHi | bitHi, ply + 1, depth - 1, -beta, -alpha);
        }
      }
      if (score > best) {
        best = score;
        bestCol = col;
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        this.history[side + this.cellOf(col, bitLo | bitHi)] += depth * depth;
        break;
      }
    }

    this.keyLo[slot] = keyLo;
    this.keyHi[slot] = keyHi;
    this.score[slot] = best;
    this.depth[slot] = depth;
    this.info[slot] = (bestCol << 2) | (best >= beta ? LOWER : best > alphaIn ? EXACT : UPPER);
    return best;
  }

  /** Small index for a cell, from its column and its bit in that column's half */
  private cellOf(col: number, bit: number): number {
    return col * 8 + 31 - Math.clz32(bit) - 7 * (col & 3);
  }
}

/** Both halves of the discs of one colour, given as cells in playing order */
function toBits(moves: readonly number[], parity: number): [number, number] {
  const heights = new Array<number>(COLS).fill(0);
  let lo = 0;
  let hi = 0;
  moves.forEach((col, i) => {
    const row = heights[col]++;
    if (i % 2 !== parity) return;
    if (col < 4) lo |= 1 << (7 * col + row);
    else hi |= 1 << (7 * (col - 4) + row);
  });
  return [lo, hi];
}

/**
 * Picks the computer's column for a game given as its list of columns.
 * Returns null only if no disc can be played.
 */
export function chooseColumn(
  moves: readonly number[],
  level: number,
  rng: () => number = Math.random,
  timeMs?: number
): number | null {
  const number = Math.max(1, Math.min(LEVELS.length, level));
  const def = LEVELS[number - 1];
  const game = new FourDropGame();
  for (const col of moves) if (!game.play(col)) return null;
  const open = CENTRE_FIRST.filter((col) => game.landing(col) >= 0);
  if (open.length === 0) return null;

  const ply = moves.length;
  const [meLo, meHi] = toBits(moves, ply % 2);
  const [theirLo, theirHi] = toBits(moves, 1 - (ply % 2));
  const allLo = meLo | theirLo;
  const allHi = meHi | theirHi;
  const bitOf = (col: number): [number, number] =>
    col < 4
      ? [(allLo + BOTTOM) & (COLUMN << (7 * col)), 0]
      : [0, (allHi + BOTTOM) & (COLUMN << (7 * (col - 4)))];
  const completing = (lo: number, hi: number): number | undefined => {
    findFours(lo, hi, allLo, allHi);
    return open.find((col) => (bitOf(col)[0] & foursLo) | (bitOf(col)[1] & foursHi));
  };

  const careless = rng() < def.blunder;
  const win = completing(meLo, meHi);
  if (win !== undefined && (number >= 2 || !careless)) return win;
  const block = completing(theirLo, theirHi);
  if (block !== undefined && (number >= 3 || !careless)) return block;
  if (careless) return open[Math.floor(rng() * open.length)];
  if (open.length === 1) return open[0];
  // The middle is the only opening that wins with best play, too far ahead to be found by search
  if (def.noise === 0 && ply === 0) return CENTRE_FIRST[0];

  const search = new Search(performance.now() + (timeMs ?? def.timeMs), def.depth > 8 ? 20 : 14);
  let order = open;
  let best = open[0];
  try {
    // A level that adds noise needs exact scores, and only from its last round
    for (let depth = def.noise > 0 ? def.depth : 1; depth <= def.depth; depth++) {
      let alpha = -Infinity;
      let roundBest = order[0];
      for (const col of order) {
        const [bitLo, bitHi] = bitOf(col);
        const bound = def.noise > 0 ? Infinity : -alpha;
        const exact = -search.negamax(theirLo, theirHi, allLo | bitLo, allHi | bitHi, ply + 1, depth, -Infinity, bound);
        const score = exact + (rng() + rng() - 1) * def.noise;
        if (score > alpha) {
          alpha = score;
          roundBest = col;
          // A better move found before time runs out is still worth playing
          best = col;
        }
      }
      best = roundBest;
      order = [best, ...order.filter((col) => col !== best)];
      // Stop once looking further cannot find a quicker win or a longer defence
      if (ply + 1 + depth >= CELLS) break;
      if (Math.abs(alpha) > WIN_ZONE && WIN - Math.abs(alpha) - ply <= depth + 1) break;
    }
  } catch (err) {
    if (!(err instanceof OutOfTime)) throw err;
  }
  return best;
}
