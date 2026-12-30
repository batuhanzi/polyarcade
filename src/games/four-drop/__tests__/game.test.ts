import { describe, expect, it } from 'vitest';
import {
  CELLS,
  COLS,
  FourDropGame,
  PURPLE,
  ROWS,
  YELLOW,
  cellAt,
  columnHeight,
  restoreGame,
  winningCells,
  type Board,
} from '../game';

/** Columns are written 1-7, as on screen */
const play = (moves: string): FourDropGame => {
  const game = new FourDropGame();
  for (const c of moves) expect(game.play(Number(c) - 1), `${c} in ${moves}`).toBe(true);
  return game;
};

/** Fills the board with no four in a row for either side */
const DRAW = '121212212121343434434343565656656565777777';

function countGames(board: Board, color: number, depth: number): number {
  let count = 0;
  for (let col = 0; col < COLS; col++) {
    const row = columnHeight(board, col);
    if (row === ROWS) continue;
    const cell = cellAt(col, row);
    board[cell] = color;
    if (depth === 1) count++;
    else if (winningCells(board, cell).length === 0) count += countGames(board, -color, depth - 1);
    board[cell] = 0;
  }
  return count;
}

describe('Four Drop rules', () => {
  it('finds the known number of move sequences', () => {
    const counts = [1, 2, 3, 4, 5, 6, 7].map((d) => countGames(new Int8Array(CELLS), YELLOW, d));
    expect(counts).toEqual([7, 49, 343, 2401, 16807, 117649, 823536]);
  });

  it('finds every one of the 69 lines, and nothing that wraps around an edge', () => {
    const lines: number[][] = [];
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
          const [endCol, endRow] = [col + 3 * dc, row + 3 * dr];
          if (endCol >= COLS || endRow >= ROWS || endRow < 0) continue;
          lines.push([0, 1, 2, 3].map((i) => cellAt(col + i * dc, row + i * dr)));
        }
      }
    }
    expect(lines).toHaveLength(69);
    const isLine = new Set(lines.map((l) => [...l].sort((a, b) => a - b).join()));

    for (const line of lines) {
      const board = new Int8Array(CELLS);
      for (const cell of line) board[cell] = PURPLE;
      for (const cell of line) {
        expect(winningCells(board, cell).sort((a, b) => a - b)).toEqual([...line].sort((a, b) => a - b));
      }
    }
    // Four evenly spaced cells that are not on a line must never count
    for (const step of [1, 6, 7, 8]) {
      for (let cell = 0; cell + 3 * step < CELLS; cell++) {
        const cells = [0, 1, 2, 3].map((i) => cell + i * step);
        const board = new Int8Array(CELLS);
        for (const c of cells) board[c] = YELLOW;
        expect(winningCells(board, cell).length > 0, cells.join()).toBe(isLine.has(cells.join()));
      }
    }
  });

  it.each([
    ['a column', '1212121', YELLOW],
    ['a row', '1122334', YELLOW],
    ['a row closed from the middle', '1122443', YELLOW],
    ['a rising diagonal', '12233434474', YELLOW],
    ['a falling diagonal', '76655454414', YELLOW],
    ['a column by Purple', '12123242', PURPLE],
  ])('sees a win in %s', (_name, moves, winner) => {
    const game = play(moves);
    expect(game.outcome?.winner).toBe(winner);
    expect(game.outcome!.line).toHaveLength(4);
    expect(game.landing(6)).toBe(-1); // nothing can be played after the end
    expect(game.play(6)).toBe(false);
  });

  it('marks a line longer than four, and two lines at once', () => {
    expect([...play('112255334').outcome!.line].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
    const board = new Int8Array(CELLS);
    for (const cell of [0, 1, 2, 3, 4, 7, 14, 21]) board[cell] = YELLOW;
    expect(winningCells(board, 0).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 7, 14, 21]);
  });

  it('is a draw when the board fills up', () => {
    const game = play(DRAW);
    expect(game.history).toHaveLength(CELLS);
    expect(game.outcome).toEqual({ winner: null, line: [] });
  });

  it('refuses a full column and columns that do not exist', () => {
    const game = play('111111');
    for (const col of [0, -1, 7, 1.5, NaN]) expect(game.play(col)).toBe(false);
    expect(game.history).toHaveLength(6);
    expect(game.turn).toBe(YELLOW);
  });

  it('rebuilds any earlier position', () => {
    const game = play('4453');
    expect([...game.boardAt(0)].every((c) => c === 0)).toBe(true);
    const board = game.boardAt(3);
    expect([board[cellAt(3, 0)], board[cellAt(3, 1)], board[cellAt(4, 0)], board[cellAt(2, 0)]]).toEqual([
      YELLOW, PURPLE, YELLOW, 0,
    ]);
    expect(game.boardAt(4)).toEqual(game.board);
  });

  it('restores a saved game, finished or not', () => {
    const live = restoreGame({ v: 1, level: 4, color: PURPLE, moves: [3, 3, 2] })!;
    expect(live).toMatchObject({ level: 4, color: PURPLE });
    expect(live.game.moves).toEqual([3, 3, 2]);
    expect(live.earlier).toBeNull();
    expect(restoreGame({ v: 1, level: 4, color: PURPLE, moves: [3], match: [-1] })!.earlier).toEqual([-1]);
    const over = restoreGame({ v: 1, level: 1, color: YELLOW, moves: [0, 1, 0, 1, 0, 1, 0] })!;
    expect(over.game.outcome?.winner).toBe(YELLOW);
  });

  it.each([
    ['nothing', null],
    ['text', 'x'],
    ['another version', { v: 2, level: 1, color: 1, moves: [] }],
    ['an unknown level', { v: 1, level: 6, color: 1, moves: [] }],
    ['an unknown colour', { v: 1, level: 1, color: 0, moves: [] }],
    ['no moves', { v: 1, level: 1, color: 1 }],
    ['a column that does not exist', { v: 1, level: 1, color: 1, moves: [7] }],
    ['a move as text', { v: 1, level: 1, color: 1, moves: ['3'] }],
    ['a match that is already over', { v: 1, level: 1, color: 1, moves: [], match: [1, 1] }],
    ['an overfull column', { v: 1, level: 1, color: 1, moves: [0, 0, 0, 0, 0, 0, 0] }],
    ['moves after the end', { v: 1, level: 1, color: 1, moves: [0, 1, 0, 1, 0, 1, 0, 1] }],
  ])('rejects a save with %s', (_name, raw) => {
    expect(restoreGame(raw)).toBeNull();
  });
});
