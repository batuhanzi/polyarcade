import Matter from 'matter-js';
import { createHiDPICanvas, drawLabel, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import { isSidewaysPhone, isTouch } from '../../core/viewport';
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
  renderTierSvg,
  TIERS,
} from './tiers';
import './style.css';

// Fixed logical container dimensions (Matter.js runs strictly in this stable space)
const WELL_W = 420;
const WELL_H = 560;
const WALL_THICKNESS = 48;
const DANGER_Y = 92;
const DANGER_PROXIMITY_BAND = 72;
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
  mode: 'wide' | 'compact' | 'side';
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

  // Matter.js physics engine stepped manually inside createGameLoop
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
  let chainPopAnim = 0;

  let dangerElapsed = 0;
  let dangerDisplay = 0;
  let dangerProximity = 0;
  let dangerPulsePhase = 0;

  let physicsAccum = 0;
  let shellPaused = false;
  let gameOver = false;
  let destroyed = false;

  // Input tracking
  let keyLeft = false;
  let keyRight = false;
  let activeTouchId: number | null = null;
  let gameOverFxTime = 0;

  // Layout cache
  let layout: LayoutMetrics = {
    mode: 'wide',
    scale: 1,
    wellX: 0,
    wellY: 0,
    panelX: 0,
    panelY: 0,
    panelW: 204,
    panelH: WELL_H,
  };

  // =========================================================================
  // Studio DOM Sidebar (--hud-surface / --hud-shadow Next-Shape + Evolution)
  // =========================================================================
  const sidebar = document.createElement('aside');
  sidebar.className = 'gm-sidebar';
  sidebar.setAttribute('aria-label', 'Next shape and evolution guide');

  // 1) Next-Shape Card
  const nextCard = document.createElement('section');
  nextCard.className = 'gm-card gm-next-card';

  const nextHeader = document.createElement('div');
  nextHeader.className = 'gm-card-header';
  const nextTitle = document.createElement('span');
  nextTitle.className = 'gm-card-title';
  nextTitle.textContent = 'Next Shape';
  const nextTag = document.createElement('span');
  nextTag.className = 'gm-card-tag';
  nextTag.textContent = 'Tier 1';
  nextHeader.append(nextTitle, nextTag);

  const nextBody = document.createElement('div');
  nextBody.className = 'gm-next-body';
  const nextPreview = document.createElement('div');
  nextPreview.className = 'gm-next-preview';
  const nextNameEl = document.createElement('div');
  nextNameEl.className = 'gm-next-name';
  const cooldownTrack = document.createElement('div');
  cooldownTrack.className = 'gm-cooldown-track';
  const cooldownFill = document.createElement('div');
  cooldownFill.className = 'gm-cooldown-fill';
  cooldownTrack.append(cooldownFill);
  nextBody.append(nextPreview, nextNameEl, cooldownTrack);
  nextCard.append(nextHeader, nextBody);

  // 2) 8-Tier Evolution Ladder Card
  const evoCard = document.createElement('section');
  evoCard.className = 'gm-card gm-evo-card';

  const evoHeader = document.createElement('div');
  evoHeader.className = 'gm-card-header';
  const evoTitle = document.createElement('span');
  evoTitle.className = 'gm-card-title';
  evoTitle.textContent = 'Evolution';
  const evoTag = document.createElement('span');
  evoTag.className = 'gm-card-tag';
  evoTag.textContent = '8 Tiers';
  evoHeader.append(evoTitle, evoTag);

  const evoList = document.createElement('div');
  evoList.className = 'gm-evo-list';

  interface EvoRowRef {
    row: HTMLElement;
    icon: HTMLElement;
    tierIndex: number;
  }
  const evoRows: EvoRowRef[] = [];
  for (let i = 0; i < TIERS.length; i++) {
    const spec = TIERS[i];
    const row = document.createElement('div');
    row.className = 'gm-evo-row';

    const icon = document.createElement('span');
    icon.className = 'gm-evo-icon';

    const name = document.createElement('span');
    name.className = 'gm-evo-name';
    name.textContent = `${i + 1}. ${spec.name}`;

    const pts = document.createElement('span');
    pts.className = 'gm-evo-pts';
    pts.textContent = i === 0 ? 'drop' : `+${spec.mergePoints}`;

    row.append(icon, name, pts);
    evoList.append(row);
    evoRows.push({ row, icon, tierIndex: i });
  }

  const evoFooter = document.createElement('div');
  evoFooter.className = 'gm-evo-footer';
  evoFooter.textContent = '★ + ★ = Supernova +1,500';

  evoCard.append(evoHeader, evoList, evoFooter);
  sidebar.append(nextCard, evoCard);
  ctx.container.appendChild(sidebar);

  const syncSidebarVisuals = (): void => {
    const nextSpec = getTier(nextTier);
    const previewSize = layout.mode === 'compact' ? 32 : 48;
    nextPreview.innerHTML = renderTierSvg(nextSpec, theme, previewSize, layout.mode === 'wide');
    nextNameEl.textContent = nextSpec.name;
    nextTag.textContent = `Tier ${nextSpec.index + 1}`;
    cooldownFill.style.background = theme.shapes[getTier(currentTier).colorIndex];

    evoFooter.style.setProperty('--gm-star-color', theme.shapes[MAX_TIER_INDEX]);
    for (const ref of evoRows) {
      const spec = TIERS[ref.tierIndex];
      const isReached = unlockedTiers.has(ref.tierIndex);
      const isHighest = ref.tierIndex === maxTierReached && hasDropped;
      const iconPx = Math.round(17 + ref.tierIndex * 1.15);
      ref.icon.innerHTML = renderTierSvg(spec, theme, iconPx, false);
      ref.row.style.setProperty('--gm-tier-color', theme.shapes[spec.colorIndex]);
      ref.row.classList.toggle('is-locked', !isReached && ref.tierIndex > 3);
      ref.row.classList.toggle('is-highest', isHighest);
    }
  };

  const syncCooldownBar = (): void => {
    const readyFrac = dropCooldown > 0 ? 1 - dropCooldown / DROP_COOLDOWN_SEC : 1;
    cooldownFill.style.transform = `scaleX(${Math.max(0.02, Math.min(1, readyFrac)).toFixed(3)})`;
  };

  const syncSidebarGeometry = (): void => {
    const isSide = layout.mode === 'side';
    sidebar.classList.toggle('is-compact', layout.mode === 'compact' || isSide);
    sidebar.classList.toggle('is-side', isSide);
    sidebar.style.width = `${layout.panelW}px`;
    sidebar.style.height = `${layout.panelH}px`;
    sidebar.style.transform = `translate3d(${layout.panelX.toFixed(1)}px, ${layout.panelY.toFixed(1)}px, 0) scale(${isSide ? 1 : layout.scale.toFixed(4)})`;
  };

  // =========================================================================
  // Game Over Overlay DOM (shared .arcade-overlay / .arcade-modal primitives)
  // =========================================================================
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
  shortcutHint.className = 'gm-shortcut-hint key-hint';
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
    const prevMode = layout.mode;
    const w = surface.width;
    const h = surface.height;
    const aspect = w / Math.max(1, h);

    if (isSidewaysPhone()) {
      // The well uses the full height; Next and the shape order stand left of it, not scaled down
      const scale = (h - 12) / WELL_H;
      const wellX = (w - WELL_W * scale) * 0.5;
      const panelW = Math.min(200, wellX - 24);
      layout = {
        mode: 'side',
        scale,
        wellX,
        wellY: 6,
        panelX: wellX - panelW - 16,
        panelY: 8,
        panelW,
        panelH: h - 16,
      };
    } else if (aspect >= 0.98 && w >= 620) {
      // Side-by-side landscape layout (Well on left, Studio HUD Sidebar on right)
      const gap = 24;
      const panelW = 204;
      const sceneW = WELL_W + gap + panelW;
      const sceneH = WELL_H + 24;
      const padX = 24;
      const padY = 16;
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

    syncSidebarGeometry();
    if (prevMode !== layout.mode) {
      syncSidebarVisuals();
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
    const prevSize = unlockedTiers.size;
    const prevMax = maxTierReached;
    unlockedTiers.add(tierIndex);
    if (tierIndex > maxTierReached) {
      maxTierReached = tierIndex;
    }
    if (unlockedTiers.size !== prevSize || maxTierReached !== prevMax) {
      syncSidebarVisuals();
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
    // The loop keeps drawing until the screen shake has played, then tick() stops it
    gameOverFxTime = 0.4;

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
      if (chainCount >= 2) {
        chainPopAnim = 1;
      }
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
          fx.floatText(action.x, action.y + 14, `CHAIN ×${multiplier}!`, theme.warning, {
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
            `CHAIN ×${multiplier}!`,
            theme.warning,
            {
              size: 15,
              life: 0.9,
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
    hasDropped = true;

    spawnShapeBody(currentTier, dropX, DROP_Y, {
      settled: false,
      isMergedSpawn: false,
      vx: 0,
      vy: 0.4,
    });

    dropCooldown = DROP_COOLDOWN_SEC;
    ctx.audio.playClick();

    currentTier = nextTier;
    nextTier = pickRandomSpawnTier();
    aimX = clampDropX(aimX, currentTier);

    syncSidebarVisuals();
    syncCooldownBar();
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
    if (shellPaused || destroyed) return;
    if (gameOver) {
      gameOverFxTime -= dt;
      if (gameOverFxTime <= 0) loop.stop();
      fx.update(dt);
      render();
      return;
    }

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
      syncCooldownBar();
    }
    if (chainTimer > 0) {
      chainTimer = Math.max(0, chainTimer - dt);
      if (chainTimer === 0 && chainCount > 0) {
        chainCount = 0;
        ctx.onScoreUpdate(score);
      }
    }
    if (chainPopAnim > 0) {
      chainPopAnim = Math.max(0, chainPopAnim - dt * 3.8);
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

      // Evaluate fair danger-line dwell timer & proximity shimmer (settled shapes only)
      const snapshots: { y: number; radius: number; settled: boolean }[] = [];
      let closestTopY = WELL_H;
      for (const entity of shapes.values()) {
        const radius = getTier(entity.tier).radius;
        const y = entity.body.position.y;
        snapshots.push({ y, radius, settled: entity.settled });
        if (entity.settled) {
          const topY = y - radius;
          if (topY < closestTopY) closestTopY = topY;
        }
      }

      const inDanger = hasDangerViolation(snapshots, DANGER_Y);
      const dangerState = stepDangerDwell(dangerElapsed, inDanger, simDt, DANGER_DWELL_SEC);
      dangerElapsed = dangerState.elapsed;

      // Smooth proximity ramp when shapes climb within DANGER_PROXIMITY_BAND of DANGER_Y
      const rawProx = inDanger
        ? 1
        : Math.max(0, Math.min(1, (DANGER_Y + DANGER_PROXIMITY_BAND - closestTopY) / DANGER_PROXIMITY_BAND));
      dangerProximity += (rawProx - dangerProximity) * Math.min(1, simDt * 8);

      if (inDanger) {
        dangerDisplay = dangerState.ratio;
        dangerPulsePhase += simDt * (5.5 + dangerState.ratio * 9);
      } else {
        dangerDisplay = Math.max(0, dangerDisplay - simDt * 3.5);
        if (dangerProximity > 0.05) {
          dangerPulsePhase += simDt * (3.2 + dangerProximity * 2.5);
        } else {
          dangerPulsePhase = 0;
        }
      }

      if (dangerState.triggered) {
        triggerGameOver();
        return;
      }
    }

    render();
  };

  // Studio dot-grid backdrop behind the well & sidebar
  const renderStudioBackdrop = (c: CanvasRenderingContext2D, width: number, height: number): void => {
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    const step = 26;
    const isLight = theme.mode === 'light';
    c.fillStyle = hexToRgba(theme.grid, isLight ? 0.55 : 0.18);
    for (let x = step * 0.5; x < width; x += step) {
      for (let y = step * 0.5; y < height; y += step) {
        c.fillRect(x - 1, y - 1, 2, 2);
      }
    }
  };

  const renderWell = (c: CanvasRenderingContext2D): void => {
    const isLight = theme.mode === 'light';
    const pulseWave = 0.5 + 0.5 * Math.sin(dangerPulsePhase);

    c.save();
    c.translate(layout.wellX, layout.wellY);
    c.scale(layout.scale, layout.scale);
    fx.shake.apply(c);

    // Subtle elevation frame behind the glass well
    drawRoundedRect(c, -4, 6, WELL_W + 8, WELL_H + 2, 18);
    c.fillStyle = isLight ? 'rgba(15, 23, 42, 0.05)' : hexToRgba(theme.bg, 0.55);
    c.fill();

    // Well interior with subtle vertical depth gradient shading
    drawRoundedRect(c, 0, 0, WELL_W, WELL_H, 14);
    const wellGrad = c.createLinearGradient(0, 0, 0, WELL_H);
    if (isLight) {
      wellGrad.addColorStop(0, theme.canvasBg);
      wellGrad.addColorStop(0.55, theme.surface);
      wellGrad.addColorStop(1, theme.surfaceAlt);
    } else {
      wellGrad.addColorStop(0, theme.surface);
      wellGrad.addColorStop(0.6, hexToRgba(theme.bg, 0.92));
      wellGrad.addColorStop(1, theme.canvasBg);
    }
    c.fillStyle = wellGrad;
    c.fill();

    // Clipped interior contents
    c.save();
    drawRoundedRect(c, 0, 0, WELL_W, WELL_H, 14);
    c.clip();

    // Mode-aware internal blueprint dot grid (dark: 0.18 / light: 0.55)
    const gridStep = 28;
    c.fillStyle = hexToRgba(theme.grid, isLight ? 0.55 : 0.18);
    for (let gx = gridStep; gx < WELL_W; gx += gridStep) {
      for (let gy = DANGER_Y + gridStep; gy < WELL_H; gy += gridStep) {
        c.fillRect(gx - 0.9, gy - 0.9, 1.8, 1.8);
      }
    }

    // Subtle glass vertical sheen rails along inner left & right walls
    const sheenColor = isLight ? 'rgba(15, 23, 42, 0.045)' : hexToRgba(theme.ink, 0.055);
    c.fillStyle = sheenColor;
    c.fillRect(4, 12, 4, WELL_H - 26);
    c.fillRect(WELL_W - 8, 12, 4, WELL_H - 26);

    // Top drop-chamber tint + pulsing danger-zone tint band (activates on proximity AND breach)
    const dangerIntensity = Math.max(dangerDisplay, dangerProximity * 0.48);
    const topBandGrad = c.createLinearGradient(0, 0, 0, DANGER_Y);
    if (dangerIntensity > 0.02) {
      const shimmer = 0.06 + dangerIntensity * (0.14 + pulseWave * 0.12);
      topBandGrad.addColorStop(0, hexToRgba(theme.danger, shimmer * 0.45));
      topBandGrad.addColorStop(1, hexToRgba(theme.danger, shimmer));
    } else {
      topBandGrad.addColorStop(0, hexToRgba(theme.surfaceAlt, isLight ? 0.42 : 0.24));
      topBandGrad.addColorStop(1, hexToRgba(theme.surfaceAlt, isLight ? 0.18 : 0.08));
    }
    c.fillStyle = topBandGrad;
    c.fillRect(0, 0, WELL_W, DANGER_Y);

    // Soft danger warning ribbon below DANGER_Y when shapes climb near/over the line
    if (dangerIntensity > 0.04) {
      const ribbonGrad = c.createLinearGradient(0, DANGER_Y, 0, DANGER_Y + 38);
      ribbonGrad.addColorStop(0, hexToRgba(theme.danger, (0.12 + pulseWave * 0.12) * dangerIntensity));
      ribbonGrad.addColorStop(1, hexToRgba(theme.danger, 0));
      c.fillStyle = ribbonGrad;
      c.fillRect(0, DANGER_Y, WELL_W, 38);
    }

    // Rising warning meter bar filling along the danger strip when breached
    if (dangerDisplay > 0.01) {
      const meterW = WELL_W * dangerDisplay;
      c.fillStyle = hexToRgba(theme.danger, 0.34);
      c.fillRect(0, DANGER_Y - 7, meterW, 7);
      c.fillStyle = theme.danger;
      c.fillRect(0, DANGER_Y - 3, meterW, 3);
    }

    // Dashed horizontal danger line
    c.save();
    c.setLineDash([7, 6]);
    c.lineWidth = dangerDisplay > 0.01 ? 2.3 : dangerProximity > 0.25 ? 1.85 : 1.5;
    c.strokeStyle =
      dangerDisplay > 0.01
        ? theme.danger
        : hexToRgba(
            theme.danger,
            (isLight ? 0.42 : 0.45) + dangerProximity * (0.28 + pulseWave * 0.2)
          );
    c.beginPath();
    c.moveTo(8, DANGER_Y);
    c.lineTo(WELL_W - 8, DANGER_Y);
    c.stroke();
    c.restore();

    // Danger countdown pill when actively breaching
    if (dangerElapsed > 0.05) {
      const remaining = Math.max(0, DANGER_DWELL_SEC - dangerElapsed);
      const pillW = 118;
      const pillH = 23;
      const px = WELL_W - pillW - 10;
      const py = DANGER_Y - pillH - 8;
      drawRoundedRect(c, px, py, pillW, pillH, 999);
      c.fillStyle = theme.canvasBg;
      c.fill();
      c.strokeStyle = theme.danger;
      c.lineWidth = 1.6;
      c.stroke();
      drawLabel(c, `DANGER ${remaining.toFixed(1)}s`, px + pillW * 0.5, py + pillH * 0.5 + 0.5, {
        color: theme.danger,
        fontSize: 11,
        fontWeight: 800,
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
      c.lineWidth = 1.6;
      c.strokeStyle = hexToRgba(dropColor, ready ? (isLight ? 0.62 : 0.54) : 0.22);
      c.beginPath();
      c.moveTo(dropX, DROP_Y + spec.radius * 0.6);
      c.lineTo(dropX, Math.max(DROP_Y + spec.radius, landingY));
      c.stroke();
      c.restore();

      // Subtle landing ghost ring + crosshair dot
      if (ready && landingY > DROP_Y + spec.radius + 10) {
        c.beginPath();
        c.arc(dropX, landingY, spec.radius, 0, Math.PI * 2);
        c.strokeStyle = hexToRgba(dropColor, isLight ? 0.28 : 0.22);
        c.lineWidth = 1.3;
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

    // Render all active jewel physics shapes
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
        isTouch()
          ? 'Drag to aim  ·  Let go to drop'
          : 'Move pointer or A / D to aim  ·  Click or Space to drop',
        WELL_W * 0.5,
        hintY,
        {
          color: theme.inkMuted,
          fontSize: 13,
          fontWeight: 600,
          align: 'center',
          baseline: 'middle',
          alpha: hintAlpha * 0.92,
        }
      );
      drawLabel(
        c,
        'Match identical jewel polygons to evolve up to the Star',
        WELL_W * 0.5,
        hintY + 22,
        {
          color: theme.inkMuted,
          fontSize: 11.5,
          fontWeight: 500,
          align: 'center',
          baseline: 'middle',
          alpha: hintAlpha * 0.68,
        }
      );
    }

    // Bold floating CHAIN ×N! combo banner (pops cleanly in upper play zone)
    if (chainCount >= 2 && chainTimer > 0 && !gameOver) {
      const ratio = Math.min(1, chainTimer / CHAIN_WINDOW_SEC);
      const fadeAlpha = Math.min(1, ratio * 3.5);
      const popScale = 1 + chainPopAnim * 0.18;
      const bannerColor = chainCount >= 4 ? theme.shapes[MAX_TIER_INDEX] : theme.warning;
      const bannerW = 158;
      const bannerH = 38;
      const bannerX = WELL_W * 0.5;
      const bannerY = DANGER_Y + 34;

      c.save();
      c.globalAlpha *= fadeAlpha;
      c.translate(bannerX, bannerY);
      c.scale(popScale, popScale);

      // Outer bevel halo ring (crisp stroke, no blur)
      drawRoundedRect(c, -bannerW * 0.5 - 3, -bannerH * 0.5 - 3, bannerW + 6, bannerH + 6, 14);
      c.strokeStyle = hexToRgba(bannerColor, isLight ? 0.34 : 0.28);
      c.lineWidth = 2;
      c.stroke();

      // Main banner body
      drawRoundedRect(c, -bannerW * 0.5, -bannerH * 0.5, bannerW, bannerH, 11);
      c.fillStyle = hexToRgba(theme.canvasBg, isLight ? 0.95 : 0.92);
      c.fill();
      c.strokeStyle = bannerColor;
      c.lineWidth = 2;
      c.stroke();

      drawLabel(c, `CHAIN ×${chainCount}!`, 0, -2, {
        color: bannerColor,
        fontSize: 15,
        fontWeight: 800,
        align: 'center',
        baseline: 'middle',
        mono: true,
      });

      // Integrated decaying timer bar inside banner bottom edge
      const barW = bannerW - 22;
      drawRoundedRect(c, -barW * 0.5, bannerH * 0.5 - 7, barW, 3.5, 2);
      c.fillStyle = theme.surfaceAlt;
      c.fill();
      if (ratio > 0.02) {
        drawRoundedRect(c, -barW * 0.5, bannerH * 0.5 - 7, barW * ratio, 3.5, 2);
        c.fillStyle = bannerColor;
        c.fill();
      }

      c.restore();
    }

    // Particle / shockwave / floating score FX layer inside well coordinate space
    fx.render(c);

    c.restore(); // end clip

    // =========================================================================
    // Crisp Double-Stroke Glass-Bevel Container Frame (Open top U-well)
    // =========================================================================
    const frameColor =
      dangerDisplay > 0.01
        ? theme.danger
        : dangerProximity > 0.35
          ? hexToRgba(theme.danger, 0.55 + pulseWave * 0.35)
          : theme.border;

    // 1) Outer heavy glass wall casing
    c.beginPath();
    c.moveTo(0, 10);
    c.lineTo(0, WELL_H - 14);
    c.quadraticCurveTo(0, WELL_H, 14, WELL_H);
    c.lineTo(WELL_W - 14, WELL_H);
    c.quadraticCurveTo(WELL_W, WELL_H, WELL_W, WELL_H - 14);
    c.lineTo(WELL_W, 10);
    c.strokeStyle = frameColor;
    c.lineWidth = 4;
    c.lineCap = 'round';
    c.stroke();

    // 2) Inner crisp glass bevel stroke inset by 3.5px
    c.beginPath();
    c.moveTo(3.5, 12);
    c.lineTo(3.5, WELL_H - 13);
    c.quadraticCurveTo(3.5, WELL_H - 3.5, 13, WELL_H - 3.5);
    c.lineTo(WELL_W - 13, WELL_H - 3.5);
    c.quadraticCurveTo(WELL_W - 3.5, WELL_H - 3.5, WELL_W - 3.5, WELL_H - 13);
    c.lineTo(WELL_W - 3.5, 12);
    c.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.1)' : hexToRgba(theme.ink, 0.18);
    c.lineWidth = 1.25;
    c.lineCap = 'round';
    c.stroke();

    // 3) Polished top rim lip accents
    c.strokeStyle = hexToRgba(theme.ink, isLight ? 0.25 : 0.32);
    c.lineWidth = 2;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(-2, 10);
    c.lineTo(13, 10);
    c.moveTo(WELL_W - 13, 10);
    c.lineTo(WELL_W + 2, 10);
    c.stroke();

    c.restore();
  };

  const render = (): void => {
    const { ctx: c, width, height } = surface;
    renderStudioBackdrop(c, width, height);
    renderWell(c);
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

  // The system took the touch over: do not drop the shape
  const onPointerCancel = (e: PointerEvent): void => {
    if (activeTouchId === e.pointerId) activeTouchId = null;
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
  surface.canvas.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  retryBtn.addEventListener('click', onRetryClick);

  const loop = createGameLoop(tick);

  const resetState = (): void => {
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
    chainPopAnim = 0;
    dangerElapsed = 0;
    dangerDisplay = 0;
    dangerProximity = 0;
    dangerPulsePhase = 0;
    physicsAccum = 0;
    gameOver = false;
    keyLeft = false;
    keyRight = false;
    activeTouchId = null;

    overlay.hidden = true;
    ctx.onScoreUpdate(0);
    syncSidebarVisuals();
    syncCooldownBar();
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
  syncSidebarVisuals();
  syncCooldownBar();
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
      if (!gameOver || gameOverFxTime > 0) {
        loop.start();
      }
    },
    restart,
    losesRun: () => score > 0 && !gameOver,
    resize(w, h) {
      if (destroyed) return;
      surface.resize(w, h);
      computeLayout();
      render();
    },
    onThemeChange(nextPalette) {
      if (destroyed) return;
      theme = nextPalette;
      syncSidebarVisuals();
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
      surface.canvas.removeEventListener('pointercancel', onPointerCancel);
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
      sidebar.remove();
      overlay.remove();
      surface.destroy();
    },
  };
}
