import { describe, expect, it } from 'vitest';
import { endlessPlan, generateProceduralLevel } from '../generator';
import { HANDCRAFTED_COUNT, HANDCRAFTED_LEVELS } from '../levels';
import {
  MAX_BEAM_SEGMENTS,
  applyRotations,
  findMinMoves,
  reflectMirror,
  splitBeam,
  traceBeams,
  type Dir,
  type GridState,
  type LevelDef,
  type Tile,
} from '../raytrace';

function makeGrid(width: number, height: number, placed: Array<[number, number, Tile]>): GridState {
  const tiles: Tile[] = Array.from({ length: width * height }, () => ({
    kind: 'empty',
    rot: 0,
    rotatable: false,
  }));
  for (const [x, y, tile] of placed) {
    tiles[y * width + x] = tile;
  }
  return { width, height, tiles };
}

describe('circuit-pulse raytracer', () => {
  it('reflects beams accurately off / and \\ mirrors from all 4 directions', () => {
    // '/' (rot=0): N<->E, S<->W
    expect(reflectMirror(0, 0)).toBe(1);
    expect(reflectMirror(1, 0)).toBe(0);
    expect(reflectMirror(2, 0)).toBe(3);
    expect(reflectMirror(3, 0)).toBe(2);

    // '\' (rot=1): N<->W, E<->S
    expect(reflectMirror(0, 1)).toBe(3);
    expect(reflectMirror(3, 1)).toBe(0);
    expect(reflectMirror(1, 1)).toBe(2);
    expect(reflectMirror(2, 1)).toBe(1);

    // Full grid trace check
    const grid = makeGrid(5, 5, [
      [0, 2, { kind: 'source', rot: 1, rotatable: false, color: 'cyan' }],
      [3, 2, { kind: 'mirror', rot: 0, rotatable: true }], // '/' turns E -> N
      [3, 0, { kind: 'target', rot: 0, rotatable: false, color: 'cyan' }],
    ]);
    const res = traceBeams(grid);
    expect(res.solved).toBe(true);
    expect(res.litTargetCount).toBe(1);
    expect(res.truncated).toBe(false);
  });

  it('splits beams correctly through T-splitters and blocks the closed shield side', () => {
    // rot = 0 (open N, E, W; closed S)
    // Entering from N (dir=S=2) -> exits E(1) & W(3)
    expect(splitBeam(2, 0).sort()).toEqual([1, 3]);
    // Entering from W (dir=E=1) -> exits N(0) & E(1) (perpendicular + straight)
    expect(splitBeam(1, 0).sort()).toEqual([0, 1]);
    // Entering from E (dir=W=3) -> exits N(0) & W(3)
    expect(splitBeam(3, 0).sort()).toEqual([0, 3]);
    // Entering from S (dir=N=0) -> hits closed shield -> blocked []
    expect(splitBeam(0, 0)).toEqual([]);

    const grid = makeGrid(5, 5, [
      [0, 2, { kind: 'source', rot: 1, rotatable: false, color: 'cyan' }],
      [2, 2, { kind: 'splitter', rot: 0, rotatable: true }], // entering W -> N & E
      [2, 0, { kind: 'target', rot: 0, rotatable: false, color: 'cyan' }],
      [4, 2, { kind: 'target', rot: 0, rotatable: false, color: 'cyan' }],
    ]);
    const res = traceBeams(grid);
    expect(res.solved).toBe(true);
    expect(res.litTargetCount).toBe(2);

    // Rotate splitter to rot=1 (open N,E,S; closed W) -> entering W hits closed shield!
    grid.tiles[2 * 5 + 2].rot = 1;
    const blocked = traceBeams(grid);
    expect(blocked.solved).toBe(false);
    expect(blocked.litTargetCount).toBe(0);
    expect(blocked.impacts.some((imp) => imp.kind === 'splitter-back')).toBe(true);
  });

  it('recolors beams through Color Filters and enforces target color matching', () => {
    const grid = makeGrid(6, 3, [
      [0, 1, { kind: 'source', rot: 1, rotatable: false, color: 'cyan' }],
      [2, 1, { kind: 'filter', rot: 0, rotatable: false, color: 'amber' }],
      [5, 1, { kind: 'target', rot: 0, rotatable: false, color: 'amber' }],
    ]);

    const res = traceBeams(grid);
    expect(res.solved).toBe(true);
    expect(res.segments[0].color).toBe('cyan');
    expect(res.segments[1].color).toBe('cyan');
    expect(res.segments[2].color).toBe('amber');

    // Wrong target color should NOT be satisfied
    grid.tiles[1 * 6 + 5].color = 'magenta';
    const mismatch = traceBeams(grid);
    expect(mismatch.solved).toBe(false);
    expect(mismatch.targets[0].satisfied).toBe(false);
    expect(mismatch.targets[0].receivedColors).toEqual(['amber']);

    // Neutral ('any') target accepts any color
    grid.tiles[1 * 6 + 5].color = 'any';
    const neutral = traceBeams(grid);
    expect(neutral.solved).toBe(true);
  });

  it('terminates infinite mirror/splitter cycles immediately without hanging', () => {
    // Construct a closed 4-corner splitter/mirror resonance chamber with a color filter inside
    const grid = makeGrid(6, 6, [
      [0, 1, { kind: 'source', rot: 1, rotatable: false, color: 'cyan' }],
      [1, 1, { kind: 'splitter', rot: 2, rotatable: true }], // open E,S,W
      [4, 1, { kind: 'splitter', rot: 3, rotatable: true }], // open N,S,W
      [4, 4, { kind: 'splitter', rot: 0, rotatable: true }], // open N,E,W
      [1, 4, { kind: 'splitter', rot: 1, rotatable: true }], // open N,E,S
      [2, 1, { kind: 'filter', rot: 0, rotatable: false, color: 'amber' }],
      [3, 4, { kind: 'filter', rot: 0, rotatable: false, color: 'magenta' }],
      [4, 2, { kind: 'filter', rot: 0, rotatable: false, color: 'cyan' }],
    ]);

    const t0 = performance.now();
    const res = traceBeams(grid);
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(50);
    expect(res.segments.length).toBeLessThanOrEqual(MAX_BEAM_SEGMENTS);
    expect(res.segments.length).toBeGreaterThan(8);
  });

  it('enforces the hard 512-segment cap on massive multi-splitter grids', () => {
    const width = 14;
    const height = 14;
    const placed: Array<[number, number, Tile]> = [
      [0, 0, { kind: 'source', rot: 1, rotatable: false, color: 'cyan' }],
      [0, 1, { kind: 'source', rot: 1, rotatable: false, color: 'amber' }],
      [0, 2, { kind: 'source', rot: 1, rotatable: false, color: 'magenta' }],
    ];
    // Fill interior with alternating splitters and filters
    for (let y = 0; y < height; y++) {
      for (let x = 1; x < width; x++) {
        if ((x + y) % 2 === 0) {
          placed.push([x, y, { kind: 'splitter', rot: ((x + y) % 4) as Dir, rotatable: true }]);
        } else if ((x + y) % 3 === 0) {
          placed.push([x, y, { kind: 'filter', rot: 0, rotatable: false, color: 'amber' }]);
        }
      }
    }
    const grid = makeGrid(width, height, placed);
    const res = traceBeams(grid);
    expect(res.segments.length).toBeLessThanOrEqual(MAX_BEAM_SEGMENTS);
  });
});

describe('circuit-pulse handcrafted levels (1..15)', () => {
  it('contains exactly 15 handcrafted levels with sequential IDs', () => {
    expect(HANDCRAFTED_COUNT).toBe(15);
    expect(HANDCRAFTED_LEVELS.map((l) => l.id)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
    ]);
  });

  for (const level of HANDCRAFTED_LEVELS) {
    it(`Level ${level.id} (${level.name}) is NOT pre-solved initially, IS solvable, and has fair par`, () => {
      const initialGrid: GridState = {
        width: level.width,
        height: level.height,
        tiles: level.tiles.map((t) => ({ ...t })),
      };

      // Must have at least 1 source and 1 target
      const sources = initialGrid.tiles.filter((t) => t.kind === 'source');
      const targets = initialGrid.tiles.filter((t) => t.kind === 'target');
      expect(sources.length).toBeGreaterThanOrEqual(1);
      expect(targets.length).toBeGreaterThanOrEqual(1);

      // Must NOT be pre-solved in initial state
      const initialTrace = traceBeams(initialGrid);
      expect(initialTrace.solved).toBe(false);

      // Applying recorded solution rotations MUST solve the level
      const solvedGrid = applyRotations(initialGrid, level.solutionRotations);
      const solvedTrace = traceBeams(solvedGrid);
      expect(solvedTrace.solved).toBe(true);
      expect(solvedTrace.litTargetCount).toBe(solvedTrace.totalTargetCount);

      // Exact minimum-moves check ensures par is exact and has no unintended cheese
      const minMoves = findMinMoves(initialGrid);
      expect(minMoves).not.toBeNull();
      expect(minMoves!).toBeGreaterThanOrEqual(1);
      expect(level.par).toBe(minMoves!);
    });
  }
});

describe('circuit-pulse procedural generator (Level 16+)', () => {
  const FROM = 16;
  const TO = 80;
  const levels = Array.from({ length: TO - FROM + 1 }, (_, i) => generateProceduralLevel(FROM + i));
  const averagePar = (list: readonly LevelDef[]): number =>
    list.reduce((sum, l) => sum + l.par, 0) / list.length;
  const range = (from: number, to: number): LevelDef[] => levels.slice(from - FROM, to - FROM + 1);

  it('is the same puzzle every time, and a different one per level', () => {
    for (const level of range(16, 30)) {
      expect(generateProceduralLevel(level.id)).toEqual(level);
    }
    expect(new Set(levels.map((l) => JSON.stringify(l.tiles))).size).toBe(levels.length);
  });

  it('is always solvable, never solved at the start, and par is the true minimum', () => {
    for (const level of levels) {
      expect(traceBeams(level).solved, `level ${level.id}`).toBe(false);
      expect(traceBeams(applyRotations(level, level.solutionRotations)).solved, `level ${level.id}`).toBe(true);
      expect(findMinMoves(level), `level ${level.id}`).toBe(level.par);
      expect(level.par, `level ${level.id}`).toBe(endlessPlan(level.id).moves);
    }
  });

  it('starts as hard as the end of the campaign and gets harder', () => {
    const campaignEnd = averagePar(HANDCRAFTED_LEVELS.slice(10));
    expect(averagePar(range(16, 20))).toBeGreaterThanOrEqual(campaignEnd);
    expect(averagePar(range(31, 45))).toBeGreaterThan(averagePar(range(16, 30)));
    expect(averagePar(range(46, 60))).toBeGreaterThan(averagePar(range(31, 45)));
    expect(averagePar(range(61, 80))).toBeGreaterThan(averagePar(range(46, 60)));
  });

  it('never has a larger board than level 15, so tiles stay readable on a phone', () => {
    for (const level of levels) {
      expect(level.width).toBeLessThanOrEqual(8);
      expect(level.height).toBeLessThanOrEqual(8);
    }
  });
});

describe('circuit-pulse findMinMoves', () => {
  it('returns null when no rotation solves the puzzle', () => {
    const grid = makeGrid(4, 3, [
      [0, 1, { kind: 'source', rot: 1, rotatable: false, color: 'cyan' }],
      [2, 1, { kind: 'mirror', rot: 0, rotatable: true }],
      [0, 0, { kind: 'target', rot: 0, rotatable: false, color: 'cyan' }],
    ]);
    expect(findMinMoves(grid)).toBeNull();
  });

  it('counts two clicks for a splitter that starts the wrong way round', () => {
    const grid = makeGrid(5, 3, [
      [0, 1, { kind: 'source', rot: 1, rotatable: false, color: 'cyan' }],
      [2, 1, { kind: 'splitter', rot: 2, rotatable: true }],
      [2, 0, { kind: 'target', rot: 0, rotatable: false, color: 'cyan' }],
      [4, 1, { kind: 'target', rot: 0, rotatable: false, color: 'cyan' }],
    ]);
    expect(findMinMoves(grid)).toBe(2);
  });
});
