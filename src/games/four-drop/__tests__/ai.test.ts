import { describe, expect, it } from 'vitest';
import { LEVELS, chooseColumn } from '../ai';
import { COLS, FourDropGame, MAX_LEVEL, cellAt, columnHeight, winningCells } from '../game';

/** Small seeded generator so results repeat */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Columns are written 1-7, as on screen */
const cols = (moves: string): number[] => [...moves].map((c) => Number(c) - 1);
const replay = (moves: readonly number[]): FourDropGame => {
  const game = new FourDropGame();
  for (const col of moves) if (!game.play(col)) throw new Error('bad test position');
  return game;
};

/** Columns that complete a line for `color` right now, found with the rules, not the engine */
function winsNow(game: FourDropGame, color: number): number[] {
  return Array.from({ length: COLS }, (_, col) => col).filter((col) => {
    const row = columnHeight(game.board, col);
    if (game.landing(col) < 0) return false;
    const board = game.board.slice();
    board[cellAt(col, row)] = color;
    return winningCells(board, cellAt(col, row)).length > 0;
  });
}

describe('Four Drop computer player', () => {
  it('has a definition for every level', () => {
    expect(LEVELS).toHaveLength(MAX_LEVEL);
  });

  it('takes every win from level 2 and blocks every loss from level 3, in random positions', () => {
    const rng = seeded(11);
    let wins = 0;
    let blocks = 0;
    while (wins < 150 || blocks < 150) {
      const game = new FourDropGame();
      while (!game.outcome) {
        const mine = winsNow(game, game.turn);
        const theirs = winsNow(game, -game.turn);
        if (mine.length > 0) {
          wins++;
          for (const level of [2, 3, 4, 5]) {
            expect(mine, `${game.moves}`).toContain(chooseColumn(game.moves, level, rng, 50));
          }
        } else if (theirs.length > 0) {
          blocks++;
          for (const level of [3, 4, 5]) {
            expect(theirs, `${game.moves}`).toContain(chooseColumn(game.moves, level, rng, 50));
          }
        }
        while (!game.play(Math.floor(rng() * COLS)));
      }
    }
  });

  it('level 1 sometimes misses both a win and a block', () => {
    const rng = seeded(5);
    const picks = (moves: string) =>
      Array.from({ length: 60 }, () => chooseColumn(cols(moves), 1, rng));
    for (const moves of ['121212', '12121']) {
      const right = picks(moves).filter((c) => c === 0).length;
      expect(right).toBeGreaterThan(20);
      expect(right).toBeLessThan(60);
    }
  });

  it('makes an open row of three when that wins by force', () => {
    // Yellow has 3 and 4 on the bottom row; 2 or 5 then threatens both ends
    for (const level of [4, 5]) {
      const pick = chooseColumn(cols('3344'), level, seeded(3), 400)!;
      expect([1, 4]).toContain(pick);
      const game = replay([...cols('3344'), pick]);
      expect(winsNow(game, 1)).toHaveLength(2);
    }
  });

  it('stops an open row of three in time', () => {
    // Purple must answer at one end or the other before Yellow has three
    for (const level of [3, 4, 5]) {
      expect([1, 4]).toContain(chooseColumn(cols('334'), level, seeded(4), 400));
    }
  });

  it('solves published late positions exactly', () => {
    // From Pascal Pons's solver test set: Yellow wins only with the very last disc
    const line = cols('7422341735647741166133573473242566');
    const game = replay(line);
    while (!game.outcome) game.play(chooseColumn(game.moves, 5, seeded(1), 1000)!);
    expect(game.outcome.winner).toBe(1);
    expect(game.history).toHaveLength(41);
  });

  it('has no move once the game is over', () => {
    expect(chooseColumn(cols('1212121'), 5)).toBeNull();
  });

  it('always plays legal moves, at every level', () => {
    for (const level of [1, 2, 3, 4, 5]) {
      for (let round = 0; round < 3; round++) {
        const rng = seeded(level * 7 + round);
        const game = new FourDropGame();
        while (!game.outcome) {
          const own = chooseColumn(game.moves, level, rng, 15);
          expect(own !== null && game.landing(own) >= 0, `level ${level}: ${game.moves}`).toBe(true);
          // Now and then something random instead, to reach unusual positions
          const other = Math.floor(rng() * COLS);
          game.play(rng() < 0.3 && game.landing(other) >= 0 ? other : own!);
        }
      }
    }
  });
});
