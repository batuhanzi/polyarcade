import { describe, expect, it } from 'vitest';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  BALL_RADIUS,
  MIN_VY_RATIO,
  PADDLE_BASE_WIDTH,
  PADDLE_WIDE_MULTIPLIER,
  createInitialState,
  enforceMinVerticalSpeed,
  fireLaserPulse,
  generateWaveBricks,
  isWaveCleared,
  launchStuckBalls,
  reflectBallOffPaddle,
  stepBallSubstepped,
  stepGame,
  type Ball,
  type Brick,
  type StepEvent,
} from '../bricks';

function makeBall(overrides: Partial<Ball> = {}): Ball {
  return {
    id: 100,
    x: ARENA_WIDTH / 2,
    y: 300,
    vx: 0,
    vy: -450,
    radius: BALL_RADIUS,
    speed: 450,
    stuckToPaddle: false,
    trail: [],
    piercingIgnore: new Set<number>(),
    ...overrides,
  };
}

function makeBrick(overrides: Partial<Brick> = {}): Brick {
  return {
    id: 1,
    x: 200,
    y: 200,
    w: 60,
    h: 24,
    hp: 1,
    maxHp: 1,
    indestructible: false,
    colorSlot: 0,
    hitFlash: 0,
    row: 0,
    col: 0,
    ...overrides,
  };
}

describe('Prism Breaker — bricks.ts physics & wave engine', () => {
  describe('single-axis-per-substep 2-brick seam bounce', () => {
    it('flips vy only once when hitting the exact seam between two adjacent bricks', () => {
      const state = createInitialState(1);
      state.hasStarted = true;
      // Place two adjacent bricks touching at x = 300, both along y = [200, 224]
      state.bricks = [
        makeBrick({ id: 1, x: 240, y: 200, w: 60, h: 24, hp: 2, maxHp: 2 }),
        makeBrick({ id: 2, x: 300, y: 200, w: 60, h: 24, hp: 2, maxHp: 2 }),
      ];

      // Ball travels straight up into the exact seam at x = 300
      const ball = makeBall({
        x: 300,
        y: 224 + BALL_RADIUS + 1.5,
        vx: 0,
        vy: -450,
        speed: 450,
      });
      state.balls = [ball];

      const events: StepEvent[] = [];
      stepBallSubstepped(state, ball, 1 / 60, events, () => 0.99);

      // Must bounce downward (vy > 0), NOT double-flip back upward into the bricks!
      expect(ball.vy).toBeGreaterThan(0);
      expect(ball.y).toBeGreaterThanOrEqual(224 + BALL_RADIUS - 0.5);
    });

    it('skips bounce on destructible bricks during Piercing Prism but bounces off indestructible bumpers', () => {
      const state = createInitialState(1);
      state.hasStarted = true;
      state.powerUps.piercing = 5;
      state.bricks = [
        makeBrick({ id: 10, x: 350, y: 200, w: 60, h: 24, hp: 1, maxHp: 1 }),
      ];

      const ball = makeBall({
        x: 380,
        y: 224 + BALL_RADIUS + 1,
        vx: 0,
        vy: -450,
        speed: 450,
      });
      state.balls = [ball];

      const events: StepEvent[] = [];
      stepBallSubstepped(state, ball, 1 / 60, events, () => 0.99);

      // Sliced straight through without flipping vy
      expect(ball.vy).toBeLessThan(0);
      expect(state.bricks[0].hp).toBe(0);

      // Now test indestructible bumper during piercing — must still bounce!
      state.bricks = [
        makeBrick({
          id: 11,
          x: 350,
          y: 120,
          w: 60,
          h: 24,
          hp: 999,
          maxHp: 999,
          indestructible: true,
        }),
      ];
      ball.x = 380;
      ball.y = 144 + BALL_RADIUS + 1;
      ball.vx = 0;
      ball.vy = -450;

      stepBallSubstepped(state, ball, 1 / 60, events, () => 0.99);
      expect(ball.vy).toBeGreaterThan(0);
    });
  });

  describe('curved geometric paddle reflection', () => {
    it('ignores paddle collision when ball is moving upward (vy <= 0)', () => {
      const state = createInitialState(1);
      const ball = makeBall({
        x: state.paddle.x,
        y: state.paddle.y + 2,
        vx: 100,
        vy: -400,
        speed: Math.hypot(100, -400),
      });

      const res = reflectBallOffPaddle(ball, state.paddle);
      expect(res.hit).toBe(false);
      expect(ball.vy).toBe(-400);
    });

    it('reflects upward with angle determined by horizontal impact offset when vy > 0', () => {
      const state = createInitialState(1);

      // Center hit -> straight up
      const centerBall = makeBall({
        x: state.paddle.x,
        y: state.paddle.y - BALL_RADIUS + 2,
        vx: 180,
        vy: 400,
        speed: 450,
      });
      const centerRes = reflectBallOffPaddle(centerBall, state.paddle);
      expect(centerRes.hit).toBe(true);
      expect(Math.abs(centerBall.vx)).toBeLessThan(1e-4);
      expect(centerBall.vy).toBeCloseTo(-450, 3);

      // Right edge hit -> angled strongly right and upward
      const rightBall = makeBall({
        x: state.paddle.x + state.paddle.width * 0.45,
        y: state.paddle.y - BALL_RADIUS + 2,
        vx: 0,
        vy: 450,
        speed: 450,
      });
      const rightRes = reflectBallOffPaddle(rightBall, state.paddle);
      expect(rightRes.hit).toBe(true);
      expect(rightBall.vx).toBeGreaterThan(200);
      expect(rightBall.vy).toBeLessThan(-450 * MIN_VY_RATIO);
      expect(Math.hypot(rightBall.vx, rightBall.vy)).toBeCloseTo(450, 3);

      // Left edge hit -> angled strongly left and upward
      const leftBall = makeBall({
        x: state.paddle.x - state.paddle.width * 0.45,
        y: state.paddle.y - BALL_RADIUS + 2,
        vx: 0,
        vy: 450,
        speed: 450,
      });
      const leftRes = reflectBallOffPaddle(leftBall, state.paddle);
      expect(leftRes.hit).toBe(true);
      expect(leftBall.vx).toBeLessThan(-200);
      expect(leftBall.vy).toBeLessThan(-450 * MIN_VY_RATIO);
    });
  });

  describe('horizontal anti-stall guard', () => {
    it('clamps |vy| >= speed * 0.24 and preserves exact speed magnitude', () => {
      const speed = 500;
      const clamped = enforceMinVerticalSpeed(499, 10, speed);
      expect(Math.abs(clamped.vy)).toBeGreaterThanOrEqual(speed * MIN_VY_RATIO - 1e-6);
      expect(Math.hypot(clamped.vx, clamped.vy)).toBeCloseTo(speed, 4);
      expect(clamped.vx).toBeGreaterThan(0);
      expect(clamped.vy).toBeGreaterThan(0);

      // Pure horizontal vy === 0 defaults upward (-minVy)
      const zeroVy = enforceMinVerticalSpeed(-500, 0, speed);
      expect(zeroVy.vy).toBeCloseTo(-speed * MIN_VY_RATIO, 4);
      expect(Math.hypot(zeroVy.vx, zeroVy.vy)).toBeCloseTo(speed, 4);
    });
  });

  describe('multi-ball life-loss rule', () => {
    it('does NOT lose a life when 1 of multiple balls drains, only when balls.length === 0', () => {
      const state = createInitialState(1);
      state.hasStarted = true;
      state.lives = 3;

      const safeBall = makeBall({ id: 1, x: 380, y: 260, vx: 120, vy: -420 });
      const drainingBall = makeBall({
        id: 2,
        x: 100,
        y: ARENA_HEIGHT + BALL_RADIUS + 10,
        vx: 0,
        vy: 450,
      });
      state.balls = [safeBall, drainingBall];

      const events1 = stepGame(state, 1 / 60, () => 0.99);
      expect(state.balls.length).toBe(1);
      expect(state.lives).toBe(3);
      expect(events1.some((e) => e.type === 'life_lost')).toBe(false);

      // Now drain the final remaining ball
      state.balls[0].y = ARENA_HEIGHT + BALL_RADIUS + 10;
      state.balls[0].vy = 450;

      const events2 = stepGame(state, 1 / 60, () => 0.99);
      expect(state.lives).toBe(2);
      expect(state.gameOver).toBe(false);
      expect(events2.some((e) => e.type === 'life_lost')).toBe(true);
      // Fresh stuck ball spawned on paddle
      expect(state.balls.length).toBe(1);
      expect(state.balls[0].stuckToPaddle).toBe(true);
    });

    it('triggers game_over when the last life is lost', () => {
      const state = createInitialState(1);
      state.hasStarted = true;
      state.lives = 1;
      state.balls = [
        makeBall({
          id: 1,
          x: 100,
          y: ARENA_HEIGHT + BALL_RADIUS + 10,
          vx: 0,
          vy: 450,
        }),
      ];

      const events = stepGame(state, 1 / 60, () => 0.99);
      expect(state.lives).toBe(0);
      expect(state.gameOver).toBe(true);
      expect(events.some((e) => e.type === 'game_over')).toBe(true);
    });
  });

  describe('multi-HP bricks, power-ups, lasers & wave layouts', () => {
    it('damages multi-HP bricks down to 0 before breaking and awarding combo points', () => {
      const state = createInitialState(1);
      state.hasStarted = true;
      state.bricks = [
        makeBrick({ id: 50, x: 350, y: 200, w: 60, h: 24, hp: 3, maxHp: 3 }),
      ];

      // Hit 1 via laser
      state.powerUps.laser = 8;
      state.paddle.x = 380;
      state.paddle.width = 60;
      const fireEv = fireLaserPulse(state);
      expect(fireEv?.type).toBe('laser_fire');

      // Advance lasers into brick
      let hitCount = 0;
      for (let i = 0; i < 40; i++) {
        const evs = stepGame(state, 1 / 60, () => 0.99);
        for (const e of evs) {
          if (e.type === 'brick_hit') hitCount++;
        }
      }
      // Two laser bolts fired -> 2 damage dealt -> 1 HP remaining
      expect(hitCount).toBe(2);
      expect(state.bricks.length).toBe(1);
      expect(state.bricks[0].hp).toBe(1);
    });

    it('applies Wide Paddle and Multi-Ball capsules on paddle catch', () => {
      const state = createInitialState(1);
      launchStuckBalls(state);

      state.capsules.push(
        {
          id: 901,
          type: 'W',
          x: state.paddle.x,
          y: state.paddle.y,
          vy: 150,
          width: 28,
          height: 18,
        },
        {
          id: 902,
          type: 'M',
          x: state.paddle.x,
          y: state.paddle.y,
          vy: 150,
          width: 28,
          height: 18,
        }
      );

      const events = stepGame(state, 1 / 60, () => 0.99);
      expect(state.paddle.width).toBe(Math.round(PADDLE_BASE_WIDTH * PADDLE_WIDE_MULTIPLIER));
      expect(state.balls.length).toBe(3);
      expect(events.filter((e) => e.type === 'powerup_pickup').length).toBe(2);
    });

    it('generates 8 distinct wave layouts and scales HP in Endless waves (Wave 9+)', () => {
      const signatures = new Set<string>();

      for (let w = 1; w <= 8; w++) {
        const { bricks } = generateWaveBricks(w, ARENA_WIDTH, 1);
        expect(bricks.length).toBeGreaterThan(15);
        const sig = bricks.map((b) => `${b.row},${b.col},${b.indestructible ? 'X' : b.maxHp}`).join(';');
        signatures.add(sig);

        // Later waves (4-8) include indestructible accent bumpers
        if (w >= 4) {
          expect(bricks.some((b) => b.indestructible)).toBe(true);
        }
      }
      expect(signatures.size).toBe(8);

      // Wave 9 loops Wave 1 geometry with +1 HP scaling
      const w1 = generateWaveBricks(1, ARENA_WIDTH, 1).bricks;
      const w9 = generateWaveBricks(9, ARENA_WIDTH, 1).bricks;
      expect(w9.length).toBe(w1.length);
      expect(w9[0].maxHp).toBe(w1[0].maxHp + 1);
    });

    it('considers a wave cleared when only indestructible bumpers remain', () => {
      const state = createInitialState(4);
      for (const b of state.bricks) {
        if (!b.indestructible) b.hp = 0;
      }
      expect(isWaveCleared(state)).toBe(true);
    });
  });
});

describe('Prism Breaker — grazes and waiting power-ups', () => {
  it('does not hit a brick again while the ball is already leaving it', () => {
    const state = createInitialState(1);
    const brick = makeBrick({ x: 300, y: 200, w: 60, h: 24, hp: 3 });
    state.bricks = [brick];
    // Overlapping the bottom edge but moving down, away from the brick
    const ball = makeBall({ x: 330, y: 224 + BALL_RADIUS - 2, vy: 450 });
    stepBallSubstepped(state, ball, 1 / 120, [], Math.random);
    expect(brick.hp).toBe(3);
    expect(ball.vy).toBeGreaterThan(0);
  });

  it('pauses power-up timers until the ball is launched', () => {
    const state = createInitialState(1);
    state.hasStarted = true;
    state.powerUps.wide = 10;
    for (let i = 0; i < 60; i++) stepGame(state, 1 / 60);
    expect(state.powerUps.wide).toBe(10);
    launchStuckBalls(state);
    for (let i = 0; i < 30; i++) stepGame(state, 1 / 60);
    expect(state.powerUps.wide).toBeCloseTo(9.5, 1);
  });

  it('gives upright screens a taller arena with the same bricks', () => {
    const wide = createInitialState(1);
    const tall = createInitialState(1, true);
    expect(tall.arenaHeight).toBeGreaterThan(tall.arenaWidth);
    expect(tall.bricks.map((b) => [b.row, b.col, b.hp])).toEqual(
      wide.bricks.map((b) => [b.row, b.col, b.hp])
    );
    for (const b of tall.bricks) expect(b.x + b.w).toBeLessThan(tall.arenaWidth);
    expect(tall.paddle.y).toBeLessThan(tall.arenaHeight);
    expect(tall.arenaHeight - tall.paddle.y).toBe(wide.arenaHeight - wide.paddle.y);
  });
});
