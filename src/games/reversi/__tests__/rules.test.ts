import { describe, expect, it } from 'vitest';
import { PASS, ReversiGame, replay, restoreGame } from '../game';
import { BLACK, Position, SQUARES, WHITE, countDiscs, squareFrom, squareName } from '../rules';

/** Counts all lines of play `depth` plies deep; a pass is a ply */
function perft(pos: Position, depth: number, passed = false): number {
  if (depth === 0) return 1;
  const moves = pos.legalMoves();
  if (moves.length === 0) {
    if (passed) return 1;
    pos.pass();
    const n = perft(pos, depth - 1, true);
    pos.pass();
    return n;
  }
  let n = 0;
  for (const sq of moves) {
    pos.play(sq);
    n += perft(pos, depth - 1);
    pos.undo();
  }
  return n;
}

const play = (line: string): ReversiGame => replay(line.split(' '))!;

/** Black takes every white disc on the ninth move */
const WIPEOUT = 'f5 f6 d3 e3 f3 f4 g7 f7 f8';

describe('Reversi rules', () => {
  it('names squares from a1 at the top left to h8', () => {
    expect(squareName(SQUARES[0])).toBe('a1');
    expect(squareName(SQUARES[7])).toBe('h1');
    expect(squareName(SQUARES[63])).toBe('h8');
    for (const sq of SQUARES) expect(squareFrom(squareName(sq))).toBe(sq);
    for (const bad of ['', 'i1', 'a9', 'a0', 'd33', PASS]) expect(squareFrom(bad)).toBe(0);
  });

  it('opens with d3, c4, f5 and e6 for Black', () => {
    expect(new Position().legalMoves().map(squareName)).toEqual(['d3', 'c4', 'f5', 'e6']);
  });

  it('counts the known number of lines from the start', () => {
    const counts = [1, 2, 3, 4, 5, 6, 7].map((depth) => perft(new Position(), depth));
    expect(counts).toEqual([4, 12, 56, 244, 1396, 8200, 55092]);
  });

  it('flips in all eight directions, and undo restores everything', () => {
    const pos = new Position();
    for (const sq of SQUARES) pos.board[sq] = 0;
    const d4 = squareFrom('d4');
    const flips: number[] = [];
    // A run of two white discs closed by a black one, each way out of d4
    for (const d of [-11, -10, -9, -1, 1, 9, 10, 11]) {
      flips.push(d4 + d, d4 + d * 2);
      pos.board[d4 + d] = WHITE;
      pos.board[d4 + d * 2] = WHITE;
      pos.board[d4 + d * 3] = BLACK;
    }
    const before = { board: pos.board.slice(), lo: pos.lo, hi: pos.hi, balance: pos.balance };
    expect(pos.play(d4)).toBe(16);
    expect(flips.every((sq) => pos.board[sq] === BLACK)).toBe(true);
    expect(pos.turn).toBe(WHITE);
    pos.undo();
    expect({ board: pos.board, lo: pos.lo, hi: pos.hi, balance: pos.balance }).toEqual(before);
    expect(pos.turn).toBe(BLACK);
  });

  it('does not flip a run that ends at the rim or an empty square', () => {
    const pos = new Position();
    for (const sq of SQUARES) pos.board[sq] = 0;
    pos.board[squareFrom('b1')] = WHITE;
    pos.board[squareFrom('a1')] = WHITE;
    pos.board[squareFrom('d1')] = WHITE;
    expect(pos.play(squareFrom('c1'))).toBe(0);
    expect(pos.board[squareFrom('c1')]).toBe(0);
  });

  it('keeps the disc count and position keys right through a whole game', () => {
    const game = new ReversiGame();
    const pos = game.position;
    for (let n = 0; game.outcome === null; n++) {
      game.play(squareName(game.legalMoves()[(n * 7) % game.legalMoves().length]));
      const { black, white } = countDiscs(pos.board);
      expect(pos.balance).toBe(black - white);
      expect(pos.empties).toBe(64 - black - white);
    }
    expect(replay(game.moves())!.position.lo).toBe(pos.lo);
  });
});

describe('Reversi game', () => {
  it('passes by itself when a player has no move', () => {
    const game = play('e6 f4 c3 e7 f7 g7 e8 c6 g8 b2 h7');
    expect(game.history).toHaveLength(12);
    expect(game.history[11]).toMatchObject({ label: PASS, sq: 0, color: WHITE });
    expect(game.turn).toBe(BLACK);
    expect(game.legalMoves().length).toBeGreaterThan(0);
    expect(game.boardAt(12)).toEqual(game.boardAt(11));
    expect(game.moves()).toHaveLength(11);
  });

  it('ends early when neither side can move', () => {
    const game = play(WIPEOUT);
    expect(game.outcome).toBe(BLACK);
    expect(game.history.at(-1)!.label).toBe('f8');
    expect(countDiscs(game.position.board)).toEqual({ black: 13, white: 0 });
    expect(game.legalMoves()).toHaveLength(0);
    expect(game.play('a1')).toBe(false);
  });

  it('ends a full board level at 32 discs each as a draw', () => {
    const game = play(
      'f5 d6 c5 b4 b5 f4 a3 g5 d3 c3 g6 e3 d7 h7 f3 a5 g3 g2 h6 h5 b3 e6 g4 b2 c1 h4 h3 h2 g1 f2 ' +
        'b6 d8 f6 c7 c6 b1 a7 f7 h1 e2 h8 b7 a1 e7 d2 d1 f8 g8 b8 c4 c2 g7 c8 e1 a2 a6 e8 a4 f1 a8'
    );
    expect(game.outcome).toBe(0);
    expect(countDiscs(game.position.board)).toEqual({ black: 32, white: 32 });
  });

  it('knows which discs a move turned over', () => {
    const game = play('d3 c3');
    expect(game.flippedBy(1).map(squareName)).toEqual(['d4']);
    expect(game.flippedBy(2).map(squareName)).toEqual(['d4']);
  });

  it('restores a saved game, and rejects a damaged one', () => {
    const good = { v: 1, level: 3, color: WHITE, moves: WIPEOUT.split(' ') };
    expect(restoreGame(good)).toMatchObject({ level: 3, color: WHITE, game: { outcome: BLACK } });
    expect(restoreGame(good)!.earlier).toBeNull();
    expect(restoreGame({ ...good, match: [1, 0] })!.earlier).toEqual([1, 0]);
    expect(restoreGame({ ...good, moves: [] })!.game.history).toHaveLength(0);
    for (const bad of [
      null,
      'x',
      {},
      { ...good, v: 2 },
      { ...good, level: 0 },
      { ...good, level: 6 },
      { ...good, level: 2.5 },
      { ...good, color: 0 },
      { ...good, match: [1, 1] },
      { ...good, moves: 'd3' },
      { ...good, moves: ['a1'] },
      { ...good, moves: ['d3', 7] },
      { ...good, moves: [...good.moves, 'a1'] },
    ]) {
      expect(restoreGame(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('knows what a move would turn over, without playing it', () => {
    const game = play('f5 f6 d3 e3 f3 f4 g7');
    const { lo, hi } = game.position;
    for (const sq of game.legalMoves()) {
      const after = play('f5 f6 d3 e3 f3 f4 g7');
      after.play(squareName(sq));
      expect(game.wouldFlip(sq)).toEqual(after.flippedBy(8));
    }
    expect(game.wouldFlip(squareFrom('a1'))).toEqual([]);
    expect(game.wouldFlip(squareFrom('f5'))).toEqual([]);
    expect([game.position.lo, game.position.hi]).toEqual([lo, hi]);
  });
});
