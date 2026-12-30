import { describe, expect, it } from 'vitest';
import {
  DIR_BY_KEY,
  HEX_CELL_COUNT,
  HEX_CELLS,
  HEX_DIRS,
  SLIDE_LINES,
  axialToPixel,
  createEmptyBoard,
  createInitialBoard,
  createRng,
  createUndoSnapshot,
  directionFromVector,
  getCellIndex,
  getMaxTile,
  hasAnyValidMove,
  isInBounds,
  isValidBoard,
  readRngState,
  restoreUndoSnapshot,
  slideBoard,
  spawnRandomTile,
  type HexDir,
} from '../hex-logic';

function setCells(entries: Array<[number, number, number]>): number[] {
  const board = createEmptyBoard();
  for (const [q, r, val] of entries) {
    const idx = getCellIndex(q, r);
    if (idx < 0) throw new Error(`Out of bounds coord (${q},${r})`);
    board[idx] = val;
  }
  return board;
}

describe('Hex Shift — Flat-Top Axial Engine', () => {
  it('defines exactly 19 cells in the radius-2 flat-top honeycomb', () => {
    expect(HEX_CELL_COUNT).toBe(19);
    expect(HEX_CELLS).toHaveLength(19);

    const seen = new Set<string>();
    for (const cell of HEX_CELLS) {
      expect(isInBounds(cell.q, cell.r)).toBe(true);
      expect(Math.abs(cell.q)).toBeLessThanOrEqual(2);
      expect(Math.abs(cell.r)).toBeLessThanOrEqual(2);
      expect(Math.abs(cell.q + cell.r)).toBeLessThanOrEqual(2);
      expect(getCellIndex(cell.q, cell.r)).toBe(cell.idx);
      seen.add(`${cell.q},${cell.r}`);
    }
    expect(seen.size).toBe(19);
  });

  it('maps Q W E / A S D 1:1 to the 6 flat-top pixel axes and 5 parallel lines covering all 19 cells', () => {
    expect(HEX_DIRS).toHaveLength(6);

    // Verify flat-top pixel directions match compass semantics
    const qPx = axialToPixel(DIR_BY_KEY.Q.dq, DIR_BY_KEY.Q.dr, 10);
    expect(qPx.x).toBeLessThan(0);
    expect(qPx.y).toBeLessThan(0); // NW

    const wPx = axialToPixel(DIR_BY_KEY.W.dq, DIR_BY_KEY.W.dr, 10);
    expect(wPx.x).toBeCloseTo(0);
    expect(wPx.y).toBeLessThan(0); // N

    const ePx = axialToPixel(DIR_BY_KEY.E.dq, DIR_BY_KEY.E.dr, 10);
    expect(ePx.x).toBeGreaterThan(0);
    expect(ePx.y).toBeLessThan(0); // NE

    const aPx = axialToPixel(DIR_BY_KEY.A.dq, DIR_BY_KEY.A.dr, 10);
    expect(aPx.x).toBeLessThan(0);
    expect(aPx.y).toBeGreaterThan(0); // SW

    const sPx = axialToPixel(DIR_BY_KEY.S.dq, DIR_BY_KEY.S.dr, 10);
    expect(sPx.x).toBeCloseTo(0);
    expect(sPx.y).toBeGreaterThan(0); // S

    const dPx = axialToPixel(DIR_BY_KEY.D.dq, DIR_BY_KEY.D.dr, 10);
    expect(dPx.x).toBeGreaterThan(0);
    expect(dPx.y).toBeGreaterThan(0); // SE

    // Every direction has exactly 5 parallel lines of lengths [3, 4, 5, 4, 3] covering all 19 cells once
    for (const vec of HEX_DIRS) {
      const lines = SLIDE_LINES[vec.dir];
      expect(lines).toHaveLength(5);
      const lengths = lines.map((l) => l.length).sort((a, b) => a - b);
      expect(lengths).toEqual([3, 3, 4, 4, 5]);

      const covered = new Set<number>();
      for (const line of lines) {
        for (const idx of line) covered.add(idx);
      }
      expect(covered.size).toBe(19);
    }
  });

  it('slides a center tile to the exact leading edge across all 6 axes', () => {
    const expectedEdge: Record<HexDir, [number, number]> = {
      Q: [-2, 0],
      W: [0, -2],
      E: [2, -2],
      A: [-2, 2],
      S: [0, 2],
      D: [2, 0],
    };

    for (const dir of Object.keys(expectedEdge) as HexDir[]) {
      const board = setCells([[0, 0, 8]]);
      const res = slideBoard(board, dir);
      const [eq, er] = expectedEdge[dir];

      expect(res.moved).toBe(true);
      expect(res.scoreDelta).toBe(0);
      expect(res.board[getCellIndex(eq, er)]).toBe(8);
      expect(res.board[getCellIndex(0, 0)]).toBe(0);
      expect(res.animations).toHaveLength(1);
      expect(res.animations[0]).toEqual({
        fromIdx: getCellIndex(0, 0),
        toIdx: getCellIndex(eq, er),
        value: 8,
        mergedInto: null,
      });
    }
  });

  it('enforces strict single-merge-per-slide: [2, 2, 4] -> [4, 4, 0] and [2, 2, 2, 2] -> [4, 4, 0, 0]', () => {
    // Center column q = 0 sliding North (W): line is (0,-2), (0,-1), (0,0), (0,1), (0,2)
    const boardA = setCells([
      [0, -2, 2],
      [0, -1, 2],
      [0, 0, 4],
    ]);
    const resA = slideBoard(boardA, 'W');
    expect(resA.moved).toBe(true);
    expect(resA.scoreDelta).toBe(4);
    expect(resA.board[getCellIndex(0, -2)]).toBe(4);
    expect(resA.board[getCellIndex(0, -1)]).toBe(4);
    expect(resA.board[getCellIndex(0, 0)]).toBe(0);
    expect(resA.merges).toHaveLength(1);

    // [2, 2, 2, 2] -> [4, 4, 0, 0]
    const boardB = setCells([
      [0, -2, 2],
      [0, -1, 2],
      [0, 0, 2],
      [0, 1, 2],
    ]);
    const resB = slideBoard(boardB, 'W');
    expect(resB.moved).toBe(true);
    expect(resB.scoreDelta).toBe(8);
    expect(resB.board[getCellIndex(0, -2)]).toBe(4);
    expect(resB.board[getCellIndex(0, -1)]).toBe(4);
    expect(resB.board[getCellIndex(0, 0)]).toBe(0);
    expect(resB.board[getCellIndex(0, 1)]).toBe(0);
    expect(resB.merges).toHaveLength(2);
  });

  it('rejects no-op slides with moved === false and scoreDelta === 0', () => {
    // Tile already sitting at North leading edge (0, -2), plus (0, -1) with distinct value 4
    const board = setCells([
      [0, -2, 2],
      [0, -1, 4],
    ]);
    const res = slideBoard(board, 'W');
    expect(res.moved).toBe(false);
    expect(res.scoreDelta).toBe(0);
    expect(res.board).toEqual(board);
    expect(res.merges).toHaveLength(0);
  });

  it('detects valid moves and full locked game-over boards accurately', () => {
    // Empty board has valid moves
    expect(hasAnyValidMove(createEmptyBoard())).toBe(true);

    // Fill all 19 cells with distinct powers of 2 -> guaranteed no adjacent matches
    const locked = createEmptyBoard();
    for (let i = 0; i < HEX_CELL_COUNT; i++) {
      locked[i] = Math.pow(2, i + 1);
    }
    expect(hasAnyValidMove(locked)).toBe(false);

    // Make one adjacent pair equal -> now has a valid move
    const unlocked = [...locked];
    unlocked[getCellIndex(0, 0)] = unlocked[getCellIndex(0, -1)];
    expect(hasAnyValidMove(unlocked)).toBe(true);
  });

  it('preserves 1-step Undo snapshot integrity for board, score, and moves', () => {
    const initial = setCells([
      [0, 0, 4],
      [0, 1, 4],
    ]);
    const snap = createUndoSnapshot(initial, 120, 9, 42);

    // Mutate after slide
    const slid = slideBoard(initial, 'W');
    const spawned = spawnRandomTile(slid.board, () => 0);
    expect(spawned.board).not.toEqual(initial);

    // Restore snapshot — must be an independent deep copy of original board & score
    const restored = restoreUndoSnapshot(snap);
    expect(restored.board).toEqual(initial);
    expect(restored.score).toBe(120);
    expect(restored.moves).toBe(9);
    expect(restored.rng).toBe(42);

    // Mutating restored board must not corrupt snapshot
    restored.board[0] = 512;
    expect(snap.board[0]).toBe(0);
  });

  it('spawns initial board with 2 tiles, validates boards, and resolves drag vectors to 6 axes', () => {
    const { board, spawnedIndices } = createInitialBoard(() => 0.1);
    expect(spawnedIndices).toHaveLength(2);
    expect(board.filter((v) => v > 0)).toHaveLength(2);
    expect(getMaxTile(board)).toBe(2);
    expect(isValidBoard(board)).toBe(true);
    expect(isValidBoard([3, 0, 0])).toBe(false);

    // Drag vector resolution
    expect(directionFromVector(0, -50)).toBe('W');
    expect(directionFromVector(0, 50)).toBe('S');
    expect(directionFromVector(-45, -26)).toBe('Q');
    expect(directionFromVector(45, -26)).toBe('E');
    expect(directionFromVector(-45, 26)).toBe('A');
    expect(directionFromVector(45, 26)).toBe('D');
    expect(directionFromVector(5, 5)).toBeNull();
  });
});

describe('Hex Shift random state', () => {
  it('brings the same tile when a move is repeated from the same state', () => {
    const slid = slideBoard(setCells([[0, 0, 2], [0, 1, 4]]), 'W').board;
    for (const state of [0, 7, 4294967295]) {
      const rng = createRng(state);
      expect(spawnRandomTile(slid, rng.next)).toEqual(spawnRandomTile(slid, createRng(state).next));
      expect(rng.state()).not.toBe(state);
      expect(readRngState(rng.state())).toBe(rng.state());
    }
  });

  it('spreads tiles over the whole board, about one in ten a 4', () => {
    const cells = new Set<number>();
    let fours = 0;
    let state = 1;
    for (let i = 0; i < 2000; i++) {
      const rng = createRng(state);
      const { spawnedIdx, value } = spawnRandomTile(createEmptyBoard(), rng.next);
      state = rng.state();
      cells.add(spawnedIdx);
      if (value === 4) fours++;
    }
    expect(cells.size).toBe(HEX_CELL_COUNT);
    expect(fours / 2000).toBeGreaterThan(0.07);
    expect(fours / 2000).toBeLessThan(0.13);
  });

  it('gives saves without a valid state a new one', () => {
    for (const raw of [undefined, null, -1, 1.5, 4294967296, 'x']) {
      expect(readRngState(readRngState(raw))).toBeGreaterThanOrEqual(0);
    }
  });
});
