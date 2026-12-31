import type { Text } from './tr';

export interface Vec2 {
  x: number;
  y: number;
}

export interface WallSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  restitution?: number;
  kind?: 'wall' | 'angled' | 'bumper';
  bumperId?: string;
}

export interface DiamondBumper {
  id: string;
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle?: number;
  restitution?: number;
}

export interface SandTrap {
  points: readonly Vec2[];
}

export interface BoostPad {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Unit direction vector of acceleration */
  dirX: number;
  dirY: number;
  /** Acceleration in world px/s^2 */
  force: number;
}

export interface PortalPair {
  id: string;
  a: Vec2;
  b: Vec2;
  radius: number;
  colorIndex: number;
}

export interface HoleDef {
  id: number;
  name: Text;
  par: number;
  /** One or more closed polygons defining the playable course & outer walls */
  outlines: readonly (readonly Vec2[])[];
  /** Solid closed obstacle polygons carved out of the fairway */
  obstacles?: readonly (readonly Vec2[])[];
  /** Internal walls and angled ricochet deflectors */
  walls: readonly WallSegment[];
  bumpers: readonly DiamondBumper[];
  sandTraps: readonly SandTrap[];
  boostPads: readonly BoostPad[];
  portals: readonly PortalPair[];
  start: Vec2;
  cup: Vec2;
}

export interface BallState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  portalCooldown: number;
  inCup: boolean;
}

export type PhysicsEvent =
  | {
      type: 'wall';
      x: number;
      y: number;
      nx: number;
      ny: number;
      impactSpeed: number;
      angled: boolean;
    }
  | {
      type: 'bumper';
      bumperId: string;
      x: number;
      y: number;
      nx: number;
      ny: number;
      impactSpeed: number;
    }
  | {
      type: 'portal';
      portalId: string;
      from: Vec2;
      to: Vec2;
      colorIndex: number;
    }
  | {
      type: 'boost';
      x: number;
      y: number;
      dirX: number;
      dirY: number;
    }
  | {
      type: 'cup';
      x: number;
      y: number;
    };

export interface TrajectoryPreview {
  points: Vec2[];
  hitPoint: Vec2 | null;
  hitKind: 'wall' | 'angled' | 'bumper' | 'portal' | 'cup' | null;
}

export const WORLD_WIDTH = 960;
export const WORLD_HEIGHT = 560;
export const BALL_RADIUS = 9.5;
export const CUP_RADIUS = 17;
export const MAX_LAUNCH_SPEED = 1040;
export const MAX_BALL_SPEED = 1120;
export const MIN_STOP_SPEED = 6;
export const TURF_DAMP = 0.24;
export const SAND_DAMP = 0.008;
export const PORTAL_COOLDOWN = 0.3;
export const DEFAULT_WALL_RESTITUTION = 0.86;
export const ANGLED_WALL_RESTITUTION = 0.94;
export const DEFAULT_BUMPER_RESTITUTION = 1.12;
export const MAX_STEP_RATIO = 0.4;

export function createBall(x: number, y: number, radius = BALL_RADIUS): BallState {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    radius,
    portalCooldown: 0,
    inCup: false,
  };
}

/** A ball on a boost pad is never at rest: it may be turning around, and the pad pushes it on. */
export function isBallMoving(ball: BallState, hole: Pick<HoleDef, 'boostPads'>): boolean {
  if (ball.inCup) return false;
  return (
    Math.hypot(ball.vx, ball.vy) >= MIN_STOP_SPEED ||
    hole.boostPads.some((pad) => isPointInBoostPad(ball.x, ball.y, pad))
  );
}

/** Returns the 4 world-space vertices of a diamond bumper. */
export function getBumperVertices(b: DiamondBumper): [Vec2, Vec2, Vec2, Vec2] {
  const angle = b.angle ?? 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const local: [Vec2, Vec2, Vec2, Vec2] = [
    { x: 0, y: -b.ry },
    { x: b.rx, y: 0 },
    { x: 0, y: b.ry },
    { x: -b.rx, y: 0 },
  ];
  return local.map((p) => ({
    x: b.x + p.x * cos - p.y * sin,
    y: b.y + p.x * sin + p.y * cos,
  })) as [Vec2, Vec2, Vec2, Vec2];
}

function sameSegmentEndpoints(a: WallSegment, b: WallSegment): boolean {
  const eps = 1e-3;
  const forward =
    Math.abs(a.ax - b.ax) < eps &&
    Math.abs(a.ay - b.ay) < eps &&
    Math.abs(a.bx - b.bx) < eps &&
    Math.abs(a.by - b.by) < eps;
  const reverse =
    Math.abs(a.ax - b.bx) < eps &&
    Math.abs(a.ay - b.by) < eps &&
    Math.abs(a.bx - b.ax) < eps &&
    Math.abs(a.by - b.ay) < eps;
  return forward || reverse;
}

/** Collects all collidable segments for a hole: outline boundaries, obstacles, internal walls, and bumper edges. */
export function collectHoleSegments(hole: HoleDef): WallSegment[] {
  const segs: WallSegment[] = [];

  for (const poly of hole.outlines) {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      segs.push({
        ax: a.x,
        ay: a.y,
        bx: b.x,
        by: b.y,
        restitution: DEFAULT_WALL_RESTITUTION,
        kind: 'wall',
      });
    }
  }

  if (hole.obstacles) {
    for (const poly of hole.obstacles) {
      const n = poly.length;
      for (let i = 0; i < n; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % n];
        segs.push({
          ax: a.x,
          ay: a.y,
          bx: b.x,
          by: b.y,
          restitution: DEFAULT_WALL_RESTITUTION,
          kind: 'wall',
        });
      }
    }
  }

  for (const w of hole.walls) {
    const normalized: WallSegment = {
      ax: w.ax,
      ay: w.ay,
      bx: w.bx,
      by: w.by,
      restitution:
        w.restitution ??
        (w.kind === 'angled' ? ANGLED_WALL_RESTITUTION : DEFAULT_WALL_RESTITUTION),
      kind: w.kind ?? 'wall',
    };
    const existingIdx = segs.findIndex((s) => sameSegmentEndpoints(s, normalized));
    if (existingIdx !== -1) {
      segs[existingIdx] = normalized;
    } else {
      segs.push(normalized);
    }
  }

  for (const bumper of hole.bumpers) {
    const verts = getBumperVertices(bumper);
    const rest = bumper.restitution ?? DEFAULT_BUMPER_RESTITUTION;
    for (let i = 0; i < 4; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % 4];
      segs.push({
        ax: a.x,
        ay: a.y,
        bx: b.x,
        by: b.y,
        restitution: rest,
        kind: 'bumper',
        bumperId: bumper.id,
      });
    }
  }

  return segs;
}

/** Standard ray-casting point-in-polygon check. */
export function pointInPolygon(px: number, py: number, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;

    const intersects =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function isPointInHoleBounds(px: number, py: number, hole: HoleDef): boolean {
  let insideOutline = false;
  for (const poly of hole.outlines) {
    if (pointInPolygon(px, py, poly)) {
      insideOutline = true;
      break;
    }
  }
  if (!insideOutline) return false;
  if (hole.obstacles) {
    for (const obs of hole.obstacles) {
      if (pointInPolygon(px, py, obs)) return false;
    }
  }
  return true;
}

export function isPointInSand(px: number, py: number, sandTraps: readonly SandTrap[]): boolean {
  for (const trap of sandTraps) {
    if (pointInPolygon(px, py, trap.points)) return true;
  }
  return false;
}

export function isPointInBoostPad(px: number, py: number, pad: BoostPad): boolean {
  const dx = px - pad.x;
  const dy = py - pad.y;
  // Local coordinates aligned with pad direction (dirX, dirY)
  const along = dx * pad.dirX + dy * pad.dirY;
  const across = -dx * pad.dirY + dy * pad.dirX;
  return Math.abs(along) <= pad.width * 0.5 && Math.abs(across) <= pad.height * 0.5;
}

export function distancePointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { dist: number; cx: number; cy: number; t: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  let t = 0;
  if (lenSq > 1e-9) {
    t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dist = Math.hypot(px - cx, py - cy);
  return { dist, cx, cy, t };
}

interface ContactCandidate {
  seg: WallSegment;
  cx: number;
  cy: number;
  nx: number;
  ny: number;
  penetration: number;
  isEndpoint: boolean;
}

function findContact(ball: BallState, seg: WallSegment): ContactCandidate | null {
  const { dist, cx, cy, t } = distancePointToSegment(
    ball.x,
    ball.y,
    seg.ax,
    seg.ay,
    seg.bx,
    seg.by
  );
  if (dist >= ball.radius) return null;

  let nx: number;
  let ny: number;
  if (dist > 1e-6) {
    nx = (ball.x - cx) / dist;
    ny = (ball.y - cy) / dist;
  } else {
    // Degenerate overlap: use segment perpendicular facing opposite velocity
    const sx = seg.bx - seg.ax;
    const sy = seg.by - seg.ay;
    const sLen = Math.hypot(sx, sy) || 1;
    nx = -sy / sLen;
    ny = sx / sLen;
    if (ball.vx * nx + ball.vy * ny > 0) {
      nx = -nx;
      ny = -ny;
    }
  }

  return {
    seg,
    cx,
    cy,
    nx,
    ny,
    penetration: ball.radius - dist,
    isEndpoint: t <= 1e-4 || t >= 1 - 1e-4,
  };
}

function clampBallSpeed(ball: BallState): void {
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > MAX_BALL_SPEED) {
    const scale = MAX_BALL_SPEED / speed;
    ball.vx *= scale;
    ball.vy *= scale;
  }
}

/**
 * Resolves circle-segment + endpoint-vertex collisions against a segment list.
 * Prioritizes interior face contacts over endpoint vertices so collinear seams
 * never snag the ball, while sharp corners and endpoints reflect accurately.
 */
export function resolveSegmentCollisions(
  ball: BallState,
  segments: readonly WallSegment[],
  events: PhysicsEvent[]
): void {
  const maxIterations = 3;
  for (let iter = 0; iter < maxIterations; iter++) {
    let best: ContactCandidate | null = null;

    for (let i = 0; i < segments.length; i++) {
      const c = findContact(ball, segments[i]);
      if (!c) continue;
      if (!best) {
        best = c;
      } else if (best.isEndpoint && !c.isEndpoint && c.penetration >= best.penetration * 0.5) {
        // Prefer interior face contact over shared vertex seam
        best = c;
      } else if (best.isEndpoint === c.isEndpoint && c.penetration > best.penetration) {
        best = c;
      }
    }

    if (!best) break;

    // Push ball outside collision margin
    const push = best.penetration + 0.01;
    ball.x += best.nx * push;
    ball.y += best.ny * push;

    // Reflect ONLY when moving into the normal (dot(v, n) < 0)
    const vn = ball.vx * best.nx + ball.vy * best.ny;
    if (vn < 0) {
      const rest = best.seg.restitution ?? DEFAULT_WALL_RESTITUTION;
      ball.vx -= (1 + rest) * vn * best.nx;
      ball.vy -= (1 + rest) * vn * best.ny;
      clampBallSpeed(ball);

      if (best.seg.kind === 'bumper' && best.seg.bumperId) {
        events.push({
          type: 'bumper',
          bumperId: best.seg.bumperId,
          x: best.cx,
          y: best.cy,
          nx: best.nx,
          ny: best.ny,
          impactSpeed: -vn,
        });
      } else {
        events.push({
          type: 'wall',
          x: best.cx,
          y: best.cy,
          nx: best.nx,
          ny: best.ny,
          impactSpeed: -vn,
          angled: best.seg.kind === 'angled',
        });
      }
    }
  }
}

/**
 * Advances ball physics by `dt` seconds using substepped movement
 * (`maxStep <= ball.radius * 0.4`), dt-based exponential friction,
 * boost pads, linked warp portals with exit cooldown, and cup capture.
 */
export function stepBallPhysics(
  ball: BallState,
  hole: HoleDef,
  dt: number,
  precomputedSegments?: readonly WallSegment[]
): PhysicsEvent[] {
  const events: PhysicsEvent[] = [];
  if (ball.inCup || dt <= 0) return events;

  const segments = precomputedSegments ?? collectHoleSegments(hole);
  const speed = Math.hypot(ball.vx, ball.vy);
  const maxStep = Math.max(0.5, ball.radius * MAX_STEP_RATIO);
  const estimatedTravel = (speed + 120) * dt;
  const substeps = Math.min(512, Math.max(1, Math.ceil(estimatedTravel / maxStep)));
  const subDt = dt / substeps;

  let boostedThisStep = false;

  for (let step = 0; step < substeps; step++) {
    if (ball.portalCooldown > 0) {
      ball.portalCooldown = Math.max(0, ball.portalCooldown - subDt);
    }

    // Check boost pads
    let onBoostPad = false;
    for (const pad of hole.boostPads) {
      if (isPointInBoostPad(ball.x, ball.y, pad)) {
        onBoostPad = true;
        ball.vx += pad.dirX * pad.force * subDt;
        ball.vy += pad.dirY * pad.force * subDt;
        clampBallSpeed(ball);
        if (!boostedThisStep) {
          boostedThisStep = true;
          events.push({
            type: 'boost',
            x: ball.x,
            y: ball.y,
            dirX: pad.dirX,
            dirY: pad.dirY,
          });
        }
      }
    }

    // Integrate position
    ball.x += ball.vx * subDt;
    ball.y += ball.vy * subDt;

    // Resolve wall, angled deflector, and diamond bumper collisions
    resolveSegmentCollisions(ball, segments, events);

    // Check linked warp portals
    if (ball.portalCooldown <= 0 && hole.portals.length > 0) {
      for (const pair of hole.portals) {
        const triggerDist = pair.radius + ball.radius * 0.25;
        const distA = Math.hypot(ball.x - pair.a.x, ball.y - pair.a.y);
        const distB = Math.hypot(ball.x - pair.b.x, ball.y - pair.b.y);

        if (distA <= triggerDist || distB <= triggerDist) {
          const from = distA <= triggerDist ? pair.a : pair.b;
          const to = distA <= triggerDist ? pair.b : pair.a;

          ball.x = to.x;
          ball.y = to.y;
          ball.portalCooldown = PORTAL_COOLDOWN;

          // Ensure ball has enough exit speed to leave the destination portal cleanly
          const curSpeed = Math.hypot(ball.vx, ball.vy);
          if (curSpeed > 1e-3 && curSpeed < 95) {
            const boost = 95 / curSpeed;
            ball.vx *= boost;
            ball.vy *= boost;
          }

          events.push({
            type: 'portal',
            portalId: pair.id,
            from: { x: from.x, y: from.y },
            to: { x: to.x, y: to.y },
            colorIndex: pair.colorIndex,
          });
          break;
        }
      }
    }

    // Check cup rim gravity & capture
    const dxCup = hole.cup.x - ball.x;
    const dyCup = hole.cup.y - ball.y;
    const distCup = Math.hypot(dxCup, dyCup);
    const curSpeed = Math.hypot(ball.vx, ball.vy);

    if (distCup < CUP_RADIUS + 3 && curSpeed < 380 && distCup > 1e-3) {
      // Gentle rim pull toward cup center
      const pull = 280 * (1 - distCup / (CUP_RADIUS + 3));
      ball.vx += (dxCup / distCup) * pull * subDt;
      ball.vy += (dyCup / distCup) * pull * subDt;
    }

    const captured =
      (distCup <= CUP_RADIUS * 0.72 && curSpeed <= 440) ||
      (distCup <= CUP_RADIUS * 0.92 && curSpeed <= 230) ||
      (distCup <= CUP_RADIUS && curSpeed <= 75);

    if (captured) {
      ball.x = hole.cup.x;
      ball.y = hole.cup.y;
      ball.vx = 0;
      ball.vy = 0;
      ball.inCup = true;
      events.push({ type: 'cup', x: hole.cup.x, y: hole.cup.y });
      return events;
    }

    // Apply dt-based exponential friction
    const inSand = isPointInSand(ball.x, ball.y, hole.sandTraps);
    const damp = inSand ? SAND_DAMP : TURF_DAMP;
    const factor = Math.pow(damp, subDt);
    ball.vx *= factor;
    ball.vy *= factor;

    // Snap very slow speeds to 0 (when not actively pushed by a boost pad)
    if (!onBoostPad && Math.hypot(ball.vx, ball.vy) < MIN_STOP_SPEED) {
      ball.vx = 0;
      ball.vy = 0;
      break;
    }
  }

  return events;
}

interface RayHit {
  dist: number;
  nx: number;
  ny: number;
  kind: 'wall' | 'angled' | 'bumper' | 'portal' | 'cup';
}

/**
 * Analytic swept circle vs segment (capsule) raycast for crisp 1-bounce trajectory preview.
 */
function raycastCircleVsSegment(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  radius: number,
  maxDist: number,
  seg: WallSegment
): RayHit | null {
  let bestDist = maxDist;
  let bestNx = 0;
  let bestNy = 0;
  let hit = false;

  const sx = seg.bx - seg.ax;
  const sy = seg.by - seg.ay;
  const sLen = Math.hypot(sx, sy);
  if (sLen < 1e-6) return null;

  const tx = sx / sLen;
  const ty = sy / sLen;
  // Two opposing unit normals of the segment
  const normals: [number, number][] = [
    [-ty, tx],
    [ty, -tx],
  ];

  for (const [nx, ny] of normals) {
    const denom = dx * nx + dy * ny;
    if (denom >= -1e-6) continue; // Only hit side facing incoming ray

    const signedDist = (ox - seg.ax) * nx + (oy - seg.ay) * ny;
    const tHit = (radius - signedDist) / denom;
    if (tHit < 0 || tHit >= bestDist) continue;

    const hx = ox + dx * tHit;
    const hy = oy + dy * tHit;
    const proj = (hx - seg.ax) * tx + (hy - seg.ay) * ty;
    if (proj >= 0 && proj <= sLen) {
      bestDist = tHit;
      bestNx = nx;
      bestNy = ny;
      hit = true;
    }
  }

  // Test circle vs both endpoint vertices
  const endpoints: [number, number][] = [
    [seg.ax, seg.ay],
    [seg.bx, seg.by],
  ];
  for (const [ex, ey] of endpoints) {
    const fx = ox - ex;
    const fy = oy - ey;
    const b = fx * dx + fy * dy;
    if (b >= 0) continue; // Moving away from endpoint
    const c = fx * fx + fy * fy - radius * radius;
    const disc = b * b - c;
    if (disc < 0) continue;
    const tHit = -b - Math.sqrt(disc);
    if (tHit >= 0 && tHit < bestDist) {
      const hx = ox + dx * tHit;
      const hy = oy + dy * tHit;
      const len = Math.hypot(hx - ex, hy - ey) || 1;
      bestDist = tHit;
      bestNx = (hx - ex) / len;
      bestNy = (hy - ey) / len;
      hit = true;
    }
  }

  if (!hit) return null;
  return {
    dist: bestDist,
    nx: bestNx,
    ny: bestNy,
    kind: seg.kind ?? 'wall',
  };
}

function raycastPointVsCircle(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  radius: number,
  maxDist: number
): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = fx * dx + fy * dy;
  if (b >= 0) return null;
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t >= 0 && t < maxDist) return t;
  return null;
}

/**
 * Computes a clean 1-bounce trajectory preview from `origin` along `dir`
 * scaled to `totalLength` world pixels.
 */
export function computeTrajectoryPreview(
  origin: Vec2,
  dir: Vec2,
  totalLength: number,
  hole: HoleDef,
  ballRadius = BALL_RADIUS,
  precomputedSegments?: readonly WallSegment[]
): TrajectoryPreview {
  const len = Math.hypot(dir.x, dir.y);
  if (len < 1e-6 || totalLength <= 1) {
    return { points: [{ x: origin.x, y: origin.y }], hitPoint: null, hitKind: null };
  }

  const segments = precomputedSegments ?? collectHoleSegments(hole);
  const dx = dir.x / len;
  const dy = dir.y / len;

  const findFirstHit = (ox: number, oy: number, rdx: number, rdy: number, maxD: number): RayHit | null => {
    let best: RayHit | null = null;
    let limit = maxD;

    for (const seg of segments) {
      const h = raycastCircleVsSegment(ox, oy, rdx, rdy, ballRadius, limit, seg);
      if (h && h.dist < limit) {
        best = h;
        limit = h.dist;
      }
    }

    // Stop preview cleanly at portals or cup center
    for (const pair of hole.portals) {
      for (const p of [pair.a, pair.b]) {
        const d = raycastPointVsCircle(ox, oy, rdx, rdy, p.x, p.y, pair.radius, limit);
        if (d !== null && d < limit) {
          best = { dist: d, nx: -rdx, ny: -rdy, kind: 'portal' };
          limit = d;
        }
      }
    }

    const cupD = raycastPointVsCircle(
      ox,
      oy,
      rdx,
      rdy,
      hole.cup.x,
      hole.cup.y,
      CUP_RADIUS * 0.75,
      limit
    );
    if (cupD !== null && cupD < limit) {
      best = { dist: cupD, nx: -rdx, ny: -rdy, kind: 'cup' };
    }

    return best;
  };

  const points: Vec2[] = [{ x: origin.x, y: origin.y }];
  const firstHit = findFirstHit(origin.x, origin.y, dx, dy, totalLength);

  if (!firstHit) {
    points.push({ x: origin.x + dx * totalLength, y: origin.y + dy * totalLength });
    return { points, hitPoint: null, hitKind: null };
  }

  const p1: Vec2 = {
    x: origin.x + dx * firstHit.dist,
    y: origin.y + dy * firstHit.dist,
  };
  points.push(p1);

  // Stop without reflecting if ray enters a portal or cup
  if (firstHit.kind === 'portal' || firstHit.kind === 'cup') {
    return { points, hitPoint: p1, hitKind: firstHit.kind };
  }

  const remaining = Math.min(totalLength - firstHit.dist, 155);
  if (remaining > 8) {
    const dot = dx * firstHit.nx + dy * firstHit.ny;
    const rx = dx - 2 * dot * firstHit.nx;
    const ry = dy - 2 * dot * firstHit.ny;
    const rLen = Math.hypot(rx, ry) || 1;
    const rdx = rx / rLen;
    const rdy = ry / rLen;

    // Offset slightly along normal to avoid self-intersecting the hit segment
    const startX = p1.x + firstHit.nx * 0.5;
    const startY = p1.y + firstHit.ny * 0.5;
    const secondHit = findFirstHit(startX, startY, rdx, rdy, remaining);
    const seg2Dist = secondHit ? secondHit.dist : remaining;
    points.push({
      x: startX + rdx * seg2Dist,
      y: startY + rdy * seg2Dist,
    });
  }

  return { points, hitPoint: p1, hitKind: firstHit.kind };
}
