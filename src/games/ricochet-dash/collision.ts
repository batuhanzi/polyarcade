export interface Vec2 {
  x: number;
  y: number;
}

export interface ArenaBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type WallSide = 'left' | 'right' | 'top' | 'bottom';

export interface SegmentCircleHit {
  /** Parametric hit position along segment in [0, 1] */
  t: number;
  /** Contact point on the swept path */
  x: number;
  y: number;
  /** Unit normal pointing from circle center toward the hit point */
  nx: number;
  ny: number;
}

export interface SweptSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface WallBounce {
  wall: WallSide;
  x: number;
  y: number;
  nx: number;
  ny: number;
  impactSpeed: number;
}

export interface MotionBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface StepMotionOptions {
  radius: number;
  bounds: ArenaBounds;
  dt: number;
  restitution?: number;
  drag?: number;
  maxStepDist?: number;
}

export interface StepMotionResult {
  x: number;
  y: number;
  vx: number;
  vy: number;
  segments: SweptSegment[];
  bounces: WallBounce[];
}

export interface AimBouncePoint {
  wall: WallSide;
  x: number;
  y: number;
  nx: number;
  ny: number;
}

export interface AimPreviewResult {
  points: Vec2[];
  bounces: AimBouncePoint[];
  totalLength: number;
}

export interface SlingshotVector {
  valid: boolean;
  /** Pull strength normalized to [0, 1] */
  power: number;
  /** Unit launch direction (opposite of drag pull) */
  dx: number;
  dy: number;
  /** Launch speed in px/s */
  speed: number;
  /** Raw pull distance in px */
  pullDist: number;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function getInnerBounds(bounds: ArenaBounds, radius: number): ArenaBounds {
  const r = Math.max(0, radius);
  let left = bounds.left + r;
  let right = bounds.right - r;
  let top = bounds.top + r;
  let bottom = bounds.bottom - r;

  if (left > right) {
    const mid = (bounds.left + bounds.right) * 0.5;
    left = mid;
    right = mid;
  }
  if (top > bottom) {
    const mid = (bounds.top + bounds.bottom) * 0.5;
    top = mid;
    bottom = mid;
  }

  return { left, top, right, bottom };
}

/**
 * Swept segment-vs-circle intersection test.
 * Returns the earliest intersection along segment A->B with a circle at (cx, cy) of radius r,
 * or null if no intersection occurs within t in [0, 1].
 */
export function segmentCircleHit(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  radius: number
): SegmentCircleHit | null {
  if (radius < 0) return null;

  const fx = ax - cx;
  const fy = ay - cy;
  const rSq = radius * radius;
  const c = fx * fx + fy * fy - rSq;

  // Already overlapping or touching at the start of the segment
  if (c <= 0) {
    const dist = Math.hypot(fx, fy);
    if (dist > 1e-9) {
      return { t: 0, x: ax, y: ay, nx: fx / dist, ny: fy / dist };
    }
    const segLen = Math.hypot(bx - ax, by - ay);
    if (segLen > 1e-9) {
      return { t: 0, x: ax, y: ay, nx: -(bx - ax) / segLen, ny: -(by - ay) / segLen };
    }
    return { t: 0, x: ax, y: ay, nx: 1, ny: 0 };
  }

  const dx = bx - ax;
  const dy = by - ay;
  const a = dx * dx + dy * dy;
  if (a <= 1e-12) return null;

  const b = 2 * (fx * dx + fy * dy);
  // Starting outside (c > 0) and moving away or perpendicular -> no forward hit
  if (b >= 0) return null;

  const disc = b * b - 4 * a * c;
  if (disc < -1e-9) return null;

  const sqrtDisc = Math.sqrt(Math.max(0, disc));
  const t = (-b - sqrtDisc) / (2 * a);
  if (t < 0 || t > 1 + 1e-9) return null;

  const tClamped = clamp(t, 0, 1);
  const hitX = ax + dx * tClamped;
  const hitY = ay + dy * tClamped;

  const nRawX = hitX - cx;
  const nRawY = hitY - cy;
  const nLen = Math.hypot(nRawX, nRawY);
  if (nLen > 1e-9) {
    return { t: tClamped, x: hitX, y: hitY, nx: nRawX / nLen, ny: nRawY / nLen };
  }

  const segLen = Math.sqrt(a);
  return {
    t: tClamped,
    x: hitX,
    y: hitY,
    nx: -dx / segLen,
    ny: -dy / segLen,
  };
}

/**
 * Tests a sequence of swept segments in order against a circle,
 * returning the earliest contact (if any).
 */
export function sweepSegmentsCircleHit(
  segments: readonly SweptSegment[],
  cx: number,
  cy: number,
  radius: number
): (SegmentCircleHit & { segmentIndex: number }) | null {
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const hit = segmentCircleHit(s.x0, s.y0, s.x1, s.y1, cx, cy, radius);
    if (hit) {
      return { ...hit, segmentIndex: i };
    }
  }
  return null;
}

/**
 * Advances a moving circular body inside rectangular arena bounds using substepping
 * and continuous wall-TOI reflection so high-speed dashes never tunnel through walls
 * or corners. Returns the final kinematics, every wall bounce, and every swept sub-segment.
 */
export function stepArenaMotion(
  body: MotionBody,
  opts: StepMotionOptions
): StepMotionResult {
  const inner = getInnerBounds(opts.bounds, opts.radius);
  const restitution = opts.restitution ?? 0.94;
  const drag = opts.drag ?? 0;

  let x = clamp(body.x, inner.left, inner.right);
  let y = clamp(body.y, inner.top, inner.bottom);
  let vx = body.vx;
  let vy = body.vy;

  const segments: SweptSegment[] = [];
  const bounces: WallBounce[] = [];

  if (opts.dt <= 0) {
    return { x, y, vx, vy, segments, bounces };
  }

  const speed = Math.hypot(vx, vy);
  const maxStepDist = Math.max(1, opts.maxStepDist ?? Math.max(2, opts.radius * 0.4));
  const substeps = Math.max(1, Math.min(128, Math.ceil((speed * opts.dt) / maxStepDist)));
  const subDt = opts.dt / substeps;

  for (let step = 0; step < substeps; step++) {
    if (drag > 0) {
      const damp = Math.exp(-drag * subDt);
      vx *= damp;
      vy *= damp;
    }

    let rem = subDt;
    let bounceGuard = 0;

    while (rem > 1e-9 && bounceGuard < 8) {
      bounceGuard++;
      const dx = vx * rem;
      const dy = vy * rem;

      let tLeft = Infinity;
      let tRight = Infinity;
      let tTop = Infinity;
      let tBottom = Infinity;

      if (vx < -1e-9 && x + dx < inner.left) {
        tLeft = (inner.left - x) / dx;
      } else if (vx > 1e-9 && x + dx > inner.right) {
        tRight = (inner.right - x) / dx;
      }

      if (vy < -1e-9 && y + dy < inner.top) {
        tTop = (inner.top - y) / dy;
      } else if (vy > 1e-9 && y + dy > inner.bottom) {
        tBottom = (inner.bottom - y) / dy;
      }

      const tMin = Math.min(tLeft, tRight, tTop, tBottom);

      if (!Number.isFinite(tMin) || tMin > 1) {
        const nextX = clamp(x + dx, inner.left, inner.right);
        const nextY = clamp(y + dy, inner.top, inner.bottom);
        if (Math.abs(nextX - x) > 1e-9 || Math.abs(nextY - y) > 1e-9) {
          segments.push({ x0: x, y0: y, x1: nextX, y1: nextY });
        }
        x = nextX;
        y = nextY;
        rem = 0;
        break;
      }

      const tHit = clamp(tMin, 0, 1);
      const hitX = clamp(x + dx * tHit, inner.left, inner.right);
      const hitY = clamp(y + dy * tHit, inner.top, inner.bottom);

      if (Math.abs(hitX - x) > 1e-9 || Math.abs(hitY - y) > 1e-9) {
        segments.push({ x0: x, y0: y, x1: hitX, y1: hitY });
      }
      x = hitX;
      y = hitY;

      const eps = 1e-6;
      if (tLeft <= tMin + eps && vx < 0) {
        x = inner.left;
        bounces.push({
          wall: 'left',
          x: inner.left,
          y,
          nx: 1,
          ny: 0,
          impactSpeed: Math.abs(vx),
        });
        vx = Math.abs(vx) * restitution;
      }
      if (tRight <= tMin + eps && vx > 0) {
        x = inner.right;
        bounces.push({
          wall: 'right',
          x: inner.right,
          y,
          nx: -1,
          ny: 0,
          impactSpeed: Math.abs(vx),
        });
        vx = -Math.abs(vx) * restitution;
      }
      if (tTop <= tMin + eps && vy < 0) {
        y = inner.top;
        bounces.push({
          wall: 'top',
          x,
          y: inner.top,
          nx: 0,
          ny: 1,
          impactSpeed: Math.abs(vy),
        });
        vy = Math.abs(vy) * restitution;
      }
      if (tBottom <= tMin + eps && vy > 0) {
        y = inner.bottom;
        bounces.push({
          wall: 'bottom',
          x,
          y: inner.bottom,
          nx: 0,
          ny: -1,
          impactSpeed: Math.abs(vy),
        });
        vy = -Math.abs(vy) * restitution;
      }

      rem *= 1 - tHit;
      if (Math.hypot(vx, vy) < 1e-6) {
        break;
      }
    }
  }

  return { x, y, vx, vy, segments, bounces };
}

/**
 * Casts an aim-preview ray from (originX, originY) along (dirX, dirY) up to maxLength,
 * computing exact arena-wall reflections up to maxBounces (default 1 bounce).
 */
export function traceAimPreview(
  originX: number,
  originY: number,
  dirX: number,
  dirY: number,
  maxLength: number,
  radius: number,
  bounds: ArenaBounds,
  maxBounces = 1
): AimPreviewResult {
  const inner = getInnerBounds(bounds, radius);
  let x = clamp(originX, inner.left, inner.right);
  let y = clamp(originY, inner.top, inner.bottom);

  const len = Math.hypot(dirX, dirY);
  if (len <= 1e-9 || maxLength <= 0) {
    return { points: [{ x, y }], bounces: [], totalLength: 0 };
  }

  let dx = dirX / len;
  let dy = dirY / len;
  let remaining = maxLength;
  let totalLength = 0;

  const points: Vec2[] = [{ x, y }];
  const bounces: AimBouncePoint[] = [];

  for (let iter = 0; iter <= maxBounces + 2 && remaining > 1e-6; iter++) {
    let dLeft = Infinity;
    let dRight = Infinity;
    let dTop = Infinity;
    let dBottom = Infinity;

    if (dx < -1e-9) {
      dLeft = Math.max(0, (inner.left - x) / dx);
    } else if (dx > 1e-9) {
      dRight = Math.max(0, (inner.right - x) / dx);
    }

    if (dy < -1e-9) {
      dTop = Math.max(0, (inner.top - y) / dy);
    } else if (dy > 1e-9) {
      dBottom = Math.max(0, (inner.bottom - y) / dy);
    }

    const dMin = Math.min(dLeft, dRight, dTop, dBottom);

    if (!Number.isFinite(dMin) || dMin >= remaining) {
      const endX = clamp(x + dx * remaining, inner.left, inner.right);
      const endY = clamp(y + dy * remaining, inner.top, inner.bottom);
      totalLength += Math.hypot(endX - x, endY - y);
      points.push({ x: endX, y: endY });
      break;
    }

    const hitX = clamp(x + dx * dMin, inner.left, inner.right);
    const hitY = clamp(y + dy * dMin, inner.top, inner.bottom);
    totalLength += Math.hypot(hitX - x, hitY - y);
    points.push({ x: hitX, y: hitY });

    x = hitX;
    y = hitY;
    remaining -= dMin;

    // Stop at this wall if we've already used up all allowed bounces
    if (bounces.length >= maxBounces) {
      break;
    }

    const eps = 1e-5;
    let hitWall: WallSide | null = null;
    let nx = 0;
    let ny = 0;

    if (dLeft <= dMin + eps && dx < 0) {
      x = inner.left;
      dx = -dx;
      hitWall = 'left';
      nx += 1;
    }
    if (dRight <= dMin + eps && dx > 0) {
      x = inner.right;
      dx = -dx;
      hitWall = 'right';
      nx -= 1;
    }
    if (dTop <= dMin + eps && dy < 0) {
      y = inner.top;
      dy = -dy;
      hitWall = hitWall ?? 'top';
      ny += 1;
    }
    if (dBottom <= dMin + eps && dy > 0) {
      y = inner.bottom;
      dy = -dy;
      hitWall = hitWall ?? 'bottom';
      ny -= 1;
    }

    if (hitWall) {
      const nLen = Math.hypot(nx, ny) || 1;
      bounces.push({ wall: hitWall, x, y, nx: nx / nLen, ny: ny / nLen });
    } else {
      break;
    }
  }

  return { points, bounces, totalLength };
}

/**
 * Computes slingshot launch direction and velocity from a pointer drag gesture.
 * Pulling backward (anchor -> current) launches forward (current -> anchor).
 */
export function computeSlingshotVector(
  anchorX: number,
  anchorY: number,
  currentX: number,
  currentY: number,
  minPull: number,
  maxPull: number,
  minSpeed: number,
  maxSpeed: number
): SlingshotVector {
  const rawX = anchorX - currentX;
  const rawY = anchorY - currentY;
  const pullDist = Math.hypot(rawX, rawY);

  if (pullDist < minPull || pullDist <= 1e-9) {
    return { valid: false, power: 0, dx: 0, dy: 0, speed: 0, pullDist };
  }

  const span = Math.max(1, maxPull - minPull);
  const power = clamp((pullDist - minPull) / span, 0, 1);
  // Subtle ease-out curve so medium drags feel snappy and responsive
  const easedPower = 1 - Math.pow(1 - power, 1.35);
  const speed = minSpeed + (maxSpeed - minSpeed) * easedPower;

  return {
    valid: true,
    power,
    dx: rawX / pullDist,
    dy: rawY / pullDist,
    speed,
    pullDist,
  };
}
