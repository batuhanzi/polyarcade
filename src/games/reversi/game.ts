import { readEarlier, type GameResult } from '../../core/board/match';
import { BLACK, Position, SQUARES, WHITE, squareFrom, type Color } from './rules';

export const PASS = 'pass';
export const MAX_LEVEL = 5;

export interface Ply {
  /** Square name, or "pass" */
  label: string;
  /** Square played, or 0 for a pass */
  sq: number;
  color: Color;
  /** Board after the ply */
  board: Int8Array;
}

const START_BOARD = new Position().board.slice();

/** One game from the start position. Black plays the odd plies, because a pass is a ply too. */
export class ReversiGame {
  readonly position = new Position();
  readonly history: Ply[] = [];
  private legal = this.position.legalMoves();
  /** null while playing; then the winner, or 0 for a draw */
  outcome: Color | 0 | null = null;

  get turn(): Color {
    return this.position.turn;
  }

  legalMoves(): readonly number[] {
    return this.legal;
  }

  /** Board after `ply` plies; 0 is the start position. */
  boardAt(ply: number): Int8Array {
    return ply === 0 ? START_BOARD : this.history[ply - 1].board;
  }

  /** Moves without the passes: a pass follows from the position, so nobody has to choose it. */
  moves(): string[] {
    return this.history.filter((p) => p.sq).map((p) => p.label);
  }

  /** Plays a square, and the opponent's pass if they have no answer. Returns false if illegal. */
  play(name: string): boolean {
    const pos = this.position;
    const sq = squareFrom(name);
    const color = pos.turn;
    if (!sq || pos.play(sq) === 0) return false;
    this.history.push({ label: name, sq, color, board: pos.board.slice() });
    this.legal = pos.legalMoves();
    if (this.legal.length > 0) return true;

    pos.pass();
    this.legal = pos.legalMoves();
    if (this.legal.length === 0) this.outcome = Math.sign(pos.balance) as Color | 0;
    else this.history.push({ label: PASS, sq: 0, color: -color as Color, board: pos.board.slice() });
    return true;
  }

  /** Squares that playing `sq` now would turn over; empty if it is not legal. */
  wouldFlip(sq: number): number[] {
    const pos = this.position;
    const before = pos.board.slice();
    if (pos.play(sq) === 0) return [];
    const flips = SQUARES.filter((s) => before[s] !== 0 && before[s] !== pos.board[s]);
    pos.undo();
    return flips;
  }

  /** Squares that ply `ply` turned over. */
  flippedBy(ply: number): number[] {
    const before = this.boardAt(ply - 1);
    const after = this.boardAt(ply);
    return SQUARES.filter((sq) => before[sq] !== 0 && before[sq] !== after[sq]);
  }
}

/** Rebuilds a game from its moves. Returns null if one of them is not legal. */
export function replay(moves: readonly unknown[]): ReversiGame | null {
  const game = new ReversiGame();
  for (const name of moves) {
    if (typeof name !== 'string' || !game.play(name)) return null;
  }
  return game;
}

export interface SavedReversi {
  v: 1;
  level: number;
  color: Color;
  moves: string[];
  /** In a best of three: results of the games before this one */
  match?: GameResult[];
}

/** Rebuilds a saved game by replaying it. Returns null if any part of it is not valid. */
export function restoreGame(
  raw: unknown
): { level: number; color: Color; game: ReversiGame; earlier: GameResult[] | null } | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<Record<keyof SavedReversi, unknown>>;
  if (s.v !== 1 || !Array.isArray(s.moves)) return null;
  if (s.color !== BLACK && s.color !== WHITE) return null;
  if (!Number.isInteger(s.level) || (s.level as number) < 1 || (s.level as number) > MAX_LEVEL) {
    return null;
  }
  const earlier = readEarlier(s.match);
  if (earlier === undefined) return null;
  const game = replay(s.moves);
  return game && { level: s.level as number, color: s.color, game, earlier };
}
