import { t, type Text } from './tr';

export type PowerUpType = 'M' | 'W' | 'P' | 'L';

export interface Brick {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  indestructible: boolean;
  colorSlot: number;
  hitFlash: number;
  row: number;
  col: number;
}

export interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  speed: number;
  stuckToPaddle: boolean;
  trail: Array<{ x: number; y: number }>;
  piercingIgnore: Set<number>;
}

export interface Paddle {
  x: number;
  y: number;
  width: number;
  height: number;
  baseWidth: number;
}

export interface Capsule {
  id: number;
  type: PowerUpType;
  x: number;
  y: number;
  vy: number;
  width: number;
  height: number;
}

export interface LaserBolt {
  id: number;
  x: number;
  y: number;
  vy: number;
  width: number;
  height: number;
}

export interface ActivePowerUps {
  wide: number;
  piercing: number;
  laser: number;
}

export type StepEvent =
  | { type: 'wall_bounce'; x: number; y: number }
  | { type: 'paddle_bounce'; x: number; y: number; intensity: number }
  | {
      type: 'brick_hit';
      x: number;
      y: number;
      colorSlot: number;
      indestructible: boolean;
      hpLeft: number;
    }
  | {
      type: 'brick_break';
      x: number;
      y: number;
      colorSlot: number;
      points: number;
      combo: number;
    }
  | { type: 'capsule_spawn'; x: number; y: number; powerUp: PowerUpType }
  | {
      type: 'powerup_pickup';
      x: number;
      y: number;
      powerUp: PowerUpType;
      label: Text;
    }
  | { type: 'laser_fire'; x1: number; x2: number; y: number }
  | { type: 'life_lost'; livesLeft: number }
  | { type: 'wave_clear'; wave: number; bonus: number }
  | { type: 'game_over'; finalScore: number };

export interface GameState {
  arenaWidth: number;
  arenaHeight: number;
  wave: number;
  score: number;
  lives: number;
  combo: number;
  bestCombo: number;
  bricksBroken: number;
  hasStarted: boolean;
  gameOver: boolean;
  launchAngle: number;
  laserCooldown: number;
  paddle: Paddle;
  balls: Ball[];
  bricks: Brick[];
  capsules: Capsule[];
  lasers: LaserBolt[];
  powerUps: ActivePowerUps;
  nextId: number;
}

export const ARENA_WIDTH = 760;
export const ARENA_HEIGHT = 560;
/** Upright phones: narrower and taller, with the same bricks, so everything is drawn larger */
export const TALL_ARENA_WIDTH = 560;
export const TALL_ARENA_HEIGHT = 800;
export const BALL_RADIUS = 8;
export const BASE_BALL_SPEED = 450;
export const MAX_BALL_SPEED = 670;
export const MIN_VY_RATIO = 0.24;
export const PADDLE_BASE_WIDTH = 114;
export const PADDLE_WIDE_MULTIPLIER = 1.5;
export const PADDLE_HEIGHT = 14;
export const PADDLE_Y = 516;
export const PADDLE_KEY_SPEED = 560;
export const MAX_BALLS = 9;
export const TRAIL_MAX_POINTS = 10;
export const LASER_COOLDOWN = 0.24;
export const LASER_SPEED = 740;
export const CAPSULE_SPEED = 152;
export const CAPSULE_WIDTH = 28;
export const CAPSULE_HEIGHT = 18;
export const INITIAL_LIVES = 3;

export const POWERUP_LABELS: Record<PowerUpType, Text> = {
  M: 'MULTI-BALL!',
  W: 'WIDE PADDLE!',
  P: 'PIERCING!',
  L: 'LASER PULSE!',
};

export const POWERUP_DURATIONS: Record<Exclude<PowerUpType, 'M'>, number> = {
  W: 14,
  P: 9,
  L: 11,
};

export const WAVE_NAMES: readonly Text[] = [
  'Prism Arch',
  'Diamond Matrix',
  'Twin Pillars',
  'Hexagonal Core',
  'Diagonal Cascades',
  'Citadel Vault',
  'Crossfire X',
  'Grand Kaleidoscope',
];

/**
 * 8 distinct escalating 10-column geometric patterns.
 * Legend:
 * '.' = empty
 * '1' = 1 HP prism
 * '2' = 2 HP prism
 * '3' = 3 HP prism
 * 'X' = indestructible accent bumper
 */
const WAVE_PATTERNS: readonly (readonly string[])[] = [
  // Wave 1: Prism Arch
  [
    '..112211..',
    '.11122111.',
    '111.11.111',
    '11......11',
    '1........1',
  ],
  // Wave 2: Diamond Matrix
  [
    '....22....',
    '...1221...',
    '..123321..',
    '.11222211.',
    '..112211..',
    '...1111...',
  ],
  // Wave 3: Twin Pillars
  [
    '222....222',
    '121.22.121',
    '121.11.121',
    '222.11.222',
    '111....111',
    '121....121',
  ],
  // Wave 4: Hexagonal Core
  [
    '..112211..',
    '.12233221.',
    '1233333321',
    '.12233221.',
    '..112211..',
    '..X....X..',
  ],
  // Wave 5: Diagonal Cascades
  [
    '321....123',
    '.321..123.',
    '..321123..',
    '.12322321.',
    '123....321',
    'X..1111..X',
  ],
  // Wave 6: Citadel Vault
  [
    '.22222222.',
    '2133333312',
    '2132222312',
    '2133333312',
    '.22111122.',
    '.XX....XX.',
  ],
  // Wave 7: Crossfire X
  [
    '22......22',
    '122....221',
    '.12322321.',
    '..233332..',
    '.12322321.',
    'X.22..22.X',
    'X..1..1..X',
  ],
  // Wave 8: Grand Kaleidoscope
  [
    '2122332212',
    '1321221231',
    '2233333322',
    '1223223221',
    '.21233212.',
    '.X.1221.X.',
    '..X....X..',
  ],
];

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function getWaveBallSpeed(wave: number): number {
  return Math.min(MAX_BALL_SPEED, BASE_BALL_SPEED + (Math.max(1, wave) - 1) * 24);
}

export function getWaveTitle(wave: number): string {
  const idx = (Math.max(1, wave) - 1) % WAVE_NAMES.length;
  const loop = Math.floor((Math.max(1, wave) - 1) / WAVE_NAMES.length);
  return loop > 0 ? `${t(WAVE_NAMES[idx])} +${loop}` : t(WAVE_NAMES[idx]);
}

/**
 * Anti-horizontal stall guard:
 * Ensures |vy| >= targetSpeed * minVyRatio and re-normalizes (vx, vy) to targetSpeed.
 */
export function enforceMinVerticalSpeed(
  vx: number,
  vy: number,
  targetSpeed: number,
  minVyRatio = MIN_VY_RATIO
): { vx: number; vy: number } {
  if (targetSpeed <= 0) return { vx: 0, vy: 0 };

  const mag = Math.hypot(vx, vy);
  let nx = mag > 1e-8 ? vx / mag : 0;
  let ny = mag > 1e-8 ? vy / mag : -1;

  if (Math.abs(ny) < minVyRatio) {
    const signY = ny === 0 ? -1 : ny > 0 ? 1 : -1;
    const signX = nx === 0 ? 1 : nx > 0 ? 1 : -1;
    ny = signY * minVyRatio;
    nx = signX * Math.sqrt(Math.max(0, 1 - ny * ny));
  }

  return {
    vx: nx * targetSpeed,
    vy: ny * targetSpeed,
  };
}

/**
 * Curved geometric paddle reflection.
 * ONLY bounces when ball.vy > 0 to prevent re-trapping inside the paddle.
 */
export function reflectBallOffPaddle(
  ball: Ball,
  paddle: Paddle
): { hit: boolean; intensity: number } {
  if (ball.vy <= 0) {
    return { hit: false, intensity: 0 };
  }

  const left = paddle.x - paddle.width / 2;
  const right = paddle.x + paddle.width / 2;
  const top = paddle.y;
  const bottom = paddle.y + paddle.height;

  const closestX = clamp(ball.x, left, right);
  const closestY = clamp(ball.y, top, bottom);
  const dx = ball.x - closestX;
  const dy = ball.y - closestY;

  if (dx * dx + dy * dy > ball.radius * ball.radius) {
    return { hit: false, intensity: 0 };
  }

  const halfW = Math.max(1, paddle.width / 2);
  const offset = clamp((ball.x - paddle.x) / halfW, -1, 1);
  const maxAngle = (64 * Math.PI) / 180;
  const angle = offset * maxAngle;

  const rawVx = Math.sin(angle) * ball.speed;
  const rawVy = -Math.cos(angle) * ball.speed;
  const clamped = enforceMinVerticalSpeed(rawVx, rawVy, ball.speed);

  ball.vx = clamped.vx;
  ball.vy = clamped.vy;
  ball.y = top - ball.radius - 0.1;
  ball.piercingIgnore.clear();

  return {
    hit: true,
    intensity: 0.55 + Math.abs(offset) * 0.45,
  };
}

export function generateWaveBricks(
  wave: number,
  arenaWidth = ARENA_WIDTH,
  startId = 1
): { bricks: Brick[]; nextId: number } {
  const patternIndex = (Math.max(1, wave) - 1) % WAVE_PATTERNS.length;
  const loopTier = Math.floor((Math.max(1, wave) - 1) / WAVE_PATTERNS.length);
  const pattern = WAVE_PATTERNS[patternIndex];

  const cols = 10;
  const marginX = 36;
  const gapX = 7;
  const gapY = 7;
  const topOffset = 58;
  const brickH = 24;
  const brickW = (arenaWidth - marginX * 2 - gapX * (cols - 1)) / cols;

  const bricks: Brick[] = [];
  let nextId = startId;

  for (let row = 0; row < pattern.length; row++) {
    const line = pattern[row];
    for (let col = 0; col < cols; col++) {
      const ch = line[col] ?? '.';
      if (ch === '.') continue;

      const indestructible = ch === 'X';
      const baseHp = indestructible ? 999 : Number(ch);
      const scaledHp = indestructible
        ? 999
        : Math.min(5, baseHp + loopTier);

      const x = marginX + col * (brickW + gapX);
      const y = topOffset + row * (brickH + gapY);
      const colorSlot = indestructible
        ? 7
        : (row + Math.floor(col / 2) + patternIndex) % 8;

      bricks.push({
        id: nextId++,
        x,
        y,
        w: brickW,
        h: brickH,
        hp: scaledHp,
        maxHp: scaledHp,
        indestructible,
        colorSlot,
        hitFlash: 0,
        row,
        col,
      });
    }
  }

  return { bricks, nextId };
}

export function createPaddleBall(
  id: number,
  paddle: Paddle,
  speed: number
): Ball {
  return {
    id,
    x: paddle.x,
    y: paddle.y - BALL_RADIUS - 1,
    vx: 0,
    vy: 0,
    radius: BALL_RADIUS,
    speed,
    stuckToPaddle: true,
    trail: [],
    piercingIgnore: new Set<number>(),
  };
}

export function createInitialState(wave = 1, tall = false): GameState {
  const arenaWidth = tall ? TALL_ARENA_WIDTH : ARENA_WIDTH;
  const arenaHeight = tall ? TALL_ARENA_HEIGHT : ARENA_HEIGHT;
  const paddle: Paddle = {
    x: arenaWidth / 2,
    y: arenaHeight - (ARENA_HEIGHT - PADDLE_Y),
    width: PADDLE_BASE_WIDTH,
    height: PADDLE_HEIGHT,
    baseWidth: PADDLE_BASE_WIDTH,
  };

  const { bricks, nextId } = generateWaveBricks(wave, arenaWidth, 1);
  const speed = getWaveBallSpeed(wave);
  const ball = createPaddleBall(nextId, paddle, speed);

  return {
    arenaWidth,
    arenaHeight,
    wave,
    score: 0,
    lives: INITIAL_LIVES,
    combo: 0,
    bestCombo: 0,
    bricksBroken: 0,
    hasStarted: false,
    gameOver: false,
    launchAngle: -0.26,
    laserCooldown: 0,
    paddle,
    balls: [ball],
    bricks,
    capsules: [],
    lasers: [],
    powerUps: {
      wide: 0,
      piercing: 0,
      laser: 0,
    },
    nextId: nextId + 1,
  };
}

export function movePaddleTo(state: GameState, targetX: number): void {
  const halfW = state.paddle.width / 2;
  state.paddle.x = clamp(targetX, halfW + 8, state.arenaWidth - halfW - 8);

  for (const ball of state.balls) {
    if (ball.stuckToPaddle) {
      ball.x = state.paddle.x;
      ball.y = state.paddle.y - ball.radius - 1;
    }
  }
}

export function setLaunchAngle(state: GameState, angleRad: number): void {
  const maxLaunch = (54 * Math.PI) / 180;
  state.launchAngle = clamp(angleRad, -maxLaunch, maxLaunch);
}

export function launchStuckBalls(state: GameState): boolean {
  if (state.gameOver) return false;

  let launched = false;
  for (const ball of state.balls) {
    if (!ball.stuckToPaddle) continue;
    const rawVx = Math.sin(state.launchAngle) * ball.speed;
    const rawVy = -Math.cos(state.launchAngle) * ball.speed;
    const vel = enforceMinVerticalSpeed(rawVx, rawVy, ball.speed);
    ball.vx = vel.vx;
    ball.vy = vel.vy;
    ball.stuckToPaddle = false;
    launched = true;
  }

  if (launched) {
    state.hasStarted = true;
  }
  return launched;
}

export function fireLaserPulse(state: GameState): StepEvent | null {
  if (state.gameOver || !state.hasStarted) return null;
  if (state.powerUps.laser <= 0 || state.laserCooldown > 0) return null;

  const halfW = state.paddle.width / 2;
  const x1 = state.paddle.x - halfW + 10;
  const x2 = state.paddle.x + halfW - 10;
  const y = state.paddle.y - 6;

  state.lasers.push(
    {
      id: state.nextId++,
      x: x1,
      y,
      vy: -LASER_SPEED,
      width: 4,
      height: 16,
    },
    {
      id: state.nextId++,
      x: x2,
      y,
      vy: -LASER_SPEED,
      width: 4,
      height: 16,
    }
  );

  state.laserCooldown = LASER_COOLDOWN;
  return { type: 'laser_fire', x1, x2, y };
}

function choosePowerUp(rng: () => number): PowerUpType {
  const r = rng();
  if (r < 0.28) return 'M';
  if (r < 0.54) return 'W';
  if (r < 0.78) return 'P';
  return 'L';
}

function damageBrick(
  state: GameState,
  brick: Brick,
  damage: number,
  events: StepEvent[],
  rng: () => number
): void {
  const cx = brick.x + brick.w / 2;
  const cy = brick.y + brick.h / 2;

  if (brick.indestructible) {
    brick.hitFlash = 1;
    events.push({
      type: 'brick_hit',
      x: cx,
      y: cy,
      colorSlot: brick.colorSlot,
      indestructible: true,
      hpLeft: brick.hp,
    });
    return;
  }

  brick.hp = Math.max(0, brick.hp - damage);
  brick.hitFlash = 1;

  if (brick.hp > 0) {
    events.push({
      type: 'brick_hit',
      x: cx,
      y: cy,
      colorSlot: brick.colorSlot,
      indestructible: false,
      hpLeft: brick.hp,
    });
    return;
  }

  // Brick shattered
  state.combo += 1;
  if (state.combo > state.bestCombo) {
    state.bestCombo = state.combo;
  }
  state.bricksBroken += 1;

  const multiplier = Math.min(8, 1 + Math.floor((state.combo - 1) / 2));
  const basePoints = brick.maxHp * 50;
  const points = basePoints * multiplier;
  state.score += points;

  events.push({
    type: 'brick_break',
    x: cx,
    y: cy,
    colorSlot: brick.colorSlot,
    points,
    combo: state.combo,
  });

  // Chance to drop a power-up capsule
  const dropChance = brick.maxHp >= 2 ? 0.27 : 0.2;
  if (rng() < dropChance && state.capsules.length < 4) {
    const powerUp = choosePowerUp(rng);
    state.capsules.push({
      id: state.nextId++,
      type: powerUp,
      x: cx,
      y: cy,
      vy: CAPSULE_SPEED,
      width: CAPSULE_WIDTH,
      height: CAPSULE_HEIGHT,
    });
    events.push({
      type: 'capsule_spawn',
      x: cx,
      y: cy,
      powerUp,
    });
  }
}

function applyPowerUp(
  state: GameState,
  capsule: Capsule,
  events: StepEvent[]
): void {
  state.score += 50;

  if (capsule.type === 'M') {
    const active = state.balls.filter((b) => !b.stuckToPaddle);
    const source = active[0] ?? state.balls[0];
    if (source) {
      if (source.stuckToPaddle) {
        launchStuckBalls(state);
      }
      const baseAngle = Math.atan2(source.vy, source.vx);
      const offsets = [-0.36, 0.36];
      for (const delta of offsets) {
        if (state.balls.length >= MAX_BALLS) break;
        const a = baseAngle + delta;
        const vel = enforceMinVerticalSpeed(
          Math.cos(a) * source.speed,
          Math.sin(a) * source.speed,
          source.speed
        );
        state.balls.push({
          id: state.nextId++,
          x: source.x,
          y: source.y,
          vx: vel.vx,
          vy: vel.vy,
          radius: source.radius,
          speed: source.speed,
          stuckToPaddle: false,
          trail: [],
          piercingIgnore: new Set<number>(),
        });
      }
    }
  } else if (capsule.type === 'W') {
    state.powerUps.wide = Math.min(20, state.powerUps.wide + POWERUP_DURATIONS.W);
    state.paddle.width = Math.round(state.paddle.baseWidth * PADDLE_WIDE_MULTIPLIER);
    movePaddleTo(state, state.paddle.x);
  } else if (capsule.type === 'P') {
    state.powerUps.piercing = Math.min(
      16,
      state.powerUps.piercing + POWERUP_DURATIONS.P
    );
  } else if (capsule.type === 'L') {
    state.powerUps.laser = Math.min(18, state.powerUps.laser + POWERUP_DURATIONS.L);
  }

  events.push({
    type: 'powerup_pickup',
    x: capsule.x,
    y: state.paddle.y - 8,
    powerUp: capsule.type,
    label: POWERUP_LABELS[capsule.type],
  });
}

/**
 * Circle-AABB collision helper returning overlap and primary reflection axis.
 */
function testCircleRect(
  cx: number,
  cy: number,
  r: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): { hit: boolean; axis: 'x' | 'y'; pushX: number; pushY: number } {
  const closestX = clamp(cx, rx, rx + rw);
  const closestY = clamp(cy, ry, ry + rh);
  const dx = cx - closestX;
  const dy = cy - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq > r * r) {
    return { hit: false, axis: 'y', pushX: 0, pushY: 0 };
  }

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const pen = r - dist;
    if (Math.abs(dx) > Math.abs(dy)) {
      return {
        hit: true,
        axis: 'x',
        pushX: (dx >= 0 ? 1 : -1) * (pen + 0.05),
        pushY: 0,
      };
    }
    return {
      hit: true,
      axis: 'y',
      pushX: 0,
      pushY: (dy >= 0 ? 1 : -1) * (pen + 0.05),
    };
  }

  // Ball center is inside the rectangle — push out along shallowest overlap
  const overlapLeft = cx - rx;
  const overlapRight = rx + rw - cx;
  const overlapTop = cy - ry;
  const overlapBottom = ry + rh - cy;
  const minX = Math.min(overlapLeft, overlapRight);
  const minY = Math.min(overlapTop, overlapBottom);

  if (minX < minY) {
    return {
      hit: true,
      axis: 'x',
      pushX: overlapLeft < overlapRight ? -(overlapLeft + r + 0.05) : overlapRight + r + 0.05,
      pushY: 0,
    };
  }
  return {
    hit: true,
    axis: 'y',
    pushX: 0,
    pushY: overlapTop < overlapBottom ? -(overlapTop + r + 0.05) : overlapBottom + r + 0.05,
  };
}

/**
 * Substepped ball integration & collision resolution.
 * Guarantees stepDist <= ball.radius * 0.5 and flips vx / vy at most ONCE per axis per substep
 * to prevent 2-brick seam tunneling.
 */
export function stepBallSubstepped(
  state: GameState,
  ball: Ball,
  dt: number,
  events: StepEvent[],
  rng: () => number
): void {
  if (ball.stuckToPaddle) {
    ball.x = state.paddle.x;
    ball.y = state.paddle.y - ball.radius - 1;
    return;
  }

  const totalDist = Math.hypot(ball.vx * dt, ball.vy * dt);
  const maxStep = Math.max(0.5, ball.radius * 0.5);
  const steps = Math.max(1, Math.ceil(totalDist / maxStep));
  const subDt = dt / steps;
  const isPiercing = state.powerUps.piercing > 0;

  for (let s = 0; s < steps; s++) {
    ball.x += ball.vx * subDt;
    ball.y += ball.vy * subDt;

    let flippedX = false;
    let flippedY = false;

    // 1. Arena wall collisions
    if (ball.x - ball.radius < 0) {
      ball.x = ball.radius;
      if (ball.vx < 0 && !flippedX) {
        ball.vx = -ball.vx;
        flippedX = true;
        events.push({ type: 'wall_bounce', x: ball.x, y: ball.y });
      }
    } else if (ball.x + ball.radius > state.arenaWidth) {
      ball.x = state.arenaWidth - ball.radius;
      if (ball.vx > 0 && !flippedX) {
        ball.vx = -ball.vx;
        flippedX = true;
        events.push({ type: 'wall_bounce', x: ball.x, y: ball.y });
      }
    }

    if (ball.y - ball.radius < 0) {
      ball.y = ball.radius;
      if (ball.vy < 0 && !flippedY) {
        ball.vy = -ball.vy;
        flippedY = true;
        events.push({ type: 'wall_bounce', x: ball.x, y: ball.y });
      }
    }

    // 2. Curved geometric paddle reflection (ONLY when vy > 0)
    const paddleHit = reflectBallOffPaddle(ball, state.paddle);
    if (paddleHit.hit) {
      flippedY = true;
      if (state.balls.length === 1) {
        state.combo = 0;
      }
      events.push({
        type: 'paddle_bounce',
        x: ball.x,
        y: state.paddle.y,
        intensity: paddleHit.intensity,
      });
    }

    // 3. Brick collisions (single-axis flip guard per substep)
    const stillOverlapping = new Set<number>();
    const { vx: incomingVx, vy: incomingVy } = ball;

    for (let i = 0; i < state.bricks.length; i++) {
      const brick = state.bricks[i];
      if (!brick.indestructible && brick.hp <= 0) continue;

      const hit = testCircleRect(
        ball.x,
        ball.y,
        ball.radius,
        brick.x,
        brick.y,
        brick.w,
        brick.h
      );

      if (!hit.hit) continue;

      if (isPiercing && !brick.indestructible) {
        stillOverlapping.add(brick.id);
        if (!ball.piercingIgnore.has(brick.id)) {
          ball.piercingIgnore.add(brick.id);
          damageBrick(state, brick, Math.min(brick.hp, 2), events, rng);
        }
        continue;
      }

      // Already leaving this brick (a corner graze): push out, but do not hit it a second time
      if (incomingVx * hit.pushX + incomingVy * hit.pushY > 0) {
        ball.x += hit.pushX;
        ball.y += hit.pushY;
        continue;
      }

      // Normal reflection (or indestructible bumper) — flip each axis at most once per substep
      if (hit.axis === 'x') {
        if (!flippedX) {
          ball.vx = -ball.vx;
          ball.x += hit.pushX;
          flippedX = true;
        }
      } else {
        if (!flippedY) {
          ball.vy = -ball.vy;
          ball.y += hit.pushY;
          flippedY = true;
        }
      }

      damageBrick(state, brick, 1, events, rng);
    }

    // Clean up piercingIgnore entries once the ball leaves the brick
    if (ball.piercingIgnore.size > 0) {
      for (const id of ball.piercingIgnore) {
        if (!stillOverlapping.has(id)) {
          ball.piercingIgnore.delete(id);
        }
      }
    }

    if (flippedX || flippedY) {
      const vel = enforceMinVerticalSpeed(ball.vx, ball.vy, ball.speed);
      ball.vx = vel.vx;
      ball.vy = vel.vy;
    }
  }

  // Record capped velocity trail
  ball.trail.push({ x: ball.x, y: ball.y });
  if (ball.trail.length > TRAIL_MAX_POINTS) {
    ball.trail.shift();
  }
}

export function isWaveCleared(state: GameState): boolean {
  return state.bricks.every((b) => b.indestructible || b.hp <= 0);
}

export function advanceWave(state: GameState): void {
  state.wave += 1;
  state.combo = 0;
  state.capsules = [];
  state.lasers = [];
  state.laserCooldown = 0;

  const { bricks, nextId } = generateWaveBricks(
    state.wave,
    state.arenaWidth,
    state.nextId
  );
  state.bricks = bricks;
  state.nextId = nextId;

  const speed = getWaveBallSpeed(state.wave);
  state.balls = [createPaddleBall(state.nextId++, state.paddle, speed)];
  state.launchAngle = -0.22;
}

/**
 * Advances the entire Prism Breaker simulation by dt seconds.
 * Pure, deterministic when rng is provided.
 */
export function stepGame(
  state: GameState,
  dt: number,
  rng: () => number = Math.random
): StepEvent[] {
  const events: StepEvent[] = [];
  if (state.gameOver || dt <= 0) return events;

  // Decay brick hit flashes
  for (const brick of state.bricks) {
    if (brick.hitFlash > 0) {
      brick.hitFlash = Math.max(0, brick.hitFlash - dt * 5.5);
    }
  }

  if (state.laserCooldown > 0) {
    state.laserCooldown = Math.max(0, state.laserCooldown - dt);
  }

  // Power-up timers wait while the ball sits on the paddle
  if (state.balls.some((b) => !b.stuckToPaddle)) {
    if (state.powerUps.wide > 0) {
      state.powerUps.wide = Math.max(0, state.powerUps.wide - dt);
      if (state.powerUps.wide === 0) {
        state.paddle.width = state.paddle.baseWidth;
        movePaddleTo(state, state.paddle.x);
      }
    }

    if (state.powerUps.piercing > 0) {
      state.powerUps.piercing = Math.max(0, state.powerUps.piercing - dt);
      if (state.powerUps.piercing === 0) {
        for (const ball of state.balls) {
          ball.piercingIgnore.clear();
        }
      }
    }

    if (state.powerUps.laser > 0) {
      state.powerUps.laser = Math.max(0, state.powerUps.laser - dt);
    }
  }

  // Step balls
  const survivingBalls: Ball[] = [];
  for (const ball of state.balls) {
    stepBallSubstepped(state, ball, dt, events, rng);
    if (ball.y - ball.radius <= state.arenaHeight) {
      survivingBalls.push(ball);
    }
  }
  state.balls = survivingBalls;

  // Step lasers
  const survivingLasers: LaserBolt[] = [];
  for (const bolt of state.lasers) {
    bolt.y += bolt.vy * dt;
    if (bolt.y + bolt.height < 0) continue;

    let hitSomething = false;
    for (const brick of state.bricks) {
      if (!brick.indestructible && brick.hp <= 0) continue;
      if (
        bolt.x + bolt.width / 2 >= brick.x &&
        bolt.x - bolt.width / 2 <= brick.x + brick.w &&
        bolt.y <= brick.y + brick.h &&
        bolt.y + bolt.height >= brick.y
      ) {
        damageBrick(state, brick, 1, events, rng);
        hitSomething = true;
        break;
      }
    }
    if (!hitSomething) {
      survivingLasers.push(bolt);
    }
  }
  state.lasers = survivingLasers;

  // Prune destroyed bricks
  state.bricks = state.bricks.filter((b) => b.indestructible || b.hp > 0);

  // Step power-up capsules
  const survivingCapsules: Capsule[] = [];
  const pLeft = state.paddle.x - state.paddle.width / 2;
  const pRight = state.paddle.x + state.paddle.width / 2;
  const pTop = state.paddle.y;
  const pBottom = state.paddle.y + state.paddle.height;

  for (const cap of state.capsules) {
    cap.y += cap.vy * dt;
    if (cap.y - cap.height / 2 > state.arenaHeight) continue;

    const hitPaddle =
      cap.x + cap.width / 2 >= pLeft &&
      cap.x - cap.width / 2 <= pRight &&
      cap.y + cap.height / 2 >= pTop &&
      cap.y - cap.height / 2 <= pBottom;

    if (hitPaddle) {
      applyPowerUp(state, cap, events);
    } else {
      survivingCapsules.push(cap);
    }
  }
  state.capsules = survivingCapsules;

  // Check wave clear BEFORE life loss (if last brick broke on same tick)
  if (isWaveCleared(state)) {
    const bonus = 500 + state.wave * 150;
    state.score += bonus;
    events.push({ type: 'wave_clear', wave: state.wave, bonus });
    advanceWave(state);
    return events;
  }

  // Multi-ball life loss rule: lose a life ONLY when balls.length === 0
  if (state.balls.length === 0) {
    state.lives -= 1;
    state.combo = 0;
    state.powerUps.wide = 0;
    state.powerUps.piercing = 0;
    state.powerUps.laser = 0;
    state.paddle.width = state.paddle.baseWidth;
    state.lasers = [];
    state.capsules = [];
    movePaddleTo(state, state.paddle.x);

    events.push({ type: 'life_lost', livesLeft: state.lives });

    if (state.lives <= 0) {
      state.gameOver = true;
      events.push({ type: 'game_over', finalScore: state.score });
    } else {
      const speed = getWaveBallSpeed(state.wave);
      state.balls.push(createPaddleBall(state.nextId++, state.paddle, speed));
      state.launchAngle = -0.22;
    }
  }

  return events;
}
