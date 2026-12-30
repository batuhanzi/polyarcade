import { readEarlier, type GameResult } from '../../core/board/match';

export const COLS = 7;
export const ROWS = 6;
export const CELLS = COLS * ROWS;

/** Yellow always opens */
export const YELLOW = 1;
export const PURPLE = -1;
export type Color = typeof YELLOW | typeof PURPLE;

/** Cells run left to right from the bottom row up; 0 = empty */
export type Board = Int8Array;

export const cellAt = (col: number, row: number): number => row * COLS + col;

/** Number of discs in a column, which is also the row the next one lands in */
export function columnHeight(board: Board, col: number): number {
  let row = 0;
  while (row < ROWS && board[cellAt(col, row)] !== 0) row++;
  return row;
}

/** Every line of four or more through a cell, as one list of cells. Empty if there is none. */
export function winningCells(board: Board, cell: number): number[] {
  const color = board[cell];
  const col = cell % COLS;
  const row = Math.floor(cell / COLS);
  const cells = new Set<number>();
  for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const line = [cell];
    for (const dir of [1, -1]) {
      let c = col + dc * dir;
      let r = row + dr * dir;
      while (c >= 0 && c < COLS && r >= 0 && r < ROWS && board[cellAt(c, r)] === color) {
        line.push(cellAt(c, r));
        c += dc * dir;
        r += dr * dir;
      }
    }
    if (line.length >= 4) line.forEach((x) => cells.add(x));
  }
  return [...cells];
}

export interface Outcome {
  /** null = draw */
  winner: Color | null;
  /** Cells of the winning line */
  line: readonly number[];
}

/** One game from the empty board: the discs dropped and the result. */
export class FourDropGame {
  readonly board: Board = new Int8Array(CELLS);
  /** Cell of each disc, in the order played */
  readonly history: number[] = [];
  outcome: Outcome | null = null;

  get turn(): Color {
    return this.history.length % 2 === 0 ? YELLOW : PURPLE;
  }

  /** The game as column numbers from 0 */
  get moves(): number[] {
    return this.history.map((cell) => cell % COLS);
  }

  /** Cell where a disc dropped now would land, or -1 if it cannot be played */
  landing(col: number): number {
    if (this.outcome || !Number.isInteger(col) || col < 0 || col >= COLS) return -1;
    const row = columnHeight(this.board, col);
    return row < ROWS ? cellAt(col, row) : -1;
  }

  /** Board after `ply` discs */
  boardAt(ply: number): Board {
    const board = new Int8Array(CELLS);
    for (let i = 0; i < ply; i++) board[this.history[i]] = i % 2 === 0 ? YELLOW : PURPLE;
    return board;
  }

  /** Drops a disc. Returns false if that is not possible. */
  play(col: number): boolean {
    const cell = this.landing(col);
    if (cell < 0) return false;
    const color = this.turn;
    this.board[cell] = color;
    this.history.push(cell);
    const line = winningCells(this.board, cell);
    if (line.length > 0) this.outcome = { winner: color, line };
    else if (this.history.length === CELLS) this.outcome = { winner: null, line };
    return true;
  }
}

export const MAX_LEVEL = 5;

export interface SavedFourDrop {
  v: 1;
  level: number;
  color: Color;
  /** Column numbers from 0 */
  moves: number[];
  /** In a best of three: results of the games before this one */
  match?: GameResult[];
}

/** Rebuilds a saved game by replaying it. Returns null if any part of it is not valid. */
export function restoreGame(
  raw: unknown
): { level: number; color: Color; game: FourDropGame; earlier: GameResult[] | null } | null {
  if (!raw || typeof raw !== 'object') return null;
  const { v, level, color, moves, match } = raw as Partial<Record<keyof SavedFourDrop, unknown>>;
  if (v !== 1 || !Array.isArray(moves)) return null;
  if (color !== YELLOW && color !== PURPLE) return null;
  if (!Number.isInteger(level) || (level as number) < 1 || (level as number) > MAX_LEVEL) return null;
  const earlier = readEarlier(match);
  if (earlier === undefined) return null;
  const game = new FourDropGame();
  for (const col of moves as unknown[]) {
    if (typeof col !== 'number' || !game.play(col)) return null;
  }
  return { level: level as number, color, game, earlier };
}
