import {
  DX,
  DY,
  cloneGrid,
  findMinMoves,
  oppositeDir,
  reflectMirror,
  rotateDirCW,
  rotationDistance,
  splitBeam,
  traceBeams,
  type BeamColor,
  type Dir,
  type GridState,
  type LevelDef,
  type TargetColor,
  type Tile,
} from './raytrace';

const BEAM_COLORS: readonly BeamColor[] = ['cyan', 'amber', 'magenta'];

const PROCEDURAL_TITLES = [
  'Photon Relay',
  'Optic Matrix',
  'Spectrum Grid',
  'Laser Lattice',
  'Prism Array',
  'Pulse Conduit',
  'Vector Nexus',
  'Beam Cascade',
  'Chroma Circuit',
  'Flux Corridor',
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffleInPlace<T>(rng: () => number, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

interface BranchTip {
  x: number;
  y: number;
  dir: Dir;
  color: BeamColor;
  turns: number;
}

function cellKey(x: number, y: number): number {
  return y * 100 + x;
}

/**
 * Generates a guaranteed-solvable, non-pre-solved procedural puzzle for Level 16+
 * using deterministic reverse construction:
 *   1. Trace valid beam paths from source(s) across the grid.
 *   2. Place mirrors, splitters, color filters along the traced paths.
 *   3. Place matching targets at leaf endpoints & non-blocking walls on unused cells.
 *   4. Verify the constructed solution solves via `traceBeams`.
 *   5. Scramble rotatable tiles & verify initial state is NOT pre-solved.
 */
export function generateProceduralLevel(levelNumber: number): LevelDef {
  const safeLevel = Math.max(16, Math.floor(levelNumber));
  const width = safeLevel >= 22 ? 8 : 7;
  const height = safeLevel >= 20 ? 7 : 6;
  const targetBranches = safeLevel >= 24 ? 4 : safeLevel >= 19 ? 3 : 2;
  const wantFilters = safeLevel >= 17 ? (safeLevel >= 21 ? 2 : 1) : 1;

  for (let attempt = 0; attempt < 120; attempt++) {
    const seed = (safeLevel * 2654435761 + attempt * 1013904223 + 0x9e3779b9) >>> 0;
    const rng = mulberry32(seed);
    const built = tryBuildCandidate(
      safeLevel,
      width,
      height,
      targetBranches,
      wantFilters,
      rng
    );
    if (built) return built;
  }

  // Deterministic guaranteed fallback (should never be hit in practice)
  return buildFallbackProcedural(safeLevel);
}

function tryBuildCandidate(
  levelNumber: number,
  width: number,
  height: number,
  desiredTargets: number,
  desiredFilters: number,
  rng: () => number
): LevelDef | null {
  const tiles: Tile[] = Array.from({ length: width * height }, () => ({
    kind: 'empty',
    rot: 0,
    rotatable: false,
  }));

  // Cells occupied by any placed component OR traversed by any beam path.
  // Keeping components off previously traversed cells prevents accidental beam interception.
  const reserved = new Set<number>();
  const beamCells = new Set<number>();

  // Place source along a perimeter cell facing inward
  const edge = randInt(rng, 0, 3);
  let sx = 0;
  let sy = 0;
  let sDir: Dir = 1;
  if (edge === 0) {
    sx = randInt(rng, 1, width - 2);
    sy = 0;
    sDir = 2;
  } else if (edge === 1) {
    sx = width - 1;
    sy = randInt(rng, 1, height - 2);
    sDir = 3;
  } else if (edge === 2) {
    sx = randInt(rng, 1, width - 2);
    sy = height - 1;
    sDir = 0;
  } else {
    sx = 0;
    sy = randInt(rng, 1, height - 2);
    sDir = 1;
  }

  const startColor = pick(rng, BEAM_COLORS);
  tiles[sy * width + sx] = {
    kind: 'source',
    rot: sDir,
    rotatable: false,
    color: startColor,
  };
  reserved.add(cellKey(sx, sy));
  beamCells.add(cellKey(sx, sy));

  const tips: BranchTip[] = [{ x: sx, y: sy, dir: sDir, color: startColor, turns: 0 }];
  let splitsDone = 0;
  let filtersPlaced = 0;
  let targetsPlaced = 0;
  let mirrorsPlaced = 0;
  const maxSplits = Math.max(1, desiredTargets - 1);

  const inBounds = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height;

  // Check how many clear steps ahead exist before hitting a placed component or board edge.
  // Empty cells already crossed by a beam can be passed through (beam crossing!),
  // but we only place a new component on an unreserved cell.
  const collectStepOptions = (
    x: number,
    y: number,
    dir: Dir,
    maxDist: number
  ): Array<{ x: number; y: number; dist: number; path: Array<[number, number]> }> => {
    const out: Array<{ x: number; y: number; dist: number; path: Array<[number, number]> }> = [];
    const path: Array<[number, number]> = [];
    let cx = x;
    let cy = y;
    for (let step = 1; step <= maxDist; step++) {
      cx += DX[dir];
      cy += DY[dir];
      if (!inBounds(cx, cy)) break;
      const tile = tiles[cy * width + cx];
      if (tile.kind !== 'empty') break;
      path.push([cx, cy]);
      if (!reserved.has(cellKey(cx, cy))) {
        out.push({ x: cx, y: cy, dist: step, path: path.slice() });
      }
    }
    return out;
  };

  let guard = 0;
  while (tips.length > 0 && guard < 40) {
    guard++;
    const tip = tips.shift()!;
    const options = collectStepOptions(tip.x, tip.y, tip.dir, Math.max(width, height) - 1);
    if (options.length === 0) return null;

    // Decide what component to place along this ray
    const canSplit = splitsDone < maxSplits && tip.turns <= 2;
    const canFilter = filtersPlaced < desiredFilters && tip.turns >= 1 && options.length >= 2;
    const mustEnd =
      tip.turns >= 2 &&
      (splitsDone >= maxSplits || tips.length + targetsPlaced + 1 >= desiredTargets) &&
      (mirrorsPlaced >= 2 || tip.turns >= 3);

    const markPath = (path: Array<[number, number]>): void => {
      for (const [px, py] of path) {
        beamCells.add(cellKey(px, py));
        reserved.add(cellKey(px, py));
      }
    };

    // 1. Try placing a T-Splitter if we still need branches
    if (canSplit && (tip.turns >= 1 || rng() < 0.55)) {
      const shuffledOpts = shuffleInPlace(rng, options.slice());
      let placed = false;

      for (const opt of shuffledOpts) {
        // Test valid T-splitter rotations for incoming `tip.dir`
        const validRots: Dir[] = [];
        for (let r = 0; r < 4; r++) {
          const rot = r as Dir;
          const outs = splitBeam(tip.dir, rot);
          if (outs.length !== 2) continue;
          // Ensure BOTH outgoing rays have at least 1 unreserved cell ahead
          const ok0 = collectStepOptions(opt.x, opt.y, outs[0], 4).length > 0;
          const ok1 = collectStepOptions(opt.x, opt.y, outs[1], 4).length > 0;
          if (ok0 && ok1) validRots.push(rot);
        }

        if (validRots.length > 0) {
          const chosenRot = pick(rng, validRots);
          markPath(opt.path);
          tiles[opt.y * width + opt.x] = {
            kind: 'splitter',
            rot: chosenRot,
            rotatable: true,
          };
          const outs = splitBeam(tip.dir, chosenRot);
          for (const od of outs) {
            tips.push({
              x: opt.x,
              y: opt.y,
              dir: od,
              color: tip.color,
              turns: tip.turns + 1,
            });
          }
          splitsDone++;
          placed = true;
          break;
        }
      }

      if (placed) continue;
    }

    // 2. Try placing a Color Filter before turning/ending
    if (canFilter && rng() < 0.65) {
      const innerOpts = options.filter((o) => {
        const after = collectStepOptions(o.x, o.y, tip.dir, 4);
        return after.length > 0;
      });
      if (innerOpts.length > 0) {
        const opt = pick(rng, innerOpts);
        const otherColors = BEAM_COLORS.filter((c) => c !== tip.color);
        const nextColor = pick(rng, otherColors);
        markPath(opt.path);
        tiles[opt.y * width + opt.x] = {
          kind: 'filter',
          rot: 0,
          rotatable: false,
          color: nextColor,
        };
        filtersPlaced++;
        tips.push({
          x: opt.x,
          y: opt.y,
          dir: tip.dir,
          color: nextColor,
          turns: tip.turns,
        });
        continue;
      }
    }

    // 3. Try placing a Mirror to turn 90 degrees
    if (!mustEnd && tip.turns < 3 && (mirrorsPlaced < 3 || rng() < 0.6)) {
      const shuffledOpts = shuffleInPlace(rng, options.slice());
      let placed = false;

      for (const opt of shuffledOpts) {
        const mirrorRots: Dir[] = rng() < 0.5 ? [0, 1] : [1, 0];
        for (const mRot of mirrorRots) {
          const outDir = reflectMirror(tip.dir, mRot);
          if (outDir === oppositeDir(tip.dir)) continue;
          const after = collectStepOptions(opt.x, opt.y, outDir, 5);
          if (after.length > 0) {
            markPath(opt.path);
            tiles[opt.y * width + opt.x] = {
              kind: 'mirror',
              rot: mRot,
              rotatable: true,
            };
            mirrorsPlaced++;
            tips.push({
              x: opt.x,
              y: opt.y,
              dir: outDir,
              color: tip.color,
              turns: tip.turns + 1,
            });
            placed = true;
            break;
          }
        }
        if (placed) break;
      }

      if (placed) continue;
    }

    // 4. Terminate branch with a Target
    // Prefer further cells so beams span cleanly across the board
    const sorted = options.slice().sort((a, b) => b.dist - a.dist);
    const opt = sorted[Math.min(sorted.length - 1, randInt(rng, 0, Math.min(1, sorted.length - 1)))];
    markPath(opt.path);
    const reqColor: TargetColor =
      targetsPlaced === 0 || tip.color !== startColor
        ? tip.color
        : rng() < 0.2
          ? 'any'
          : tip.color;
    tiles[opt.y * width + opt.x] = {
      kind: 'target',
      rot: 0,
      rotatable: false,
      color: reqColor,
    };
    targetsPlaced++;
  }

  if (targetsPlaced < Math.min(2, desiredTargets) || mirrorsPlaced + splitsDone < 3) {
    return null;
  }

  // Place walls strictly on completely unused cells for visual/puzzle structure
  const emptyUnused: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (tiles[idx].kind === 'empty' && !beamCells.has(cellKey(x, y))) {
        emptyUnused.push(idx);
      }
    }
  }
  shuffleInPlace(rng, emptyUnused);
  const wallCount = Math.min(emptyUnused.length, randInt(rng, 3, 7));
  for (let i = 0; i < wallCount; i++) {
    tiles[emptyUnused[i]] = { kind: 'wall', rot: 0, rotatable: false };
  }

  const solutionGrid: GridState = { width, height, tiles };
  const solTrace = traceBeams(solutionGrid);
  if (!solTrace.solved || solTrace.totalTargetCount < 2) {
    return null;
  }

  // Record solution rotations & optionally pin 1 mirror if there are many rotatable tiles
  const rotatableIndices: number[] = [];
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i].rotatable) rotatableIndices.push(i);
  }
  if (rotatableIndices.length < 3) return null;

  // Keep rotatable count <= 8 so puzzles feel snappy and solver stays instant
  if (rotatableIndices.length > 8) {
    shuffleInPlace(rng, rotatableIndices);
    while (rotatableIndices.length > 8) {
      const pinIdx = rotatableIndices.pop()!;
      tiles[pinIdx].rotatable = false;
    }
  }

  const solutionRotations: Record<number, Dir> = {};
  for (const idx of rotatableIndices) {
    solutionRotations[idx] = tiles[idx].rot;
  }

  // Scramble rotatable tiles to produce initial puzzle state
  const scrambledGrid = cloneGrid(solutionGrid);
  const scrambleOrder = shuffleInPlace(rng, rotatableIndices.slice());
  const desiredScrambles = Math.min(
    scrambleOrder.length,
    Math.max(3, Math.min(6, Math.floor(scrambleOrder.length * 0.85)))
  );

  let scrambleMoves = 0;
  for (let i = 0; i < desiredScrambles; i++) {
    const idx = scrambleOrder[i];
    const t = scrambledGrid.tiles[idx];
    const solRot = solutionRotations[idx];
    if (t.kind === 'mirror') {
      t.rot = rotateDirCW(solRot, 1);
      scrambleMoves += 1;
    } else if (t.kind === 'splitter') {
      // Shift by 1 CW or 3 CW (so min CW/CCW distance = 1, fair & fun!)
      const shift = rng() < 0.7 ? 3 : 2;
      t.rot = rotateDirCW(solRot, shift);
      scrambleMoves += rotationDistance('splitter', t.rot, solRot);
    }
  }

  // If still solved by coincidence, scramble remaining tiles
  if (traceBeams(scrambledGrid).solved) {
    for (let i = desiredScrambles; i < scrambleOrder.length; i++) {
      const idx = scrambleOrder[i];
      const t = scrambledGrid.tiles[idx];
      t.rot = rotateDirCW(solutionRotations[idx], 1);
      scrambleMoves += 1;
      if (!traceBeams(scrambledGrid).solved) break;
    }
  }

  if (traceBeams(scrambledGrid).solved) {
    return null;
  }

  // Compute exact minimum moves for a fair par
  const minMoves = findMinMoves(scrambledGrid, 16384);
  const par = minMoves !== null && minMoves > 0 ? minMoves : Math.max(1, scrambleMoves);

  const title = PROCEDURAL_TITLES[(levelNumber - 16) % PROCEDURAL_TITLES.length];
  return {
    id: levelNumber,
    name: `${title} #${levelNumber - 15}`,
    width,
    height,
    par,
    tiles: scrambledGrid.tiles,
    solutionRotations,
    procedural: true,
  };
}

function buildFallbackProcedural(levelNumber: number): LevelDef {
  const width = 7;
  const height = 6;
  const tiles: Tile[] = Array.from({ length: width * height }, () => ({
    kind: 'empty',
    rot: 0,
    rotatable: false,
  }));
  const set = (x: number, y: number, tile: Tile): number => {
    const idx = y * width + x;
    tiles[idx] = tile;
    return idx;
  };
  const colors: BeamColor[] = ['cyan', 'amber', 'magenta'];
  const c1 = colors[levelNumber % 3];
  const c2 = colors[(levelNumber + 1) % 3];

  set(0, 2, { kind: 'source', rot: 1, rotatable: false, color: c1 });
  const sIdx = set(2, 2, { kind: 'splitter', rot: 1, rotatable: true });
  const m1Idx = set(2, 0, { kind: 'mirror', rot: 1, rotatable: true });
  set(5, 0, { kind: 'target', rot: 0, rotatable: false, color: c1 });
  set(4, 2, { kind: 'filter', rot: 0, rotatable: false, color: c2 });
  const m2Idx = set(6, 2, { kind: 'mirror', rot: 0, rotatable: true });
  set(6, 5, { kind: 'target', rot: 0, rotatable: false, color: c2 });
  set(3, 4, { kind: 'wall', rot: 0, rotatable: false });

  return {
    id: levelNumber,
    name: `Endless Relay #${levelNumber - 15}`,
    width,
    height,
    par: 3,
    tiles,
    solutionRotations: {
      [sIdx]: 0,
      [m1Idx]: 0,
      [m2Idx]: 1,
    },
    procedural: true,
  };
}
