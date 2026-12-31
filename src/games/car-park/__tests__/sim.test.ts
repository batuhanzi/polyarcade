import { describe, expect, it } from 'vitest';
import { Lot } from '../layout';
import {
  boxesOverlap,
  boxHitsCircle,
  driveVehicle,
  placeVehicle,
  TRAILER,
  vehicleBoxes,
  type Input,
  type VehicleKind,
} from '../physics';
import { createTry, HIT_LIMIT, isWrongWay, STEP, stepTry, type Group, type Level, type TryState } from '../sim';

const NONE: Input = { gas: false, reverse: false, left: false, right: false, handbrake: false };
const GAS = { ...NONE, gas: true };
const REVERSE = { ...NONE, reverse: true };
const HANDBRAKE = { ...NONE, handbrake: true };

const drive = (kind: VehicleKind, input: Input, seconds: number, ice = false, from = placeVehicle(kind, 0, 0, 0)) => {
  for (let i = 0; i < seconds * 60; i++) driveVehicle(from, kind, input, ice, STEP);
  return from;
};

/** A plain car park, 40 by 20, with the car in the middle of its left side and the space at its right side */
const lot = (group: Group, draw: (l: Lot) => Lot = (l) => l, vehicle: VehicleKind = 'car'): Level =>
  draw(new Lot(group, 1).stall('F', 36, 10, 0, 6, 3)).finish(40, 20, vehicle, [5, 10, 0]);

const run = (level: Level, input: Input, seconds: number, st: TryState = createTry(level)): TryState => {
  for (let i = 0; i < seconds * 60 && !st.result; i++) stepTry(level, st, input);
  return st;
};

describe('driving', () => {
  it('speeds up to a limit, coasts to a stop and reverses more slowly', () => {
    const v = drive('car', GAS, 5);
    expect(v.speed).toBeCloseTo(6.5);
    drive('car', NONE, 3, false, v);
    expect(v.speed).toBe(0);
    expect(drive('car', REVERSE, 5).speed).toBeCloseTo(-3.6);
  });

  it('turns to the side it steers to, and the other way in reverse', () => {
    expect(drive('car', { ...GAS, right: true }, 1).heading).toBeGreaterThan(0.3);
    expect(drive('car', { ...GAS, left: true }, 1).heading).toBeLessThan(-0.3);
    expect(drive('car', { ...REVERSE, right: true }, 1).heading).toBeLessThan(-0.2);
    expect(drive('car', { ...NONE, right: true }, 1).heading).toBe(0);
  });

  it('gives the small car the tightest turn and the van the widest', () => {
    const radius = (kind: VehicleKind): number => {
      const v = drive(kind, { ...GAS, right: true }, 2);
      const turned = v.heading;
      drive(kind, { ...GAS, right: true }, 1, false, v);
      return v.speed / (v.heading - turned);
    };
    expect(radius('small')).toBeLessThan(radius('car'));
    expect(radius('car')).toBeLessThan(radius('van'));
  });

  it('needs far more room to stop on ice, and slides sideways there', () => {
    const stopFrom = (ice: boolean): number => {
      const v = drive('car', GAS, 3);
      const from = v.x;
      drive('car', HANDBRAKE, 5, ice, v);
      return v.x - from;
    };
    expect(stopFrom(true)).toBeGreaterThan(stopFrom(false) * 2.5);
    const v = drive('car', GAS, 3);
    drive('car', { ...GAS, right: true }, 0.5, true, v);
    expect(Math.abs(v.slide)).toBeGreaterThan(0.5);
  });

  it('pulls the trailer straight going forward and bends it in reverse', () => {
    const v = placeVehicle('trailer', 0, 0, 0);
    v.trailerHeading = 0.5;
    drive('trailer', GAS, 4, false, v);
    expect(Math.abs(v.heading - v.trailerHeading)).toBeLessThan(0.05);
    v.trailerHeading = v.heading + 0.1;
    v.speed = 0;
    drive('trailer', REVERSE, 3, false, v);
    expect(Math.abs(v.heading - v.trailerHeading)).toBeGreaterThan(0.3);
    drive('trailer', REVERSE, 10, false, v);
    expect(Math.abs(v.heading - v.trailerHeading)).toBeLessThanOrEqual(TRAILER.maxAngle + 1e-9);
    expect(vehicleBoxes(v, 'trailer')).toHaveLength(2);
  });
});

describe('touching', () => {
  const box = { x: 0, y: 0, hl: 2, hw: 1, a: 0 };
  it('knows when turned rectangles overlap', () => {
    expect(boxesOverlap(box, { ...box, x: 3.9 })).toBe(true);
    expect(boxesOverlap(box, { ...box, x: 4.1 })).toBe(false);
    expect(boxesOverlap(box, { ...box, x: 3.1, a: Math.PI / 2 })).toBe(false);
    expect(boxesOverlap(box, { ...box, x: 3.2, y: 2.2, a: -Math.PI / 4 })).toBe(false);
  });
  it('knows when a circle touches a corner', () => {
    expect(boxHitsCircle(box, { x: 2.3, y: 1.3, r: 0.5 })).toBe(true);
    expect(boxHitsCircle(box, { x: 2.4, y: 1.4, r: 0.5 })).toBe(false);
  });
});

describe('a try', () => {
  it('ends when the car has stood still in the space for a moment', () => {
    const level = lot('easy');
    const st = createTry(level);
    while (st.vehicle.x < 33.6) stepTry(level, st, GAS);
    run(level, HANDBRAKE, 0.5, st);
    expect(st.result).toBeNull();
    run(level, HANDBRAKE, 1.5, st);
    expect(st.result).toBe('parked');
    expect(st.hits).toBe(0);
  });

  it('does not count time before the first press of a pedal', () => {
    const level = lot('easy');
    const st = run(level, { ...NONE, left: true }, 3);
    expect(st.driven).toBe(0);
    run(level, GAS, 1, st);
    expect(st.driven).toBe(60);
  });

  it('does not accept the wrong way round where there is an arrow', () => {
    const level = lot('easy');
    const st = createTry(level);
    st.vehicle = placeVehicle('car', 36, 10, Math.PI);
    expect(isWrongWay(level, st.vehicle)).toBe(true);
    expect(run(level, HANDBRAKE, 3, st).result).toBeNull();
    const free = { ...level, space: { ...level.space, facing: false } };
    expect(isWrongWay(free, st.vehicle)).toBe(false);
    expect(run(free, HANDBRAKE, 3, st).result).toBe('parked');
  });

  it.each(['easy', 'medium', 'hard'] as const)('ends at the hit limit: %s', (group) => {
    const level = lot(group, (l) => l.wall(12, 0, 12, 20));
    const st = createTry(level);
    for (let hit = 1; hit <= HIT_LIMIT[group]; hit++) {
      expect(st.result).toBeNull();
      run(level, GAS, 3, st);
      expect(st.hits).toBe(hit); // pushing on against the wall is not another hit
      run(level, REVERSE, 1.2, st);
    }
    expect(st.result).toBe('crashed');
  });

  it('ends at once when a person is hit, but a person waits for a car that stands still', () => {
    const level = lot('easy', (l) => l.walker(12, 2, 12, 18));
    const waiting = run(level, NONE, 0);
    waiting.vehicle = placeVehicle('car', 12, 10, 0);
    run(level, NONE, 30, waiting);
    expect(waiting.hits).toBe(0);
    expect(waiting.movers[0].speed).toBe(0);

    const st = createTry(level);
    st.vehicle = placeVehicle('car', 5, 10, 0);
    st.vehicle.speed = 6;
    st.movers[0].s = 6.9;
    expect(run(level, GAS, 2, st).result).toBe('person');
  });

  it('lets traffic stop for a car in its way, and drives out if it was hit all the same', () => {
    const level = lot('easy', (l) => l.traffic('x', 20, -5, 20, 25, 5));
    const far = createTry(level);
    far.vehicle = placeVehicle('car', 20, 14, 0);
    run(level, NONE, 10, far);
    expect(far.hits).toBe(0);
    expect(far.movers[0].speed).toBe(0);

    const st = createTry(level);
    st.vehicle = placeVehicle('car', 20, 10, 0);
    st.movers[0].s = 10.6; // its front is nearly at the car already
    run(level, NONE, 1, st);
    expect(st.hits).toBe(1);
    run(level, GAS, 2, st);
    expect(st.vehicle.x).toBeGreaterThan(24);
    expect(st.hits).toBe(1);
  });

  it('opens and closes barriers by the clock, but never onto a vehicle', () => {
    const level = lot('easy', (l) => l.gate(12, 4, 12, 16, 3, 3));
    const st = createTry(level);
    expect(st.gates[0]).toBe(1);
    run(level, NONE, 4, st);
    expect(st.gates[0]).toBe(0);
    run(level, NONE, 3, st);
    expect(st.gates[0]).toBe(1);

    const under = createTry(level);
    under.vehicle = placeVehicle('car', 12, 10, 0);
    run(level, NONE, 5, under);
    expect(under.gates[0]).toBe(1);
    expect(under.hits).toBe(0);
  });
});
