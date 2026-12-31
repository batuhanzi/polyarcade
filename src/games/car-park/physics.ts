/** Lengths are in metres, times in seconds and angles in radians: 0 points right, a quarter turn points down. */

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/** A turned rectangle: `hl` is half its length (along `a`), `hw` half its width */
export interface Box extends Vec2 {
  readonly hl: number;
  readonly hw: number;
  readonly a: number;
}

export interface Circle extends Vec2 {
  readonly r: number;
}

export type VehicleKind = 'small' | 'car' | 'van' | 'trailer';

export interface VehicleSpec {
  readonly length: number;
  readonly width: number;
  readonly wheelbase: number;
  /** From the middle of the body back to the rear axle */
  readonly axleBack: number;
  readonly maxSteer: number;
  readonly maxForward: number;
  readonly maxReverse: number;
}

export const VEHICLES: Readonly<Record<VehicleKind, VehicleSpec>> = {
  small: { length: 3.2, width: 1.6, wheelbase: 2.1, axleBack: 1.05, maxSteer: 0.66, maxForward: 6.5, maxReverse: 3.8 },
  car: { length: 4.4, width: 1.9, wheelbase: 2.7, axleBack: 1.3, maxSteer: 0.64, maxForward: 6.5, maxReverse: 3.6 },
  van: { length: 6, width: 2.2, wheelbase: 3.7, axleBack: 1.7, maxSteer: 0.62, maxForward: 5.5, maxReverse: 3.2 },
  trailer: { length: 4.4, width: 1.9, wheelbase: 2.7, axleBack: 1.3, maxSteer: 0.64, maxForward: 5, maxReverse: 2.4 },
};

/** The trailer: its hitch is behind the car's rear axle, its own axle further back */
export const TRAILER = { hitch: 1.15, axle: 2.9, length: 2.8, width: 1.8, maxAngle: 1.2 } as const;

const ACCEL = 5;
const BRAKE = 13;
const COAST = 3.5;
const HAND_BRAKE = 18;
const STEER_RATE = 2.6;
const STEER_RETURN = 4.5;
/** Share of the normal grip on ice, and how fast a sideways slide fades there (per second) */
const ICE_GRIP = 0.3;
const ICE_SLIDE_FADE = 1.1;

export interface Input {
  readonly gas: boolean;
  readonly reverse: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly handbrake: boolean;
}

/** (x, y) is the middle of the rear axle */
export interface VehicleState {
  x: number;
  y: number;
  heading: number;
  /** Speed along the heading, and across it (only on ice) */
  speed: number;
  slide: number;
  steer: number;
  trailerHeading: number;
}

export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

const approach = (value: number, target: number, step: number): number =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

const clamp = (value: number, limit: number): number => Math.max(-limit, Math.min(limit, value));

/** `x` and `y` are the middle of the body, as levels are laid out */
export function placeVehicle(kind: VehicleKind, x: number, y: number, heading: number): VehicleState {
  const back = VEHICLES[kind].axleBack;
  return {
    x: x - Math.cos(heading) * back,
    y: y - Math.sin(heading) * back,
    heading,
    speed: 0,
    slide: 0,
    steer: 0,
    trailerHeading: heading,
  };
}

/** Moves the vehicle by `dt`. It turns around its rear axle, as a real one does. */
export function driveVehicle(s: VehicleState, kind: VehicleKind, input: Input, onIce: boolean, dt: number): void {
  const spec = VEHICLES[kind];
  const grip = onIce ? ICE_GRIP : 1;

  const turn = Number(input.right) - Number(input.left);
  s.steer = approach(s.steer, turn * spec.maxSteer, (turn === 0 ? STEER_RETURN : STEER_RATE) * dt);

  const push = Number(input.gas) - Number(input.reverse);
  if (input.handbrake) {
    s.speed = approach(s.speed, 0, HAND_BRAKE * grip * dt);
  } else if (push === 0) {
    s.speed = approach(s.speed, 0, COAST * grip * dt);
  } else if (s.speed * push < 0) {
    s.speed = approach(s.speed, 0, BRAKE * grip * dt);
  } else {
    s.speed = approach(s.speed, push > 0 ? spec.maxForward : -spec.maxReverse, ACCEL * grip * dt);
  }

  const cos = Math.cos(s.heading);
  const sin = Math.sin(s.heading);
  s.x += (cos * s.speed - sin * s.slide) * dt;
  s.y += (sin * s.speed + cos * s.slide) * dt;

  const turned = ((s.speed * Math.tan(s.steer)) / spec.wheelbase) * dt;
  s.heading += turned;
  if (onIce) {
    // The body turns but the vehicle keeps moving the way it did
    const speed = s.speed * Math.cos(turned) + s.slide * Math.sin(turned);
    const slide = s.slide * Math.cos(turned) - s.speed * Math.sin(turned);
    s.speed = speed;
    s.slide = slide * Math.exp(-ICE_SLIDE_FADE * dt);
  } else {
    s.slide = approach(s.slide, 0, HAND_BRAKE * dt);
  }

  if (kind === 'trailer') {
    const bend = s.heading - s.trailerHeading;
    s.trailerHeading +=
      (s.speed * dt * Math.sin(bend) - TRAILER.hitch * turned * Math.cos(bend)) / TRAILER.axle;
    s.trailerHeading = s.heading - clamp(s.heading - s.trailerHeading, TRAILER.maxAngle);
  }
}

/** The solid parts of the vehicle: its body, then its trailer */
export function vehicleBoxes(s: Readonly<VehicleState>, kind: VehicleKind, margin = 0): Box[] {
  const spec = VEHICLES[kind];
  const cos = Math.cos(s.heading);
  const sin = Math.sin(s.heading);
  const boxes: Box[] = [
    {
      x: s.x + cos * spec.axleBack,
      y: s.y + sin * spec.axleBack,
      hl: spec.length / 2 + margin,
      hw: spec.width / 2 + margin,
      a: s.heading,
    },
  ];
  if (kind === 'trailer') {
    const axle = TRAILER.axle;
    boxes.push({
      x: s.x - cos * TRAILER.hitch - Math.cos(s.trailerHeading) * axle,
      y: s.y - sin * TRAILER.hitch - Math.sin(s.trailerHeading) * axle,
      hl: TRAILER.length / 2 + margin,
      hw: TRAILER.width / 2 + margin,
      a: s.trailerHeading,
    });
  }
  return boxes;
}

export function boxCorners(b: Box): Vec2[] {
  const cx = Math.cos(b.a);
  const sx = Math.sin(b.a);
  return [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].map(([l, w]) => ({
    x: b.x + cx * b.hl * l - sx * b.hw * w,
    y: b.y + sx * b.hl * l + cx * b.hw * w,
  }));
}

/** Two rectangles overlap unless a side of one of them separates them */
export function boxesOverlap(a: Box, b: Box): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const reach = Math.hypot(a.hl, a.hw) + Math.hypot(b.hl, b.hw);
  if (dx * dx + dy * dy > reach * reach) return false;
  const ca = Math.cos(a.a);
  const sa = Math.sin(a.a);
  const cb = Math.cos(b.a);
  const sb = Math.sin(b.a);
  const along = Math.abs(ca * cb + sa * sb);
  const across = Math.abs(ca * sb - sa * cb);
  return (
    Math.abs(dx * ca + dy * sa) < a.hl + b.hl * along + b.hw * across &&
    Math.abs(dy * ca - dx * sa) < a.hw + b.hl * across + b.hw * along &&
    Math.abs(dx * cb + dy * sb) < b.hl + a.hl * along + a.hw * across &&
    Math.abs(dy * cb - dx * sb) < b.hw + a.hl * across + a.hw * along
  );
}

export function boxHitsCircle(b: Box, c: Circle): boolean {
  const cos = Math.cos(b.a);
  const sin = Math.sin(b.a);
  const dx = c.x - b.x;
  const dy = c.y - b.y;
  const outL = Math.max(0, Math.abs(dx * cos + dy * sin) - b.hl);
  const outW = Math.max(0, Math.abs(dy * cos - dx * sin) - b.hw);
  return outL * outL + outW * outW < c.r * c.r;
}

export function boxHoldsPoint(b: Box, p: Vec2, slack = 0): boolean {
  const cos = Math.cos(b.a);
  const sin = Math.sin(b.a);
  const dx = p.x - b.x;
  const dy = p.y - b.y;
  return Math.abs(dx * cos + dy * sin) <= b.hl + slack && Math.abs(dy * cos - dx * sin) <= b.hw + slack;
}
