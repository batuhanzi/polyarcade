/** Reversi rules on a 10×10 array: the playing area is rows and columns 1-8, the rim is EDGE. */
export const BLACK = 1;
export const WHITE = -1;
export type Color = typeof BLACK | typeof WHITE;

const EDGE = 2;
export const DIRECTIONS = [-11, -10, -9, -1, 1, 9, 10, 11] as const;

/** The 64 playable squares, a1 (top left) to h8 */
export const SQUARES: readonly number[] = Array.from(
  { length: 64 },
  (_, i) => (Math.floor(i / 8) + 1) * 10 + (i % 8) + 1
);

export const squareName = (sq: number): string => 'abcdefgh'[(sq % 10) - 1] + Math.floor(sq / 10);

/** Square for a name such as "d3", or 0 if there is none. */
export function squareFrom(name: string): number {
  return /^[a-h][1-8]$/.test(name) ? Number(name[1]) * 10 + 'abcdefgh'.indexOf(name[0]) + 1 : 0;
}

// Two random numbers per square and colour identify a position for the computer's memory
let seed = 0x2545f491;
const random32 = (): number => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed | 0;
};
const KEY_LO = Int32Array.from({ length: 300 }, random32);
const KEY_HI = Int32Array.from({ length: 300 }, random32);
const TURN_LO = random32();
const TURN_HI = random32();

export class Position {
  readonly board = new Int8Array(100).fill(EDGE);
  turn: Color = BLACK;
  /** Black discs minus white discs */
  balance = 0;
  empties = 64;
  lo = 0;
  hi = 0;
  /** Flipped squares of every move so far, each group followed by its size and the move */
  private readonly stack: number[] = [];

  constructor() {
    for (const sq of SQUARES) this.board[sq] = 0;
    for (const [name, color] of [['d4', WHITE], ['e5', WHITE], ['e4', BLACK], ['d5', BLACK]] as const) {
      this.set(squareFrom(name), color);
    }
  }

  private set(sq: number, color: Color): void {
    this.board[sq] = color;
    this.balance += color;
    this.empties--;
    this.toggleKey(sq, color);
  }

  private toggleKey(sq: number, color: number): void {
    this.lo ^= KEY_LO[sq + (color + 1) * 100];
    this.hi ^= KEY_HI[sq + (color + 1) * 100];
  }

  isLegal(sq: number, color: Color = this.turn): boolean {
    const { board } = this;
    if (board[sq] !== 0) return false;
    for (const d of DIRECTIONS) {
      let at = sq + d;
      if (board[at] !== -color) continue;
      do at += d;
      while (board[at] === -color);
      if (board[at] === color) return true;
    }
    return false;
  }

  legalMoves(color: Color = this.turn): number[] {
    return SQUARES.filter((sq) => this.isLegal(sq, color));
  }

  /** Places a disc and flips. Returns how many discs flipped; 0 means illegal, nothing changed. */
  play(sq: number): number {
    const { board, turn, stack } = this;
    if (board[sq] !== 0) return 0;
    let count = 0;
    for (let i = 0; i < 8; i++) {
      const d = DIRECTIONS[i];
      let at = sq + d;
      if (board[at] !== -turn) continue;
      do at += d;
      while (board[at] === -turn);
      if (board[at] !== turn) continue;
      for (at -= d; at !== sq; at -= d) {
        board[at] = turn;
        this.toggleKey(at, turn);
        this.toggleKey(at, -turn);
        stack.push(at);
        count++;
      }
    }
    if (count === 0) return 0;
    stack.push(count, sq);
    this.balance += turn * 2 * count;
    this.set(sq, turn);
    this.pass();
    return count;
  }

  undo(): void {
    const { board, stack } = this;
    this.pass();
    const { turn } = this;
    const sq = stack.pop()!;
    const count = stack.pop()!;
    for (let i = 0; i < count; i++) {
      const at = stack.pop()!;
      board[at] = -turn;
      this.toggleKey(at, turn);
      this.toggleKey(at, -turn);
    }
    board[sq] = 0;
    this.toggleKey(sq, turn);
    this.balance -= turn * (2 * count + 1);
    this.empties++;
  }

  /** Hands the turn over; doing it twice changes nothing. */
  pass(): void {
    this.turn = -this.turn as Color;
    this.lo ^= TURN_LO;
    this.hi ^= TURN_HI;
  }
}

export function countDiscs(board: Int8Array): { black: number; white: number } {
  let black = 0;
  let white = 0;
  for (const sq of SQUARES) {
    if (board[sq] === BLACK) black++;
    else if (board[sq] === WHITE) white++;
  }
  return { black, white };
}
