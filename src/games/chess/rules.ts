/** Chess rules on a 0x88 board: square = rank * 16 + file, a1 = 0, h8 = 119. */

export type Color = 1 | -1;
export type PieceType = 1 | 2 | 3 | 4 | 5 | 6;
export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;
export const WHITE: Color = 1;
export const BLACK: Color = -1;

/** Packed: from | to << 7 | promotion << 14 | flag << 17 */
export type Move = number;
const FLAG_EP = 1;
const FLAG_CASTLE = 2;
const FLAG_DOUBLE = 3;

export const moveFrom = (m: Move): number => m & 127;
export const moveTo = (m: Move): number => (m >> 7) & 127;
export const movePromotion = (m: Move): number => (m >> 14) & 7;
const moveFlag = (m: Move): number => m >> 17;
const pack = (from: number, to: number, promotion = 0, flag = 0): Move =>
  from | (to << 7) | (promotion << 14) | (flag << 17);

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const CASTLE_WK = 1;
const CASTLE_WQ = 2;
const CASTLE_BK = 4;
const CASTLE_BQ = 8;

const KNIGHT_STEPS = [33, 31, 18, 14, -33, -31, -18, -14];
const DIAGONALS = [17, 15, -17, -15];
const STRAIGHTS = [16, 1, -16, -1];
const ALL_DIRS = [...DIAGONALS, ...STRAIGHTS];

/** Castling rights that survive a move touching each square */
const CASTLE_MASK = new Uint8Array(128).fill(15);
CASTLE_MASK[0] = 15 & ~CASTLE_WQ;
CASTLE_MASK[4] = 15 & ~(CASTLE_WK | CASTLE_WQ);
CASTLE_MASK[7] = 15 & ~CASTLE_WK;
CASTLE_MASK[112] = 15 & ~CASTLE_BQ;
CASTLE_MASK[116] = 15 & ~(CASTLE_BK | CASTLE_BQ);
CASTLE_MASK[119] = 15 & ~CASTLE_BK;

// Zobrist keys from a fixed seed, as two independent 32-bit halves
let seed = 0x9e3779b9;
const random32 = (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) | 0;
};
const randomKeys = (n: number): Int32Array => Int32Array.from({ length: n }, random32);
const PIECE_LO = randomKeys(13 * 128);
const PIECE_HI = randomKeys(13 * 128);
const CASTLE_LO = randomKeys(16);
const CASTLE_HI = randomKeys(16);
const EP_LO = randomKeys(128);
const EP_HI = randomKeys(128);
const SIDE_LO = random32();
const SIDE_HI = random32();

interface Undo {
  move: Move;
  captured: number;
  castling: number;
  ep: number;
  halfmove: number;
  lo: number;
  hi: number;
}

export class Position {
  /** Positive = white, negative = black, 0 = empty */
  readonly board = new Int8Array(128);
  turn: Color = WHITE;
  castling = 0;
  /** Set only when an enemy pawn stands ready to take, so repetition keys compare correctly */
  ep = -1;
  halfmove = 0;
  fullmove = 1;
  kingWhite = 0;
  kingBlack = 0;
  lo = 0;
  hi = 0;
  private readonly undoStack: Undo[] = [];

  constructor(fen = START_FEN) {
    const [rows, turn, castling, ep, half, full] = fen.split(' ');
    rows.split('/').forEach((row, i) => {
      let sq = (7 - i) * 16;
      for (const ch of row) {
        if (ch >= '1' && ch <= '8') {
          sq += Number(ch);
          continue;
        }
        const type = ' pnbrqk'.indexOf(ch.toLowerCase());
        this.put(sq, ch === ch.toLowerCase() ? -type : type);
        sq++;
      }
    });
    if (turn === 'b') {
      this.turn = BLACK;
      this.toggleSide();
    }
    for (const ch of castling) {
      if (ch !== '-') this.castling |= 1 << 'KQkq'.indexOf(ch);
    }
    this.lo ^= CASTLE_LO[this.castling];
    this.hi ^= CASTLE_HI[this.castling];
    if (ep && ep !== '-') this.setEp(parseSquare(ep));
    this.halfmove = Number(half) || 0;
    this.fullmove = Number(full) || 1;
  }

  /** Identifies the position for repetition: pieces, side, castling and en passant rights */
  get key(): number {
    return (this.hi >>> 0) * 0x100000 + (this.lo & 0xfffff);
  }

  private togglePiece(piece: number, sq: number): void {
    const i = (piece + 6) * 128 + sq;
    this.lo ^= PIECE_LO[i];
    this.hi ^= PIECE_HI[i];
  }

  private toggleSide(): void {
    this.lo ^= SIDE_LO;
    this.hi ^= SIDE_HI;
  }

  private put(sq: number, piece: number): void {
    this.board[sq] = piece;
    this.togglePiece(piece, sq);
    if (piece === KING) this.kingWhite = sq;
    else if (piece === -KING) this.kingBlack = sq;
  }

  private take(sq: number): number {
    const piece = this.board[sq];
    if (piece !== 0) this.togglePiece(piece, sq);
    this.board[sq] = 0;
    return piece;
  }

  /** Records the en passant square if a pawn of the side to move can use it. */
  private setEp(sq: number): void {
    const pawn = this.turn * PAWN;
    const back = sq - 16 * this.turn;
    const usable = [back - 1, back + 1].some((s) => (s & 0x88) === 0 && this.board[s] === pawn);
    if (!usable) return;
    this.ep = sq;
    this.lo ^= EP_LO[sq];
    this.hi ^= EP_HI[sq];
  }

  private clearEp(): void {
    if (this.ep < 0) return;
    this.lo ^= EP_LO[this.ep];
    this.hi ^= EP_HI[this.ep];
    this.ep = -1;
  }

  kingSquare(color: Color): number {
    return color === WHITE ? this.kingWhite : this.kingBlack;
  }

  isAttacked(sq: number, by: Color): boolean {
    const { board } = this;
    const pawn = by * PAWN;
    const below = sq - 16 * by;
    if (((below - 1) & 0x88) === 0 && board[below - 1] === pawn) return true;
    if (((below + 1) & 0x88) === 0 && board[below + 1] === pawn) return true;
    for (const step of KNIGHT_STEPS) {
      const s = sq + step;
      if ((s & 0x88) === 0 && board[s] === by * KNIGHT) return true;
    }
    for (let d = 0; d < 8; d++) {
      const slider = by * (d < 4 ? BISHOP : ROOK);
      const step = ALL_DIRS[d];
      let s = sq + step;
      let first = true;
      while ((s & 0x88) === 0) {
        const piece = board[s];
        if (piece !== 0) {
          if (piece === slider || piece === by * QUEEN || (first && piece === by * KING)) {
            return true;
          }
          break;
        }
        s += step;
        first = false;
      }
    }
    return false;
  }

  inCheck(color: Color = this.turn): boolean {
    return this.isAttacked(this.kingSquare(color), -color as Color);
  }

  /** Moves that obey piece movement but may leave the king in check. */
  pseudoMoves(capturesOnly = false): Move[] {
    const moves: Move[] = [];
    const { board, turn } = this;
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) {
        sq += 7;
        continue;
      }
      const piece = board[sq] * turn;
      if (piece <= 0) continue;

      if (piece === PAWN) {
        this.pawnMoves(sq, moves, capturesOnly);
        continue;
      }
      const slides = piece === BISHOP || piece === ROOK || piece === QUEEN;
      const steps =
        piece === KNIGHT
          ? KNIGHT_STEPS
          : piece === BISHOP
            ? DIAGONALS
            : piece === ROOK
              ? STRAIGHTS
              : ALL_DIRS;
      for (const step of steps) {
        let to = sq + step;
        while ((to & 0x88) === 0) {
          const target = board[to] * turn;
          if (target > 0) break;
          if (target < 0 || !capturesOnly) moves.push(pack(sq, to));
          if (target < 0 || !slides) break;
          to += step;
        }
      }
      if (piece === KING && !capturesOnly) this.castleMoves(sq, moves);
    }
    return moves;
  }

  private pawnMoves(sq: number, moves: Move[], capturesOnly: boolean): void {
    const { board, turn } = this;
    const ahead = 16 * turn;
    const lastRank = turn === WHITE ? 7 : 0;
    const homeRank = turn === WHITE ? 1 : 6;
    const add = (to: number, flag = 0): void => {
      if (to >> 4 === lastRank) {
        for (const promotion of [QUEEN, KNIGHT, ROOK, BISHOP]) moves.push(pack(sq, to, promotion));
      } else {
        moves.push(pack(sq, to, 0, flag));
      }
    };

    const one = sq + ahead;
    if (board[one] === 0) {
      if (!capturesOnly || one >> 4 === lastRank) add(one);
      if (!capturesOnly && sq >> 4 === homeRank && board[one + ahead] === 0) {
        add(one + ahead, FLAG_DOUBLE);
      }
    }
    for (const to of [one - 1, one + 1]) {
      if (to & 0x88) continue;
      if (board[to] * turn < 0) add(to);
      else if (to === this.ep) add(to, FLAG_EP);
    }
  }

  private castleMoves(sq: number, moves: Move[]): void {
    const { board, turn } = this;
    const enemy = -turn as Color;
    const kingSide = this.castling & (turn === WHITE ? CASTLE_WK : CASTLE_BK);
    const queenSide = this.castling & (turn === WHITE ? CASTLE_WQ : CASTLE_BQ);
    if (!kingSide && !queenSide) return;
    if (this.isAttacked(sq, enemy)) return;
    // The landing square is checked like any other king move
    if (kingSide && !board[sq + 1] && !board[sq + 2] && !this.isAttacked(sq + 1, enemy)) {
      moves.push(pack(sq, sq + 2, 0, FLAG_CASTLE));
    }
    if (
      queenSide &&
      !board[sq - 1] &&
      !board[sq - 2] &&
      !board[sq - 3] &&
      !this.isAttacked(sq - 1, enemy)
    ) {
      moves.push(pack(sq, sq - 2, 0, FLAG_CASTLE));
    }
  }

  /** Plays a pseudo-legal move. Returns false, with the position unchanged, if it is illegal. */
  play(move: Move): boolean {
    const { turn } = this;
    const from = moveFrom(move);
    const to = moveTo(move);
    const flag = moveFlag(move);
    const undo: Undo = {
      move,
      captured: 0,
      castling: this.castling,
      ep: this.ep,
      halfmove: this.halfmove,
      lo: this.lo,
      hi: this.hi,
    };

    this.clearEp();
    const piece = this.take(from);
    undo.captured = this.take(flag === FLAG_EP ? to - 16 * turn : to);
    const promotion = movePromotion(move);
    this.put(to, promotion ? promotion * turn : piece);
    if (flag === FLAG_CASTLE) {
      const kingSide = to > from;
      this.put(kingSide ? to - 1 : to + 1, this.take(kingSide ? to + 1 : to - 2));
    }

    const castling = this.castling & CASTLE_MASK[from] & CASTLE_MASK[to];
    if (castling !== this.castling) {
      this.lo ^= CASTLE_LO[this.castling] ^ CASTLE_LO[castling];
      this.hi ^= CASTLE_HI[this.castling] ^ CASTLE_HI[castling];
      this.castling = castling;
    }
    this.halfmove = undo.captured || piece === turn * PAWN ? 0 : this.halfmove + 1;
    if (turn === BLACK) this.fullmove++;
    this.turn = -turn as Color;
    this.toggleSide();
    if (flag === FLAG_DOUBLE) this.setEp(from + 16 * turn);
    this.undoStack.push(undo);

    if (this.isAttacked(this.kingSquare(turn), this.turn)) {
      this.undo();
      return false;
    }
    return true;
  }

  undo(): void {
    const undo = this.undoStack.pop();
    if (!undo) return;
    const { move } = undo;
    this.turn = -this.turn as Color;
    const { turn, board } = this;
    const from = moveFrom(move);
    const to = moveTo(move);
    const flag = moveFlag(move);

    const piece = movePromotion(move) ? turn * PAWN : board[to];
    board[to] = 0;
    board[from] = piece;
    if (piece === KING) this.kingWhite = from;
    else if (piece === -KING) this.kingBlack = from;
    if (undo.captured) board[flag === FLAG_EP ? to - 16 * turn : to] = undo.captured;
    if (flag === FLAG_CASTLE) {
      const kingSide = to > from;
      const rookNow = kingSide ? to - 1 : to + 1;
      board[kingSide ? to + 1 : to - 2] = board[rookNow];
      board[rookNow] = 0;
    }

    if (turn === BLACK) this.fullmove--;
    this.castling = undo.castling;
    this.ep = undo.ep;
    this.halfmove = undo.halfmove;
    this.lo = undo.lo;
    this.hi = undo.hi;
  }

  /** Passes the turn (for the search only). Undo with undoNull. */
  playNull(): { ep: number; lo: number; hi: number } {
    const saved = { ep: this.ep, lo: this.lo, hi: this.hi };
    this.clearEp();
    this.turn = -this.turn as Color;
    this.toggleSide();
    return saved;
  }

  undoNull(saved: { ep: number; lo: number; hi: number }): void {
    this.turn = -this.turn as Color;
    this.ep = saved.ep;
    this.lo = saved.lo;
    this.hi = saved.hi;
  }

  legalMoves(): Move[] {
    return this.pseudoMoves().filter((m) => {
      if (!this.play(m)) return false;
      this.undo();
      return true;
    });
  }

  hasLegalMove(): boolean {
    return this.pseudoMoves().some((m) => {
      if (!this.play(m)) return false;
      this.undo();
      return true;
    });
  }

  isCapture(move: Move): boolean {
    return this.board[moveTo(move)] !== 0 || moveFlag(move) === FLAG_EP;
  }

  /** Neither side has the pieces to ever give mate. */
  isInsufficientMaterial(): boolean {
    let knights = 0;
    const bishopShades = new Set<number>();
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) continue;
      const type = Math.abs(this.board[sq]);
      if (type === 0 || type === KING) continue;
      if (type === KNIGHT) knights++;
      else if (type === BISHOP) bishopShades.add(((sq >> 4) + sq) & 1);
      else return false;
    }
    if (knights === 0) return bishopShades.size <= 1;
    return knights === 1 && bishopShades.size === 0;
  }
}

export function squareName(sq: number): string {
  return 'abcdefgh'[sq & 7] + String((sq >> 4) + 1);
}

export function parseSquare(name: string): number {
  return (Number(name[1]) - 1) * 16 + 'abcdefgh'.indexOf(name[0]);
}

/** Coordinate form used for saves and the worker, such as e2e4 or e7e8q */
export function moveToUci(move: Move): string {
  const promotion = movePromotion(move);
  return (
    squareName(moveFrom(move)) + squareName(moveTo(move)) + (promotion ? ' pnbrqk'[promotion] : '')
  );
}

/** Standard notation, such as Nbd7, exd6, O-O or e8=Q#. Call before playing the move. */
export function moveToSan(pos: Position, move: Move): string {
  const from = moveFrom(move);
  const to = moveTo(move);
  const type = Math.abs(pos.board[from]);
  const capture = pos.isCapture(move);
  let san: string;

  if (moveFlag(move) === FLAG_CASTLE) {
    san = to > from ? 'O-O' : 'O-O-O';
  } else if (type === PAWN) {
    san = (capture ? `${squareName(from)[0]}x` : '') + squareName(to);
    if (movePromotion(move)) san += `=${' PNBRQK'[movePromotion(move)]}`;
  } else {
    const rivals = pos
      .legalMoves()
      .filter((m) => moveTo(m) === to && moveFrom(m) !== from)
      .map(moveFrom)
      .filter((sq) => Math.abs(pos.board[sq]) === type);
    let which = '';
    if (rivals.length > 0) {
      const name = squareName(from);
      if (rivals.every((sq) => (sq & 7) !== (from & 7))) which = name[0];
      else if (rivals.every((sq) => sq >> 4 !== from >> 4)) which = name[1];
      else which = name;
    }
    san = ' PNBRQK'[type] + which + (capture ? 'x' : '') + squareName(to);
  }

  pos.play(move);
  if (pos.inCheck()) san += pos.hasLegalMove() ? '+' : '#';
  pos.undo();
  return san;
}
