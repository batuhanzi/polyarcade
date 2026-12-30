import { describe, expect, it } from 'vitest';
import {
  computeSlingshotVector,
  predictDash,
  segmentCircleHit,
  stepArenaMotion,
  sweepSegmentsCircleHit,
  type ArenaBounds,
} from '../collision';

const BOUNDS: ArenaBounds = { left: 20, top: 20, right: 620, bottom: 420 };

describe('segmentCircleHit', () => {
  it('detects a direct hit along the segment and returns exact entry point & normal', () => {
    const hit = segmentCircleHit(0, 0, 100, 0, 50, 0, 10);
    expect(hit).not.toBeNull();
    expect(hit!.t).toBeCloseTo(0.4, 6);
    expect(hit!.x).toBeCloseTo(40, 6);
    expect(hit!.y).toBeCloseTo(0, 6);
    expect(hit!.nx).toBeCloseTo(-1, 6);
    expect(hit!.ny).toBeCloseTo(0, 6);
  });

  it('detects an exact grazing (tangent) hit', () => {
    const hit = segmentCircleHit(0, 0, 100, 0, 50, 10, 10);
    expect(hit).not.toBeNull();
    expect(hit!.t).toBeCloseTo(0.5, 6);
    expect(hit!.x).toBeCloseTo(50, 6);
    expect(hit!.y).toBeCloseTo(0, 6);
    expect(hit!.nx).toBeCloseTo(0, 6);
    expect(hit!.ny).toBeCloseTo(-1, 6);
  });

  it('returns null on a clean miss just outside the combined radius', () => {
    const hit = segmentCircleHit(0, 0, 100, 0, 50, 10.05, 10);
    expect(hit).toBeNull();
  });

  it('returns null when the circle is strictly behind the segment start', () => {
    const hit = segmentCircleHit(0, 0, 100, 0, -25, 0, 10);
    expect(hit).toBeNull();
  });

  it('returns null when the circle lies ahead beyond the segment end', () => {
    const hit = segmentCircleHit(0, 0, 20, 0, 50, 0, 10);
    expect(hit).toBeNull();
  });

  it('returns t = 0 when starting already overlapping the circle', () => {
    const hit = segmentCircleHit(45, 0, 100, 0, 50, 0, 10);
    expect(hit).not.toBeNull();
    expect(hit!.t).toBe(0);
    expect(hit!.x).toBe(45);
    expect(hit!.y).toBe(0);
    expect(hit!.nx).toBeCloseTo(-1, 6);
    expect(hit!.ny).toBeCloseTo(0, 6);
  });

  it('prevents tunneling for extreme high-speed segments passing completely through a small target', () => {
    // Segment jumps 3000px in one tick straight through a radius-8 circle at (1500, 0)
    const hit = segmentCircleHit(0, 0, 3000, 0, 1500, 0, 8);
    expect(hit).not.toBeNull();
    expect(hit!.x).toBeCloseTo(1492, 5);
    expect(hit!.y).toBeCloseTo(0, 5);
  });

  it('handles zero-length stationary segments for overlap vs miss', () => {
    const hit = segmentCircleHit(10, 0, 10, 0, 15, 0, 10);
    expect(hit).not.toBeNull();
    expect(hit!.t).toBe(0);
    expect(hit!.nx).toBeCloseTo(-1, 6);

    const miss = segmentCircleHit(10, 0, 10, 0, 30, 0, 10);
    expect(miss).toBeNull();
  });
});

describe('stepArenaMotion', () => {
  const radius = 13;

  it('reflects cleanly off the right wall without tunneling at high speed', () => {
    const res = stepArenaMotion(
      { x: 580, y: 200, vx: 3200, vy: 0 },
      { radius, bounds: BOUNDS, dt: 0.05, restitution: 1 }
    );
    expect(res.bounces.length).toBeGreaterThanOrEqual(1);
    expect(res.bounces[0].wall).toBe('right');
    expect(res.bounces[0].nx).toBe(-1);
    expect(res.vx).toBeLessThan(0);
    expect(res.x).toBeGreaterThanOrEqual(BOUNDS.left + radius);
    expect(res.x).toBeLessThanOrEqual(BOUNDS.right - radius);
  });

  it('reflects cleanly off the left wall without tunneling at high speed', () => {
    const res = stepArenaMotion(
      { x: 60, y: 200, vx: -3200, vy: 0 },
      { radius, bounds: BOUNDS, dt: 0.05, restitution: 1 }
    );
    expect(res.bounces.length).toBeGreaterThanOrEqual(1);
    expect(res.bounces[0].wall).toBe('left');
    expect(res.bounces[0].nx).toBe(1);
    expect(res.vx).toBeGreaterThan(0);
    expect(res.x).toBeGreaterThanOrEqual(BOUNDS.left + radius);
    expect(res.x).toBeLessThanOrEqual(BOUNDS.right - radius);
  });

  it('reflects cleanly off the top wall without tunneling at high speed', () => {
    const res = stepArenaMotion(
      { x: 300, y: 60, vx: 0, vy: -3200 },
      { radius, bounds: BOUNDS, dt: 0.05, restitution: 1 }
    );
    expect(res.bounces.length).toBeGreaterThanOrEqual(1);
    expect(res.bounces[0].wall).toBe('top');
    expect(res.bounces[0].ny).toBe(1);
    expect(res.vy).toBeGreaterThan(0);
    expect(res.y).toBeGreaterThanOrEqual(BOUNDS.top + radius);
    expect(res.y).toBeLessThanOrEqual(BOUNDS.bottom - radius);
  });

  it('reflects cleanly off the bottom wall without tunneling at high speed', () => {
    const res = stepArenaMotion(
      { x: 300, y: 380, vx: 0, vy: 3200 },
      { radius, bounds: BOUNDS, dt: 0.05, restitution: 1 }
    );
    expect(res.bounces.length).toBeGreaterThanOrEqual(1);
    expect(res.bounces[0].wall).toBe('bottom');
    expect(res.bounces[0].ny).toBe(-1);
    expect(res.vy).toBeLessThan(0);
    expect(res.y).toBeGreaterThanOrEqual(BOUNDS.top + radius);
    expect(res.y).toBeLessThanOrEqual(BOUNDS.bottom - radius);
  });

  it('stays strictly inside bounds across multiple rapid bounces and detects targets along swept segments', () => {
    // Shoot diagonally into top-right corner at extreme speed
    const res = stepArenaMotion(
      { x: 540, y: 80, vx: 4500, vy: -4500 },
      { radius, bounds: BOUNDS, dt: 0.05, restitution: 0.94 }
    );

    expect(res.bounces.length).toBeGreaterThanOrEqual(2);
    expect(res.x).toBeGreaterThanOrEqual(BOUNDS.left + radius);
    expect(res.x).toBeLessThanOrEqual(BOUNDS.right - radius);
    expect(res.y).toBeGreaterThanOrEqual(BOUNDS.top + radius);
    expect(res.y).toBeLessThanOrEqual(BOUNDS.bottom - radius);

    // Every swept segment endpoint must remain inside the inner arena bounds
    for (const seg of res.segments) {
      expect(seg.x0).toBeGreaterThanOrEqual(BOUNDS.left + radius - 1e-6);
      expect(seg.x0).toBeLessThanOrEqual(BOUNDS.right - radius + 1e-6);
      expect(seg.y0).toBeGreaterThanOrEqual(BOUNDS.top + radius - 1e-6);
      expect(seg.y0).toBeLessThanOrEqual(BOUNDS.bottom - radius + 1e-6);
      expect(seg.x1).toBeGreaterThanOrEqual(BOUNDS.left + radius - 1e-6);
      expect(seg.x1).toBeLessThanOrEqual(BOUNDS.right - radius + 1e-6);
      expect(seg.y1).toBeGreaterThanOrEqual(BOUNDS.top + radius - 1e-6);
      expect(seg.y1).toBeLessThanOrEqual(BOUNDS.bottom - radius + 1e-6);
    }

    // A target placed right on the bounce path near the top-right corner is still detected
    const cornerHit = sweepSegmentsCircleHit(res.segments, 575, 45, radius + 15);
    expect(cornerHit).not.toBeNull();
  });
});

describe('predictDash', () => {
  // The game's own numbers
  const bounds: ArenaBounds = { left: 0, top: 0, right: 800, bottom: 500 };
  const physics = { radius: 13, bounds, restitution: 0.94, drag: 1.55 };
  const stopSpeed = 22;

  const simulate = (x: number, y: number, vx: number, vy: number, dt: number) => {
    let body = { x, y, vx, vy };
    let bounces = 0;
    while (Math.hypot(body.vx, body.vy) >= stopSpeed) {
      const step = stepArenaMotion(body, { ...physics, dt });
      bounces += step.bounces.length;
      body = step;
    }
    return { x: body.x, y: body.y, bounces };
  };

  // 1/300 is a 60 Hz frame in slow motion
  it.each([1 / 144, 1 / 60, 1 / 30, 1 / 300])('ends where a dash stepped by %f s ends', (dt) => {
    let mostBounces = 0;
    for (const speed of [640, 1000, 1440]) {
      for (let i = 0; i < 48; i++) {
        const angle = (i / 48) * Math.PI * 2 + 0.05;
        const x = 60 + ((i * 137) % 680);
        const y = 60 + ((i * 71) % 380);
        const vx = Math.cos(angle) * speed;
        const vy = Math.sin(angle) * speed;
        const real = simulate(x, y, vx, vy, dt);
        const path = predictDash({ x, y, vx, vy }, { ...physics, stopSpeed });
        const end = path.points[path.points.length - 1];
        // Of up to 900 px; the rest is the size of the simulated steps
        expect(Math.hypot(end.x - real.x, end.y - real.y)).toBeLessThan(dt > 1 / 40 ? 9 : 6);
        mostBounces = Math.max(mostBounces, real.bounces);
      }
    }
    expect(mostBounces).toBeGreaterThanOrEqual(3);
  });

  it('bends at each wall, losing speed only across that wall', () => {
    const path = predictDash(
      { x: 400, y: 250, vx: 900, vy: 900 },
      { ...physics, drag: 1, stopSpeed }
    );
    expect(path.points[1].x).toBeCloseTo(637, 5);
    expect(path.points[1].y).toBeCloseTo(487, 5);
    const [, a, b] = path.points;
    expect((b.y - a.y) / (b.x - a.x)).toBeCloseTo(-0.94, 5);
  });

  it('turns straight back out of a corner', () => {
    const path = predictDash({ x: 100, y: 100, vx: -700, vy: -700 }, { ...physics, stopSpeed });
    expect(path.points[1].x).toBeCloseTo(13, 5);
    expect(path.points[1].y).toBeCloseTo(13, 5);
    expect(path.points[2].x).toBeCloseTo(path.points[2].y, 5);
    expect(path.points[2].x).toBeGreaterThan(100);
  });

  it('is a single point when there is no speed', () => {
    const path = predictDash({ x: 50, y: 60, vx: 0, vy: 0 }, { ...physics, stopSpeed });
    expect(path).toEqual({ points: [{ x: 50, y: 60 }], totalLength: 0 });
  });
});

describe('computeSlingshotVector', () => {
  it('cancels drags shorter than minPull and launches opposite the drag vector', () => {
    const cancelled = computeSlingshotVector(100, 100, 106, 104, 14, 160, 700, 1600);
    expect(cancelled.valid).toBe(false);
    expect(cancelled.speed).toBe(0);

    const launch = computeSlingshotVector(100, 100, 100, 200, 14, 160, 700, 1600);
    expect(launch.valid).toBe(true);
    expect(launch.dx).toBeCloseTo(0, 6);
    expect(launch.dy).toBeCloseTo(-1, 6);
    expect(launch.speed).toBeGreaterThan(700);
    expect(launch.speed).toBeLessThanOrEqual(1600);
  });
});
