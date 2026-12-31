import {
  boxCorners,
  boxesOverlap,
  boxHitsCircle,
  boxHoldsPoint,
  driveVehicle,
  placeVehicle,
  vehicleBoxes,
  wrapAngle,
  type Box,
  type Circle,
  type Input,
  type Vec2,
  type VehicleKind,
  type VehicleState,
} from './physics';

/** One step of the game. Nothing in it is random, so the same keys always give the same result. */
export const STEP = 1 / 60;

export type Group = 'easy' | 'medium' | 'hard';
export const GROUPS: readonly Group[] = ['easy', 'medium', 'hard'];

/** The hit that ends the try */
export const HIT_LIMIT: Readonly<Record<Group, number>> = { easy: 3, medium: 2, hard: 1 };
/** How far a corner may stick out of the space */
const SLACK: Readonly<Record<Group, number>> = { easy: 0.3, medium: 0.15, hard: 0.08 };
/** How far the front may point away from the arrow or the lines */
const ANGLE_SLACK = 0.35;

const HOLD_STEPS = 42;
const HIT_PAUSE_STEPS = 60;
const STILL = 0.12;
const GATE_MOVE_S = 0.5;
const MOVER_ACCEL = 9;

export type SolidKind = 'wall' | 'planter' | 'building' | 'car' | 'van' | 'small';

export interface Solid extends Box {
  readonly kind: SolidKind;
  /** Colour number of a parked vehicle */
  readonly tint: number;
}

export interface Post extends Circle {
  readonly kind: 'cone' | 'pillar';
}

/** Drives from `from` to `to`, and starts again. A person walks back instead. */
export interface MoverDef {
  readonly kind: 'car' | 'van' | 'person';
  readonly from: Vec2;
  readonly to: Vec2;
  readonly speed: number;
  /** Where it is at the start, as a share of the way */
  readonly offset: number;
}

/** A barrier across a lane. It never comes down on a vehicle. */
export interface GateDef {
  readonly arm: Box;
  readonly openS: number;
  readonly closedS: number;
  /** Seconds into its cycle at the start; the cycle begins as it opens */
  readonly offset: number;
}

export interface Space extends Box {
  /** The front must point along `a` */
  readonly facing: boolean;
}

export interface Level {
  readonly group: Group;
  readonly width: number;
  readonly height: number;
  readonly vehicle: VehicleKind;
  readonly start: { readonly x: number; readonly y: number; readonly a: number };
  readonly space: Space;
  readonly solids: readonly Solid[];
  readonly posts: readonly Post[];
  /** Painted spaces, for looks only */
  readonly stalls: readonly Box[];
  readonly ice: readonly Box[];
  readonly movers: readonly MoverDef[];
  readonly gates: readonly GateDef[];
}

export interface MoverState {
  /** Metres from the start of its way */
  s: number;
  dir: 1 | -1;
  speed: number;
}

export type TryResult = 'parked' | 'crashed' | 'person';

export interface TryState {
  steps: number;
  /** Steps since the first press of a pedal: waiting before it is free */
  driven: number;
  started: boolean;
  vehicle: VehicleState;
  movers: MoverState[];
  /** 0 is down, 1 is up; only a barrier that is fully up lets you pass */
  gates: number[];
  hits: number;
  /** While above 0, touching something does not count again */
  hitPause: number;
  /** Steps parked and still so far */
  held: number;
  result: TryResult | null;
}

export const moverLength = (m: MoverDef): number => Math.hypot(m.to.x - m.from.x, m.to.y - m.from.y);

export function moverHeading(m: MoverDef): number {
  return Math.atan2(m.to.y - m.from.y, m.to.x - m.from.x);
}

export function moverPos(m: MoverDef, s: number): Vec2 {
  const a = moverHeading(m);
  return { x: m.from.x + Math.cos(a) * s, y: m.from.y + Math.sin(a) * s };
}

export const PERSON_RADIUS = 0.42;
export const MOVER_SIZE = { car: { hl: 2.2, hw: 0.95 }, van: { hl: 3, hw: 1.1 } } as const;

export function moverBox(m: MoverDef, s: number): Box {
  const size = m.kind === 'person' ? { hl: PERSON_RADIUS, hw: PERSON_RADIUS } : MOVER_SIZE[m.kind];
  return { ...moverPos(m, s), ...size, a: moverHeading(m) };
}

/** From a mover's middle to the ground it needs free: it waits for you rather than drive into you */
export function moverPath(m: MoverDef, st: Readonly<MoverState>): Box {
  const box = moverBox(m, st.s);
  const ahead = m.kind === 'person' ? 0.7 : 1.6 + st.speed * 0.28;
  return {
    x: box.x + (Math.cos(box.a) * st.dir * (box.hl + ahead)) / 2,
    y: box.y + (Math.sin(box.a) * st.dir * (box.hl + ahead)) / 2,
    hl: (box.hl + ahead) / 2,
    hw: box.hw + (m.kind === 'person' ? 0.1 : 0.15),
    a: box.a,
  };
}

export function createTry(level: Level): TryState {
  return {
    steps: 0,
    driven: 0,
    started: false,
    vehicle: placeVehicle(level.vehicle, level.start.x, level.start.y, level.start.a),
    movers: level.movers.map((m) => ({ s: moverLength(m) * m.offset, dir: 1, speed: m.speed })),
    gates: level.gates.map((g) => (gateWantsUp(g, 0) ? 1 : 0)),
    hits: 0,
    hitPause: 0,
    held: 0,
    result: null,
  };
}

export const gatePhase = (g: GateDef, time: number): number => (time + g.offset) % (g.openS + g.closedS);
export const gateWantsUp = (g: GateDef, time: number): boolean => gatePhase(g, time) < g.openS;

const grown = (b: Box, by: number): Box => ({ ...b, hl: b.hl + by, hw: b.hw + by });

/** Moves traffic, people and barriers. `vehicle` is what they must not run into. */
export function stepSurroundings(level: Level, st: TryState, vehicle: readonly Box[]): void {
  level.movers.forEach((m, i) => {
    const me = st.movers[i];
    const path = moverPath(m, me);
    const blocked =
      vehicle.some((b) => boxesOverlap(path, b)) ||
      (m.kind !== 'person' &&
        (level.gates.some((g, gi) => st.gates[gi] < 1 && boxesOverlap(path, g.arm)) ||
          level.movers.some(
            (other, oi) =>
              oi !== i &&
              (other.kind === 'person' || Math.cos(moverHeading(other) - moverHeading(m)) > 0.9) &&
              boxesOverlap(path, moverBox(other, st.movers[oi].s))
          )));
    const target = blocked ? 0 : m.speed;
    me.speed =
      me.speed < target
        ? Math.min(target, me.speed + MOVER_ACCEL * 0.4 * STEP)
        : Math.max(target, me.speed - MOVER_ACCEL * STEP);
    if (blocked && me.speed < 0.5) me.speed = 0;
    me.s += me.speed * me.dir * STEP;
    const length = moverLength(m);
    if (m.kind === 'person') {
      if (me.s >= length) me.dir = -1;
      if (me.s <= 0) me.dir = 1;
    } else if (me.s >= length) {
      me.s -= length;
    }
  });

  level.gates.forEach((g, i) => {
    const zone = grown(g.arm, 0.35);
    const busy =
      vehicle.some((b) => boxesOverlap(zone, b)) ||
      level.movers.some((m, mi) => m.kind !== 'person' && boxesOverlap(zone, moverBox(m, st.movers[mi].s)));
    const up = gateWantsUp(g, st.steps * STEP);
    if (up) st.gates[i] = Math.min(1, st.gates[i] + STEP / GATE_MOVE_S);
    else if (!(busy && st.gates[i] === 1)) st.gates[i] = Math.max(0, st.gates[i] - STEP / GATE_MOVE_S);
  });
}

/** Whether the vehicle touches the edge, a solid or a post */
export function hitsLayout(level: Level, boxes: readonly Box[]): boolean {
  for (const box of boxes) {
    for (const c of boxCorners(box)) {
      if (c.x < 0 || c.y < 0 || c.x > level.width || c.y > level.height) return true;
    }
    for (const solid of level.solids) if (boxesOverlap(box, solid)) return true;
    for (const post of level.posts) if (boxHitsCircle(box, post)) return true;
  }
  return false;
}

/** The car or person among the movers that the vehicle touches */
function touchedMover(level: Level, st: Readonly<TryState>, boxes: readonly Box[]): number {
  return level.movers.findIndex((m, i) => {
    const other = moverBox(m, st.movers[i].s);
    return boxes.some((b) =>
      m.kind === 'person' ? boxHitsCircle(b, { ...other, r: PERSON_RADIUS }) : boxesOverlap(b, other)
    );
  });
}

const touchesFixed = (level: Level, st: Readonly<TryState>, boxes: readonly Box[]): boolean =>
  level.gates.some((g, i) => st.gates[i] < 1 && boxes.some((b) => boxesOverlap(b, g.arm))) ||
  hitsLayout(level, boxes);

export const onIce = (level: Level, middle: Vec2): boolean => level.ice.some((patch) => boxHoldsPoint(patch, middle));

/** Whether the whole vehicle stands in the space, straight enough and the right way round */
export function isInSpace(level: Level, v: Readonly<VehicleState>): boolean {
  const { space } = level;
  const slack = SLACK[level.group];
  return vehicleBoxes(v, level.vehicle).every((box) => {
    const off = Math.abs(wrapAngle(box.a - space.a));
    const straight = off < ANGLE_SLACK || (!space.facing && Math.PI - off < ANGLE_SLACK);
    return straight && boxCorners(box).every((c) => boxHoldsPoint(space, c, slack));
  });
}

/** In the space, but the arrow points the other way */
export function isWrongWay(level: Level, v: Readonly<VehicleState>): boolean {
  return (
    level.space.facing &&
    Math.cos(v.heading - level.space.a) < 0 &&
    isInSpace({ ...level, space: { ...level.space, facing: false } }, v)
  );
}

/** Share of the short wait in the space, 0 to 1 */
export const parkedShare = (st: Readonly<TryState>): number => Math.min(1, st.held / HOLD_STEPS);

export type StepEvent = 'hit' | 'end' | null;

/** Advances a try by one step */
export function stepTry(level: Level, st: TryState, input: Input): StepEvent {
  if (st.result) return null;
  st.steps++;
  if (input.gas || input.reverse) st.started = true;
  if (st.started) st.driven++;
  if (st.hitPause > 0) st.hitPause--;

  const v = st.vehicle;
  const from = vehicleBoxes(v, level.vehicle);
  stepSurroundings(level, st, from);

  // Traffic that could not stop in time: you may still drive out of it
  const rammedBy = touchedMover(level, st, from);
  const rammed = rammedBy >= 0 && st.movers[rammedBy].speed > 0;
  if (rammed) st.movers[rammedBy].speed = 0;

  const before = { ...v };
  driveVehicle(v, level.vehicle, input, onIce(level, from[0]), STEP);
  const boxes = vehicleBoxes(v, level.vehicle);
  const mover = rammedBy >= 0 ? -1 : touchedMover(level, st, boxes);
  const blocked = mover >= 0 || touchesFixed(level, st, boxes);
  if (blocked) {
    Object.assign(v, before, { speed: 0, slide: 0, steer: v.steer });
    st.held = 0;
  }
  if (mover >= 0 && level.movers[mover].kind === 'person') {
    st.hits++;
    st.result = 'person';
    return 'end';
  }
  // Leaning on something you already hit is not a new hit
  const hard = blocked && Math.hypot(before.speed, before.slide) > 0.3;
  if ((hard || rammed) && st.hitPause === 0) {
    st.hits++;
    st.hitPause = HIT_PAUSE_STEPS;
    if (st.hits >= HIT_LIMIT[level.group]) {
      st.result = 'crashed';
      return 'end';
    }
    return 'hit';
  }
  if (blocked) return null;

  const still = Math.abs(v.speed) < STILL && Math.abs(v.slide) < STILL;
  st.held = still && isInSpace(level, v) ? st.held + 1 : 0;
  if (st.held >= HOLD_STEPS) {
    st.result = 'parked';
    return 'end';
  }
  return null;
}
