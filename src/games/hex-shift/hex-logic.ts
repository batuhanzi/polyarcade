export type HexDir = 'Q' | 'W' | 'E' | 'A' | 'S' | 'D';

export interface HexCoord {
  readonly q: number;
  readonly r: number;
  readonly idx: number;
}

export interface DirVector {
  readonly dir: HexDir;
  readonly dq: number;
  readonly dr: number;
  /** Unit vector in flat-top pixel space (x right, y down) */
  readonly ux: number;
  readonly uy: number;
  /** Label for accessibility / tooltips */
  readonly compass: string;
}

export interface SlideAnimation {
  readonly fromIdx: number;
  readonly toIdx: number;
  readonly value: number;
  /** Non-null when this tile merges into a tile of `mergedInto` value at `toIdx` */
  readonly mergedInto: number | null;
}

export interface MergeEvent {
  readonly idx: number;
  readonly value: number;
}

export interface SlideResult {
  readonly board: number[];
  readonly moved: boolean;
  readonly scoreDelta: number;
  readonly animations: SlideAnimation[];
  readonly merges: MergeEvent[];
}

export interface SpawnResult {
  readonly board: number[];
  readonly spawnedIdx: number;
  readonly value: number;
}

export interface UndoSnapshot {
  readonly board: number[];
  readonly score: number;
  readonly moves: number;
  /** Random state before the move, so that repeating it after an undo brings the same tile */
  readonly rng: number;
}

export const HEX_RADIUS = 2;
export const HEX_CELL_COUNT = 19;

const SQRT3 = Math.sqrt(3);
const HALF = 0.5;
const HALF_SQRT3 = SQRT3 / 2;

/**
 * 6 flat-top axial directions mapped 1:1 to Q W E / A S D:
 *   Q = NW (-1,  0)   W = N  ( 0, -1)   E = NE (+1, -1)
 *   A = SW (-1, +1)   S = S  ( 0, +1)   D = SE (+1,  0)
 */
export const HEX_DIRS: readonly DirVector[] = [
  { dir: 'Q', dq: -1, dr: 0, ux: -HALF_SQRT3, uy: -HALF, compass: 'NW' },
  { dir: 'W', dq: 0, dr: -1, ux: 0, uy: -1, compass: 'N' },
  { dir: 'E', dq: 1, dr: -1, ux: HALF_SQRT3, uy: -HALF, compass: 'NE' },
  { dir: 'A', dq: -1, dr: 1, ux: -HALF_SQRT3, uy: HALF, compass: 'SW' },
  { dir: 'S', dq: 0, dr: 1, ux: 0, uy: 1, compass: 'S' },
  { dir: 'D', dq: 1, dr: 0, ux: HALF_SQRT3, uy: HALF, compass: 'SE' },
] as const;

export const DIR_BY_KEY: Readonly<Record<HexDir, DirVector>> = {
  Q: HEX_DIRS[0],
  W: HEX_DIRS[1],
  E: HEX_DIRS[2],
  A: HEX_DIRS[3],
  S: HEX_DIRS[4],
  D: HEX_DIRS[5],
};

export function isInBounds(q: number, r: number): boolean {
  return (
    Math.abs(q) <= HEX_RADIUS &&
    Math.abs(r) <= HEX_RADIUS &&
    Math.abs(q + r) <= HEX_RADIUS
  );
}

export function coordKey(q: number, r: number): string {
  return `${q},${r}`;
}

function buildHexCells(): { cells: readonly HexCoord[]; indexMap: ReadonlyMap<string, number> } {
  const cells: HexCoord[] = [];
  const indexMap = new Map<string, number>();
  for (let q = -HEX_RADIUS; q <= HEX_RADIUS; q++) {
    for (let r = -HEX_RADIUS; r <= HEX_RADIUS; r++) {
      if (isInBounds(q, r)) {
        const idx = cells.length;
        cells.push({ q, r, idx });
        indexMap.set(coordKey(q, r), idx);
      }
    }
  }
  return { cells, indexMap };
}

const BUILT = buildHexCells();

/** Canonical list of all 19 axial cells in the radius-2 flat-top honeycomb. */
export const HEX_CELLS: readonly HexCoord[] = BUILT.cells;

/** Lookup from "q,r" key to cell index 0..18. */
export const HEX_INDEX: ReadonlyMap<string, number> = BUILT.indexMap;

export function getCellIndex(q: number, r: number): number {
  return HEX_INDEX.get(coordKey(q, r)) ?? -1;
}

/**
 * Convert axial (q, r) to flat-top pixel coordinates relative to board center.
 * Flat-top basis:
 *   x = radius * 1.5 * q
 *   y = radius * sqrt(3) * (r + q / 2)
 */
export function axialToPixel(q: number, r: number, hexRadius: number): { x: number; y: number } {
  return {
    x: hexRadius * 1.5 * q,
    y: hexRadius * SQRT3 * (r + q * 0.5),
  };
}

/**
 * Precompute the 5 parallel lines for each direction.
 * Each line is ordered from leading (destination) cell to trailing (source) cell.
 */
function buildSlideLines(): Readonly<Record<HexDir, readonly (readonly number[])[]>> {
  const result = {} as Record<HexDir, readonly (readonly number[])[]>;

  for (const vec of HEX_DIRS) {
    const lines: number[][] = [];
    for (const cell of HEX_CELLS) {
      // A cell is a leading-edge cell if stepping once in (dq, dr) leaves the board
      if (!isInBounds(cell.q + vec.dq, cell.r + vec.dr)) {
        const line: number[] = [];
        let cq = cell.q;
        let cr = cell.r;
        while (isInBounds(cq, cr)) {
          line.push(getCellIndex(cq, cr));
          cq -= vec.dq;
          cr -= vec.dr;
        }
        lines.push(line);
      }
    }
    result[vec.dir] = lines;
  }

  return result;
}

export const SLIDE_LINES: Readonly<Record<HexDir, readonly (readonly number[])[]>> =
  buildSlideLines();

export function createEmptyBoard(): number[] {
  return new Array<number>(HEX_CELL_COUNT).fill(0);
}

/**
 * Slide and merge all tiles along one of the 6 flat-top axes.
 * Enforces strict single-merge-per-slide (i += 2 on merge):
 *   [2, 2, 4]       -> [4, 4, 0]
 *   [2, 2, 2, 2]    -> [4, 4, 0, 0]
 *   [2, 2, 2, 2, 2] -> [4, 4, 2, 0, 0]
 */
export function slideBoard(board: readonly number[], dir: HexDir): SlideResult {
  const nextBoard = createEmptyBoard();
  const animations: SlideAnimation[] = [];
  const merges: MergeEvent[] = [];
  let scoreDelta = 0;
  let moved = false;

  const lines = SLIDE_LINES[dir];

  for (const line of lines) {
    const nonZero: { idx: number; value: number }[] = [];
    for (let j = 0; j < line.length; j++) {
      const cellIdx = line[j];
      const val = board[cellIdx];
      if (val > 0) {
        nonZero.push({ idx: cellIdx, value: val });
      }
    }

    let writePos = 0;
    let i = 0;
    while (i < nonZero.length) {
      const destIdx = line[writePos];
      const first = nonZero[i];

      if (i + 1 < nonZero.length && first.value === nonZero[i + 1].value) {
        const second = nonZero[i + 1];
        const mergedValue = first.value * 2;
        nextBoard[destIdx] = mergedValue;
        scoreDelta += mergedValue;
        moved = true;

        animations.push({
          fromIdx: first.idx,
          toIdx: destIdx,
          value: first.value,
          mergedInto: mergedValue,
        });
        animations.push({
          fromIdx: second.idx,
          toIdx: destIdx,
          value: second.value,
          mergedInto: mergedValue,
        });
        merges.push({ idx: destIdx, value: mergedValue });

        i += 2;
        writePos += 1;
      } else {
        nextBoard[destIdx] = first.value;
        if (first.idx !== destIdx) {
          moved = true;
        }
        animations.push({
          fromIdx: first.idx,
          toIdx: destIdx,
          value: first.value,
          mergedInto: null,
        });

        i += 1;
        writePos += 1;
      }
    }
  }

  return { board: nextBoard, moved, scoreDelta, animations, merges };
}

/** Numbers from a saved 32-bit state. `state` afterwards is what the next generator starts from. */
export function createRng(state: number): { next: () => number; state: () => number } {
  let a = state >>> 0;
  return {
    next: () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    state: () => a,
  };
}

export const randomRngState = (): number => Math.floor(Math.random() * 4294967296);

/** A saved state, or a new one for a save from before it was stored */
export const readRngState = (raw: unknown): number =>
  typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < 4294967296
    ? raw
    : randomRngState();

export function spawnRandomTile(
  board: readonly number[],
  rng: () => number = Math.random
): SpawnResult {
  const emptyIndices: number[] = [];
  for (let i = 0; i < HEX_CELL_COUNT; i++) {
    if (board[i] === 0) {
      emptyIndices.push(i);
    }
  }

  if (emptyIndices.length === 0) {
    return { board: [...board], spawnedIdx: -1, value: 0 };
  }

  const pick = Math.min(
    emptyIndices.length - 1,
    Math.floor(Math.max(0, rng()) * emptyIndices.length)
  );
  const spawnedIdx = emptyIndices[pick];
  const value = rng() < 0.9 ? 2 : 4;
  const nextBoard = [...board];
  nextBoard[spawnedIdx] = value;

  return { board: nextBoard, spawnedIdx, value };
}

export function createInitialBoard(rng: () => number = Math.random): {
  board: number[];
  spawnedIndices: number[];
} {
  let board = createEmptyBoard();
  const spawnedIndices: number[] = [];
  for (let k = 0; k < 2; k++) {
    const res = spawnRandomTile(board, rng);
    board = res.board;
    if (res.spawnedIdx >= 0) {
      spawnedIndices.push(res.spawnedIdx);
    }
  }
  return { board, spawnedIndices };
}

/**
 * Returns true if at least one empty cell exists or any two adjacent hexes share a value.
 */
export function hasAnyValidMove(board: readonly number[]): boolean {
  for (let i = 0; i < HEX_CELL_COUNT; i++) {
    if (board[i] === 0) return true;
  }

  for (const cell of HEX_CELLS) {
    const val = board[cell.idx];
    for (const vec of HEX_DIRS) {
      const nIdx = getCellIndex(cell.q + vec.dq, cell.r + vec.dr);
      if (nIdx >= 0 && board[nIdx] === val) {
        return true;
      }
    }
  }

  return false;
}

export function getMaxTile(board: readonly number[]): number {
  let max = 0;
  for (let i = 0; i < board.length; i++) {
    if (board[i] > max) max = board[i];
  }
  return max;
}

/**
 * Resolve a drag/swipe delta (dx, dy) in screen coordinates to the closest of the 6 hex axes.
 */
export function directionFromVector(
  dx: number,
  dy: number,
  minDistance = 26
): HexDir | null {
  const len = Math.hypot(dx, dy);
  if (len < minDistance) return null;

  const nx = dx / len;
  const ny = dy / len;
  let bestDir: HexDir = 'W';
  let bestDot = -Infinity;

  for (const vec of HEX_DIRS) {
    const dot = nx * vec.ux + ny * vec.uy;
    if (dot > bestDot) {
      bestDot = dot;
      bestDir = vec.dir;
    }
  }

  return bestDir;
}

export function isValidBoard(board: unknown): board is number[] {
  if (!Array.isArray(board) || board.length !== HEX_CELL_COUNT) return false;
  for (let i = 0; i < HEX_CELL_COUNT; i++) {
    const v = board[i];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) return false;
    if (v > 0 && (v & (v - 1)) !== 0) return false;
  }
  return true;
}

export function createUndoSnapshot(
  board: readonly number[],
  score: number,
  moves: number,
  rng: number
): UndoSnapshot {
  return {
    board: [...board],
    score,
    moves,
    rng,
  };
}

export function restoreUndoSnapshot(snapshot: UndoSnapshot): {
  board: number[];
  score: number;
  moves: number;
  rng: number;
} {
  return {
    board: [...snapshot.board],
    score: snapshot.score,
    moves: snapshot.moves,
    rng: snapshot.rng,
  };
}
