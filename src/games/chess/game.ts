import {
  BLACK,
  Position,
  WHITE,
  moveFrom,
  moveTo,
  moveToSan,
  moveToUci,
  type Color,
  type Move,
} from './rules';

export type EndReason = 'checkmate' | 'resign' | 'stalemate' | 'material' | 'repetition' | 'fifty';

export interface Outcome {
  /** null = draw */
  winner: Color | null;
  reason: EndReason;
}

export interface PlayedMove {
  uci: string;
  san: string;
  from: number;
  to: number;
  /** Signed piece that was captured, or 0 */
  captured: number;
  isCheck: boolean;
  /** Board after the move */
  board: Int8Array;
}

const START_BOARD = new Position().board.slice();

/** One game from the start position: move history, notation and result. */
export class ChessGame {
  readonly position = new Position();
  readonly history: PlayedMove[] = [];
  private readonly keys: number[] = [this.position.key];
  private legal: Move[] = this.position.legalMoves();
  outcome: Outcome | null = null;

  get turn(): Color {
    return this.position.turn;
  }

  legalMoves(): readonly Move[] {
    return this.outcome ? [] : this.legal;
  }

  /** Board after `ply` half-moves; 0 is the start position. */
  boardAt(ply: number): Int8Array {
    return ply === 0 ? START_BOARD : this.history[ply - 1].board;
  }

  /** Plays a move in coordinate form. Returns null if it is not legal. */
  play(uci: string): PlayedMove | null {
    const move = this.legalMoves().find((m) => moveToUci(m) === uci);
    if (move === undefined) return null;
    const pos = this.position;
    const san = moveToSan(pos, move);
    const to = moveTo(move);
    let captured = pos.board[to];
    if (captured === 0 && pos.isCapture(move)) captured = -pos.turn; // en passant takes a pawn
    pos.play(move);

    const played: PlayedMove = {
      uci,
      san,
      from: moveFrom(move),
      to,
      captured,
      isCheck: pos.inCheck(),
      board: pos.board.slice(),
    };
    this.history.push(played);
    this.keys.push(pos.key);
    this.legal = pos.legalMoves();
    this.outcome = this.findOutcome();
    return played;
  }

  /** How many moves this side has played */
  movesBy(color: Color): number {
    return (this.history.length + (color === WHITE ? 1 : 0)) >> 1;
  }

  /** Undoes this side's last move and any reply to it. Returns false if there is none. */
  takeBack(color: Color): boolean {
    if (this.movesBy(color) === 0) return false;
    const count = this.turn === color ? 2 : 1;
    for (let i = 0; i < count; i++) {
      this.position.undo();
      this.history.pop();
      this.keys.pop();
    }
    this.legal = this.position.legalMoves();
    this.outcome = null;
    return true;
  }

  /** Only a game this side has begun, and that is not over, can be resigned. */
  resign(color: Color): boolean {
    if (this.outcome || this.movesBy(color) === 0) return false;
    this.outcome = { winner: -color as Color, reason: 'resign' };
    return true;
  }

  private findOutcome(): Outcome | null {
    const pos = this.position;
    if (this.legal.length === 0) {
      return pos.inCheck()
        ? { winner: pos.turn === WHITE ? BLACK : WHITE, reason: 'checkmate' }
        : { winner: null, reason: 'stalemate' };
    }
    if (pos.isInsufficientMaterial()) return { winner: null, reason: 'material' };
    if (this.keys.filter((k) => k === pos.key).length >= 3) {
      return { winner: null, reason: 'repetition' };
    }
    if (pos.halfmove >= 100) return { winner: null, reason: 'fifty' };
    return null;
  }
}

export const MAX_LEVEL = 5;

export interface SavedChess {
  v: 1;
  level: number;
  color: Color;
  moves: string[];
  resigned?: true;
  /** A move was taken back, so the result does not count */
  practice?: true;
}

/** Rebuilds a saved game by replaying it. Returns null if any part of it is not valid. */
export function restoreGame(
  raw: unknown
): { level: number; color: Color; game: ChessGame; practice: boolean } | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<Record<keyof SavedChess, unknown>>;
  if (s.v !== 1 || !Array.isArray(s.moves)) return null;
  if (s.color !== WHITE && s.color !== BLACK) return null;
  if (!Number.isInteger(s.level) || (s.level as number) < 1 || (s.level as number) > MAX_LEVEL) {
    return null;
  }
  const color = s.color as Color;
  const game = new ChessGame();
  for (const uci of s.moves as unknown[]) {
    if (typeof uci !== 'string' || !game.play(uci)) return null;
  }
  if (s.resigned === true) game.resign(color);
  return { level: s.level as number, color, game, practice: s.practice === true };
}
