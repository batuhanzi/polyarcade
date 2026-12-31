/**
 * Finds a way to park in a level without a hit, using the game's own rules. Not part of the site.
 * The drives it finds are kept in solutions.ts; levels.test.ts replays them. After changing a level:
 *
 *   npx esbuild src/games/car-park/__tests__/solve.ts --bundle --platform=node --outfile=solve.cjs
 *   node solve.cjs 12 13     (level numbers; prints one line per level for solutions.ts)
 */
import { LEVELS } from '../levels';
import { placeVehicle, TRAILER, vehicleBoxes, VEHICLES, wrapAngle, type VehicleState } from '../physics';
import { createTry, hitsLayout, isInSpace, stepTry, type Level, type TryState } from '../sim';
import { HOLD, inputLetter, INPUTS, replay } from './drive';

/** Room the drive must leave to everything that stands still, so no level needs a perfect line */
const CLEARANCE = { easy: 0.15, medium: 0.1, hard: 0.06 } as const;

class Heap {
  private readonly keys: number[] = [];
  private readonly ids: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, id: number): void {
    const { keys, ids } = this;
    let i = keys.length;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      ids[i] = ids[p];
      i = p;
    }
    keys[i] = key;
    ids[i] = id;
  }
  pop(): readonly [number, number] {
    const { keys, ids } = this;
    const top = [keys[0], ids[0]] as const;
    const key = keys.pop()!;
    const id = ids.pop()!;
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= key) break;
        keys[i] = keys[c];
        ids[i] = ids[c];
        i = c;
      }
      keys[i] = key;
      ids[i] = id;
    }
    return top;
  }
}

const TURN = Math.PI * 2;

/** Seconds from any place to the space, ignoring traffic: found by driving backwards from the space */
function distanceMap(level: Level): (v: VehicleState) => number {
  const trailer = level.vehicle === 'trailer';
  const spec = VEHICLES[level.vehicle];
  const cell = trailer ? 0.5 : 0.3;
  const nh = trailer ? 48 : 72;
  const nb = trailer ? 15 : 1;
  const nx = Math.ceil(level.width / cell);
  const ny = Math.ceil(level.height / cell);
  const total = nx * ny * nh * nb;
  const cost = new Float64Array(total).fill(Infinity);
  const free = new Int8Array(total);
  const index = (x: number, y: number, h: number, bend: number): number => {
    const ix = Math.floor(x / cell);
    const iy = Math.floor(y / cell);
    if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) return -1;
    const ih = ((Math.round((h / TURN) * nh) % nh) + nh) % nh;
    const ib = nb === 1 ? 0 : Math.round((Math.max(-1.2, Math.min(1.2, bend)) / 1.2) * 7) + 7;
    return ((ix * ny + iy) * nh + ih) * nb + ib;
  };
  const stateOf = (id: number): VehicleState => {
    const ib = id % nb;
    const rest = Math.floor(id / nb);
    const heading = ((rest % nh) / nh) * TURN;
    const xy = Math.floor(rest / nh);
    const bend = nb === 1 ? 0 : ((ib - 7) / 7) * 1.2;
    return {
      ...placeVehicle(level.vehicle, 0, 0, heading),
      x: (Math.floor(xy / ny) + 0.5) * cell,
      y: ((xy % ny) + 0.5) * cell,
      trailerHeading: heading - bend,
    };
  };
  const isFree = (id: number): boolean => {
    if (free[id] === 0) free[id] = hitsLayout(level, vehicleBoxes(stateOf(id), level.vehicle, 0.02)) ? 1 : 2;
    return free[id] === 2;
  };
  const heap = new Heap();
  // Goals: exact places, not only the middle of a cell
  const { space } = level;
  for (let along = -space.hl; along <= space.hl; along += 0.2) {
    for (let across = -0.5; across <= 0.5; across += 0.1) {
      for (const flip of [0, Math.PI]) {
        const a = space.a + flip;
        const v = placeVehicle(
          level.vehicle,
          space.x + Math.cos(space.a) * along - Math.sin(space.a) * across,
          space.y + Math.sin(space.a) * along + Math.cos(space.a) * across,
          a
        );
        if (!isInSpace(level, v)) continue;
        const id = index(v.x, v.y, a, 0);
        if (id >= 0 && cost[id] !== 0) {
          cost[id] = 0;
          free[id] = 2;
          heap.push(0, id);
        }
      }
    }
  }
  const step = trailer ? 1.05 : 0.75;
  while (heap.size > 0) {
    const [c, id] = heap.pop();
    if (c > cost[id]) continue;
    const from = stateOf(id);
    for (const dir of [1, -1]) {
      for (const turn of [-1, -0.5, 0, 0.5, 1]) {
        const bendRate = Math.tan(turn * spec.maxSteer) / spec.wheelbase;
        let { x, y, heading, trailerHeading } = from;
        let ok = true;
        for (let k = 0; k < 3 && ok; k++) {
          const d = (dir * step) / 3;
          x += Math.cos(heading) * d;
          y += Math.sin(heading) * d;
          const turned = bendRate * d;
          if (trailer) {
            const bend = heading - trailerHeading;
            trailerHeading += (d * Math.sin(bend) - TRAILER.hitch * turned * Math.cos(bend)) / TRAILER.axle;
            if (Math.abs(heading + turned - trailerHeading) > 1.15) ok = false;
          }
          heading += turned;
        }
        if (!ok) continue;
        const to = index(x, y, heading, wrapAngle(heading - trailerHeading));
        // Driving this piece backwards is the real drive, so the slower gear is the other one
        const next = c + step / (dir > 0 ? 2.4 : 4.2);
        if (to < 0 || next >= cost[to] || !isFree(to)) continue;
        cost[to] = next;
        heap.push(next, to);
      }
    }
  }
  return (v) => {
    const id = index(v.x, v.y, v.heading, wrapAngle(v.heading - v.trailerHeading));
    return id < 0 ? Infinity : cost[id];
  };
}

interface Node {
  st: TryState;
  parent: number;
  input: number;
}

const copy = (st: TryState): TryState => ({
  ...st,
  vehicle: { ...st.vehicle },
  movers: st.movers.map((m) => ({ ...m })),
  gates: [...st.gates],
});

export function solve(level: Level, limit = 400_000): string | null {
  const toSpace = distanceMap(level);
  const clearance = CLEARANCE[level.group];
  const timed = level.movers.length + level.gates.length > 0;
  const nodes: Node[] = [{ st: createTry(level), parent: -1, input: -1 }];
  if (!Number.isFinite(toSpace(nodes[0].st.vehicle))) return null;
  const heap = new Heap();
  heap.push(0, 0);
  const seen = new Set<string>();
  const keyOf = (st: TryState): string => {
    const v = st.vehicle;
    const fine = toSpace(v) < 1.5 ? 0.12 : 0.3;
    return [
      Math.round(v.x / fine),
      Math.round(v.y / fine),
      Math.round(wrapAngle(v.heading) / (fine / 3)),
      Math.round(v.speed / 1.2),
      Math.round(v.steer / 0.33),
      level.vehicle === 'trailer' ? Math.round(wrapAngle(v.heading - v.trailerHeading) / 0.1) : 0,
      timed ? Math.round(st.steps / 30) : 0,
    ].join();
  };
  const driveTo = (id: number): string => {
    let out = '';
    for (let n = id; nodes[n].parent >= 0; n = nodes[n].parent) out = inputLetter(nodes[n].input) + out;
    return out;
  };
  for (let count = 0; heap.size > 0 && count < limit; count++) {
    const [, id] = heap.pop();
    const { st } = nodes[id];
    if (toSpace(st.vehicle) < 0.6) {
      const end = copy(st);
      for (let i = 0; i < 120 && !end.result && end.hits === 0; i++) stepTry(level, end, INPUTS[9]);
      if (end.result === 'parked' && end.hits === 0) return driveTo(id);
    }
    for (let input = 0; input < 10; input++) {
      const next = copy(st);
      let ok = true;
      for (let i = 0; i < HOLD && ok; i++) {
        stepTry(level, next, INPUTS[input]);
        ok = next.hits === 0 && !next.result;
      }
      if (!ok) continue;
      const left = toSpace(next.vehicle);
      if (!Number.isFinite(left) || hitsLayout(level, vehicleBoxes(next.vehicle, level.vehicle, clearance))) continue;
      const key = keyOf(next);
      if (seen.has(key)) continue;
      seen.add(key);
      nodes.push({ st: next, parent: id, input });
      heap.push(next.steps / 60 + left * 1.8, nodes.length - 1);
    }
  }
  return null;
}

declare const process: { argv: string[] };
declare const require: { main: unknown };
declare const module: unknown;

if (typeof require !== 'undefined' && require.main === module) {
  const asked = process.argv.slice(2).map(Number);
  LEVELS.forEach((level, i) => {
    if (asked.length > 0 && !asked.includes(i + 1)) return;
    const from = Date.now();
    const drive = solve(level);
    const seconds = drive === null ? 0 : replay(level, drive).driven / 60;
    console.log(
      `  '${drive ?? ''}', // ${i + 1} ${level.name}: ${drive === null ? 'NONE' : `${seconds.toFixed(1)}s`} (${((Date.now() - from) / 1000).toFixed(0)}s)`
    );
  });
}
