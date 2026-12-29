import { describe, expect, it } from 'vitest';
import { LEVELS, Search, chooseMove, evaluate } from '../ai';
import { MAX_LEVEL, ReversiGame, replay } from '../game';
import { BLACK, Position, SQUARES, WHITE, squareFrom, squareName } from '../rules';

/** Small seeded generator so results repeat */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function randomGame(rng: () => number, emptiesLeft: number): ReversiGame {
  for (;;) {
    const game = new ReversiGame();
    while (game.outcome === null && game.position.empties > emptiesLeft) {
      const legal = game.legalMoves();
      game.play(squareName(legal[Math.floor(rng() * legal.length)]));
    }
    if (game.outcome === null && game.legalMoves().length > 1) return game;
  }
}

/** Plain search without any shortcuts: final disc difference for the side to move */
function bruteForce(pos: Position, passed = false): number {
  const moves = pos.legalMoves();
  if (moves.length === 0) {
    if (passed) return pos.balance * pos.turn;
    pos.pass();
    const score = -bruteForce(pos, true);
    pos.pass();
    return score;
  }
  let best = -Infinity;
  for (const sq of moves) {
    pos.play(sq);
    best = Math.max(best, -bruteForce(pos));
    pos.undo();
  }
  return best;
}

describe('Reversi computer player', () => {
  it('has a definition for every level', () => {
    expect(LEVELS).toHaveLength(MAX_LEVEL);
  });

  it('scores a position the same with the colours swapped', () => {
    const { position: a } = replay('f5 d6 c5 b4 b5 f4 a3 g5 d3 c3 g6 e3'.split(' '))!;
    const b = new Position();
    for (const sq of SQUARES) b.board[sq] = -a.board[sq];
    b.balance = -a.balance;
    b.empties = a.empties;
    b.turn = a.turn === BLACK ? WHITE : BLACK;
    expect(evaluate(b)).toBe(evaluate(a));
  });

  it('always plays legal moves, at every level', () => {
    for (const level of [1, 2, 3, 4, 5]) {
      const game = new ReversiGame();
      const rng = seeded(level * 7);
      while (game.outcome === null) {
        const name = chooseMove(game.moves(), level, rng, 15);
        expect(name && game.play(name), `level ${level}, ply ${game.history.length}`).toBe(true);
      }
      expect(chooseMove(game.moves(), level, rng, 15)).toBeNull();
    }
  });

  it('plays an ending perfectly at the strong levels', () => {
    const rng = seeded(5);
    for (let n = 0; n < 12; n++) {
      const game = randomGame(rng, 7);
      const pos = game.position;
      const best = bruteForce(pos);
      const search = new Search(pos, Infinity);
      const scores = game.legalMoves().map((sq) => search.scoreRootMove(sq, pos.empties, -Infinity));
      expect(Math.max(...scores)).toBe(best * 10_000);
      for (const level of [4, 5]) {
        const name = chooseMove(game.moves(), level, rng, 5000)!;
        pos.play(squareFrom(name));
        expect(-bruteForce(pos), `game ${n}, level ${level}`).toBe(best);
        pos.undo();
      }
    }
  });

  it('takes the move that wins on the spot', () => {
    const moves = 'f5 f6 d3 e3 f3 f4 g7 f7'.split(' ');
    for (const level of [4, 5]) expect(chooseMove(moves, level, seeded(1), 300)).toBe('f8');
  });

  it('takes a corner that is there for the taking', () => {
    const moves = 'f5 d6 c4 b3 d7 e6 b4 g4 c5 e3 a2 a4 a3'.split(' ');
    for (const level of [2, 3, 4, 5]) expect(chooseMove(moves, level, seeded(3), 300)).toBe('a1');
  });

  it('does not always start the same way', () => {
    for (const level of [1, 2, 3, 4, 5]) {
      const rng = seeded(level * 31);
      const lines = new Set<string>();
      for (let n = 0; n < 12; n++) {
        const moves: string[] = [];
        for (let ply = 0; ply < 4; ply++) moves.push(chooseMove(moves, level, rng, 40)!);
        lines.add(moves.join(' '));
      }
      expect(lines.size, `level ${level}`).toBeGreaterThan(5);
    }
  });
});
