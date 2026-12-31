import type { Text } from './tr';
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

const PROCEDURAL_TITLES: readonly Text[] = [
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

const MAX_ATTEMPTS = 400;

interface BranchTip {
  x: number;
  y: number;
  dir: Dir;
  color: BeamColor;
  startColor: BeamColor;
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
  const plan = endlessPlan(safeLevel);
  let hardest: LevelDef | null = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const seed = (safeLevel * 2654435761 + attempt * 1013904223 + 0x9e3779b9) >>> 0;
    const built = tryBuildCandidate(safeLevel, plan, mulberry32(seed));
    if (!built) continue;
    if (built.par === plan.moves) return built;
    if (built.par < plan.moves && built.par > (hardest?.par ?? 0)) hardest = built;
  }

  // Deterministic guaranteed fallback (should never be hit in practice)
  return hardest ?? buildFallbackProcedural(safeLevel);
}

export interface EndlessPlan {
  width: number;
  height: number;
  sources: number;
  targets: number;
  filters: number;
  /** Fewest moves the finished puzzle must need */
  moves: number;
  /** Tiles that already point the right way, so not every tile needs a turn */
  settled: number;
}

/**
 * Endless picks up where the campaign ends (levels 12-15 need 5-7 moves) and adds a move
 * every 15 levels, up to 10; every fifth level needs one more than its neighbours.
 * The board never outgrows the 8x8 of level 15, so tiles stay large enough on a phone.
 */
export function endlessPlan(level: number): EndlessPlan {
  const stage = Math.floor((level - 16) / 15);
  return {
    width: 8,
    height: level < 24 ? 7 : 8,
    sources: level % 3 === 0 ? 1 : 2,
    targets: level < 20 ? 3 : 4,
    filters: 1 + (level % 2),
    moves: Math.min(10, 6 + stage + (level % 5 === 0 ? 1 : 0)),
    settled: stage >= 1 ? 2 : 1,
  };
}

function tryBuildCandidate(
  levelNumber: number,
  plan: EndlessPlan,
  rng: () => number
): LevelDef | null {
  const { width, height, targets: desiredTargets, filters: desiredFilters } = plan;
  const desiredRotatable = plan.moves + plan.settled;
  const tiles: Tile[] = Array.from({ length: width * height }, () => ({
    kind: 'empty',
    rot: 0,
    rotatable: false,
  }));

  // Cells occupied by any placed component OR traversed by any beam path.
  // Keeping components off previously traversed cells prevents accidental beam interception.
  const reserved = new Set<number>();
  const beamCells = new Set<number>();

  // Place each source along a perimeter cell facing inward
  const tips: BranchTip[] = [];
  while (tips.length < plan.sources) {
    const edge = randInt(rng, 0, 3);
    const along = randInt(rng, 1, (edge % 2 === 0 ? width : height) - 2);
    const sx = edge === 1 ? width - 1 : edge === 3 ? 0 : along;
    const sy = edge === 0 ? 0 : edge === 2 ? height - 1 : along;
    if (reserved.has(cellKey(sx, sy))) continue;
    const dir = oppositeDir(edge as Dir);
    const color = pick(
      rng,
      BEAM_COLORS.filter((c) => tips.every((t) => t.color !== c))
    );
    tiles[sy * width + sx] = { kind: 'source', rot: dir, rotatable: false, color };
    reserved.add(cellKey(sx, sy));
    beamCells.add(cellKey(sx, sy));
    tips.push({ x: sx, y: sy, dir, color, startColor: color, turns: 0 });
  }

  let splitsDone = 0;
  let filtersPlaced = 0;
  let targetsPlaced = 0;
  let mirrorsPlaced = 0;
  const maxSplits = desiredTargets - plan.sources;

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
  while (tips.length > 0 && guard < 60) {
    guard++;
    const tip = tips.shift()!;
    const options = collectStepOptions(tip.x, tip.y, tip.dir, Math.max(width, height) - 1);
    if (options.length === 0) return null;

    // Decide what component to place along this ray
    const canSplit = splitsDone < maxSplits && tip.turns <= 3;
    const canFilter = filtersPlaced < desiredFilters && tip.turns >= 1 && options.length >= 2;
    const canTurn = tip.turns < 5 && mirrorsPlaced + maxSplits < desiredRotatable;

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
              startColor: tip.startColor,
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
          startColor: tip.startColor,
          turns: tip.turns,
        });
        continue;
      }
    }

    // 3. Try placing a Mirror to turn 90 degrees
    if (canTurn) {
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
              startColor: tip.startColor,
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
      targetsPlaced === 0 || tip.color !== tip.startColor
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

  if (targetsPlaced !== desiredTargets || mirrorsPlaced + splitsDone < desiredRotatable) {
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
  if (!solTrace.solved) {
    return null;
  }

  // Record solution rotations
  const rotatableIndices: number[] = [];
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i].rotatable) rotatableIndices.push(i);
  }

  const solutionRotations: Record<number, Dir> = {};
  for (const idx of rotatableIndices) {
    solutionRotations[idx] = tiles[idx].rot;
  }

  // Scramble rotatable tiles to produce initial puzzle state
  const scrambledGrid = cloneGrid(solutionGrid);
  const scrambleOrder = shuffleInPlace(rng, rotatableIndices.slice());
  const scrambleCount = scrambleOrder.length - plan.settled;
  let scrambleMoves = 0;
  for (let i = 0; i < scrambleCount; i++) {
    const idx = scrambleOrder[i];
    const t = scrambledGrid.tiles[idx];
    const solRot = solutionRotations[idx];
    // A splitter starts one turn away, sometimes two
    const shift = t.kind === 'splitter' ? (rng() < 0.7 ? 3 : 2) : 1;
    t.rot = rotateDirCW(solRot, shift);
    scrambleMoves += rotationDistance(t.kind, t.rot, solRot);
  }
  if (scrambleMoves < plan.moves || traceBeams(scrambledGrid).solved) return null;

  const par = findMinMoves(scrambledGrid);
  if (par === null || par === 0) return null;

  const title = PROCEDURAL_TITLES[(levelNumber - 16) % PROCEDURAL_TITLES.length];
  return {
    id: levelNumber,
    name: title,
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
    name: 'Endless Relay',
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
