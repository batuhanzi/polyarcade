import type { ThemePalette } from '../../core/types';
import {
  placeVehicle,
  TRAILER,
  vehicleBoxes,
  VEHICLES,
  type Box,
  type VehicleKind,
  type VehicleState,
} from './physics';
import {
  gatePhase,
  gateWantsUp,
  isInSpace,
  MOVER_SIZE,
  moverHeading,
  moverLength,
  moverPos,
  parkedShare,
  PERSON_RADIUS,
  type Level,
  type Solid,
  type TryState,
} from './sim';

type Ctx = CanvasRenderingContext2D;

/** Runs `draw` with the middle of the box at 0,0 and its length along x */
function inBox(c: Ctx, b: { x: number; y: number; a: number }, draw: () => void): void {
  c.save();
  c.translate(b.x, b.y);
  c.rotate(b.a);
  draw();
  c.restore();
}

function roundRect(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

interface Paint {
  readonly body: string;
  /** How solid the paint is: parked cars are paler than what moves */
  readonly fill: number;
  readonly theme: ThemePalette;
}

/** A vehicle from above, drawn around 0,0 with its front to the right */
function drawBody(c: Ctx, hl: number, hw: number, kind: 'car' | 'van' | 'small', paint: Paint): void {
  const { theme } = paint;
  roundRect(c, -hl, -hw, hl * 2, hw * 2, kind === 'van' ? 0.35 : 0.6);
  c.fillStyle = theme.surface;
  c.fill();
  c.globalAlpha *= paint.fill;
  c.fillStyle = paint.body;
  c.fill();
  c.globalAlpha /= paint.fill;
  c.strokeStyle = paint.body;
  c.lineWidth = 0.12;
  c.stroke();

  // Windows: a wide one in front, a narrow one at the back (none on a van)
  c.fillStyle = theme.mode === 'dark' ? theme.canvasBg : theme.ink;
  const alpha = c.globalAlpha;
  c.globalAlpha = alpha * (theme.mode === 'dark' ? 0.75 : 0.5);
  const front = kind === 'van' ? hl - 0.75 : hl * 0.46;
  c.beginPath();
  c.moveTo(front, -hw * 0.82);
  c.lineTo(front, hw * 0.82);
  c.lineTo(front - 0.7, hw * 0.66);
  c.lineTo(front - 0.7, -hw * 0.66);
  c.closePath();
  c.fill();
  if (kind !== 'van') {
    c.beginPath();
    c.moveTo(-hl * 0.72, -hw * 0.72);
    c.lineTo(-hl * 0.72, hw * 0.72);
    c.lineTo(-hl * 0.72 + 0.45, hw * 0.62);
    c.lineTo(-hl * 0.72 + 0.45, -hw * 0.62);
    c.closePath();
    c.fill();
  }
  c.globalAlpha = alpha;
  if (kind === 'van') {
    c.beginPath();
    c.moveTo(front - 0.95, -hw * 0.9);
    c.lineTo(front - 0.95, hw * 0.9);
    c.lineWidth = 0.08;
    c.stroke();
  }
}

function drawLamps(c: Ctx, x: number, hw: number, color: string): void {
  c.fillStyle = color;
  for (const side of [-1, 1]) {
    roundRect(c, x - 0.1, side * hw * 0.68 - 0.18, 0.2, 0.36, 0.08);
    c.fill();
  }
}

function drawSolid(c: Ctx, s: Solid, theme: ThemePalette): void {
  if (s.kind === 'car' || s.kind === 'small' || s.kind === 'van') {
    inBox(c, s, () => drawBody(c, s.hl, s.hw, s.kind as 'car', { body: theme.shapes[s.tint], fill: 0.3, theme }));
    return;
  }
  inBox(c, s, () => {
    roundRect(c, -s.hl, -s.hw, s.hl * 2, s.hw * 2, s.kind === 'planter' ? 0.3 : 0.05);
    if (s.kind === 'wall') {
      c.fillStyle = theme.inkMuted;
      c.fill();
      return;
    }
    const color = s.kind === 'planter' ? theme.success : theme.inkMuted;
    c.fillStyle = theme.surface;
    c.fill();
    c.save();
    c.globalAlpha *= s.kind === 'planter' ? 0.28 : 0.22;
    c.fillStyle = color;
    c.fill();
    c.restore();
    c.strokeStyle = color;
    c.lineWidth = 0.14;
    c.stroke();
    if (s.kind === 'building' && s.hl > 1.5 && s.hw > 1.5) {
      c.globalAlpha *= 0.4;
      c.lineWidth = 0.08;
      c.strokeRect(-s.hl + 0.7, -s.hw + 0.7, s.hl * 2 - 1.4, s.hw * 2 - 1.4);
    }
  });
}

/** Everything that never moves. Drawn once into its own picture for each level, size and theme. */
export function drawLayout(c: Ctx, level: Level, theme: ThemePalette): void {
  const paint = theme.mode === 'dark' ? theme.inkMuted : theme.canvasBg;
  c.fillStyle = theme.surfaceAlt;
  c.fillRect(0, 0, level.width, level.height);

  // Lanes and crossings, one for each line that something moves along
  const seen = new Set<string>();
  for (const m of level.movers) {
    const key = [m.from.x, m.from.y, m.to.x, m.to.y].join();
    if (seen.has(key)) continue;
    seen.add(key);
    const length = moverLength(m);
    inBox(c, { ...m.from, a: moverHeading(m) }, () => {
      if (m.kind === 'person') {
        c.fillStyle = paint;
        c.globalAlpha = theme.mode === 'dark' ? 0.4 : 0.95;
        for (let x = 0; x + 0.45 <= length; x += 0.95) c.fillRect(x, -0.75, 0.45, 1.5);
        return;
      }
      c.globalAlpha = theme.mode === 'dark' ? 0.35 : 0.14;
      c.fillStyle = theme.mode === 'dark' ? theme.canvasBg : theme.ink;
      c.fillRect(0, -1.5, length, 3);
      c.globalAlpha = 0.7;
      c.strokeStyle = paint;
      c.lineWidth = 0.16;
      for (let x = 7; x < length - 5; x += 9) {
        c.beginPath();
        c.moveTo(x - 0.4, -0.6);
        c.lineTo(x + 0.3, 0);
        c.lineTo(x - 0.4, 0.6);
        c.stroke();
      }
    });
  }

  c.strokeStyle = paint;
  c.lineWidth = 0.13;
  c.globalAlpha = theme.mode === 'dark' ? 0.6 : 1;
  for (const s of level.stalls) inBox(c, s, () => c.strokeRect(-s.hl, -s.hw, s.hl * 2, s.hw * 2));
  c.globalAlpha = 1;

  for (const patch of level.ice) {
    inBox(c, patch, () => {
      roundRect(c, -patch.hl, -patch.hw, patch.hl * 2, patch.hw * 2, 1.2);
      c.fillStyle = theme.shapes[5];
      c.globalAlpha = 0.24;
      c.fill();
      c.strokeStyle = theme.shapes[5];
      c.globalAlpha = 0.6;
      c.lineWidth = 0.1;
      c.stroke();
      c.beginPath();
      for (let x = -patch.hl + 1.6; x < patch.hl - 1.6; x += 2.4) {
        for (let y = -patch.hw + 1.4; y < patch.hw - 1; y += 2.6) {
          c.moveTo(x, y + 0.5);
          c.lineTo(x + 0.8, y - 0.3);
        }
      }
      c.stroke();
    });
  }

  for (const s of level.solids) drawSolid(c, s, theme);

  for (const p of level.posts) {
    c.beginPath();
    c.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    c.fillStyle = p.kind === 'cone' ? theme.shapes[6] : theme.inkMuted;
    c.fill();
    if (p.kind === 'cone') {
      c.beginPath();
      c.arc(p.x, p.y, p.r * 0.45, 0, Math.PI * 2);
      c.fillStyle = theme.canvasBg;
      c.fill();
    }
  }

  // The edge, open where a lane goes through it
  c.strokeStyle = theme.inkMuted;
  c.lineWidth = 0.3;
  c.strokeRect(0, 0, level.width, level.height);
  c.strokeStyle = theme.surfaceAlt;
  c.lineWidth = 0.34;
  for (const m of level.movers) {
    if (m.kind === 'person') continue;
    const across = m.from.y === m.to.y;
    c.beginPath();
    for (const end of [0, across ? level.width : level.height]) {
      c.moveTo(across ? end : m.from.x - 1.5, across ? m.from.y - 1.5 : end);
      c.lineTo(across ? end : m.from.x + 1.5, across ? m.from.y + 1.5 : end);
    }
    c.stroke();
  }
}

function drawSpace(c: Ctx, level: Level, st: Readonly<TryState>, theme: ThemePalette, time: number): void {
  const { space } = level;
  const inside = isInSpace(level, st.vehicle);
  const color = inside ? theme.success : theme.accent;
  inBox(c, space, () => {
    c.fillStyle = color;
    c.globalAlpha = inside ? 0.4 : 0.2 + 0.08 * Math.sin(time * 3);
    c.fillRect(-space.hl, -space.hw, space.hl * 2, space.hw * 2);
    c.globalAlpha = 1;
    c.strokeStyle = color;
    c.lineWidth = 0.22;
    c.strokeRect(-space.hl, -space.hw, space.hl * 2, space.hw * 2);
    if (space.facing) {
      c.lineWidth = 0.28;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(-1.2, 0);
      c.lineTo(1.2, 0);
      c.moveTo(0.4, -0.7);
      c.lineTo(1.2, 0);
      c.lineTo(0.4, 0.7);
      c.stroke();
    }
  });
}

function drawGates(c: Ctx, level: Level, st: Readonly<TryState>, theme: ThemePalette): void {
  level.gates.forEach((g, i) => {
    const up = st.gates[i];
    const { arm } = g;
    inBox(c, arm, () => {
      // Seen from above, a rising arm gets shorter
      const length = arm.hl * 2 * (1 - 0.85 * up);
      c.fillStyle = up === 1 ? theme.success : theme.danger;
      c.fillRect(-arm.hl, -0.16, length, 0.32);
      c.fillStyle = theme.canvasBg;
      for (let x = 0.9; x < length - 0.4; x += 1.4) c.fillRect(-arm.hl + x, -0.16, 0.6, 0.32);

      // The post, with a ring that shows how long this stays as it is
      const time = st.steps / 60;
      const phase = gatePhase(g, time);
      const left = gateWantsUp(g, time) ? 1 - phase / g.openS : 1 - (phase - g.openS) / g.closedS;
      c.beginPath();
      c.arc(-arm.hl, 0, 0.55, 0, Math.PI * 2);
      c.fillStyle = theme.surface;
      c.fill();
      c.strokeStyle = gateWantsUp(g, time) ? theme.success : theme.danger;
      c.lineWidth = 0.22;
      c.beginPath();
      c.arc(-arm.hl, 0, 0.55, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
      c.stroke();
    });
  });
}

function drawMovers(c: Ctx, level: Level, at: readonly number[], st: Readonly<TryState>, theme: ThemePalette): void {
  level.movers.forEach((m, i) => {
    const heading = moverHeading(m) + (st.movers[i].dir < 0 ? Math.PI : 0);
    inBox(c, { ...moverPos(m, at[i]), a: heading }, () => {
      if (m.kind !== 'person') {
        const size = MOVER_SIZE[m.kind];
        drawBody(c, size.hl, size.hw, m.kind, { body: theme.warning, fill: 0.55, theme });
        drawLamps(c, size.hl, size.hw, theme.mode === 'dark' ? theme.ink : theme.surface);
        if (st.movers[i].speed < m.speed * 0.8) drawLamps(c, -size.hl, size.hw, theme.danger);
        return;
      }
      const swing = Math.sin(at[i] * 5) * 0.22;
      c.fillStyle = theme.ink;
      for (const side of [-1, 1]) {
        c.beginPath();
        c.ellipse(side * swing, side * 0.2, 0.24, 0.13, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = theme.shapes[7];
      c.beginPath();
      c.ellipse(0, 0, 0.24, PERSON_RADIUS, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = theme.ink;
      c.beginPath();
      c.arc(0.03, 0, 0.19, 0, Math.PI * 2);
      c.fill();
    });
  });
}

function drawWheel(c: Ctx, x: number, y: number, turn: number): void {
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.fillRect(-0.36, -0.14, 0.72, 0.28);
  c.restore();
}

function drawPlayer(c: Ctx, kind: VehicleKind, v: Readonly<VehicleState>, braking: boolean, theme: ThemePalette): void {
  const spec = VEHICLES[kind];
  const [body, trailer] = vehicleBoxes(v, kind);
  if (trailer) {
    const hitch = { x: v.x - Math.cos(v.heading) * TRAILER.hitch, y: v.y - Math.sin(v.heading) * TRAILER.hitch };
    c.strokeStyle = theme.inkMuted;
    c.lineWidth = 0.18;
    c.beginPath();
    c.moveTo(body.x, body.y);
    c.lineTo(hitch.x, hitch.y);
    c.lineTo(trailer.x, trailer.y);
    c.stroke();
    inBox(c, trailer, () => {
      c.fillStyle = theme.ink;
      for (const side of [-1, 1]) drawWheel(c, 0, side * trailer.hw, 0);
      roundRect(c, -trailer.hl, -trailer.hw, trailer.hl * 2, trailer.hw * 2, 0.25);
      c.fillStyle = theme.surface;
      c.fill();
      c.globalAlpha = 0.55;
      c.fillStyle = theme.accent;
      c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = theme.accent;
      c.lineWidth = 0.14;
      c.stroke();
      c.strokeRect(-trailer.hl + 0.4, -trailer.hw + 0.4, trailer.hl * 2 - 0.8, trailer.hw * 2 - 0.8);
    });
  }
  inBox(c, body, () => {
    c.fillStyle = theme.ink;
    for (const side of [-1, 1]) {
      drawWheel(c, -spec.axleBack, side * (spec.width / 2 - 0.02), 0);
      drawWheel(c, spec.wheelbase - spec.axleBack, side * (spec.width / 2 - 0.02), v.steer);
    }
    const hl = spec.length / 2;
    const hw = spec.width / 2;
    drawBody(c, hl, hw, kind === 'van' || kind === 'small' ? kind : 'car', { body: theme.accent, fill: 0.9, theme });
    drawLamps(c, hl - 0.12, hw, theme.warning);
    drawLamps(c, -hl + 0.1, hw, braking ? theme.danger : v.speed < -0.05 ? theme.canvasBg : theme.inkMuted);
  });
}

/** Two moments of the game between which the picture is drawn, for smooth movement on any screen */
export interface Snapshot {
  vehicle: VehicleState;
  movers: number[];
}

export const snapshot = (st: Readonly<TryState>): Snapshot => ({
  vehicle: { ...st.vehicle },
  movers: st.movers.map((m) => m.s),
});

const mix = (a: number, b: number, share: number): number => a + (b - a) * share;

export interface Scene {
  readonly level: Level;
  readonly st: Readonly<TryState>;
  readonly before: Snapshot;
  /** How far the picture is between `before` and `st`, 0 to 1 */
  readonly share: number;
  readonly braking: boolean;
  /** Seconds, for things that pulse */
  readonly time: number;
}

export function drawScene(c: Ctx, scene: Scene, theme: ThemePalette): void {
  const { level, st, before, share } = scene;
  c.save();
  c.beginPath();
  c.rect(0, 0, level.width, level.height);
  c.clip();
  drawSpace(c, level, st, theme, scene.time);
  const to = st.vehicle;
  const from = before.vehicle;
  const v: VehicleState = {
    ...placeVehicle(level.vehicle, 0, 0, 0),
    x: mix(from.x, to.x, share),
    y: mix(from.y, to.y, share),
    heading: mix(from.heading, to.heading, share),
    trailerHeading: mix(from.trailerHeading, to.trailerHeading, share),
    steer: mix(from.steer, to.steer, share),
    speed: to.speed,
  };
  // A mover that starts its way again jumps back: do not draw it on the way there
  const movers = st.movers.map((m, i) =>
    Math.abs(m.s - before.movers[i]) > 1 ? m.s : mix(before.movers[i], m.s, share)
  );
  // Blink for as long as another hit does not count
  c.globalAlpha = st.hitPause > 0 && !st.result && Math.floor(st.hitPause / 8) % 2 === 1 ? 0.45 : 1;
  drawPlayer(c, level.vehicle, v, scene.braking, theme);
  c.globalAlpha = 1;
  drawMovers(c, level, movers, st, theme);
  c.restore();
  drawGates(c, level, st, theme);

  const held = parkedShare(st);
  if (held > 0) {
    const middle: Box = vehicleBoxes(v, level.vehicle)[0];
    c.beginPath();
    c.arc(middle.x, middle.y, 1.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * held);
    c.strokeStyle = theme.success;
    c.lineWidth = 0.35;
    c.lineCap = 'round';
    c.stroke();
  }
}
