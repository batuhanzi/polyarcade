import Matter from 'matter-js';
import { createHiDPICanvas, drawLabel, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import {
  CHAIN_WINDOW_SEC,
  computeMergeScore,
  DANGER_DWELL_SEC,
  hasDangerViolation,
  MergeQueue,
  stepDangerDwell,
} from './merge-logic';
import {
  drawTierShape,
  getTier,
  hexToRgba,
  MAX_TIER_INDEX,
  pickRandomSpawnTier,
  TIERS,
} from './tiers';
import './style.css';

// Fixed logical container dimensions (Matter.js runs strictly in this stable space)
const WELL_W = 420;
const WELL_H = 560;
const WALL_THICKNESS = 48;
const DANGER_Y = 92;
const DROP_Y = 38;
const WALL_PADDING = 5;

const FIXED_STEP_SEC = 1 / 60;
const FIXED_STEP_MS = 1000 / 60;
const MAX_PHYSICS_SUBSTEPS = 4;

const DROP_COOLDOWN_SEC = 0.45;
const KEY_MOVE_SPEED = 360; // logical px/sec
const SQUASH_ANIM_DURATION = 0.28;

interface ShapeEntity {
  body: Matter.Body;
  tier: number;
  settled: boolean;
  spawnAnim: number;
  isMergedSpawn: boolean;
  flash: number;
}

interface LayoutMetrics {
  mode: 'wide' | 'compact';
  scale: number;
  wellX: number;
  wellY: number;
  panelX: number;
  panelY: number;
  panelW: number;
  panelH: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function createGame(ctx: GameContext): GameInstance {
  const surface = createHiDPICanvas(ctx.container);
  const fx = new FxSystem();
  let theme: ThemePalette = ctx.getTheme();

  // Matter.js physics engine (stepped manually via createGameLoop — NO Matter.Runner!)
  const engine = Matter.Engine.create({
    gravity: { x: 0, y: 1.45, scale: 0.001 },
    positionIterations: 8,
    velocityIterations: 6,
  });

  // Thick static well walls (invisible colliders outside inner [0..WELL_W, 0..WELL_H])
  const wallOpts: Matter.IChamferableBodyDefinition = {
    isStatic: true,
    friction: 0.12,
    restitution: 0.14,
    label: 'geo-wall',
  };
  const floorWall = Matter.Bodies.rectangle(
    WELL_W * 0.5,
    WELL_H + WALL_THICKNESS * 0.5,
    WELL_W + WALL_THICKNESS * 2,
    WALL_THICKNESS,
    wallOpts
  );
  const leftWall = Matter.Bodies.rectangle(
    -WALL_THICKNESS * 0.5,
    WELL_H * 0.5,
    WALL_THICKNESS,
    WELL_H + WALL_THICKNESS * 4,
    wallOpts
  );
  const rightWall = Matter.Bodies.rectangle(
    WELL_W + WALL_THICKNESS * 0.5,
    WELL_H * 0.5,
    WALL_THICKNESS,
    WELL_H + WALL_THICKNESS * 4,
    wallOpts
  );
  const staticWalls: Matter.Body[] = [floorWall, leftWall, rightWall];
  Matter.Composite.add(engine.world, staticWalls);

  const shapes = new Map<number, ShapeEntity>();
  const mergeQueue = new MergeQueue();

  // Game state
  let score = 0;
  let scoreSubmitted = false;
  let mergeCount = 0;
  let supernovaCount = 0;
  let maxTierReached = 0;
  let unlockedTiers = new Set<number>();

  let currentTier = pickRandomSpawnTier();
  let nextTier = pickRandomSpawnTier();
  let aimX = WELL_W * 0.5;
  let dropCooldown = 0;
  let hasDropped = false;
  let hintAlpha = 1;

  let chainCount = 0;
  let chainTimer = 0;

  let dangerElapsed = 0;
  let dangerDisplay = 0;
  let dangerPulsePhase = 0;

  let physicsAccum = 0;
  let shellPaused = false;
  let gameOver = false;
  let destroyed = false;

  // Input tracking
  let keyLeft = false;
  let keyRight = false;
  let activeTouchId: number | null = null;

  // Layout cache
  let layout: LayoutMetrics = {
    mode: 'wide',
    scale: 1,
    wellX: 0,
    wellY: 0,
    panelX: 0,
    panelY: 0,
    panelW: 176,
    panelH: WELL_H,
  };

  // Game Over Overlay DOM (uses shared .arcade-overlay / .arcade-modal primitives)
  const overlay = document.createElement('div');
  overlay.className = 'arcade-overlay';
  overlay.hidden = true;

  const modal = document.createElement('div');
  modal.className = 'arcade-modal';

  const bestBadge = document.createElement('div');
  bestBadge.className = 'arcade-badge-best';
  bestBadge.textContent = '★ NEW BEST!';
  bestBadge.hidden = true;

  const heading = document.createElement('h2');
  heading.textContent = 'Container Overflow';

  const scoreValueEl = document.createElement('div');
  scoreValueEl.className = 'gm-gameover-score';
  scoreValueEl.textContent = '0';

  const statsGrid = document.createElement('div');
  statsGrid.className = 'gm-stats-grid';

  const makeStatCard = (label: string): { card: HTMLElement; valueEl: HTMLElement } => {
    const card = document.createElement('div');
    card.className = 'gm-stat-card';
    const labelEl = document.createElement('span');
    labelEl.className = 'gm-stat-label';
    labelEl.textContent = label;
    const valueEl = document.createElement('span');
    valueEl.className = 'gm-stat-value';
    valueEl.textContent = '—';
    card.append(labelEl, valueEl);
    return { card, valueEl };
  };

  const statMaxTier = makeStatCard('Best Shape');
  const statMerges = makeStatCard('Merges');
  const statSupernovas = makeStatCard('Supernovas');
  statsGrid.append(statMaxTier.card, statMerges.card, statSupernovas.card);

  const actions = document.createElement('div');
  actions.className = 'arcade-modal-actions';
  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'arcade-btn arcade-btn-primary';
  retryBtn.textContent = 'Play Again';
  actions.append(retryBtn);

  const shortcutHint = document.createElement('p');
  shortcutHint.className = 'gm-shortcut-hint';
  shortcutHint.textContent = 'Press Space or Enter to retry';

  modal.append(bestBadge, heading, scoreValueEl, statsGrid, actions, shortcutHint);
  overlay.append(modal);
  ctx.container.appendChild(overlay);

  const clampDropX = (x: number, tierIndex: number): number => {
    const r = getTier(tierIndex).radius;
    const minX = r + WALL_PADDING;
    const maxX = WELL_W - r - WALL_PADDING;
    return Math.max(minX, Math.min(maxX, x));
  };

  const computeLayout = (): void => {
    const w = surface.width;
    const h = surface.height;
    const aspect = w / Math.max(1, h);

    if (aspect >= 0.98 && w >= 600) {
      // Side-by-side landscape layout (Well on left, Next + Evolution panel on right)
      const gap = 22;
      const panelW = 186;
      const sceneW = WELL_W + gap + panelW;
      const sceneH = WELL_H + 20;
      const padX = 20;
      const padY = 14;
      const scale = Math.min((w - padX * 2) / sceneW, (h - padY * 2) / sceneH);
      const totalW = sceneW * scale;
      const totalH = WELL_H * scale;
      const startX = (w - totalW) * 0.5;
      const startY = (h - totalH) * 0.5;
      layout = {
        mode: 'wide',
        scale,
        wellX: startX,
        wellY: startY,
        panelX: startX + (WELL_W + gap) * scale,
        panelY: startY,
        panelW,
        panelH: WELL_H,
      };
    } else {
      // Compact vertical layout (Top HUD strip + Well below)
      const topStripH = 74;
      const gap = 10;
      const sceneW = WELL_W + 16;
      const sceneH = topStripH + gap + WELL_H;
      const padX = 12;
      const padY = 10;
      const scale = Math.min((w - padX * 2) / sceneW, (h - padY * 2) / sceneH);
      const wellPxW = WELL_W * scale;
      const totalPxH = sceneH * scale;
      const startX = (w - wellPxW) * 0.5;
      const startY = (h - totalPxH) * 0.5;
      layout = {
        mode: 'compact',
        scale,
        wellX: startX,
        wellY: startY + (topStripH + gap) * scale,
        panelX: startX,
        panelY: startY,
        panelW: WELL_W,
        panelH: topStripH,
      };
    }
  };

  const spawnShapeBody = (
    tierIndex: number,
    x: number,
    y: number,
    opts: { settled: boolean; isMergedSpawn: boolean; vx?: number; vy?: number }
  ): ShapeEntity => {
    const spec = getTier(tierIndex);
    const clampedX = clampDropX(x, tierIndex);
    const clampedY = Math.min(WELL_H - spec.radius - 2, Math.max(spec.radius * 0.5, y));

    const body = Matter.Bodies.circle(clampedX, clampedY, spec.radius, {
      friction: 0.08,
      restitution: 0.18,
      frictionAir: 0.004,
      density: 0.0018,
      slop: 0.02,
      label: 'geo-shape',
    });

    if (opts.vx !== undefined || opts.vy !== undefined) {
      Matter.Body.setVelocity(body, { x: opts.vx ?? 0, y: opts.vy ?? 0 });
    }
    // Slight angular velocity so shapes rotate smoothly while falling/merging
    Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.045);

    const entity: ShapeEntity = {
      body,
      tier: tierIndex,
      settled: opts.settled,
      spawnAnim: 0,
      isMergedSpawn: opts.isMergedSpawn,
      flash: opts.isMergedSpawn ? 1 : 0,
    };

    shapes.set(body.id, entity);
    Matter.Composite.add(engine.world, body);
    unlockedTiers.add(tierIndex);
    if (tierIndex > maxTierReached) {
      maxTierReached = tierIndex;
    }

    return entity;
  };

  const applyRadialPush = (cx: number, cy: number, radius: number, strength: number): void => {
    for (const entity of shapes.values()) {
      const dx = entity.body.position.x - cx;
      const dy = entity.body.position.y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > 1 && dist < radius) {
        const falloff = 1 - dist / radius;
        const mag = strength * falloff;
        Matter.Body.applyForce(entity.body, entity.body.position, {
          x: (dx / dist) * mag,
          y: (dy / dist) * mag - mag * 0.25,
        });
      }
    }
  };

  const triggerGameOver = (): void => {
    if (gameOver) return;
    gameOver = true;
    keyLeft = false;
    keyRight = false;
    activeTouchId = null;
    loop.stop();

    ctx.audio.playFail();
    fx.shakeScreen(6, 0.22);

    const isNewBest = ctx.submitScore(score);
    scoreSubmitted = true;

    bestBadge.hidden = !isNewBest;
    scoreValueEl.textContent = Math.round(score).toLocaleString('en-US');
    statMaxTier.valueEl.textContent = getTier(maxTierReached).name;
    statMerges.valueEl.textContent = String(mergeCount);
    statSupernovas.valueEl.textContent = String(supernovaCount);

    overlay.hidden = false;
    render();
  };

  // Matter.js Collision Detection -> Enqueue deduplicated merges (NO world mutation here!)
  const handleCollisionStart = (event: Matter.IEventCollision<Matter.Engine>): void => {
    if (gameOver) return;
    for (const pair of event.pairs) {
      const entityA = shapes.get(pair.bodyA.id);
      const entityB = shapes.get(pair.bodyB.id);

      let freshLanding = false;
      if (entityA && !entityA.settled) {
        entityA.settled = true;
        freshLanding = true;
      }
      if (entityB && !entityB.settled) {
        entityB.settled = true;
        freshLanding = true;
      }

      if (freshLanding) {
        const rvx = pair.bodyA.velocity.x - pair.bodyB.velocity.x;
        const rvy = pair.bodyA.velocity.y - pair.bodyB.velocity.y;
        const impact = Math.hypot(rvx, rvy);
        if (impact > 2.2) {
          ctx.audio.playBounce(Math.min(1.2, impact / 10));
        }
      }

      if (entityA && entityB && entityA.tier === entityB.tier) {
        mergeQueue.enqueuePair(
          {
            id: entityA.body.id,
            tier: entityA.tier,
            x: entityA.body.position.x,
            y: entityA.body.position.y,
            vx: entityA.body.velocity.x,
            vy: entityA.body.velocity.y,
          },
          {
            id: entityB.body.id,
            tier: entityB.tier,
            x: entityB.body.position.x,
            y: entityB.body.position.y,
            vx: entityB.body.velocity.x,
            vy: entityB.body.velocity.y,
          }
        );
      }
    }
  };

  // Matter.js afterUpdate -> Strictly mutate Composite here so physics stays stable
  const handleAfterUpdate = (): void => {
    const actions = mergeQueue.drain();
    if (actions.length === 0 || gameOver) return;

    for (const action of actions) {
      const [idA, idB] = action.removeIds;
      const entityA = shapes.get(idA);
      const entityB = shapes.get(idB);
      if (!entityA || !entityB) continue;

      Matter.Composite.remove(engine.world, [entityA.body, entityB.body]);
      shapes.delete(idA);
      shapes.delete(idB);

      // Update combo chain
      if (chainTimer > 0) {
        chainCount += 1;
      } else {
        chainCount = 1;
      }
      chainTimer = CHAIN_WINDOW_SEC;
      mergeCount += 1;

      const { points, multiplier } = computeMergeScore(action.basePoints, chainCount);
      score += points;

      const sublabel = multiplier >= 2 ? `×${multiplier} Chain` : undefined;
      ctx.onScoreUpdate(score, sublabel);

      if (action.kind === 'supernova') {
        supernovaCount += 1;
        const starColor = theme.shapes[MAX_TIER_INDEX];
        const accentColor = theme.accent;

        applyRadialPush(action.x, action.y, 260, 0.055);

        fx.shockwave(action.x, action.y, starColor, {
          startRadius: 24,
          maxRadius: 220,
          life: 0.55,
          lineWidth: 4,
        });
        fx.shockwave(action.x, action.y, accentColor, {
          startRadius: 12,
          maxRadius: 155,
          life: 0.4,
          lineWidth: 2.5,
        });
        fx.burst(action.x, action.y, starColor, 34, {
          speedMin: 110,
          speedMax: 340,
          size: 6,
          life: 0.72,
          shape: 'triangle',
          gravity: 120,
          drag: 2.4,
        });
        fx.burst(action.x, action.y, theme.warning, 18, {
          speedMin: 80,
          speedMax: 240,
          size: 4.5,
          life: 0.55,
          shape: 'circle',
          drag: 2.8,
        });
        fx.floatText(action.x, action.y - 16, `SUPERNOVA! +${points}`, starColor, {
          size: 20,
          life: 1.15,
          vy: -58,
          weight: 800,
        });
        if (multiplier >= 2) {
          fx.floatText(action.x, action.y + 14, `×${multiplier} CHAIN!`, theme.warning, {
            size: 16,
            life: 0.95,
            vy: -40,
            weight: 800,
          });
        }
        fx.shakeScreen(9, 0.34);
        fx.freeze(0.055);
        ctx.audio.playWin();
      } else {
        const resultSpec = getTier(action.resultTier);
        const resultColor = theme.shapes[resultSpec.colorIndex];

        spawnShapeBody(action.resultTier, action.x, action.y, {
          settled: true,
          isMergedSpawn: true,
          vx: action.vx * 0.35,
          vy: Math.min(action.vy * 0.35, -1.1),
        });

        applyRadialPush(
          action.x,
          action.y,
          resultSpec.radius * 2.4,
          0.012 + action.resultTier * 0.003
        );

        fx.shockwave(action.x, action.y, resultColor, {
          startRadius: resultSpec.radius * 0.55,
          maxRadius: resultSpec.radius * 1.9 + 24,
          life: 0.34,
          lineWidth: 2.2 + action.resultTier * 0.2,
        });
        fx.burst(action.x, action.y, resultColor, 10 + action.resultTier * 3, {
          speedMin: 65,
          speedMax: 160 + action.resultTier * 24,
          size: 3.4 + action.resultTier * 0.35,
          life: 0.45 + action.resultTier * 0.04,
          shape: resultSpec.particleShape,
          gravity: 160,
          drag: 3.2,
        });
        fx.floatText(action.x, action.y - resultSpec.radius * 0.35, `+${points}`, resultColor, {
          size: 14 + Math.min(5, action.resultTier),
          life: 0.78,
          vy: -52,
          weight: 800,
        });
        if (multiplier >= 2) {
          fx.floatText(
            action.x,
            action.y - resultSpec.radius * 0.35 - 20,
            `×${multiplier} Chain!`,
            theme.warning,
            {
              size: 14,
              life: 0.85,
              vy: -60,
              weight: 800,
            }
          );
        }

        if (action.resultTier >= 3) {
          fx.shakeScreen(2.2 + action.resultTier * 0.7, 0.14 + action.resultTier * 0.02);
        }
        if (action.resultTier >= 5) {
          fx.freeze(0.024);
        }

        ctx.audio.playMerge(action.resultTier);
        if (multiplier >= 2) {
          ctx.audio.playScore(multiplier);
        }
      }
    }
  };

  Matter.Events.on(engine, 'collisionStart', handleCollisionStart);
  Matter.Events.on(engine, 'afterUpdate', handleAfterUpdate);

  // Drop current shape into the well
  const tryDrop = (): void => {
    if (shellPaused || gameOver || dropCooldown > 0) return;

    const dropX = clampDropX(aimX, currentTier);
    spawnShapeBody(currentTier, dropX, DROP_Y, {
      settled: false,
      isMergedSpawn: false,
      vx: 0,
      vy: 0.4,
    });

    hasDropped = true;
    dropCooldown = DROP_COOLDOWN_SEC;
    ctx.audio.playClick();

    currentTier = nextTier;
    nextTier = pickRandomSpawnTier();
    aimX = clampDropX(aimX, currentTier);
  };

  // Analytic landing-point preview along the vertical drop path
  const computeDropLandingY = (dropX: number, dropRadius: number): number => {
    let landingY = WELL_H - dropRadius;
    for (const entity of shapes.values()) {
      const bx = entity.body.position.x;
      const by = entity.body.position.y;
      const combinedR = dropRadius + getTier(entity.tier).radius;
      const dx = Math.abs(dropX - bx);
      if (dx < combinedR && by > DROP_Y) {
        const dy = Math.sqrt(combinedR * combinedR - dx * dx);
        const hitY = by - dy;
        if (hitY < landingY && hitY >= DROP_Y) {
          landingY = hitY;
        }
      }
    }
    return landingY;
  };

  // Simulation tick (invoked inside createGameLoop with dt <= 0.05)
  const tick = (dt: number): void => {
    if (shellPaused || gameOver || destroyed) return;

    // Keyboard aim movement (always responsive even during brief HitStop)
    const dir = (keyRight ? 1 : 0) - (keyLeft ? 1 : 0);
    if (dir !== 0) {
      aimX = clampDropX(aimX + dir * KEY_MOVE_SPEED * dt, currentTier);
    }

    // Fade onboarding hint after first drop
    if (hasDropped && hintAlpha > 0) {
      hintAlpha = Math.max(0, hintAlpha - dt * 2.6);
    }

    // Drop cooldown & chain timer
    if (dropCooldown > 0) {
      dropCooldown = Math.max(0, dropCooldown - dt);
    }
    if (chainTimer > 0) {
      chainTimer = Math.max(0, chainTimer - dt);
      if (chainTimer === 0 && chainCount > 0) {
        chainCount = 0;
        ctx.onScoreUpdate(score);
      }
    }

    // Update FX & consume HitStop freeze
    const simDt = fx.update(dt);

    // Animate squash-pop & merge flash on all active shapes
    for (const entity of shapes.values()) {
      if (entity.spawnAnim < 1) {
        entity.spawnAnim = Math.min(1, entity.spawnAnim + dt / SQUASH_ANIM_DURATION);
      }
      if (entity.flash > 0) {
        entity.flash = Math.max(0, entity.flash - dt * 3.8);
      }
    }

    // Fixed-step Matter.js physics updates
    if (simDt > 0) {
      physicsAccum = Math.min(physicsAccum + simDt, FIXED_STEP_SEC * MAX_PHYSICS_SUBSTEPS);
      while (physicsAccum >= FIXED_STEP_SEC && !gameOver) {
        Matter.Engine.update(engine, FIXED_STEP_MS);
        physicsAccum -= FIXED_STEP_SEC;
      }

      // Evaluate fair danger-line dwell timer (post-collision settled shapes only)
      const snapshots: { y: number; radius: number; settled: boolean }[] = [];
      for (const entity of shapes.values()) {
        snapshots.push({
          y: entity.body.position.y,
          radius: getTier(entity.tier).radius,
          settled: entity.settled,
        });
      }
      const inDanger = hasDangerViolation(snapshots, DANGER_Y);
      const dangerState = stepDangerDwell(dangerElapsed, inDanger, simDt, DANGER_DWELL_SEC);
      dangerElapsed = dangerState.elapsed;

      if (inDanger) {
        dangerDisplay = dangerState.ratio;
        dangerPulsePhase += simDt * (5 + dangerState.ratio * 8);
      } else {
        dangerDisplay = Math.max(0, dangerDisplay - simDt * 3.5);
        dangerPulsePhase = 0;
      }

      if (dangerState.triggered) {
        triggerGameOver();
        return;
      }
    }

    render();
  };

  const renderWell = (c: CanvasRenderingContext2D): void => {
    c.save();
    c.translate(layout.wellX, layout.wellY);
    c.scale(layout.scale, layout.scale);
    fx.shake.apply(c);

    // Well interior backdrop
    drawRoundedRect(c, 0, 0, WELL_W, WELL_H, 14);
    c.fillStyle = theme.surface;
    c.fill();

    // Subtle internal blueprint dot grid
    c.save();
    drawRoundedRect(c, 0, 0, WELL_W, WELL_H, 14);
    c.clip();

    const gridStep = 28;
    c.fillStyle = hexToRgba(theme.inkMuted, theme.mode === 'dark' ? 0.12 : 0.16);
    for (let gx = gridStep; gx < WELL_W; gx += gridStep) {
      for (let gy = DANGER_Y + gridStep; gy < WELL_H; gy += gridStep) {
        c.fillRect(gx - 0.75, gy - 0.75, 1.5, 1.5);
      }
    }

    // Subtle danger zone band above DANGER_Y
    c.fillStyle = hexToRgba(
      dangerDisplay > 0.01 ? theme.danger : theme.surfaceAlt,
      dangerDisplay > 0.01 ? 0.08 + dangerDisplay * 0.22 : theme.mode === 'dark' ? 0.28 : 0.45
    );
    c.fillRect(0, 0, WELL_W, DANGER_Y);

    // Rising warning meter bar filling along the danger strip when breached
    if (dangerDisplay > 0.01) {
      const meterW = WELL_W * dangerDisplay;
      c.fillStyle = hexToRgba(theme.danger, 0.32);
      c.fillRect(0, DANGER_Y - 6, meterW, 6);
      c.fillStyle = theme.danger;
      c.fillRect(0, DANGER_Y - 2.5, meterW, 2.5);
    }

    // Dashed horizontal danger line
    c.save();
    c.setLineDash([7, 6]);
    c.lineWidth = dangerDisplay > 0.01 ? 2.2 : 1.5;
    c.strokeStyle =
      dangerDisplay > 0.01
        ? theme.danger
        : hexToRgba(theme.danger, theme.mode === 'dark' ? 0.45 : 0.42);
    c.beginPath();
    c.moveTo(8, DANGER_Y);
    c.lineTo(WELL_W - 8, DANGER_Y);
    c.stroke();
    c.restore();

    // Danger countdown pill when active
    if (dangerElapsed > 0.05) {
      const remaining = Math.max(0, DANGER_DWELL_SEC - dangerElapsed);
      const pillW = 114;
      const pillH = 22;
      const px = WELL_W - pillW - 10;
      const py = DANGER_Y - pillH - 8;
      drawRoundedRect(c, px, py, pillW, pillH, 999);
      c.fillStyle = theme.canvasBg;
      c.fill();
      c.strokeStyle = theme.danger;
      c.lineWidth = 1.5;
      c.stroke();
      drawLabel(c, `DANGER ${remaining.toFixed(1)}s`, px + pillW * 0.5, py + pillH * 0.5 + 0.5, {
        color: theme.danger,
        fontSize: 11,
        fontWeight: 700,
        align: 'center',
        baseline: 'middle',
        mono: true,
      });
    }

    // Vertical dotted drop guide line + landing indicator + held shape preview
    if (!gameOver) {
      const spec = getTier(currentTier);
      const dropX = clampDropX(aimX, currentTier);
      const dropColor = theme.shapes[spec.colorIndex];
      const landingY = computeDropLandingY(dropX, spec.radius);
      const ready = dropCooldown <= 0;

      // Dotted aim line from dropper down to predicted landing point
      c.save();
      c.setLineDash([4, 5]);
      c.lineWidth = 1.5;
      c.strokeStyle = hexToRgba(dropColor, ready ? 0.5 : 0.22);
      c.beginPath();
      c.moveTo(dropX, DROP_Y + spec.radius * 0.6);
      c.lineTo(dropX, Math.max(DROP_Y + spec.radius, landingY));
      c.stroke();
      c.restore();

      // Subtle landing ghost ring
      if (ready && landingY > DROP_Y + spec.radius + 10) {
        c.beginPath();
        c.arc(dropX, landingY, spec.radius, 0, Math.PI * 2);
        c.strokeStyle = hexToRgba(dropColor, 0.2);
        c.lineWidth = 1.25;
        c.stroke();
      }

      // Dropper carriage indicator on top rim
      c.beginPath();
      c.moveTo(dropX - 7, 3);
      c.lineTo(dropX + 7, 3);
      c.lineTo(dropX, 11);
      c.closePath();
      c.fillStyle = ready ? dropColor : theme.inkMuted;
      c.fill();

      // Current shape held at dropper (smooth pop-in as cooldown finishes)
      const readyProgress = ready ? 1 : 1 - dropCooldown / DROP_COOLDOWN_SEC;
      const previewScale = ready ? 1 : 0.45 + 0.55 * readyProgress;
      drawTierShape(c, spec, dropX, DROP_Y, 0, theme, {
        scaleX: previewScale,
        scaleY: previewScale,
        alpha: ready ? 0.96 : 0.45,
      });
    }

    // Render all active physics shapes
    const pulseWave = 0.5 + 0.5 * Math.sin(dangerPulsePhase);
    for (const entity of shapes.values()) {
      const spec = getTier(entity.tier);
      const { x, y } = entity.body.position;

      // Elastic squash-pop curve on spawn / merge
      let scaleX = 1;
      let scaleY = 1;
      if (entity.spawnAnim < 1) {
        const t = entity.spawnAnim;
        const amp = entity.isMergedSpawn ? 0.3 : 0.16;
        const decay = Math.exp(-5.5 * t);
        const osc = Math.cos(t * Math.PI * 2.5);
        scaleX = 1 + amp * decay * osc;
        scaleY = 1 - amp * 0.85 * decay * osc;
      }

      const breaching = entity.settled && y - spec.radius < DANGER_Y;
      drawTierShape(c, spec, x, y, entity.body.angle, theme, {
        scaleX,
        scaleY,
        dangerAmount: breaching ? 0.35 + pulseWave * 0.65 : 0,
        flashAmount: entity.flash,
      });
    }

    // Diegetic 1-line onboarding hint (fades smoothly after first drop)
    if (hintAlpha > 0.01 && !gameOver) {
      const hintY = WELL_H * 0.52;
      drawLabel(
        c,
        'Move pointer or A / D to aim  ·  Click or Space to drop',
        WELL_W * 0.5,
        hintY,
        {
          color: theme.inkMuted,
          fontSize: 13,
          fontWeight: 600,
          align: 'center',
          baseline: 'middle',
          alpha: hintAlpha * 0.9,
        }
      );
      drawLabel(
        c,
        'Match identical polygons to evolve up to the Star',
        WELL_W * 0.5,
        hintY + 22,
        {
          color: theme.inkMuted,
          fontSize: 11.5,
          fontWeight: 500,
          align: 'center',
          baseline: 'middle',
          alpha: hintAlpha * 0.65,
        }
      );
    }

    // Particle / shockwave / floating score FX layer inside well coordinate space
    fx.render(c);

    c.restore(); // end clip

    // Crisp U-shaped geometric container frame (open top, thick rounded sides & floor)
    c.beginPath();
    c.moveTo(0, 10);
    c.lineTo(0, WELL_H - 14);
    c.quadraticCurveTo(0, WELL_H, 14, WELL_H);
    c.lineTo(WELL_W - 14, WELL_H);
    c.quadraticCurveTo(WELL_W, WELL_H, WELL_W, WELL_H - 14);
    c.lineTo(WELL_W, 10);
    c.strokeStyle = dangerDisplay > 0.01 ? theme.danger : theme.border;
    c.lineWidth = 3;
    c.lineCap = 'round';
    c.stroke();

    // Subtle top rim ticks
    c.strokeStyle = hexToRgba(theme.border, 0.5);
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(0, 10);
    c.lineTo(14, 10);
    c.moveTo(WELL_W - 14, 10);
    c.lineTo(WELL_W, 10);
    c.stroke();

    c.restore();
  };

  const renderSidePanelWide = (c: CanvasRenderingContext2D): void => {
    const pw = layout.panelW;
    c.save();
    c.translate(layout.panelX, layout.panelY);
    c.scale(layout.scale, layout.scale);

    // 1) Next-Shape Preview Card
    const nextCardH = 138;
    drawRoundedRect(c, 0, 0, pw, nextCardH, 14);
    c.fillStyle = theme.surface;
    c.fill();
    c.strokeStyle = theme.border;
    c.lineWidth = 1.5;
    c.stroke();

    drawLabel(c, 'NEXT SHAPE', pw * 0.5, 22, {
      color: theme.inkMuted,
      fontSize: 10.5,
      fontWeight: 700,
      align: 'center',
      baseline: 'middle',
    });

    const nextSpec = getTier(nextTier);
    const previewR = Math.min(28, Math.max(13, nextSpec.radius * 0.72));
    drawTierShape(c, nextSpec, pw * 0.5, 68, 0, theme, {
      radiusOverride: previewR,
    });

    drawLabel(c, nextSpec.name, pw * 0.5, 111, {
      color: theme.ink,
      fontSize: 13,
      fontWeight: 700,
      align: 'center',
      baseline: 'middle',
    });

    // Drop cooldown micro-bar at bottom of Next card
    const barW = pw - 32;
    const barX = 16;
    const barY = 125;
    const readyFrac = dropCooldown > 0 ? 1 - dropCooldown / DROP_COOLDOWN_SEC : 1;
    drawRoundedRect(c, barX, barY, barW, 4, 2);
    c.fillStyle = theme.surfaceAlt;
    c.fill();
    if (readyFrac > 0.02) {
      drawRoundedRect(c, barX, barY, barW * readyFrac, 4, 2);
      c.fillStyle = theme.shapes[getTier(currentTier).colorIndex];
      c.fill();
    }

    // 2) 8-Tier Geometric Evolution Legend Card
    const evoY = nextCardH + 14;
    const evoH = WELL_H - evoY;
    drawRoundedRect(c, 0, evoY, pw, evoH, 14);
    c.fillStyle = theme.surface;
    c.fill();
    c.strokeStyle = theme.border;
    c.lineWidth = 1.5;
    c.stroke();

    drawLabel(c, 'EVOLUTION (8 TIERS)', pw * 0.5, evoY + 22, {
      color: theme.inkMuted,
      fontSize: 10.5,
      fontWeight: 700,
      align: 'center',
      baseline: 'middle',
    });

    const listTop = evoY + 48;
    const rowH = 41;
    for (let i = 0; i < TIERS.length; i++) {
      const spec = TIERS[i];
      const ry = listTop + i * rowH;
      const isReached = unlockedTiers.has(i);
      const isHighest = i === maxTierReached && hasDropped;

      if (isHighest) {
        drawRoundedRect(c, 10, ry - 15, pw - 20, 30, 8);
        c.fillStyle = hexToRgba(theme.shapes[spec.colorIndex], theme.mode === 'dark' ? 0.14 : 0.1);
        c.fill();
        c.strokeStyle = hexToRgba(theme.shapes[spec.colorIndex], 0.45);
        c.lineWidth = 1;
        c.stroke();
      }

      // Connector arrow dot between tiers
      if (i < TIERS.length - 1) {
        drawLabel(c, '↓', 32, ry + rowH * 0.5, {
          color: theme.inkMuted,
          fontSize: 9,
          fontWeight: 700,
          align: 'center',
          baseline: 'middle',
          alpha: 0.45,
        });
      }

      const iconR = 7 + i * 0.85;
      drawTierShape(c, spec, 32, ry, 0, theme, {
        radiusOverride: iconR,
        compact: true,
        alpha: isReached || i <= 3 ? 1 : 0.5,
      });

      drawLabel(c, `${i + 1}. ${spec.name}`, 54, ry, {
        color: isReached || i <= 3 ? theme.ink : theme.inkMuted,
        fontSize: 12,
        fontWeight: isHighest ? 700 : 600,
        align: 'left',
        baseline: 'middle',
      });

      const ptsLabel = i === 0 ? 'drop' : `+${spec.mergePoints}`;
      drawLabel(c, ptsLabel, pw - 14, ry, {
        color: theme.inkMuted,
        fontSize: 10.5,
        fontWeight: 600,
        align: 'right',
        baseline: 'middle',
        mono: true,
        alpha: 0.85,
      });
    }

    // Supernova hint footer inside Evolution card
    const footY = evoY + evoH - 22;
    drawLabel(c, '★ + ★ = Supernova +1,500', pw * 0.5, footY, {
      color: theme.shapes[MAX_TIER_INDEX],
      fontSize: 10.5,
      fontWeight: 700,
      align: 'center',
      baseline: 'middle',
    });

    // Live Chain Badge floating over bottom of Next card when chain >= 2
    if (chainCount >= 2 && chainTimer > 0) {
      const ratio = Math.min(1, chainTimer / CHAIN_WINDOW_SEC);
      const badgeW = 110;
      const badgeH = 24;
      const bx = (pw - badgeW) * 0.5;
      const by = nextCardH - 12;
      drawRoundedRect(c, bx, by, badgeW, badgeH, 999);
      c.fillStyle = theme.canvasBg;
      c.fill();
      c.strokeStyle = theme.warning;
      c.lineWidth = 1.5;
      c.stroke();
      drawLabel(c, `×${chainCount} CHAIN!`, bx + badgeW * 0.5, by + badgeH * 0.5 + 0.5, {
        color: theme.warning,
        fontSize: 11,
        fontWeight: 800,
        align: 'center',
        baseline: 'middle',
        mono: true,
        alpha: 0.55 + ratio * 0.45,
      });
    }

    c.restore();
  };

  const renderSidePanelCompact = (c: CanvasRenderingContext2D): void => {
    const pw = layout.panelW;
    const ph = layout.panelH;
    c.save();
    c.translate(layout.panelX, layout.panelY);
    c.scale(layout.scale, layout.scale);

    drawRoundedRect(c, 0, 0, pw, ph, 12);
    c.fillStyle = theme.surface;
    c.fill();
    c.strokeStyle = theme.border;
    c.lineWidth = 1.5;
    c.stroke();

    // Left compact Next preview
    const nextW = 92;
    drawLabel(c, 'NEXT', nextW * 0.5, 16, {
      color: theme.inkMuted,
      fontSize: 9.5,
      fontWeight: 700,
      align: 'center',
      baseline: 'middle',
    });
    const nextSpec = getTier(nextTier);
    drawTierShape(c, nextSpec, nextW * 0.5, 46, 0, theme, {
      radiusOverride: Math.min(18, nextSpec.radius * 0.65),
      compact: true,
    });

    // Divider
    c.beginPath();
    c.moveTo(nextW, 12);
    c.lineTo(nextW, ph - 12);
    c.strokeStyle = theme.border;
    c.lineWidth = 1;
    c.stroke();

    // Horizontal 8-tier progression strip
    const stripX = nextW + 12;
    const stripW = pw - stripX - 12;
    drawLabel(c, 'EVOLUTION', stripX, 16, {
      color: theme.inkMuted,
      fontSize: 9.5,
      fontWeight: 700,
      align: 'left',
      baseline: 'middle',
    });
    const step = stripW / TIERS.length;
    for (let i = 0; i < TIERS.length; i++) {
      const spec = TIERS[i];
      const cx = stripX + step * (i + 0.5);
      const cy = 46;
      drawTierShape(c, spec, cx, cy, 0, theme, {
        radiusOverride: 6.5 + i * 0.85,
        compact: true,
        alpha: unlockedTiers.has(i) || i <= 3 ? 1 : 0.45,
      });
    }

    c.restore();
  };

  const render = (): void => {
    const { ctx: c, width, height } = surface;
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    renderWell(c);
    if (layout.mode === 'wide') {
      renderSidePanelWide(c);
    } else {
      renderSidePanelCompact(c);
    }
  };

  // Pointer & Keyboard listeners
  const screenToWellX = (clientX: number, clientY: number): number => {
    const pos = getPointerPos(surface.canvas, { clientX, clientY });
    return (pos.x - layout.wellX) / Math.max(0.01, layout.scale);
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (shellPaused || gameOver) return;
    if (e.pointerType === 'touch' && activeTouchId !== e.pointerId) return;
    aimX = clampDropX(screenToWellX(e.clientX, e.clientY), currentTier);
  };

  const onPointerDown = (e: PointerEvent): void => {
    if (shellPaused || gameOver) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    aimX = clampDropX(screenToWellX(e.clientX, e.clientY), currentTier);

    if (e.pointerType === 'touch') {
      activeTouchId = e.pointerId;
      try {
        surface.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture unsupported
      }
    } else {
      tryDrop();
    }
  };

  const onPointerUp = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' && activeTouchId === e.pointerId) {
      activeTouchId = null;
      if (!shellPaused && !gameOver) {
        aimX = clampDropX(screenToWellX(e.clientX, e.clientY), currentTier);
        tryDrop();
      }
    }
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (shellPaused || destroyed) return;

    if (gameOver) {
      if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) {
        e.preventDefault();
        restart();
      }
      return;
    }

    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      keyLeft = true;
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      keyRight = true;
    } else if (e.code === 'Space' && !e.repeat) {
      tryDrop();
    }
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      keyLeft = false;
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      keyRight = false;
    }
  };

  const onWindowBlur = (): void => {
    keyLeft = false;
    keyRight = false;
    activeTouchId = null;
  };

  const onRetryClick = (): void => {
    retryBtn.blur();
    ctx.audio.playClick();
    restart();
  };

  surface.canvas.addEventListener('pointermove', onPointerMove);
  surface.canvas.addEventListener('pointerdown', onPointerDown);
  surface.canvas.addEventListener('pointerup', onPointerUp);
  surface.canvas.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  retryBtn.addEventListener('click', onRetryClick);

  const loop = createGameLoop(tick);

  const resetState = (): void => {
    // Remove all dynamic shape bodies while keeping static walls intact
    const bodiesToRemove = Array.from(shapes.values()).map((s) => s.body);
    if (bodiesToRemove.length > 0) {
      Matter.Composite.remove(engine.world, bodiesToRemove);
    }
    shapes.clear();
    mergeQueue.reset();
    fx.clear();

    score = 0;
    scoreSubmitted = false;
    mergeCount = 0;
    supernovaCount = 0;
    maxTierReached = 0;
    unlockedTiers = new Set<number>();

    currentTier = pickRandomSpawnTier();
    nextTier = pickRandomSpawnTier();
    aimX = WELL_W * 0.5;
    dropCooldown = 0;
    hasDropped = false;
    hintAlpha = 1;

    chainCount = 0;
    chainTimer = 0;
    dangerElapsed = 0;
    dangerDisplay = 0;
    dangerPulsePhase = 0;
    physicsAccum = 0;
    gameOver = false;
    keyLeft = false;
    keyRight = false;
    activeTouchId = null;

    overlay.hidden = true;
    ctx.onScoreUpdate(0);
  };

  const restart = (): void => {
    if (destroyed) return;
    if (!scoreSubmitted && score > 0) {
      ctx.submitScore(score);
    }
    resetState();
    computeLayout();
    render();
    if (!shellPaused) {
      loop.start();
    }
  };

  // Initial mount setup
  computeLayout();
  ctx.onScoreUpdate(0);
  render();
  loop.start();

  return {
    pause() {
      if (shellPaused || destroyed) return;
      shellPaused = true;
      keyLeft = false;
      keyRight = false;
      activeTouchId = null;
      loop.stop();
    },
    resume() {
      if (!shellPaused || destroyed) return;
      shellPaused = false;
      if (!gameOver) {
        loop.start();
      }
    },
    restart,
    resize(w, h) {
      if (destroyed) return;
      surface.resize(w, h);
      computeLayout();
      render();
    },
    onThemeChange(nextPalette) {
      if (destroyed) return;
      theme = nextPalette;
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (!scoreSubmitted && score > 0) {
        ctx.submitScore(score);
        scoreSubmitted = true;
      }

      loop.stop();
      surface.canvas.removeEventListener('pointermove', onPointerMove);
      surface.canvas.removeEventListener('pointerdown', onPointerDown);
      surface.canvas.removeEventListener('pointerup', onPointerUp);
      surface.canvas.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      retryBtn.removeEventListener('click', onRetryClick);

      Matter.Events.off(engine, 'collisionStart', handleCollisionStart);
      Matter.Events.off(engine, 'afterUpdate', handleAfterUpdate);
      Matter.Composite.clear(engine.world, false);
      Matter.Engine.clear(engine);

      shapes.clear();
      mergeQueue.reset();
      fx.clear();
      overlay.remove();
      surface.destroy();
    },
  };
}
