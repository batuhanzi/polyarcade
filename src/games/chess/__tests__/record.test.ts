import { describe, expect, it } from 'vitest';
import { ChessGame, restoreGame } from '../game';
import { recordNote, restoreRecord } from '../record';
import { BLACK, WHITE, moveToUci } from '../rules';

const play = (moves: string): ChessGame => {
  const game = new ChessGame();
  for (const uci of moves.split(' ')) expect(game.play(uci), uci).not.toBeNull();
  return game;
};

const facts = (game: ChessGame) => ({
  moves: game.history.map((m) => m.uci),
  board: [...game.position.board],
  turn: game.turn,
  key: game.position.key,
  halfmove: game.position.halfmove,
  legal: game.legalMoves().map(moveToUci).sort(),
  outcome: game.outcome,
});

describe('Chess take back', () => {
  // Castling, en passant and promotion among them
  const LINE =
    'e2e4 a7a6 e4e5 d7d5 e5d6 c7d6 g1f3 g8f6 f1e2 h7h5 e1g1 h5h4 g2g3 h4g3 h2h3 g3f2 g1h1 b8c6 d1e1 f2e1n';

  it.each([
    ['White', WHITE],
    ['Black', BLACK],
  ])('goes back to the first move of %s exactly as the game was', (_name, color) => {
    const all = LINE.split(' ');
    for (const start of [all.length, all.length - 1]) {
      const game = play(all.slice(0, start).join(' '));
      while (game.takeBack(color)) {
        const left = game.history.length;
        expect(game.turn).toBe(color);
        expect(facts(game)).toEqual(facts(left ? play(all.slice(0, left).join(' ')) : new ChessGame()));
      }
      expect(game.history.length).toBe(color === WHITE ? 0 : 1);
    }
  });

  it('counts repetitions and the fifty moves again from the position it returns to', () => {
    const game = play('g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8');
    expect(game.outcome?.reason).toBe('repetition');
    game.takeBack(WHITE);
    expect(game.outcome).toBeNull();
    expect(game.position.halfmove).toBe(6);
    game.play('b1c3');
    expect(game.play('f6g8')).not.toBeNull();
    expect(game.outcome).toBeNull();
    game.takeBack(WHITE);
    game.play('f3g1');
    game.play('f6g8');
    expect(game.outcome?.reason).toBe('repetition');
  });

  it('reopens a game that ended, by checkmate or by resigning', () => {
    const mate = play('e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7');
    mate.takeBack(WHITE);
    expect(mate.outcome).toBeNull();
    expect(mate.history.length).toBe(6);
    const given = play('e2e4 e7e5 g1f3');
    expect(given.resign(WHITE)).toBe(true);
    expect(given.legalMoves()).toEqual([]);
    given.takeBack(WHITE);
    expect(given.outcome).toBeNull();
    expect(given.play('g1f3')).not.toBeNull();
  });
});

describe('Chess resigning and saved games', () => {
  it('can only resign a game that has begun and is not over', () => {
    expect(new ChessGame().resign(WHITE)).toBe(false);
    expect(play('e2e4').resign(BLACK)).toBe(false);
    expect(play('f2f3 e7e5 g2g4 d8h4').resign(BLACK)).toBe(false);
    const game = play('e2e4 e7e5');
    expect(game.resign(BLACK)).toBe(true);
    expect(game.outcome).toEqual({ winner: WHITE, reason: 'resign' });
  });

  it('keeps the practice mark and the resignation, and ignores damaged ones', () => {
    const base = { v: 1, level: 2, color: 1, moves: ['e2e4', 'e7e5'] };
    expect(restoreGame(base)).toMatchObject({ practice: false, game: { outcome: null } });
    const full = restoreGame({ ...base, practice: true, resigned: true })!;
    expect(full.practice).toBe(true);
    expect(full.game.outcome).toEqual({ winner: BLACK, reason: 'resign' });
    const odd = restoreGame({ ...base, practice: 'yes', resigned: 1 })!;
    expect(odd).toMatchObject({ practice: false, game: { outcome: null } });
    expect(restoreGame({ ...base, moves: [], resigned: true })!.game.outcome).toBeNull();
    expect(restoreGame({ v: 1, record: [[1, 0, 0]] })).toBeNull();
  });
});

describe('Chess record', () => {
  const none = [0, 0, 0];

  it('reads saves without a record and drops only damaged entries', () => {
    const empty = [none, none, none, none, none];
    for (const raw of [null, 'x', {}, { record: 7 }, { v: 1, level: 3, color: 1, moves: [] }]) {
      expect(restoreRecord(raw)).toEqual(empty);
    }
    expect(restoreRecord({ record: [[1, 2, 3], [1, -1, 0], [1.5, 0, 0], ['1', 0, 0]] })).toEqual([
      [1, 2, 3],
      none,
      none,
      none,
      none,
    ]);
  });

  it('describes a level in words, and says nothing about one never played', () => {
    expect(recordNote([3, 1, 2])).toBe('3 won · 1 drawn · 2 lost');
    expect(recordNote([0, 0, 2])).toBe('2 lost');
    expect(recordNote([0, 0, 0])).toBeUndefined();
  });
});
