import type { Box, VehicleKind } from './physics';
import type { GateDef, Group, Level, MoverDef, Post, Solid, SolidKind, Space } from './sim';

const rad = (deg: number): number => (deg * Math.PI) / 180;

/** Width and length of a painted space */
const STALL: Readonly<Record<Group, { w: number; len: number }>> = {
  easy: { w: 3, len: 5.6 },
  medium: { w: 2.7, len: 5.4 },
  hard: { w: 2.5, len: 5.2 },
};

const BODY: Readonly<Record<string, { kind: SolidKind; hl: number; hw: number }>> = {
  x: { kind: 'car', hl: 2.2, hw: 0.95 },
  s: { kind: 'small', hl: 1.6, hw: 0.8 },
  v: { kind: 'van', hl: 2.6, hw: 1 },
};

interface StallSize {
  w?: number;
  len?: number;
}

/**
 * Draws a level. Angles are in degrees: 0 is right, 90 is down, 180 is left, 270 is up.
 *
 * Rows of spaces are written as text, one letter for each space:
 * `x` a car, `s` a small car, `v` a van, `.` empty, `o` a planter, a blank for a gap without lines,
 * `T` the space to park in, `F` the same but front first, `B` the same but reversed in.
 */
export class Lot {
  readonly solids: Solid[] = [];
  readonly posts: Post[] = [];
  readonly stalls: Box[] = [];
  readonly ice: Box[] = [];
  readonly movers: MoverDef[] = [];
  readonly gates: GateDef[] = [];
  target: Space | null = null;

  constructor(
    private readonly group: Group,
    /** Makes each level's parked cars look different */
    private readonly seed: number
  ) {}

  /** Spaces side by side, from the point where their back ends start. `nose` points to the back end. */
  row(x: number, y: number, along: number, nose: number, pattern: string, size: StallSize = {}): this {
    const { w, len } = { ...STALL[this.group], ...size };
    const step = w / Math.abs(Math.sin(rad(nose - along)));
    // Slanted spaces reach past their back line with one corner: move them in by that much
    const back = len / 2 + w / 2 / Math.abs(Math.tan(rad(nose - along)));
    [...pattern].forEach((letter, i) => {
      const at = (i + 0.5) * step;
      this.stall(
        letter,
        x + Math.cos(rad(along)) * at - Math.cos(rad(nose)) * back,
        y + Math.sin(rad(along)) * at - Math.sin(rad(nose)) * back,
        nose,
        len,
        w
      );
    });
    return this;
  }

  /** Spaces one behind the other along a kerb; (x, y) is on their middle line */
  kerb(x: number, y: number, along: number, pattern: string, size: StallSize = {}): this {
    const { w, len } = { w: STALL[this.group].w - 0.2, len: 6.6, ...size };
    [...pattern].forEach((letter, i) => {
      const at = (i + 0.5) * len;
      this.stall(letter, x + Math.cos(rad(along)) * at, y + Math.sin(rad(along)) * at, along, len, w);
    });
    return this;
  }

  stall(letter: string, x: number, y: number, nose: number, len: number, w: number): this {
    if (letter === ' ') return this;
    const box = { x, y, hl: len / 2, hw: w / 2, a: rad(nose) };
    if (letter === 'o') {
      this.solids.push({ ...box, hw: w / 2 - 0.2, hl: len / 2 - 0.2, kind: 'planter', tint: 0 });
      return this;
    }
    if (letter === 'T' || letter === 'F' || letter === 'B') {
      const a = letter === 'B' ? rad(nose + 180) : box.a;
      this.target = { ...box, a, facing: letter !== 'T' };
      return this;
    }
    this.stalls.push(box);
    const body = BODY[letter];
    if (body) {
      const n = this.solids.length * 7 + this.seed * 13;
      const shift = ((n % 5) - 2) * 0.05;
      this.solids.push({
        x: x + Math.cos(box.a) * shift * 2,
        y: y + Math.sin(box.a) * shift * 2,
        hl: body.hl,
        hw: body.hw,
        a: box.a + (n % 3 === 0 ? Math.PI : 0) + shift * 0.2,
        kind: body.kind,
        tint: n % 8,
      });
    }
    return this;
  }

  wall(x1: number, y1: number, x2: number, y2: number, thick = 0.4): this {
    return this.solid('wall', (x1 + x2) / 2, (y1 + y2) / 2, Math.hypot(x2 - x1, y2 - y1), thick, Math.atan2(y2 - y1, x2 - x1));
  }

  /** From its top left corner */
  planter(x: number, y: number, w: number, h: number): this {
    return this.solid('planter', x + w / 2, y + h / 2, w, h, 0);
  }

  building(x: number, y: number, w: number, h: number): this {
    return this.solid('building', x + w / 2, y + h / 2, w, h, 0);
  }

  /** Eight sides, made of two turned squares */
  island(x: number, y: number, r: number): this {
    const side = r * 1.7;
    return this.solid('planter', x, y, side, side, 0).solid('planter', x, y, side, side, Math.PI / 4);
  }

  private solid(kind: SolidKind, x: number, y: number, len: number, w: number, a: number): this {
    this.solids.push({ x, y, hl: len / 2, hw: w / 2, a, kind, tint: 0 });
    return this;
  }

  cones(...points: readonly (readonly [number, number])[]): this {
    for (const [x, y] of points) this.posts.push({ x, y, r: 0.28, kind: 'cone' });
    return this;
  }

  pillars(...points: readonly (readonly [number, number])[]): this {
    for (const [x, y] of points) this.posts.push({ x, y, r: 0.45, kind: 'pillar' });
    return this;
  }

  icy(x: number, y: number, w: number, h: number): this {
    this.ice.push({ x: x + w / 2, y: y + h / 2, hl: w / 2, hw: h / 2, a: 0 });
    return this;
  }

  /** `kinds` is one letter per vehicle, evenly spread along the lane: `x` a car, `v` a van */
  traffic(kinds: string, x1: number, y1: number, x2: number, y2: number, speed: number, offset = 0): this {
    [...kinds].forEach((letter, i) => {
      if (letter === '.') return;
      this.movers.push({
        kind: letter === 'v' ? 'van' : 'car',
        from: { x: x1, y: y1 },
        to: { x: x2, y: y2 },
        speed,
        offset: (offset + i / kinds.length) % 1,
      });
    });
    return this;
  }

  /** Someone walking to and fro */
  walker(x1: number, y1: number, x2: number, y2: number, speed = 1.3, offset = 0): this {
    this.movers.push({ kind: 'person', from: { x: x1, y: y1 }, to: { x: x2, y: y2 }, speed, offset });
    return this;
  }

  /** A barrier, hinged at the first point */
  gate(x1: number, y1: number, x2: number, y2: number, openS: number, closedS: number, offset = 0): this {
    const arm = {
      x: (x1 + x2) / 2,
      y: (y1 + y2) / 2,
      hl: Math.hypot(x2 - x1, y2 - y1) / 2,
      hw: 0.12,
      a: Math.atan2(y2 - y1, x2 - x1),
    };
    this.gates.push({ arm, openS, closedS, offset });
    return this;
  }

  finish(
    width: number,
    height: number,
    vehicle: VehicleKind,
    [x, y, deg]: readonly [number, number, number]
  ): Level {
    if (!this.target) throw new Error('A level needs a space to park in');
    return {
      group: this.group,
      width,
      height,
      vehicle,
      start: { x, y, a: rad(deg) },
      space: this.target,
      solids: this.solids,
      posts: this.posts,
      stalls: this.stalls,
      ice: this.ice,
      movers: this.movers,
      gates: this.gates,
    };
  }
}
