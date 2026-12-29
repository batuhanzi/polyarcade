import { describe, expect, it } from 'vitest';
import { LEVELS, chooseMove, evaluate } from '../ai';
import { ChessGame, MAX_LEVEL } from '../game';
import { Position } from '../rules';

/** Small seeded generator so results repeat */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('Chess computer player', () => {
  it('has a definition for every level', () => {
    expect(LEVELS).toHaveLength(MAX_LEVEL);
  });

  it('scores mirrored positions the same for both sides', () => {
    const white = new Position('r2qk3/ppp5/2n5/8/4P3/8/PPP2P2/R2QKB2 w - - 0 1');
    const black = new Position('r2qkb2/ppp2p2/8/4p3/8/2N5/PPP5/R2QK3 b - - 0 1');
    expect(evaluate(white)).toBe(evaluate(black));
  });

  it('gives mate in one from level 3 up', () => {
    const moves = 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6'.split(' ');
    for (const level of [3, 4, 5]) expect(chooseMove(moves, level, seeded(1), 400)).toBe('h5f7');
  });

  it('takes a queen left hanging', () => {
    const moves = 'e2e4 e7e5 g1f3 d8g5'.split(' ');
    for (const level of [3, 4, 5]) expect(chooseMove(moves, level, seeded(2), 300)).toBe('f3g5');
  });

  it('mostly takes a free rook at the lower levels, and Casual does so more than Beginner', () => {
    // White's queen on g8 can take the unguarded rook on h7
    const moves = (
      'g1f3 g8f6 b1c3 h7h6 e2e4 d7d5 e4e5 g7g5 e5f6 h8g8 f1b5 c8d7 b5d3 b8a6 d1e2 a6b4 e1g1 d8b8 ' +
      'f1e1 e7e6 d3h7 g8h8 a2a3 h8h7 a3b4 d7c6 b4b5 g5g4 f3e5 c6d7 e2g4 b8d8 g4g8 d7c8'
    ).split(' ');
    const taken = (level: number): number => {
      const rng = seeded(level);
      let n = 0;
      for (let i = 0; i < 30; i++) if (chooseMove(moves, level, rng) === 'g8h7') n++;
      return n;
    };
    const casual = taken(2);
    expect(casual).toBeGreaterThan(taken(1));
    expect(casual).toBeGreaterThanOrEqual(24);
    expect(taken(3)).toBeGreaterThanOrEqual(27);
  }, 30_000);

  it('has no move once the game is over', () => {
    expect(chooseMove('f2f3 e7e5 g2g4 d8h4'.split(' '), 5)).toBeNull();
  });

  it('always plays legal moves, at every level', () => {
    for (const level of [1, 2, 3, 4, 5]) {
      const game = new ChessGame();
      const rng = seeded(level * 7);
      for (let ply = 0; ply < 30 && !game.outcome; ply++) {
        const uci = chooseMove(game.history.map((m) => m.uci), level, rng, 25);
        expect(uci && game.play(uci), `level ${level}, ply ${ply}`).toBeTruthy();
      }
    }
  });
});
