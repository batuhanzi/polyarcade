import { describe, expect, it } from 'vitest';
import {
  computeSlingshotVector,
  segmentCircleHit,
  stepArenaMotion,
  sweepSegmentsCircleHit,
  traceAimPreview,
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

describe('traceAimPreview', () => {
  const radius = 10;
  // Inner bounds: x in [30, 610], y in [30, 410]

  it('returns a straight 2-point segment when no wall is reached within maxLength', () => {
    const preview = traceAimPreview(300, 200, 1, 0, 150, radius, BOUNDS, 1);
    expect(preview.bounces).toHaveLength(0);
    expect(preview.points).toHaveLength(2);
    expect(preview.points[0]).toEqual({ x: 300, y: 200 });
    expect(preview.points[1].x).toBeCloseTo(450, 5);
    expect(preview.points[1].y).toBeCloseTo(200, 5);
    expect(preview.totalLength).toBeCloseTo(150, 5);
  });

  it('computes an exact 45-degree 1-bounce reflection off the top wall', () => {
    // From (200, 130) moving along (1, -1) normalized: hits top inner wall y=30 at x=300 (dist = 100*sqrt(2) ≈ 141.42)
    // Remaining length = 100*sqrt(2) reflects downward-right to (400, 130)
    const maxLen = 200 * Math.SQRT2;
    const preview = traceAimPreview(200, 130, 1, -1, maxLen, radius, BOUNDS, 1);

    expect(preview.bounces).toHaveLength(1);
    expect(preview.bounces[0].wall).toBe('top');
    expect(preview.bounces[0].x).toBeCloseTo(300, 5);
    expect(preview.bounces[0].y).toBeCloseTo(30, 5);
    expect(preview.bounces[0].nx).toBeCloseTo(0, 5);
    expect(preview.bounces[0].ny).toBeCloseTo(1, 5);

    expect(preview.points).toHaveLength(3);
    expect(preview.points[1].x).toBeCloseTo(300, 5);
    expect(preview.points[1].y).toBeCloseTo(30, 5);
    expect(preview.points[2].x).toBeCloseTo(400, 5);
    expect(preview.points[2].y).toBeCloseTo(130, 5);
    expect(preview.totalLength).toBeCloseTo(maxLen, 4);
  });

  it('stops cleanly at the second wall when maxBounces = 1', () => {
    // Aim right from (510, 200) with maxLength 1000: bounces off right wall (610) then stops at left wall (30)
    const preview = traceAimPreview(510, 200, 1, 0, 1000, radius, BOUNDS, 1);
    expect(preview.bounces).toHaveLength(1);
    expect(preview.bounces[0].wall).toBe('right');
    expect(preview.points).toHaveLength(3);
    expect(preview.points[1].x).toBeCloseTo(610, 5);
    expect(preview.points[2].x).toBeCloseTo(30, 5);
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
