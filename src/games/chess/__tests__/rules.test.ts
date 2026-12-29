import { describe, expect, it } from 'vitest';
import { ChessGame, restoreGame } from '../game';
import { Position, WHITE, moveToSan, moveToUci } from '../rules';

function perft(pos: Position, depth: number): number {
  let nodes = 0;
  for (const m of pos.pseudoMoves()) {
    if (!pos.play(m)) continue;
    nodes += depth === 1 ? 1 : perft(pos, depth - 1);
    pos.undo();
  }
  return nodes;
}

const play = (moves: string): ChessGame => {
  const game = new ChessGame();
  for (const uci of moves.split(' ')) expect(game.play(uci), uci).not.toBeNull();
  return game;
};

describe('Chess rules', () => {
  // Published move counts; any mistake in castling, en passant, promotion or pins changes them
  it.each([
    ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', [20, 400, 8902, 197281]],
    ['castling and pins', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
    ['en passant pins', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
    ['promotions', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
    ['discovered checks', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
  ])('finds exactly the legal moves: %s', (_name, fen, counts) => {
    const pos = new Position(fen);
    counts.forEach((n, i) => expect(perft(pos, i + 1)).toBe(n));
  });

  it('restores the position and its key exactly when a move is undone', () => {
    const pos = new Position('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1');
    const board = pos.board.slice();
    const { key, castling, ep } = pos;
    for (const m of pos.legalMoves()) {
      pos.play(m);
      pos.undo();
      expect(pos.board).toEqual(board);
      expect([pos.key, pos.castling, pos.ep]).toEqual([key, castling, ep]);
    }
  });

  it('writes standard notation', () => {
    const san = (fen: string, uci: string): string => {
      const pos = new Position(fen);
      return moveToSan(pos, pos.legalMoves().find((m) => moveToUci(m) === uci)!);
    };
    expect(san('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'e1g1')).toBe('O-O');
    expect(san('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', 'e1c1')).toBe('O-O-O');
    expect(san('8/P6k/8/8/8/8/8/K7 w - - 0 1', 'a7a8q')).toBe('a8=Q');
    expect(san('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'e5d6')).toBe('exd6');
    expect(san('k7/8/8/8/8/8/8/1N3N1K w - - 0 1', 'b1d2')).toBe('Nbd2');
    expect(san('6k1/8/8/R7/8/8/8/R6K w - - 0 1', 'a1a3')).toBe('R1a3');
    expect(san('7k/6pp/8/8/8/8/8/R6K w - - 0 1', 'a1a8')).toBe('Ra8#');
  });
});

describe('Chess game results', () => {
  it('ends in checkmate with the right winner', () => {
    const game = play('e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7');
    expect(game.outcome).toEqual({ winner: WHITE, reason: 'checkmate' });
    expect(game.history.at(-1)!.san).toBe('Qxf7#');
    expect(game.legalMoves()).toHaveLength(0);
    expect(game.play('e8f7')).toBeNull();
  });

  it('draws by stalemate', () => {
    // Sam Loyd's ten-move stalemate
    const game = play(
      'e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6 c8e6'
    );
    expect(game.outcome).toEqual({ winner: null, reason: 'stalemate' });
  });

  it('draws by threefold repetition', () => {
    const shuffle = 'g1f3 g8f6 f3g1 f6g8';
    expect(play(shuffle).outcome).toBeNull();
    expect(play(`${shuffle} ${shuffle}`).outcome).toEqual({ winner: null, reason: 'repetition' });
  });

  it('knows when neither side can mate', () => {
    const insufficient = (fen: string) => new Position(fen).isInsufficientMaterial();
    expect(insufficient('4k3/8/8/8/8/8/8/4K3 w - - 0 1')).toBe(true);
    expect(insufficient('4k3/8/8/8/8/8/8/4KN2 w - - 0 1')).toBe(true);
    expect(insufficient('2b1k3/8/8/8/8/8/8/4KB2 w - - 0 1')).toBe(true);
    expect(insufficient('4kb2/8/8/8/8/8/8/4KB2 w - - 0 1')).toBe(false);
    expect(insufficient('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1')).toBe(false);
    expect(insufficient('4kn2/8/8/8/8/8/8/4KN2 w - - 0 1')).toBe(false);
  });

  it('reports what an en passant capture took', () => {
    const game = play('e2e4 a7a6 e4e5 d7d5 e5d6');
    expect(game.history.at(-1)).toMatchObject({ san: 'exd6', captured: -1 });
  });

  it('restores a saved game and rejects damaged ones', () => {
    const good = { v: 1, level: 3, color: -1, moves: ['e2e4', 'e7e5'] };
    const restored = restoreGame(JSON.parse(JSON.stringify(good)))!;
    expect(restored.game.history.map((m) => m.san)).toEqual(['e4', 'e5']);
    expect(restored).toMatchObject({ level: 3, color: -1 });
    for (const bad of [
      null,
      {},
      { ...good, v: 2 },
      { ...good, level: 9 },
      { ...good, color: 0 },
      { ...good, moves: 'e2e4' },
      { ...good, moves: ['e2e5'] },
      { ...good, moves: [7] },
    ]) {
      expect(restoreGame(bad)).toBeNull();
    }
  });
});
