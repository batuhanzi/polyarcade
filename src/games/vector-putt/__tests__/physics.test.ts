import { describe, expect, it } from 'vitest';
import { HOLES, TOTAL_PAR } from '../levels';
import {
  BALL_RADIUS,
  CUP_RADIUS,
  MAX_LAUNCH_SPEED,
  MIN_STOP_SPEED,
  PORTAL_COOLDOWN,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  collectHoleSegments,
  computeTrajectoryPreview,
  createBall,
  distancePointToSegment,
  isBallMoving,
  isPointInBoostPad,
  isPointInHoleBounds,
  isPointInSand,
  resolveSegmentCollisions,
  stepBallPhysics,
  type HoleDef,
  type PhysicsEvent,
  type WallSegment,
} from '../physics';

function makeBoxHole(overrides: Partial<HoleDef> = {}): HoleDef {
  return {
    id: 99,
    name: 'Straightaway',
    par: 2,
    outlines: [
      [
        { x: 0, y: 0 },
        { x: 400, y: 0 },
        { x: 400, y: 300 },
        { x: 0, y: 300 },
      ],
    ],
    walls: [],
    bumpers: [],
    sandTraps: [],
    boostPads: [],
    portals: [],
    start: { x: 60, y: 150 },
    cup: { x: 340, y: 150 },
    ...overrides,
  };
}

describe('Vector Putt — Physics Engine', () => {
  it('reflects circle-segment collisions accurately and ignores outward velocity', () => {
    const seg: WallSegment = { ax: 200, ay: 0, bx: 200, by: 300, restitution: 1, kind: 'wall' };

    // Ball overlapping vertical wall moving right (dot(v, n) < 0)
    const ball = createBall(195, 150, 10);
    ball.vx = 200;
    ball.vy = 50;
    const events: PhysicsEvent[] = [];
    resolveSegmentCollisions(ball, [seg], events);

    expect(ball.x).toBeLessThanOrEqual(190);
    expect(ball.vx).toBeCloseTo(-200, 1);
    expect(ball.vy).toBeCloseTo(50, 1);
    expect(events.some((e) => e.type === 'wall')).toBe(true);

    // Ball overlapping same wall but already moving LEFT (dot(v, n) > 0) must NOT reflect back
    const recedingBall = createBall(195, 150, 10);
    recedingBall.vx = -150;
    recedingBall.vy = 20;
    const recedingEvents: PhysicsEvent[] = [];
    resolveSegmentCollisions(recedingBall, [seg], recedingEvents);

    expect(recedingBall.x).toBeLessThanOrEqual(190);
    expect(recedingBall.vx).toBeCloseTo(-150, 1);
    expect(recedingEvents.length).toBe(0);
  });

  it('bounces off a 45-degree angled wall cleanly', () => {
    const hole = makeBoxHole({
      walls: [{ ax: 240, ay: 100, bx: 300, by: 160, restitution: 1, kind: 'angled' }],
      cup: { x: 350, y: 260 },
    });
    const ball = createBall(180, 130, BALL_RADIUS);
    ball.vx = 400;
    ball.vy = 0;

    let hitAngled = false;
    for (let i = 0; i < 30; i++) {
      const evs = stepBallPhysics(ball, hole, 0.016);
      if (evs.some((e) => e.type === 'wall' && e.angled)) {
        hitAngled = true;
        break;
      }
    }

    expect(hitAngled).toBe(true);
    // Hitting a +45° wall from the left reflects downward (+vy) with near-zero vx
    expect(ball.vy).toBeGreaterThan(200);
    expect(Math.abs(ball.vx)).toBeLessThan(25);
  });

  it('handles high-speed 90-degree corner and endpoint vertex bounces without tunneling', () => {
    const hole = makeBoxHole({
      cup: { x: 40, y: 260 },
    });
    const ball = createBall(340, 240, BALL_RADIUS);
    // Fire fast directly into bottom-right corner (400, 300)
    ball.vx = 980;
    ball.vy = 980;

    // Check immediate post-corner rebound (before ball crosses the box to hit top/left walls)
    for (let i = 0; i < 12; i++) {
      stepBallPhysics(ball, hole, 0.016);
      expect(ball.x).toBeGreaterThanOrEqual(BALL_RADIUS - 0.5);
      expect(ball.x).toBeLessThanOrEqual(400 - BALL_RADIUS + 0.5);
      expect(ball.y).toBeGreaterThanOrEqual(BALL_RADIUS - 0.5);
      expect(ball.y).toBeLessThanOrEqual(300 - BALL_RADIUS + 0.5);
    }

    // Velocity should have reversed out of the corner
    expect(ball.vx).toBeLessThan(0);
    expect(ball.vy).toBeLessThan(0);

    // Continue simulating high-speed rebounds across the box — must never tunnel out
    for (let i = 0; i < 35; i++) {
      stepBallPhysics(ball, hole, 0.016);
      expect(ball.x).toBeGreaterThanOrEqual(BALL_RADIUS - 0.5);
      expect(ball.x).toBeLessThanOrEqual(400 - BALL_RADIUS + 0.5);
      expect(ball.y).toBeGreaterThanOrEqual(BALL_RADIUS - 0.5);
      expect(ball.y).toBeLessThanOrEqual(300 - BALL_RADIUS + 0.5);
    }

    // Endpoint vertex reflection test
    const endpointSeg: WallSegment = { ax: 150, ay: 150, bx: 250, by: 150, restitution: 1 };
    const vBall = createBall(143, 150, 10);
    vBall.vx = 300;
    vBall.vy = 0;
    const evs: PhysicsEvent[] = [];
    resolveSegmentCollisions(vBall, [endpointSeg], evs);
    expect(vBall.vx).toBeCloseTo(-300, 1);
    expect(vBall.x).toBeLessThanOrEqual(140);
  });

  it('applies dt-based exponential friction, sand drag, and snaps speeds < 6 px/s to 0', () => {
    const hole = makeBoxHole({ cup: { x: 350, y: 260 } });

    // Frame-rate invariance: 1 step of 0.1s vs 10 steps of 0.01s
    const b1 = createBall(100, 150);
    b1.vx = 300;
    stepBallPhysics(b1, hole, 0.1);

    const b2 = createBall(100, 150);
    b2.vx = 300;
    for (let i = 0; i < 10; i++) {
      stepBallPhysics(b2, hole, 0.01);
    }
    expect(Math.abs(b1.vx - b2.vx)).toBeLessThan(1.5);

    // Sand slows ball much faster than standard turf
    const sandHole = makeBoxHole({
      cup: { x: 350, y: 260 },
      sandTraps: [
        {
          points: [
            { x: 80, y: 100 },
            { x: 260, y: 100 },
            { x: 260, y: 200 },
            { x: 80, y: 200 },
          ],
        },
      ],
    });
    const turfBall = createBall(100, 150);
    turfBall.vx = 320;
    const sandBall = createBall(100, 150);
    sandBall.vx = 320;

    stepBallPhysics(turfBall, hole, 0.2);
    stepBallPhysics(sandBall, sandHole, 0.2);
    expect(sandBall.vx).toBeLessThan(turfBall.vx * 0.6);

    // Speed below MIN_STOP_SPEED snaps cleanly to 0
    const slowBall = createBall(100, 150);
    slowBall.vx = MIN_STOP_SPEED - 0.5;
    slowBall.vy = 0;
    stepBallPhysics(slowBall, hole, 0.016);
    expect(slowBall.vx).toBe(0);
    expect(slowBall.vy).toBe(0);
  });

  it('enforces 0.3s portal exit cooldown to prevent infinite warp loops', () => {
    const hole = makeBoxHole({
      cup: { x: 360, y: 260 },
      portals: [
        {
          id: 'p1',
          a: { x: 120, y: 150 },
          b: { x: 280, y: 150 },
          radius: 20,
          colorIndex: 1,
        },
      ],
    });

    const ball = createBall(90, 150);
    ball.vx = 250;
    ball.vy = 0;

    let portalCount = 0;
    let firstPortalFrame = -1;
    for (let i = 0; i < 15; i++) {
      const evs = stepBallPhysics(ball, hole, 0.016);
      for (const e of evs) {
        if (e.type === 'portal') {
          portalCount += 1;
          if (firstPortalFrame === -1) firstPortalFrame = i;
        }
      }
    }

    // Must warp exactly once from A -> B and NOT loop back immediately
    expect(portalCount).toBe(1);
    expect(ball.x).toBeGreaterThan(280);
    expect(ball.portalCooldown).toBeGreaterThan(0);
    expect(ball.portalCooldown).toBeLessThanOrEqual(PORTAL_COOLDOWN);

    // Wait out cooldown and confirm re-entry works again
    const reverseBall = createBall(280, 150);
    reverseBall.vx = -150;
    reverseBall.portalCooldown = 0.01;
    const ev1 = stepBallPhysics(reverseBall, hole, 0.005);
    expect(ev1.some((e) => e.type === 'portal')).toBe(false);

    // After cooldown hits 0, entering portal B warps back to A
    reverseBall.x = 280;
    reverseBall.y = 150;
    reverseBall.portalCooldown = 0;
    const ev2 = stepBallPhysics(reverseBall, hole, 0.016);
    expect(ev2.some((e) => e.type === 'portal')).toBe(true);
    expect(reverseBall.x).toBeLessThan(150);
  });

  it('accelerates ball on boost pads and captures ball in cup', () => {
    const hole = makeBoxHole({
      boostPads: [
        {
          x: 160,
          y: 150,
          width: 100,
          height: 50,
          dirX: 1,
          dirY: 0,
          force: 1000,
        },
      ],
      cup: { x: 330, y: 150 },
    });

    const ball = createBall(125, 150);
    ball.vx = 80;
    const evs = stepBallPhysics(ball, hole, 0.05);
    expect(evs.some((e) => e.type === 'boost')).toBe(true);
    expect(ball.vx).toBeGreaterThan(100);

    // Cup capture test
    const puttBall = createBall(300, 150);
    puttBall.vx = 140;
    let sunk = false;
    for (let i = 0; i < 40; i++) {
      const e = stepBallPhysics(puttBall, hole, 0.016);
      if (e.some((x) => x.type === 'cup')) {
        sunk = true;
        break;
      }
    }
    expect(sunk).toBe(true);
    expect(puttBall.inCup).toBe(true);
    expect(puttBall.vx).toBe(0);
    expect(puttBall.vy).toBe(0);
  });

  it('computes a 1-bounce trajectory preview off walls', () => {
    const hole = makeBoxHole({ cup: { x: 350, y: 260 } });
    const preview = computeTrajectoryPreview(
      { x: 100, y: 60 },
      { x: 1, y: -1 },
      220,
      hole
    );
    expect(preview.points.length).toBe(3);
    expect(preview.hitPoint).not.toBeNull();
    // Bounce off top wall (y=0) sends ray downward (y increases on final point)
    expect(preview.points[2].y).toBeGreaterThan(preview.points[1].y);
  });
});

describe('Vector Putt — 9-Hole Course Structural Validation', () => {
  it('defines exactly 9 distinct holes with valid pars and positive total par', () => {
    expect(HOLES).toHaveLength(9);
    expect(TOTAL_PAR).toBeGreaterThanOrEqual(18);
    expect(TOTAL_PAR).toBeLessThanOrEqual(45);

    const names = new Set<string>();
    const signatures = new Set<string>();

    for (let i = 0; i < HOLES.length; i++) {
      const h = HOLES[i];
      expect(h.id).toBe(i + 1);
      expect(Number.isInteger(h.par)).toBe(true);
      expect(h.par).toBeGreaterThanOrEqual(2);
      expect(h.par).toBeLessThanOrEqual(5);
      expect(h.name.trim().length).toBeGreaterThan(0);
      names.add(h.name);

      // Distinct layout signature combining outline geometry, start, cup, and mechanics
      const sig = JSON.stringify({
        outlines: h.outlines,
        start: h.start,
        cup: h.cup,
        bumpers: h.bumpers.length,
        sand: h.sandTraps.length,
        boost: h.boostPads.length,
        portals: h.portals.length,
      });
      signatures.add(sig);
    }

    expect(names.size).toBe(9);
    expect(signatures.size).toBe(9);
  });

  it('keeps every hole start, cup, portals, bumpers, and pads strictly inside playable bounds', () => {
    for (const hole of HOLES) {
      // Outline coordinates inside virtual world space
      expect(hole.outlines.length).toBeGreaterThanOrEqual(1);
      for (const poly of hole.outlines) {
        expect(poly.length).toBeGreaterThanOrEqual(3);
        for (const p of poly) {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThanOrEqual(WORLD_WIDTH);
          expect(p.y).toBeGreaterThanOrEqual(0);
          expect(p.y).toBeLessThanOrEqual(WORLD_HEIGHT);
        }
      }

      // Start and cup inside bounds & well separated
      expect(
        isPointInHoleBounds(hole.start.x, hole.start.y, hole),
        `Hole ${hole.id} start must be inside bounds`
      ).toBe(true);
      expect(
        isPointInHoleBounds(hole.cup.x, hole.cup.y, hole),
        `Hole ${hole.id} cup must be inside bounds`
      ).toBe(true);
      expect(
        Math.hypot(hole.cup.x - hole.start.x, hole.cup.y - hole.start.y),
        `Hole ${hole.id} start & cup too close`
      ).toBeGreaterThanOrEqual(120);

      // Start & cup should not sit inside sand traps
      expect(isPointInSand(hole.start.x, hole.start.y, hole.sandTraps)).toBe(false);
      expect(isPointInSand(hole.cup.x, hole.cup.y, hole.sandTraps)).toBe(false);

      // Start & cup clear of all wall & bumper segments
      const segs = collectHoleSegments(hole);
      for (const seg of segs) {
        const startDist = distancePointToSegment(
          hole.start.x,
          hole.start.y,
          seg.ax,
          seg.ay,
          seg.bx,
          seg.by
        ).dist;
        const cupDist = distancePointToSegment(
          hole.cup.x,
          hole.cup.y,
          seg.ax,
          seg.ay,
          seg.bx,
          seg.by
        ).dist;
        expect(
          startDist,
          `Hole ${hole.id} start overlaps wall/bumper`
        ).toBeGreaterThan(BALL_RADIUS + 4);
        expect(
          cupDist,
          `Hole ${hole.id} cup overlaps wall/bumper`
        ).toBeGreaterThan(CUP_RADIUS + 2);
      }

      // Portals inside bounds and properly separated
      for (const portal of hole.portals) {
        expect(isPointInHoleBounds(portal.a.x, portal.a.y, hole)).toBe(true);
        expect(isPointInHoleBounds(portal.b.x, portal.b.y, hole)).toBe(true);
        expect(
          Math.hypot(portal.b.x - portal.a.x, portal.b.y - portal.a.y)
        ).toBeGreaterThanOrEqual(60);
      }

      // Bumpers inside bounds
      for (const bumper of hole.bumpers) {
        expect(isPointInHoleBounds(bumper.x, bumper.y, hole)).toBe(true);
      }

      // Boost pads inside bounds with unit direction
      for (const pad of hole.boostPads) {
        expect(isPointInHoleBounds(pad.x, pad.y, hole)).toBe(true);
        expect(Math.hypot(pad.dirX, pad.dirY)).toBeCloseTo(1, 3);
        expect(pad.force).toBeGreaterThan(0);
      }
    }
  });

  it('features all escalating mechanics across the 9-hole campaign', () => {
    const hasAngled = HOLES.some((h) => h.walls.some((w) => w.kind === 'angled'));
    const hasBumpers = HOLES.some((h) => h.bumpers.length > 0);
    const hasSand = HOLES.some((h) => h.sandTraps.length > 0);
    const hasBoost = HOLES.some((h) => h.boostPads.length > 0);
    const hasPortals = HOLES.some((h) => h.portals.length > 0);

    expect(hasAngled).toBe(true);
    expect(hasBumpers).toBe(true);
    expect(hasSand).toBe(true);
    expect(hasBoost).toBe(true);
    expect(hasPortals).toBe(true);
  });

  it('supports clean gameplay shots on real holes (Hole 1 ace, Hole 2 bank, Hole 6 warp)', () => {
    // Hole 1: straight shot sinks into cup
    const h1 = HOLES[0];
    const b1 = createBall(h1.start.x, h1.start.y);
    b1.vx = 840;
    b1.vy = 0;
    for (let i = 0; i < 240 && !b1.inCup; i++) {
      stepBallPhysics(b1, h1, 0.016);
    }
    expect(b1.inCup).toBe(true);

    // Hole 2: vertical shot bounces off the 45° corner wall toward the right gallery
    const h2 = HOLES[1];
    const b2 = createBall(h2.start.x, h2.start.y);
    b2.vx = -65;
    b2.vy = -820;
    let bouncedRight = false;
    for (let i = 0; i < 90; i++) {
      stepBallPhysics(b2, h2, 0.016);
      if (b2.vx > 300 && b2.y < 250) {
        bouncedRight = true;
        break;
      }
    }
    expect(bouncedRight).toBe(true);

    // Hole 6: shot into Portal A warps ball cleanly into the right island chamber
    const h6 = HOLES[5];
    const b6 = createBall(h6.start.x, h6.start.y);
    b6.vx = 520;
    b6.vy = -45;
    let warped = false;
    for (let i = 0; i < 60; i++) {
      const evs = stepBallPhysics(b6, h6, 0.016);
      if (evs.some((e) => e.type === 'portal')) {
        warped = true;
        break;
      }
    }
    expect(warped).toBe(true);
    expect(b6.x).toBeGreaterThan(505);
    expect(isPointInHoleBounds(b6.x, b6.y, h6)).toBe(true);
  });
});

describe('Vector Putt — Hole 7 hole-in-one', () => {
  const aces = (degrees: number, power: number): boolean => {
    const hole = HOLES[6];
    const ball = createBall(hole.start.x, hole.start.y);
    const speed = (0.12 + 0.88 * Math.pow(power, 1.15)) * MAX_LAUNCH_SPEED;
    ball.vx = Math.cos((degrees * Math.PI) / 180) * speed;
    ball.vy = Math.sin((degrees * Math.PI) / 180) * speed;
    for (let i = 0; i < 60 * 20 && isBallMoving(ball, hole); i++) stepBallPhysics(ball, hole, 1 / 60);
    return ball.inCup;
  };

  it('has no wide range of shots through the warp that all drop in', () => {
    let sunk = 0;
    let shots = 0;
    for (let degrees = 40; degrees <= 65; degrees++) {
      for (let power = 0.5; power <= 1; power += 0.05) {
        shots++;
        if (aces(degrees, power)) sunk++;
      }
    }
    expect(sunk / shots).toBeLessThan(0.1);
  });

  it('still allows one along the boost lane', () => {
    expect([-37, -36.5, -36, -35.5, -35].some((degrees) => aces(degrees, 1))).toBe(true);
  });
});

describe('Vector Putt — Boost pads', () => {
  it('never lets a ball come to rest on a pad when shot against it', () => {
    for (const hole of HOLES) {
      for (const pad of hole.boostPads) {
        for (let speed = 200; speed <= 1000; speed += 40) {
          const reach = pad.width / 2 + 12;
          const ball = createBall(pad.x + pad.dirX * reach, pad.y + pad.dirY * reach);
          ball.vx = -pad.dirX * speed;
          ball.vy = -pad.dirY * speed;
          let ticks = 0;
          while (isBallMoving(ball, hole) && ticks < 60 * 40) {
            stepBallPhysics(ball, hole, 1 / 60);
            ticks++;
          }
          expect(ticks).toBeLessThan(60 * 40);
          expect(!ball.inCup && isPointInBoostPad(ball.x, ball.y, pad)).toBe(false);
        }
      }
    }
  });
});
