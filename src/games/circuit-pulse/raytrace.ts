export type Dir = 0 | 1 | 2 | 3; // 0=N, 1=E, 2=S, 3=W

export type BeamColor = 'cyan' | 'amber' | 'magenta';
export type TargetColor = BeamColor | 'any';

export type TileKind =
  | 'empty'
  | 'wall'
  | 'source'
  | 'mirror'
  | 'splitter'
  | 'filter'
  | 'target';

export interface Tile {
  kind: TileKind;
  /**
   * Orientation in 90-degree clockwise steps (0=N, 1=E, 2=S, 3=W).
   * - source: emission direction
   * - mirror: even (0,2) = '/', odd (1,3) = '\'
   * - splitter: T-splitter open on [rot, (rot+1)%4, (rot+3)%4], closed back on (rot+2)%4
   */
  rot: Dir;
  rotatable: boolean;
  /** Required for source, filter (BeamColor), and target (TargetColor). */
  color?: TargetColor;
}

export interface GridState {
  width: number;
  height: number;
  tiles: Tile[];
}

export interface LevelDef {
  id: number;
  name: string;
  hint?: string;
  width: number;
  height: number;
  par: number;
  tiles: Tile[];
  /** Verified solution rotations keyed by tile index (y * width + x) */
  solutionRotations: Record<number, Dir>;
  procedural?: boolean;
}

export interface BeamSegment {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  dir: Dir;
  color: BeamColor;
  tileX: number;
  tileY: number;
}

export interface BeamImpact {
  x: number;
  y: number;
  color: BeamColor;
  kind: 'wall' | 'edge' | 'target' | 'splitter-back';
}

export interface TargetStatus {
  x: number;
  y: number;
  required: TargetColor;
  receivedColors: BeamColor[];
  satisfied: boolean;
}

export interface RaytraceResult {
  segments: BeamSegment[];
  impacts: BeamImpact[];
  targets: TargetStatus[];
  litTargetCount: number;
  totalTargetCount: number;
  solved: boolean;
  truncated: boolean;
}

export const DX: readonly [number, number, number, number] = [0, 1, 0, -1];
export const DY: readonly [number, number, number, number] = [-1, 0, 1, 0];

export const MAX_BEAM_SEGMENTS = 512;

export function normalizeDir(d: number): Dir {
  return (((d % 4) + 4) % 4) as Dir;
}

export function oppositeDir(d: Dir): Dir {
  return ((d + 2) & 3) as Dir;
}

export function rotateDirCW(d: Dir, steps = 1): Dir {
  return normalizeDir(d + steps);
}

/**
 * Reflects an incoming beam traveling in `inDir` off a diagonal mirror:
 * - rot % 2 === 0 ('/'): N(0)<->E(1), S(2)<->W(3)
 * - rot % 2 === 1 ('\'): N(0)<->W(3), E(1)<->S(2)
 */
export function reflectMirror(inDir: Dir, rot: Dir): Dir {
  if ((rot & 1) === 0) {
    return (inDir ^ 1) as Dir;
  }
  return (3 - inDir) as Dir;
}

/**
 * Splits an incoming beam traveling in `inDir` through a T-splitter with stem `rot`.
 * Open ports: rot, (rot+1)%4, (rot+3)%4. Closed shield: (rot+2)%4.
 * If the beam hits the closed shield, returns [].
 * Otherwise exits out the two other open ports.
 */
export function splitBeam(inDir: Dir, rot: Dir): Dir[] {
  const entrySide = oppositeDir(inDir);
  const closedSide = oppositeDir(rot);
  if (entrySide === closedSide) {
    return [];
  }
  const openSides: Dir[] = [rot, rotateDirCW(rot, 1), rotateDirCW(rot, 3)];
  const out: Dir[] = [];
  for (const side of openSides) {
    if (side !== entrySide) {
      out.push(side);
    }
  }
  return out;
}

export function cloneGrid(grid: GridState): GridState {
  return {
    width: grid.width,
    height: grid.height,
    tiles: grid.tiles.map((t) => ({ ...t })),
  };
}

export function getTile(grid: GridState, x: number, y: number): Tile | null {
  if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return null;
  return grid.tiles[y * grid.width + x];
}

export function isBeamColor(c: TargetColor | undefined): c is BeamColor {
  return c === 'cyan' || c === 'amber' || c === 'magenta';
}

interface RayNode {
  x: number;
  y: number;
  dir: Dir;
  color: BeamColor;
}

function rayKey(x: number, y: number, dir: Dir, color: BeamColor): string {
  return `${x},${y},${dir},${color}`;
}

/**
 * Pure deterministic grid beam tracer.
 * Deduplicates (x, y, dir, color) states BEFORE enqueueing and enforces
 * a hard MAX_BEAM_SEGMENTS (512) cap so mirror/splitter cycles always terminate instantly.
 */
export function traceBeams(grid: GridState): RaytraceResult {
  const { width, height, tiles } = grid;
  const segments: BeamSegment[] = [];
  const impacts: BeamImpact[] = [];
  const visited = new Set<string>();
  const queue: RayNode[] = [];
  const targetHits = new Map<number, Set<BeamColor>>();

  const enqueue = (x: number, y: number, dir: Dir, color: BeamColor): void => {
    const key = rayKey(x, y, dir, color);
    if (visited.has(key)) return;
    visited.add(key);
    queue.push({ x, y, dir, color });
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const tile = tiles[idx];
      if (tile.kind === 'source') {
        const color: BeamColor = isBeamColor(tile.color) ? tile.color : 'cyan';
        enqueue(x, y, tile.rot, color);
      } else if (tile.kind === 'target') {
        targetHits.set(idx, new Set<BeamColor>());
      }
    }
  }

  let head = 0;
  let truncated = false;

  while (head < queue.length) {
    if (segments.length >= MAX_BEAM_SEGMENTS) {
      truncated = true;
      break;
    }

    const node = queue[head++];
    const { x, y, dir, color } = node;
    const dx = DX[dir];
    const dy = DY[dir];
    const nx = x + dx;
    const ny = y + dy;
    const fromX = x + 0.5;
    const fromY = y + 0.5;

    // Out of bounds -> beam exits at grid edge
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
      const toX = fromX + dx * 0.5;
      const toY = fromY + dy * 0.5;
      segments.push({ fromX, fromY, toX, toY, dir, color, tileX: x, tileY: y });
      impacts.push({ x: toX, y: toY, color, kind: 'edge' });
      continue;
    }

    const nextIdx = ny * width + nx;
    const nextTile = tiles[nextIdx];

    if (nextTile.kind === 'wall' || nextTile.kind === 'source') {
      const toX = fromX + dx * 0.5;
      const toY = fromY + dy * 0.5;
      segments.push({ fromX, fromY, toX, toY, dir, color, tileX: x, tileY: y });
      impacts.push({ x: toX, y: toY, color, kind: 'wall' });
      continue;
    }

    if (nextTile.kind === 'splitter') {
      const outDirs = splitBeam(dir, nextTile.rot);
      if (outDirs.length === 0) {
        // Blocked by flat back shield of the T-splitter
        const toX = nx + 0.5 - dx * 0.28;
        const toY = ny + 0.5 - dy * 0.28;
        segments.push({ fromX, fromY, toX, toY, dir, color, tileX: nx, tileY: ny });
        impacts.push({ x: toX, y: toY, color, kind: 'splitter-back' });
        continue;
      }
      segments.push({
        fromX,
        fromY,
        toX: nx + 0.5,
        toY: ny + 0.5,
        dir,
        color,
        tileX: nx,
        tileY: ny,
      });
      for (const outDir of outDirs) {
        enqueue(nx, ny, outDir, color);
      }
      continue;
    }

    // Beam reaches center of (nx, ny)
    const toX = nx + 0.5;
    const toY = ny + 0.5;
    segments.push({ fromX, fromY, toX, toY, dir, color, tileX: nx, tileY: ny });

    if (nextTile.kind === 'target') {
      const hits = targetHits.get(nextIdx);
      if (hits) hits.add(color);
      impacts.push({ x: toX, y: toY, color, kind: 'target' });
      continue;
    }

    if (nextTile.kind === 'empty') {
      enqueue(nx, ny, dir, color);
      continue;
    }

    if (nextTile.kind === 'mirror') {
      const reflected = reflectMirror(dir, nextTile.rot);
      enqueue(nx, ny, reflected, color);
      continue;
    }

    if (nextTile.kind === 'filter') {
      const nextColor: BeamColor = isBeamColor(nextTile.color) ? nextTile.color : color;
      enqueue(nx, ny, dir, nextColor);
    }
  }

  const targets: TargetStatus[] = [];
  let litTargetCount = 0;

  for (const [idx, received] of targetHits.entries()) {
    const tile = tiles[idx];
    const required: TargetColor = tile.color ?? 'any';
    const receivedColors = Array.from(received);
    const satisfied =
      required === 'any' ? receivedColors.length > 0 : received.has(required);
    if (satisfied) litTargetCount++;
    targets.push({
      x: idx % width,
      y: Math.floor(idx / width),
      required,
      receivedColors,
      satisfied,
    });
  }

  const totalTargetCount = targets.length;
  const solved = totalTargetCount > 0 && litTargetCount === totalTargetCount;

  return {
    segments,
    impacts,
    targets,
    litTargetCount,
    totalTargetCount,
    solved,
    truncated,
  };
}

/**
 * Applies a rotation map (tile index -> Dir) to a cloned copy of the grid.
 */
export function applyRotations(
  grid: GridState,
  rotations: Record<number, Dir>
): GridState {
  const next = cloneGrid(grid);
  for (const [key, rot] of Object.entries(rotations)) {
    const idx = Number(key);
    if (idx >= 0 && idx < next.tiles.length) {
      next.tiles[idx].rot = normalizeDir(rot);
    }
  }
  return next;
}

/**
 * Minimum clicks (allowing both CW and CCW) to turn a tile from `from` to `to`.
 */
export function rotationDistance(kind: TileKind, from: Dir, to: Dir): number {
  if (kind === 'mirror') {
    return (from & 1) === (to & 1) ? 0 : 1;
  }
  if (kind === 'splitter') {
    const diff = ((to - from) % 4 + 4) % 4;
    return diff === 3 ? 1 : diff;
  }
  return 0;
}

/**
 * Exact minimum-move solver for small/medium puzzles (search space <= maxStates).
 * Returns minimum number of clicks (CW or CCW) to solve, or null if unsolved/exceeds budget.
 */
export function findMinMoves(grid: GridState, maxStates = 16384): number | null {
  const rotIndices: number[] = [];
  const stateCounts: number[] = [];
  let totalStates = 1;

  for (let i = 0; i < grid.tiles.length; i++) {
    const t = grid.tiles[i];
    if (!t.rotatable) continue;
    if (t.kind === 'mirror') {
      rotIndices.push(i);
      stateCounts.push(2);
      totalStates *= 2;
    } else if (t.kind === 'splitter') {
      rotIndices.push(i);
      stateCounts.push(4);
      totalStates *= 4;
    }
    if (totalStates > maxStates) return null;
  }

  const work = cloneGrid(grid);
  const initialRots = rotIndices.map((idx) => grid.tiles[idx].rot);
  let best: number | null = null;

  const dfs = (pos: number, movesSoFar: number): void => {
    if (best !== null && movesSoFar >= best) return;
    if (pos === rotIndices.length) {
      if (traceBeams(work).solved) {
        best = movesSoFar;
      }
      return;
    }

    const tileIdx = rotIndices[pos];
    const kind = work.tiles[tileIdx].kind;
    const initRot = initialRots[pos];
    const choices = stateCounts[pos];

    for (let s = 0; s < choices; s++) {
      const rot = s as Dir;
      const dist = rotationDistance(kind, initRot, rot);
      if (best !== null && movesSoFar + dist >= best) continue;
      work.tiles[tileIdx].rot = rot;
      dfs(pos + 1, movesSoFar + dist);
    }
    work.tiles[tileIdx].rot = initRot;
  };

  dfs(0, 0);
  return best;
}
