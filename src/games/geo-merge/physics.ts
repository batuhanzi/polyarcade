import Matter from 'matter-js';
import { getTier } from './tiers';

// Fixed logical well (Matter.js runs strictly in this stable space). Shared by the game and its balance test.
export const WELL_W = 420;
export const WELL_H = 560;
export const DANGER_Y = 92;
export const DROP_Y = 38;
export const DROP_COOLDOWN_SEC = 0.45;
export const FIXED_STEP_SEC = 1 / 60;
export const FIXED_STEP_MS = 1000 / 60;

const WALL_THICKNESS = 48;
const WALL_PADDING = 5;

/** Engine with the well's floor and side walls (invisible colliders outside the inner [0..WELL_W, 0..WELL_H]) */
export function createWellEngine(): Matter.Engine {
  const engine = Matter.Engine.create({
    gravity: { x: 0, y: 1.45, scale: 0.001 },
    positionIterations: 8,
    velocityIterations: 6,
  });
  const wallOpts: Matter.IChamferableBodyDefinition = {
    isStatic: true,
    friction: 0.12,
    restitution: 0.14,
    label: 'geo-wall',
  };
  const sideWall = (x: number): Matter.Body =>
    Matter.Bodies.rectangle(x, WELL_H * 0.5, WALL_THICKNESS, WELL_H + WALL_THICKNESS * 4, wallOpts);
  Matter.Composite.add(engine.world, [
    Matter.Bodies.rectangle(
      WELL_W * 0.5,
      WELL_H + WALL_THICKNESS * 0.5,
      WELL_W + WALL_THICKNESS * 2,
      WALL_THICKNESS,
      wallOpts
    ),
    sideWall(-WALL_THICKNESS * 0.5),
    sideWall(WELL_W + WALL_THICKNESS * 0.5),
  ]);
  return engine;
}

export function clampDropX(x: number, tierIndex: number): number {
  const r = getTier(tierIndex).radius;
  return Math.max(r + WALL_PADDING, Math.min(WELL_W - r - WALL_PADDING, x));
}

export function createShapeBody(
  tierIndex: number,
  x: number,
  y: number,
  velocity: { x: number; y: number },
  rng: () => number = Math.random
): Matter.Body {
  const { radius } = getTier(tierIndex);
  const body = Matter.Bodies.circle(
    clampDropX(x, tierIndex),
    Math.min(WELL_H - radius - 2, Math.max(radius * 0.5, y)),
    radius,
    {
      friction: 0.08,
      restitution: 0.18,
      frictionAir: 0.004,
      density: 0.0018,
      slop: 0.02,
      label: 'geo-shape',
    }
  );
  Matter.Body.setVelocity(body, velocity);
  // Slight angular velocity so shapes rotate smoothly while falling/merging
  Matter.Body.setAngularVelocity(body, (rng() - 0.5) * 0.045);
  return body;
}

export function applyRadialPush(
  bodies: Iterable<Matter.Body>,
  cx: number,
  cy: number,
  radius: number,
  strength: number
): void {
  for (const body of bodies) {
    const dx = body.position.x - cx;
    const dy = body.position.y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > 1 && dist < radius) {
      const mag = strength * (1 - dist / radius);
      Matter.Body.applyForce(body, body.position, {
        x: (dx / dist) * mag,
        y: (dy / dist) * mag - mag * 0.25,
      });
    }
  }
}

/** Where a shape falling straight down at `dropX` first touches another shape or the floor */
export function computeLanding(
  shapes: Iterable<{ readonly body: Matter.Body; readonly tier: number }>,
  dropX: number,
  dropRadius: number
): { y: number; hitTier: number } {
  let y = WELL_H - dropRadius;
  let hitTier = -1;
  for (const { body, tier } of shapes) {
    const combinedR = dropRadius + getTier(tier).radius;
    const dx = Math.abs(dropX - body.position.x);
    if (dx < combinedR && body.position.y > DROP_Y) {
      const hitY = body.position.y - Math.sqrt(combinedR * combinedR - dx * dx);
      if (hitY < y && hitY >= DROP_Y) {
        y = hitY;
        hitTier = tier;
      }
    }
  }
  return { y, hitTier };
}
