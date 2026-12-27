import type {
  BoostZone,
  ChamberDef,
  GravityDir,
  LaserBarrier,
  Rect,
  SpikeStrip,
} from './chambers';

export const PLAYER_W = 24;
export const PLAYER_H = 24;

export const RUN_SPEED = 310;
export const GROUND_ACCEL = 2600;
export const AIR_ACCEL = 1950;
export const GROUND_FRICTION = 2500;
export const AIR_DRAG = 520;

export const GRAVITY = 1760;
export const MAX_FALL_SPEED = 680;
export const FLIP_IMPULSE = 125;

/** Forgiving platformer timing windows (seconds) */
export const COYOTE_TIME = 0.09;
export const FLIP_BUFFER_TIME = 0.09;
export const ORB_COOLDOWN = 0.35;

/** Spike hitbox inset fractions (shrunk 25-30% inward from visual tips) */
export const SPIKE_TIP_INSET = 0.28;
export const SPIKE_SIDE_INSET_RATIO = 0.14;
export const SPIKE_SIDE_INSET_MAX = 5;

/** Ghost replay constants (10 Hz compact integer tuples, capped at 1200 samples < 12 KB) */
export const GHOST_SAMPLE_INTERVAL = 0.1;
export const GHOST_MAX_SAMPLES = 1200;

export type GhostSample = readonly [chamberIdx: number, x: number, y: number];

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  gDir: GravityDir;
  grounded: boolean;
  coyoteTimer: number;
  flipBufferTimer: number;
  orbCooldown: number;
  usedOrbIds: Set<string>;
  facing: 1 | -1;
}

export interface InputSnapshot {
  /** -1 for left, 0 for neutral, +1 for right */
  moveX: -1 | 0 | 1;
  /** True only on the fresh press frame (!e.repeat) */
  flipPressed: boolean;
}

export interface StepResult {
  flipped: boolean;
  landed: boolean;
  orbTriggeredId: string | null;
  checkpointId: string | null;
  inBoost: boolean;
  died: boolean;
  deathX: number;
  deathY: number;
  reachedExit: boolean;
}

export interface LaserEval {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  active: boolean;
  warning: boolean;
}

export function createPlayer(x: number, y: number, gDir: GravityDir): PlayerState {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    gDir,
    grounded: false,
    coyoteTimer: 0,
    flipBufferTimer: 0,
    orbCooldown: 0,
    usedOrbIds: new Set<string>(),
    facing: 1,
  };
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function rectCircleOverlap(rect: Rect, cx: number, cy: number, r: number): boolean {
  const nearestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const nearestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  return dx * dx + dy * dy <= r * r;
}

/**
 * Returns the forgiving inset lethal hitbox for a spike strip:
 * shrunk ~28% inward from the visual tip and gently inset on the sides.
 */
export function getSpikeHitbox(spike: SpikeStrip): Rect {
  const sideInsetX = Math.min(spike.w * SPIKE_SIDE_INSET_RATIO, SPIKE_SIDE_INSET_MAX);
  const sideInsetY = Math.min(spike.h * SPIKE_SIDE_INSET_RATIO, SPIKE_SIDE_INSET_MAX);

  switch (spike.dir) {
    case 'up': {
      const tipInset = spike.h * SPIKE_TIP_INSET;
      return {
        x: spike.x + sideInsetX,
        y: spike.y + tipInset,
        w: Math.max(2, spike.w - sideInsetX * 2),
        h: Math.max(2, spike.h - tipInset),
      };
    }
    case 'down': {
      const tipInset = spike.h * SPIKE_TIP_INSET;
      return {
        x: spike.x + sideInsetX,
        y: spike.y,
        w: Math.max(2, spike.w - sideInsetX * 2),
        h: Math.max(2, spike.h - tipInset),
      };
    }
    case 'left': {
      const tipInset = spike.w * SPIKE_TIP_INSET;
      return {
        x: spike.x + tipInset,
        y: spike.y + sideInsetY,
        w: Math.max(2, spike.w - tipInset),
        h: Math.max(2, spike.h - sideInsetY * 2),
      };
    }
    case 'right': {
      const tipInset = spike.w * SPIKE_TIP_INSET;
      return {
        x: spike.x,
        y: spike.y + sideInsetY,
        w: Math.max(2, spike.w - tipInset),
        h: Math.max(2, spike.h - sideInsetY * 2),
      };
    }
  }
}

/**
 * Evaluates a moving or pulsing laser barrier at chamber time `t`.
 */
export function evaluateLaser(laser: LaserBarrier, t: number): LaserEval {
  let ox = 0;
  let oy = 0;
  if (laser.moveAxis === 'x') {
    ox = Math.sin(t * laser.speed + laser.phase) * laser.amplitude;
  } else if (laser.moveAxis === 'y') {
    oy = Math.sin(t * laser.speed + laser.phase) * laser.amplitude;
  }

  let active = true;
  let warning = false;
  if (laser.period && laser.period > 0 && laser.dutyCycle !== undefined) {
    const cyclePos = (((t + laser.phase) % laser.period) + laser.period) % laser.period;
    const onDuration = laser.period * laser.dutyCycle;
    active = cyclePos < onDuration;
    // Telegraph 0.35s before beam turns back on
    if (!active && laser.period - cyclePos <= 0.35) {
      warning = true;
    }
  }

  return {
    x1: laser.x1 + ox,
    y1: laser.y1 + oy,
    x2: laser.x2 + ox,
    y2: laser.y2 + oy,
    active,
    warning,
  };
}

/**
 * Returns the thin axis-aligned hitbox for an evaluated laser segment.
 */
export function getLaserHitbox(ev: LaserEval): Rect {
  const halfBeam = 3;
  const minX = Math.min(ev.x1, ev.x2);
  const maxX = Math.max(ev.x1, ev.x2);
  const minY = Math.min(ev.y1, ev.y2);
  const maxY = Math.max(ev.y1, ev.y2);
  const isVertical = maxX - minX < maxY - minY;

  if (isVertical) {
    return {
      x: minX - halfBeam,
      y: minY + 4,
      w: halfBeam * 2,
      h: Math.max(2, maxY - minY - 8),
    };
  }
  return {
    x: minX + 4,
    y: minY - halfBeam,
    w: Math.max(2, maxX - minX - 8),
    h: halfBeam * 2,
  };
}

function executeFlip(player: PlayerState): void {
  player.gDir = player.gDir === 1 ? -1 : 1;
  player.vy = player.gDir * FLIP_IMPULSE;
  // Nudge off surface so player never re-grounds on the same frame
  player.y += player.gDir * 1;
  player.grounded = false;
  player.coyoteTimer = 0;
  player.flipBufferTimer = 0;
}

/**
 * Advances the player by `dt` seconds inside `chamber` with substepped AABB collision,
 * coyote time, flip input buffering, orb double-trigger guards, boost zones,
 * checkpoints, hazards, and exit portal detection.
 */
export function stepPlayer(
  player: PlayerState,
  input: InputSnapshot,
  chamber: ChamberDef,
  dt: number,
  chamberTime: number
): StepResult {
  const result: StepResult = {
    flipped: false,
    landed: false,
    orbTriggeredId: null,
    checkpointId: null,
    inBoost: false,
    died: false,
    deathX: player.x + PLAYER_W * 0.5,
    deathY: player.y + PLAYER_H * 0.5,
    reachedExit: false,
  };

  if (dt <= 0) return result;

  // Update timers
  if (input.flipPressed) {
    player.flipBufferTimer = FLIP_BUFFER_TIME;
  } else {
    player.flipBufferTimer = Math.max(0, player.flipBufferTimer - dt);
  }

  if (player.grounded) {
    player.coyoteTimer = COYOTE_TIME;
  } else {
    player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
  }

  if (player.orbCooldown > 0) {
    player.orbCooldown = Math.max(0, player.orbCooldown - dt);
  }

  // Try grounded/coyote flip before movement
  if (player.flipBufferTimer > 0 && (player.grounded || player.coyoteTimer > 0)) {
    executeFlip(player);
    result.flipped = true;
  }

  // Horizontal acceleration & friction
  const accel = player.grounded ? GROUND_ACCEL : AIR_ACCEL;
  const friction = player.grounded ? GROUND_FRICTION : AIR_DRAG;

  if (input.moveX !== 0) {
    player.facing = input.moveX;
    const targetVx = input.moveX * RUN_SPEED;
    if (player.vx < targetVx) {
      player.vx = Math.min(targetVx, player.vx + accel * dt);
    } else if (player.vx > targetVx) {
      player.vx = Math.max(targetVx, player.vx - accel * dt);
    }
  } else {
    if (Math.abs(player.vx) <= friction * dt) {
      player.vx = 0;
    } else {
      player.vx -= Math.sign(player.vx) * friction * dt;
    }
  }

  // Boost zone influence
  const pRectBefore: Rect = { x: player.x, y: player.y, w: PLAYER_W, h: PLAYER_H };
  for (const boost of chamber.boosts) {
    if (rectsOverlap(pRectBefore, boost)) {
      applyBoost(player, boost, dt);
      result.inBoost = true;
    }
  }

  // Gravity integration
  player.vy += player.gDir * GRAVITY * dt;
  if (player.vy > MAX_FALL_SPEED) player.vy = MAX_FALL_SPEED;
  if (player.vy < -MAX_FALL_SPEED) player.vy = -MAX_FALL_SPEED;

  const wasGrounded = player.grounded;
  let groundedThisStep = false;

  // Substepped AABB resolution (max 6px per substep prevents tunneling)
  const maxStepDisp = Math.max(Math.abs(player.vx * dt), Math.abs(player.vy * dt));
  const substeps = Math.max(1, Math.ceil(maxStepDisp / 6));
  const subDt = dt / substeps;

  for (let s = 0; s < substeps; s++) {
    // Resolve X axis
    player.x += player.vx * subDt;
    const xRect: Rect = { x: player.x, y: player.y, w: PLAYER_W, h: PLAYER_H };
    for (const plat of chamber.platforms) {
      if (rectsOverlap(xRect, plat)) {
        if (player.vx > 0) {
          player.x = plat.x - PLAYER_W;
        } else if (player.vx < 0) {
          player.x = plat.x + plat.w;
        }
        player.vx = 0;
        break;
      }
    }

    // Resolve Y axis
    player.y += player.vy * subDt;
    const yRect: Rect = { x: player.x, y: player.y, w: PLAYER_W, h: PLAYER_H };
    for (const plat of chamber.platforms) {
      if (rectsOverlap(yRect, plat)) {
        if (player.vy > 0) {
          player.y = plat.y - PLAYER_H;
          player.vy = 0;
          if (player.gDir === 1) {
            groundedThisStep = true;
          }
        } else if (player.vy < 0) {
          player.y = plat.y + plat.h;
          player.vy = 0;
          if (player.gDir === -1) {
            groundedThisStep = true;
          }
        }
        break;
      }
    }

    // Check mid-air Flip Orbs during each substep so fast movement never skips an orb
    if (player.flipBufferTimer > 0 && !groundedThisStep && player.orbCooldown <= 0) {
      const orbRect: Rect = { x: player.x, y: player.y, w: PLAYER_W, h: PLAYER_H };
      for (const orb of chamber.orbs) {
        if (player.usedOrbIds.has(orb.id)) continue;
        if (rectCircleOverlap(orbRect, orb.x, orb.y, orb.r + 8)) {
          executeFlip(player);
          player.usedOrbIds.add(orb.id);
          player.orbCooldown = ORB_COOLDOWN;
          result.flipped = true;
          result.orbTriggeredId = orb.id;
          break;
        }
      }
    }
  }

  player.grounded = groundedThisStep;
  if (player.grounded) {
    player.coyoteTimer = COYOTE_TIME;
    // Reset orb double-trigger guard on grounding
    if (player.usedOrbIds.size > 0) {
      player.usedOrbIds.clear();
    }
    player.orbCooldown = 0;
    if (!wasGrounded) {
      result.landed = true;
      // Consume buffered flip immediately on landing if player pressed just before touching down
      if (player.flipBufferTimer > 0) {
        executeFlip(player);
        result.flipped = true;
      }
    }
  }

  const finalRect: Rect = { x: player.x, y: player.y, w: PLAYER_W, h: PLAYER_H };

  // Checkpoints
  for (const cp of chamber.checkpoints) {
    if (rectCircleOverlap(finalRect, cp.x + PLAYER_W * 0.5, cp.y + PLAYER_H * 0.5, 22)) {
      result.checkpointId = cp.id;
      break;
    }
  }

  // Exit portal (check before hazards? Actually check hazards first so clipping spikes doesn't cheat,
  // unless portal is safely away from spikes — all chambers keep portals clear of hazards)
  for (const spike of chamber.spikes) {
    if (rectsOverlap(finalRect, getSpikeHitbox(spike))) {
      result.died = true;
      result.deathX = player.x + PLAYER_W * 0.5;
      result.deathY = player.y + PLAYER_H * 0.5;
      return result;
    }
  }

  for (const laser of chamber.lasers) {
    const ev = evaluateLaser(laser, chamberTime);
    if (ev.active && rectsOverlap(finalRect, getLaserHitbox(ev))) {
      result.died = true;
      result.deathX = player.x + PLAYER_W * 0.5;
      result.deathY = player.y + PLAYER_H * 0.5;
      return result;
    }
  }

  if (rectCircleOverlap(finalRect, chamber.exit.x, chamber.exit.y, chamber.exit.r)) {
    result.reachedExit = true;
  }

  return result;
}

function applyBoost(player: PlayerState, boost: BoostZone, dt: number): void {
  if (boost.vx !== 0) {
    const blend = Math.min(1, dt * 10);
    if (boost.vx > 0) {
      player.vx = Math.max(player.vx, player.vx + (boost.vx - player.vx) * blend);
    } else {
      player.vx = Math.min(player.vx, player.vx + (boost.vx - player.vx) * blend);
    }
  }
  if (boost.vy !== 0) {
    const blend = Math.min(1, dt * 8);
    player.vy = player.vy + (boost.vy - player.vy) * blend;
  }
}

// ===========================================================================
// Ghost Replay Recording & Linear Interpolation
// ===========================================================================

export interface GhostRecorder {
  samples: GhostSample[];
  accumulator: number;
}

export function createGhostRecorder(): GhostRecorder {
  return {
    samples: [],
    accumulator: 0,
  };
}

/**
 * Records compact integer tuples [chamberIdx, Math.round(x), Math.round(y)]
 * at 10 Hz (0.1s), strictly capped at GHOST_MAX_SAMPLES (1,200).
 */
export function recordGhostTick(
  recorder: GhostRecorder,
  dt: number,
  chamberIdx: number,
  x: number,
  y: number
): void {
  if (recorder.samples.length >= GHOST_MAX_SAMPLES) return;

  // Record immediate initial sample at t=0
  if (recorder.samples.length === 0) {
    recorder.samples.push([chamberIdx, Math.round(x), Math.round(y)]);
  }

  recorder.accumulator += dt;
  while (
    recorder.accumulator >= GHOST_SAMPLE_INTERVAL &&
    recorder.samples.length < GHOST_MAX_SAMPLES
  ) {
    recorder.accumulator -= GHOST_SAMPLE_INTERVAL;
    recorder.samples.push([chamberIdx, Math.round(x), Math.round(y)]);
  }
}

/**
 * Linearly interpolates the PB ghost position at `runTime` seconds
 * if the ghost is currently in `currentChamberIdx`.
 */
export function sampleGhostPosition(
  samples: readonly GhostSample[],
  runTime: number,
  currentChamberIdx: number
): { x: number; y: number } | null {
  if (samples.length === 0 || runTime < 0) return null;

  const exactIdx = runTime / GHOST_SAMPLE_INTERVAL;
  const i0 = Math.floor(exactIdx);
  if (i0 >= samples.length) return null;

  const s0 = samples[i0];
  if (s0[0] !== currentChamberIdx) return null;

  const i1 = Math.min(i0 + 1, samples.length - 1);
  const s1 = samples[i1];
  if (s1[0] !== currentChamberIdx || i0 === i1) {
    return { x: s0[1], y: s0[2] };
  }

  const frac = exactIdx - i0;
  return {
    x: s0[1] + (s1[1] - s0[1]) * frac,
    y: s0[2] + (s1[2] - s0[2]) * frac,
  };
}
