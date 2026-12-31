import { createHiDPICanvas, drawLabel, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import { isSidewaysPhone, isTouch } from '../../core/viewport';
import { formatFixed, formatInteger } from '../../core/i18n';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import {
  computeSlingshotVector,
  predictDash,
  segmentCircleHit,
  stepArenaMotion,
  type ArenaBounds,
  type DashPath,
  type SlingshotVector,
  type Vec2,
  type WallSide,
} from './collision';
import './style.css';
import { t } from './tr';

type TargetKind = 'diamond' | 'pentagon' | 'clock';

interface TargetEntity {
  id: number;
  kind: TargetKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  points: number;
  bonusTime: number;
  colorSlot: number;
  rot: number;
  vrot: number;
  spawnProgress: number;
  pulsePhase: number;
}

interface HazardEntity {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  rot: number;
  pulsePhase: number;
  spawnProgress: number;
}

interface TrailPoint {
  x: number;
  y: number;
  age: number;
}

interface WallImpactArc {
  x: number;
  y: number;
  angle: number;
  maxRadius: number;
  life: number;
  maxLife: number;
}

/** The arena is the same size on every screen and only drawn larger or smaller, so scores compare */
const ARENA_LONG = 800;
const ARENA_SHORT = 500;
/** Room above the arena for the timer, in screen pixels */
const TIMER_SPACE = 46;

const RUN_DURATION = 60.0;
const SLOW_MO_SCALE = 0.2;
const SLOW_MO_MAX = 1.5;
const SLOW_MO_RECHARGE_RATE = 1.25;
const SLOW_MO_SLICE_REFILL = 0.25;

const PLAYER_RADIUS = 13;
const MIN_PULL = 14;
const MAX_PULL = 168;
const MIN_DASH_SPEED = 640;
const MAX_DASH_SPEED = 1440;
const PLAYER_DRAG = 1.55;
const WALL_RESTITUTION = 0.94;
const STOP_SPEED = 22;
const CHAIN_ACTIVE_SPEED = 105;

const HIT_STOP_SLICE = 0.035;
const HIT_STOP_HAZARD = 0.045;
const HAZARD_PENALTY_SECONDS = 5.0;
const HAZARD_INVULN_SECONDS = 1.15;
const CHAIN_3_BONUS_SECONDS = 1.5;
const CHAIN_EXTRA_BONUS_SECONDS = 0.5;
const CLOCK_SHARD_BONUS_SECONDS = 3.0;

/** Aim line: dash and gap length, and the length drawn at one strength before it fades a little more */
const AIM_DASH = 7;
const AIM_FADE_STEP = AIM_DASH * 6;

const TRAIL_MAX_AGE = 0.24;
const TRAIL_MAX_POINTS = 16;
const MAX_WALL_ARCS = 8;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function drawRegularPolygon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  sides: number,
  rotation: number
): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const angle = rotation + (i * Math.PI * 2) / sides;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawLockBrackets(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  rot: number
): void {
  const half = radius + 6.5;
  const arm = Math.max(5, radius * 0.34);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const sx = i === 0 || i === 3 ? 1 : -1;
    const sy = i < 2 ? -1 : 1;
    const cx = sx * half;
    const cy = sy * half;
    ctx.moveTo(cx - sx * arm, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy - sy * arm);
  }
  ctx.stroke();
  ctx.restore();
}

export function createGame(ctx: GameContext): GameInstance {
  const surface = createHiDPICanvas(ctx.container);
  const fx = new FxSystem();

  let theme: ThemePalette = ctx.getTheme();
  let destroyed = false;
  let shellPaused = false;

  // Arena bounds derived from viewport
  let arena: ArenaBounds = { left: 20, top: 20, right: 620, bottom: 420 };

  // Run state
  let hasStarted = false;
  let ended = false;
  let timeLeft = RUN_DURATION;
  let runElapsed = 0;
  let score = 0;
  let runIsBest = false;
  let chainCount = 0;
  let bestChain = 0;
  let targetsSliced = 0;
  let lastHudKey = '';
  let lastTimerDomKey = '';
  let nextEntityId = 1;

  // Player state
  const player = {
    x: 320,
    y: 220,
    vx: 0,
    vy: 0,
    angle: -Math.PI / 2,
    invulnTimer: 0,
  };

  // Trail, wall arcs & visual feedback state
  const trail: TrailPoint[] = [];
  const wallArcs: WallImpactArc[] = [];
  let trailSampleAccum = 0;
  let animClock = 0;
  let whisperAlpha = 1;
  let damageFlash = 0;
  let timeBonusFlash = 0;
  let slowMoStamina = SLOW_MO_MAX;
  let slowMoActive = false;
  let slowMoDepletedFlash = 0;
  let watermarkChain = 0;
  let watermarkAlpha = 0;
  let watermarkPulse = 0;
  const wallFlash: Record<WallSide, number> = {
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  };

  // Aiming / pointer capture state
  let isAiming = false;
  let activePointerId: number | null = null;
  let aimAnchor: Vec2 = { x: 0, y: 0 };
  let aimCurrent: Vec2 = { x: 0, y: 0 };
  let slingshot: SlingshotVector = {
    valid: false,
    power: 0,
    dx: 0,
    dy: 0,
    speed: 0,
    pullDist: 0,
  };

  // Entities
  const targets: TargetEntity[] = [];
  const hazards: HazardEntity[] = [];

  // =========================================================================
  // Floating Top Timer HUD Pill (Uses shared --hud-surface & --hud-shadow)
  // =========================================================================
  const timerWrap = document.createElement('div');
  timerWrap.className = 'rd-timer-wrap';

  const timerPill = document.createElement('div');
  timerPill.className = 'rd-timer-pill';

  const timerTrack = document.createElement('div');
  timerTrack.className = 'rd-timer-track';
  const timerFill = document.createElement('div');
  timerFill.className = 'rd-timer-fill';
  timerTrack.appendChild(timerFill);

  const timerValueEl = document.createElement('span');
  timerValueEl.className = 'rd-timer-value';
  timerValueEl.textContent = '60.0s';

  const timerBadgeEl = document.createElement('span');
  timerBadgeEl.className = 'rd-timer-badge';
  timerBadgeEl.textContent = t('READY');

  timerPill.append(timerTrack, timerValueEl, timerBadgeEl);

  const chainPillEl = document.createElement('div');
  chainPillEl.className = 'rd-chain-pill';
  chainPillEl.hidden = true;

  timerWrap.append(timerPill, chainPillEl);
  ctx.container.appendChild(timerWrap);

  // =========================================================================
  // End-of-Run Summary Modal (Shared .arcade-overlay / .arcade-modal)
  // =========================================================================
  const endOverlay = document.createElement('div');
  endOverlay.className = 'arcade-overlay';
  endOverlay.hidden = true;

  const endModal = document.createElement('div');
  endModal.className = 'arcade-modal';

  const bestBadge = document.createElement('div');
  bestBadge.className = 'arcade-badge-best';
  bestBadge.textContent = t('NEW BEST!');
  bestBadge.hidden = true;

  const endTitle = document.createElement('h2');
  endTitle.textContent = t('Time\'s Up!');

  const endSubtitle = document.createElement('p');
  endSubtitle.textContent = t('60-second vector run complete.');

  const statsGrid = document.createElement('div');
  statsGrid.className = 'rd-stats';

  const makeStatCard = (label: string, accent = false) => {
    const card = document.createElement('div');
    card.className = 'rd-stat-card';
    const lbl = document.createElement('span');
    lbl.className = 'rd-stat-label';
    lbl.textContent = label;
    const val = document.createElement('span');
    val.className = accent ? 'rd-stat-value rd-stat-value-accent' : 'rd-stat-value';
    val.textContent = '0';
    card.append(lbl, val);
    return { card, val };
  };

  const scoreStat = makeStatCard(t('Final Score'), true);
  const chainStat = makeStatCard(t('Best Chain'));
  const slicedStat = makeStatCard(t('Targets Sliced'));
  statsGrid.append(scoreStat.card, chainStat.card, slicedStat.card);

  const actions = document.createElement('div');
  actions.className = 'arcade-modal-actions';

  const playAgainBtn = document.createElement('button');
  playAgainBtn.type = 'button';
  playAgainBtn.className = 'arcade-btn arcade-btn-primary';
  playAgainBtn.textContent = t('Play Again');

  const keyHint = document.createElement('div');
  keyHint.className = 'rd-key-hint key-hint';
  const kbdSpace = document.createElement('kbd');
  kbdSpace.className = 'arcade-kbd';
  kbdSpace.textContent = t('Space');
  const kbdEnter = document.createElement('kbd');
  kbdEnter.className = 'arcade-kbd';
  kbdEnter.textContent = 'Enter';
  keyHint.append(t('Press'), kbdSpace, t('or'), kbdEnter, t('to play again'));

  actions.append(playAgainBtn);
  endModal.append(bestBadge, endTitle, endSubtitle, statsGrid, actions, keyHint);
  endOverlay.append(endModal);
  ctx.container.appendChild(endOverlay);

  // =========================================================================
  // Helpers
  // =========================================================================
  const computeArenaBounds = (w: number, h: number): ArenaBounds => {
    const upright = h > w;
    return {
      left: 0,
      top: 0,
      right: upright ? ARENA_SHORT : ARENA_LONG,
      bottom: upright ? ARENA_LONG : ARENA_SHORT,
    };
  };

  /** Where the arena is drawn on the screen */
  let view = { scale: 1, x: 0, y: 0 };
  const updateView = (): void => {
    const pad = 8;
    const top = isSidewaysPhone() ? pad : TIMER_SPACE;
    const w = arena.right - arena.left;
    const h = arena.bottom - arena.top;
    const freeH = surface.height - top - pad;
    const scale = Math.max(0.1, Math.min((surface.width - pad * 2) / w, freeH / h));
    view = {
      scale,
      x: (surface.width - w * scale) / 2,
      y: top + (freeH - h * scale) / 2,
    };
  };
  const toArena = (e: PointerEvent): { x: number; y: number } => {
    const pos = getPointerPos(surface.canvas, e);
    return { x: (pos.x - view.x) / view.scale, y: (pos.y - view.y) / view.scale };
  };

  const syncTimerDom = (force = false): void => {
    const clampedTime = Math.max(0, timeLeft);
    const timeStr = t('{n}s', { n: formatFixed(clampedTime, 1) });
    const pct = Math.round(clamp(clampedTime / RUN_DURATION, 0, 1) * 1000) / 10;
    const isUrgent = hasStarted && !ended && clampedTime > 0 && clampedTime <= 10.0;
    const isWarning = hasStarted && !ended && clampedTime > 10.0 && clampedTime <= 20.0;
    const isBonus = timeBonusFlash > 0 && !isUrgent;
    const isPenalty = damageFlash > 0;
    const showChain = chainCount >= 2 && !ended;

    const key = `${timeStr}|${pct}|${hasStarted}|${isUrgent}|${isWarning}|${isBonus}|${isPenalty}|${showChain ? chainCount : 0}`;
    if (!force && key === lastTimerDomKey) return;
    lastTimerDomKey = key;

    timerValueEl.textContent = timeStr;
    timerFill.style.transform = `scaleX(${clamp(clampedTime / RUN_DURATION, 0, 1).toFixed(4)})`;
    timerBadgeEl.hidden = hasStarted || ended;

    timerPill.classList.toggle('is-urgent', isUrgent);
    timerPill.classList.toggle('is-warning', isWarning && !isBonus && !isPenalty);
    timerPill.classList.toggle('is-bonus', isBonus && !isPenalty);
    timerPill.classList.toggle('is-penalty', isPenalty);

    chainPillEl.hidden = !showChain;
    if (showChain) {
      chainPillEl.textContent = t('×{n} CHAIN', { n: chainCount });
    }
  };

  const syncHud = (force = false): void => {
    const timeStr = t('{n}s', { n: formatFixed(Math.max(0, timeLeft), 1) });
    const sublabel = chainCount >= 2 && !ended ? `${timeStr} · ×${chainCount}` : timeStr;
    const key = `${score}|${sublabel}`;
    if (force || key !== lastHudKey) {
      lastHudKey = key;
      ctx.onScoreUpdate(score, sublabel);
    }
    syncTimerDom(force);
  };

  const getTargetColor = (t: TargetEntity): string => {
    if (t.kind === 'pentagon') return theme.warning;
    if (t.kind === 'clock') return theme.success;
    return theme.shapes[t.colorSlot % theme.shapes.length];
  };

  const findSafeSpawnPos = (
    radius: number,
    minDistFromPlayer: number
  ): { x: number; y: number } => {
    const margin = radius + 18;
    const minX = arena.left + margin;
    const maxX = Math.max(minX, arena.right - margin);
    const minY = arena.top + margin;
    const maxY = Math.max(minY, arena.bottom - margin);

    let bestPos = { x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5 };
    let bestScore = -Infinity;

    for (let attempt = 0; attempt < 28; attempt++) {
      const x = randomRange(minX, maxX);
      const y = randomRange(minY, maxY);

      const dPlayer = Math.hypot(x - player.x, y - player.y);
      let minEntityClearance = dPlayer - minDistFromPlayer;

      for (const t of targets) {
        const d = Math.hypot(x - t.x, y - t.y) - (radius + t.radius + 22);
        if (d < minEntityClearance) minEntityClearance = d;
      }
      for (const h of hazards) {
        const d = Math.hypot(x - h.x, y - h.y) - (radius + h.radius + 24);
        if (d < minEntityClearance) minEntityClearance = d;
      }

      if (minEntityClearance >= 0) {
        return { x, y };
      }
      if (minEntityClearance > bestScore) {
        bestScore = minEntityClearance;
        bestPos = { x, y };
      }
    }

    return bestPos;
  };

  const spawnTarget = (forcedKind?: TargetKind): void => {
    const hasClock = targets.some((t) => t.kind === 'clock');
    let kind: TargetKind;
    if (forcedKind) {
      kind = forcedKind;
    } else {
      const roll = Math.random();
      if (!hasClock && runElapsed > 5 && roll < 0.085) {
        kind = 'clock';
      } else if (roll < 0.28) {
        kind = 'pentagon';
      } else {
        kind = 'diamond';
      }
    }

    const radius = kind === 'pentagon' ? 18 : kind === 'clock' ? 16 : 15;
    const points = kind === 'pentagon' ? 250 : kind === 'clock' ? 150 : 100;
    const bonusTime = kind === 'clock' ? CLOCK_SHARD_BONUS_SECONDS : 0;
    const speed =
      kind === 'pentagon'
        ? randomRange(28, 46)
        : kind === 'clock'
          ? randomRange(22, 36)
          : randomRange(16, 32);
    const dir = Math.random() * Math.PI * 2;
    const pos = findSafeSpawnPos(radius, 108);

    // Distinct cool/vivid slots (Sky, Cyan, Violet, Emerald) — distinct from Warning gold & Danger red
    const diamondSlots = [0, 5, 1, 2];
    const colorSlot = diamondSlots[Math.floor(Math.random() * diamondSlots.length)];

    targets.push({
      id: nextEntityId++,
      kind,
      x: pos.x,
      y: pos.y,
      vx: Math.cos(dir) * speed,
      vy: Math.sin(dir) * speed,
      radius,
      points,
      bonusTime,
      colorSlot,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() < 0.5 ? -1 : 1) * randomRange(0.7, 1.7),
      spawnProgress: 0,
      pulsePhase: Math.random() * Math.PI * 2,
    });
  };

  const spawnHazard = (): void => {
    const radius = 15;
    const pos = findSafeSpawnPos(radius, 165);
    const speed = randomRange(22, 38);
    const dir = Math.random() * Math.PI * 2;
    hazards.push({
      id: nextEntityId++,
      x: pos.x,
      y: pos.y,
      vx: Math.cos(dir) * speed,
      vy: Math.sin(dir) * speed,
      radius,
      rot: Math.random() * Math.PI * 2,
      pulsePhase: Math.random() * Math.PI * 2,
      spawnProgress: 0,
    });
  };

  const getDesiredTargetCount = (): number => {
    return runElapsed >= 40 ? 10 : runElapsed >= 20 ? 9 : 8;
  };

  const getDesiredHazardCount = (): number => {
    return runElapsed >= 38 ? 5 : runElapsed >= 18 ? 4 : 3;
  };

  const maintainEntities = (): void => {
    const wantTargets = getDesiredTargetCount();
    while (targets.length < wantTargets) {
      spawnTarget();
    }
    const wantHazards = getDesiredHazardCount();
    while (hazards.length < wantHazards) {
      spawnHazard();
    }
  };

  const pushWallImpactArc = (
    x: number,
    y: number,
    nx: number,
    ny: number,
    intensity: number
  ): void => {
    if (wallArcs.length >= MAX_WALL_ARCS) {
      wallArcs.shift();
    }
    const maxLife = 0.28 + intensity * 0.1;
    wallArcs.push({
      x,
      y,
      angle: Math.atan2(ny, nx),
      maxRadius: 34 + intensity * 30,
      life: maxLife,
      maxLife,
    });
  };

  const releaseAim = (): void => {
    if (activePointerId !== null) {
      try {
        if (surface.canvas.hasPointerCapture(activePointerId)) {
          surface.canvas.releasePointerCapture(activePointerId);
        }
      } catch {
        // Ignore synthetic or already-released captures
      }
    }
    isAiming = false;
    activePointerId = null;
    slowMoActive = false;
    slingshot = { valid: false, power: 0, dx: 0, dy: 0, speed: 0, pullDist: 0 };
  };

  const updateSlingshot = (): void => {
    slingshot = computeSlingshotVector(
      aimAnchor.x,
      aimAnchor.y,
      aimCurrent.x,
      aimCurrent.y,
      MIN_PULL,
      MAX_PULL,
      MIN_DASH_SPEED,
      MAX_DASH_SPEED
    );
    if (slingshot.valid) {
      player.angle = Math.atan2(slingshot.dy, slingshot.dx);
    }
  };

  const launchDash = (shot: SlingshotVector): void => {
    if (!shot.valid) return;

    if (!hasStarted) {
      hasStarted = true;
    }

    player.vx = shot.dx * shot.speed;
    player.vy = shot.dy * shot.speed;
    player.angle = Math.atan2(shot.dy, shot.dx);
    chainCount = 0;

    fx.shockwave(player.x, player.y, theme.accent, {
      startRadius: PLAYER_RADIUS * 0.7,
      maxRadius: PLAYER_RADIUS * 3.1,
      life: 0.24,
      lineWidth: 2,
    });
    fx.burst(player.x, player.y, theme.accent, 8, {
      speedMin: 50,
      speedMax: 160,
      size: 3,
      life: 0.28,
      shape: 'triangle',
    });
    ctx.audio.playPulse(0.95 + shot.power * 0.45);
    syncHud();
  };

  /** An abandoned run still counts. Remembers whether this run has beaten the stored best. */
  const submitRun = (): boolean => {
    if (score > 0 && ctx.submitScore(score)) runIsBest = true;
    return runIsBest;
  };

  const finishRun = (): void => {
    if (ended) return;
    ended = true;
    timeLeft = 0;
    releaseAim();
    chainCount = 0;
    syncHud(true);

    bestBadge.hidden = !submitRun();
    scoreStat.val.textContent = formatInteger(score);
    chainStat.val.textContent = `×${bestChain}`;
    slicedStat.val.textContent = `${targetsSliced}`;
    endOverlay.hidden = false;

    ctx.audio.playWin();
  };

  const resetRun = (): void => {
    submitRun();
    runIsBest = false;
    releaseAim();
    fx.clear();

    arena = computeArenaBounds(surface.width, surface.height);
    updateView();
    hasStarted = false;
    ended = false;
    timeLeft = RUN_DURATION;
    runElapsed = 0;
    score = 0;
    chainCount = 0;
    bestChain = 0;
    targetsSliced = 0;
    lastHudKey = '';
    lastTimerDomKey = '';

    player.x = (arena.left + arena.right) * 0.5;
    player.y = (arena.top + arena.bottom) * 0.5;
    player.vx = 0;
    player.vy = 0;
    player.angle = -Math.PI / 2;
    player.invulnTimer = 0;

    trail.length = 0;
    wallArcs.length = 0;
    trailSampleAccum = 0;
    whisperAlpha = 1;
    damageFlash = 0;
    timeBonusFlash = 0;
    slowMoStamina = SLOW_MO_MAX;
    slowMoActive = false;
    slowMoDepletedFlash = 0;
    watermarkChain = 0;
    watermarkAlpha = 0;
    watermarkPulse = 0;
    wallFlash.left = 0;
    wallFlash.right = 0;
    wallFlash.top = 0;
    wallFlash.bottom = 0;

    targets.length = 0;
    hazards.length = 0;
    // Seed an inviting opening layout: mostly diamonds + 2 golden pentagons + 3 fair hazards
    for (let i = 0; i < 6; i++) spawnTarget('diamond');
    for (let i = 0; i < 2; i++) spawnTarget('pentagon');
    for (let i = 0; i < 3; i++) spawnHazard();
    for (const t of targets) t.spawnProgress = 1;
    for (const h of hazards) h.spawnProgress = 1;

    endOverlay.hidden = true;
    syncHud(true);
  };

  // =========================================================================
  // Simulation Tick
  // =========================================================================
  const update = (dt: number): void => {
    animClock += dt;

    // Decay visual flashes & wall shockwave arcs in real time
    damageFlash = Math.max(0, damageFlash - dt);
    timeBonusFlash = Math.max(0, timeBonusFlash - dt);
    slowMoDepletedFlash = Math.max(0, slowMoDepletedFlash - dt);
    watermarkPulse = Math.max(0, watermarkPulse - dt * 3.8);
    wallFlash.left = Math.max(0, wallFlash.left - dt);
    wallFlash.right = Math.max(0, wallFlash.right - dt);
    wallFlash.top = Math.max(0, wallFlash.top - dt);
    wallFlash.bottom = Math.max(0, wallFlash.bottom - dt);

    for (let i = wallArcs.length - 1; i >= 0; i--) {
      wallArcs[i].life -= dt;
      if (wallArcs[i].life <= 0) {
        wallArcs.splice(i, 1);
      }
    }

    // Smooth background combo watermark fade
    if (chainCount >= 2 && !ended) {
      watermarkChain = chainCount;
      watermarkAlpha = Math.min(1, watermarkAlpha + dt * 7.5);
    } else if (watermarkAlpha > 0) {
      watermarkAlpha = Math.max(0, watermarkAlpha - dt * 2.6);
    }

    if (hasStarted && whisperAlpha > 0) {
      whisperAlpha = Math.max(0, whisperAlpha - dt * 2.8);
    }

    // Update FX and consume any active HitStop freeze
    const rawSimDt = fx.update(dt);

    if (ended) {
      if (rawSimDt > 0) {
        const damp = Math.exp(-5 * rawSimDt);
        player.vx *= damp;
        player.vy *= damp;
      }
      return;
    }

    // Manage capped slow-motion stamina in real time
    if (isAiming && hasStarted) {
      if (slowMoStamina > 0) {
        slowMoActive = true;
        slowMoStamina = Math.max(0, slowMoStamina - dt);
        if (slowMoStamina === 0) {
          slowMoActive = false;
          slowMoDepletedFlash = 0.35;
          ctx.audio.playClick();
        }
      } else {
        slowMoActive = false;
      }
    } else {
      slowMoActive = false;
      if (!isAiming && slowMoStamina < SLOW_MO_MAX) {
        slowMoStamina = Math.min(SLOW_MO_MAX, slowMoStamina + SLOW_MO_RECHARGE_RATE * dt);
      }
    }

    if (rawSimDt <= 0) {
      syncTimerDom();
      return;
    }

    const timeScale = slowMoActive ? SLOW_MO_SCALE : 1.0;
    const simDt = rawSimDt * timeScale;

    // Before the first slingshot, keep subtle idle rotations/pulses alive while freezing timer & arena drift
    if (!hasStarted) {
      for (const t of targets) {
        t.spawnProgress = Math.min(1, t.spawnProgress + rawSimDt * 5.2);
        t.rot += t.vrot * rawSimDt * 0.65;
        t.pulsePhase += rawSimDt * 3.2;
      }
      for (const h of hazards) {
        h.spawnProgress = Math.min(1, h.spawnProgress + rawSimDt * 4.5);
        h.rot += 0.9 * rawSimDt;
        h.pulsePhase += rawSimDt * 4.2;
      }
      return;
    }

    // Advance countdown once run has started
    runElapsed += simDt;
    timeLeft = Math.max(0, timeLeft - simDt);
    if (timeLeft <= 0) {
      finishRun();
      return;
    }

    if (player.invulnTimer > 0) {
      player.invulnTimer = Math.max(0, player.invulnTimer - simDt);
    }

    // Drift targets & hazards
    for (const t of targets) {
      t.spawnProgress = Math.min(1, t.spawnProgress + rawSimDt * 5.2);
      t.rot += t.vrot * simDt;
      t.pulsePhase += simDt * 3.4;

      const stepped = stepArenaMotion(
        { x: t.x, y: t.y, vx: t.vx, vy: t.vy },
        { radius: t.radius + 6, bounds: arena, dt: simDt, restitution: 1.0 }
      );
      t.x = stepped.x;
      t.y = stepped.y;
      t.vx = stepped.vx;
      t.vy = stepped.vy;
    }

    for (const h of hazards) {
      h.spawnProgress = Math.min(1, h.spawnProgress + rawSimDt * 4.5);
      h.rot += 1.35 * simDt;
      h.pulsePhase += simDt * 4.4;

      const stepped = stepArenaMotion(
        { x: h.x, y: h.y, vx: h.vx, vy: h.vy },
        { radius: h.radius + 6, bounds: arena, dt: simDt, restitution: 1.0 }
      );
      h.x = stepped.x;
      h.y = stepped.y;
      h.vx = stepped.vx;
      h.vy = stepped.vy;
    }

    // Advance player with substepped anti-tunneling wall reflection
    const motion = stepArenaMotion(
      { x: player.x, y: player.y, vx: player.vx, vy: player.vy },
      {
        radius: PLAYER_RADIUS,
        bounds: arena,
        dt: simDt,
        restitution: WALL_RESTITUTION,
        drag: PLAYER_DRAG,
      }
    );

    player.x = motion.x;
    player.y = motion.y;
    player.vx = motion.vx;
    player.vy = motion.vy;

    // Wall bounce feedback + capped directional shockwave arcs
    for (const b of motion.bounces) {
      wallFlash[b.wall] = 0.24;
      const intensity = clamp(b.impactSpeed / 1200, 0.25, 1);
      ctx.audio.playBounce(intensity);
      pushWallImpactArc(b.x, b.y, b.nx, b.ny, intensity);
      fx.burst(b.x, b.y, theme.accent, 6, {
        speedMin: 55,
        speedMax: 170 * intensity,
        size: 3,
        life: 0.25,
        shape: 'square',
      });
      if (intensity > 0.55) {
        fx.shakeScreen(2.5 * intensity, 0.08);
      }
    }

    // Swept collision resolution across every sub-segment in chronological order
    const collisionSegments =
      motion.segments.length > 0
        ? motion.segments
        : [{ x0: player.x, y0: player.y, x1: player.x, y1: player.y }];
    let hazardTriggered = false;
    const slicedIds = new Set<number>();

    for (const seg of collisionSegments) {
      if (hazardTriggered) break;

      type SweptEvent =
        | { kind: 'target'; t: number; x: number; y: number; nx: number; ny: number; target: TargetEntity }
        | { kind: 'hazard'; t: number; x: number; y: number; nx: number; ny: number; hazard: HazardEntity };

      const events: SweptEvent[] = [];

      for (const target of targets) {
        if (slicedIds.has(target.id)) continue;
        const hit = segmentCircleHit(
          seg.x0,
          seg.y0,
          seg.x1,
          seg.y1,
          target.x,
          target.y,
          PLAYER_RADIUS + target.radius
        );
        if (hit) {
          events.push({ kind: 'target', ...hit, target });
        }
      }

      if (player.invulnTimer <= 0) {
        for (const hazard of hazards) {
          const hit = segmentCircleHit(
            seg.x0,
            seg.y0,
            seg.x1,
            seg.y1,
            hazard.x,
            hazard.y,
            PLAYER_RADIUS + hazard.radius
          );
          if (hit) {
            events.push({ kind: 'hazard', ...hit, hazard });
          }
        }
      }

      events.sort((a, b) => a.t - b.t);

      for (const ev of events) {
        if (ev.kind === 'target') {
          if (slicedIds.has(ev.target.id)) continue;
          slicedIds.add(ev.target.id);

          chainCount += 1;
          targetsSliced += 1;
          if (chainCount > bestChain) bestChain = chainCount;
          if (chainCount >= 2) {
            watermarkChain = chainCount;
            watermarkAlpha = 1;
            watermarkPulse = 1;
          }

          const gained = ev.target.points * chainCount;
          score += gained;

          // Refill a slice of slow-mo stamina to reward bold chains
          slowMoStamina = Math.min(SLOW_MO_MAX, slowMoStamina + SLOW_MO_SLICE_REFILL);

          const tColor = getTargetColor(ev.target);
          fx.freeze(HIT_STOP_SLICE);
          fx.burst(ev.target.x, ev.target.y, tColor, 10 + Math.min(chainCount * 3, 14), {
            speedMin: 80,
            speedMax: 240 + Math.min(chainCount * 22, 110),
            size: ev.target.kind === 'pentagon' ? 5 : 4,
            life: 0.42,
            shape: ev.target.kind === 'diamond' ? 'square' : 'triangle',
          });
          fx.shockwave(ev.target.x, ev.target.y, tColor, {
            startRadius: ev.target.radius * 0.6,
            maxRadius: ev.target.radius * (2.6 + Math.min(chainCount * 0.25, 1.4)),
            life: 0.34,
            lineWidth: 2.5,
          });
          fx.shakeScreen(2.8 + Math.min(chainCount * 1.1, 6), 0.13);

          const label = chainCount >= 2 ? `+${gained} ×${chainCount}!` : `+${gained}`;
          fx.floatText(ev.target.x, ev.target.y - 10, label, tColor, {
            size: chainCount >= 3 ? 18 : chainCount === 2 ? 16 : 14,
            weight: 800,
            life: 0.78,
            vy: -58,
          });

          ctx.audio.playScore(chainCount);

          // Clock shard time bonus
          if (ev.target.bonusTime > 0) {
            timeLeft += ev.target.bonusTime;
            timeBonusFlash = 0.42;
            fx.floatText(
              ev.target.x,
              ev.target.y - 32,
              t('{n}s', { n: `+${formatFixed(ev.target.bonusTime, 1)}` }),
              theme.success,
              { size: 16, weight: 800, life: 0.9, vy: -46 }
            );
            ctx.audio.playLevelUp();
          }

          // ×3+ chain bonus time
          if (chainCount === 3) {
            timeLeft += CHAIN_3_BONUS_SECONDS;
            timeBonusFlash = 0.45;
            fx.floatText(
              ev.target.x,
              ev.target.y - 34,
              t('+{n}s CHAIN!', { n: formatFixed(CHAIN_3_BONUS_SECONDS, 1) }),
              theme.success,
              { size: 17, weight: 800, life: 0.95, vy: -48 }
            );
            ctx.audio.playLevelUp();
          } else if (chainCount > 3) {
            timeLeft += CHAIN_EXTRA_BONUS_SECONDS;
            timeBonusFlash = 0.35;
            fx.floatText(
              ev.target.x,
              ev.target.y - 34,
              t('{n}s', { n: `+${formatFixed(CHAIN_EXTRA_BONUS_SECONDS, 1)}` }),
              theme.success,
              { size: 15, weight: 800, life: 0.85, vy: -46 }
            );
          }
        } else {
          // Hazard impact — fair knockback + combo break + -5s penalty + brief invulnerability
          hazardTriggered = true;
          chainCount = 0;
          player.invulnTimer = HAZARD_INVULN_SECONDS;
          damageFlash = 0.38;

          const currentSpeed = Math.hypot(player.vx, player.vy);
          const knockSpeed = Math.max(460, currentSpeed * 0.65);
          player.vx = ev.nx * knockSpeed;
          player.vy = ev.ny * knockSpeed;

          const sepDist = PLAYER_RADIUS + ev.hazard.radius + 3;
          player.x = clamp(
            ev.hazard.x + ev.nx * sepDist,
            arena.left + PLAYER_RADIUS,
            arena.right - PLAYER_RADIUS
          );
          player.y = clamp(
            ev.hazard.y + ev.ny * sepDist,
            arena.top + PLAYER_RADIUS,
            arena.bottom - PLAYER_RADIUS
          );

          // Subtle opposite recoil on hazard orb
          ev.hazard.vx = -ev.nx * 36;
          ev.hazard.vy = -ev.ny * 36;

          timeLeft = Math.max(0, timeLeft - HAZARD_PENALTY_SECONDS);

          fx.freeze(HIT_STOP_HAZARD);
          fx.shakeScreen(9.5, 0.24);
          fx.shockwave(ev.x, ev.y, theme.danger, {
            startRadius: 10,
            maxRadius: 76,
            life: 0.36,
            lineWidth: 3,
          });
          fx.burst(ev.x, ev.y, theme.danger, 16, {
            speedMin: 90,
            speedMax: 270,
            size: 4.5,
            life: 0.44,
            shape: 'triangle',
          });
          fx.floatText(ev.x, ev.y - 16, t('{n}s', { n: `-${formatFixed(HAZARD_PENALTY_SECONDS, 1)}` }), theme.danger, {
            size: 19,
            weight: 800,
            life: 0.9,
            vy: -56,
          });
          ctx.audio.playHit();

          if (timeLeft <= 0) {
            break;
          }
          break;
        }
      }
    }

    // Remove sliced targets and replenish arena immediately (always 6–10 active)
    if (slicedIds.size > 0) {
      for (let i = targets.length - 1; i >= 0; i--) {
        if (slicedIds.has(targets[i].id)) {
          targets.splice(i, 1);
        }
      }
    }
    maintainEntities();

    if (timeLeft <= 0) {
      finishRun();
      return;
    }

    // Player speed management & orientation
    const speed = Math.hypot(player.vx, player.vy);
    if (speed < STOP_SPEED) {
      player.vx = 0;
      player.vy = 0;
      chainCount = 0;
    } else {
      if (speed < CHAIN_ACTIVE_SPEED) {
        chainCount = 0;
      }
      if (!slingshot.valid) {
        player.angle = Math.atan2(player.vy, player.vx);
      }
    }

    // Update capped smooth velocity ribbon trail (<= 16 pts)
    for (let i = trail.length - 1; i >= 0; i--) {
      trail[i].age += simDt;
      if (trail[i].age >= TRAIL_MAX_AGE) {
        trail.splice(i, 1);
      }
    }
    trailSampleAccum += simDt;
    if (speed > 85 && trailSampleAccum >= 0.011) {
      trailSampleAccum = 0;
      trail.push({ x: player.x, y: player.y, age: 0 });
      if (trail.length > TRAIL_MAX_POINTS) {
        trail.shift();
      }
    }

    syncHud();
  };

  // =========================================================================
  // Rendering (Theme Tokens Only — Mode-Aware Dark Slate & Daylight Office)
  // =========================================================================
  const render = (): void => {
    const { ctx: c, width, height } = surface;
    const isLight = theme.mode === 'light';
    c.save();

    // Base canvas background
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    // Apply screen shake inside world transform
    fx.shake.apply(c);
    c.translate(view.x, view.y);
    c.scale(view.scale, view.scale);

    const arenaW = arena.right - arena.left;
    const arenaH = arena.bottom - arena.top;
    const arenaCx = (arena.left + arena.right) * 0.5;
    const arenaCy = (arena.top + arena.bottom) * 0.5;

    // Mode-aware geometric dot grid (dark: 0.18 / light: 0.55)
    c.save();
    c.fillStyle = isLight ? theme.border : theme.inkMuted;
    c.globalAlpha = isLight ? 0.55 : 0.18;
    const gridSpacing = 44;
    const startX = arena.left + ((arenaW % gridSpacing) * 0.5 || gridSpacing * 0.5);
    const startY = arena.top + ((arenaH % gridSpacing) * 0.5 || gridSpacing * 0.5);
    for (let gx = startX; gx < arena.right - 8; gx += gridSpacing) {
      for (let gy = startY; gy < arena.bottom - 8; gy += gridSpacing) {
        c.fillRect(gx - 1.2, gy - 1.2, 2.4, 2.4);
      }
    }
    c.restore();

    // Giant subtle background combo watermark centered on the arena grid
    if (watermarkAlpha > 0.01 && watermarkChain >= 2) {
      const baseAlpha = isLight ? 0.12 : 0.09;
      const pulseScale = 1 + watermarkPulse * 0.22;
      const fontSize = clamp(Math.round(Math.min(arenaW, arenaH) * 0.34), 92, 196);
      const wmColor = watermarkChain >= 3 ? theme.warning : theme.accent;

      c.save();
      c.translate(arenaCx, arenaCy);
      c.scale(pulseScale, pulseScale);
      drawLabel(c, `×${watermarkChain}`, 0, 0, {
        color: wmColor,
        fontSize,
        fontWeight: 900,
        align: 'center',
        baseline: 'middle',
        mono: true,
        alpha: baseAlpha * watermarkAlpha,
      });
      c.restore();
    }

    // Mode-aware slow-motion edge feedback
    if (slowMoActive) {
      const pulse = 0.5 + 0.5 * Math.sin(animClock * 7.5);
      c.save();
      if (isLight) {
        // Crisp accent-tinted inner frame pulse in Daylight Office (never muddy grey)
        c.strokeStyle = theme.accent;
        c.globalAlpha = 0.12 + pulse * 0.06;
        c.lineWidth = 10;
        c.strokeRect(arena.left + 5, arena.top + 5, arenaW - 10, arenaH - 10);

        c.globalAlpha = 0.52 + pulse * 0.22;
        c.lineWidth = 2;
        c.strokeRect(arena.left + 2, arena.top + 2, arenaW - 4, arenaH - 4);
      } else {
        // Subtle stepped dark edge vignette + crisp inner accent rim in Dark Slate
        c.strokeStyle = theme.bg;
        c.globalAlpha = 0.38;
        c.lineWidth = 26;
        c.strokeRect(arena.left + 13, arena.top + 13, arenaW - 26, arenaH - 26);

        c.globalAlpha = 0.22;
        c.lineWidth = 48;
        c.strokeRect(arena.left + 24, arena.top + 24, arenaW - 48, arenaH - 48);

        c.strokeStyle = theme.accent;
        c.globalAlpha = 0.38 + pulse * 0.18;
        c.lineWidth = 2;
        c.strokeRect(arena.left + 2, arena.top + 2, arenaW - 4, arenaH - 4);
      }
      c.restore();
    }

    // Arena outer border + crisp corner studio ticks
    c.save();
    c.strokeStyle = theme.border;
    c.lineWidth = 2;
    c.strokeRect(arena.left, arena.top, arenaW, arenaH);

    // Subtle corner accent ticks
    const tick = 12;
    c.strokeStyle = slowMoActive ? theme.accent : theme.inkMuted;
    c.globalAlpha = slowMoActive ? 0.85 : isLight ? 0.35 : 0.25;
    c.lineWidth = 2;
    c.beginPath();
    // Top-left
    c.moveTo(arena.left, arena.top + tick);
    c.lineTo(arena.left, arena.top);
    c.lineTo(arena.left + tick, arena.top);
    // Top-right
    c.moveTo(arena.right - tick, arena.top);
    c.lineTo(arena.right, arena.top);
    c.lineTo(arena.right, arena.top + tick);
    // Bottom-right
    c.moveTo(arena.right, arena.bottom - tick);
    c.lineTo(arena.right, arena.bottom);
    c.lineTo(arena.right - tick, arena.bottom);
    // Bottom-left
    c.moveTo(arena.left + tick, arena.bottom);
    c.lineTo(arena.left, arena.bottom);
    c.lineTo(arena.left, arena.bottom - tick);
    c.stroke();
    c.restore();

    // Wall ricochet edge flashes
    const drawWallFlash = (side: WallSide, alpha: number) => {
      if (alpha <= 0) return;
      c.save();
      c.globalAlpha = Math.min(1, alpha * 4.2);
      c.strokeStyle = theme.accent;
      c.lineWidth = 3.5;
      c.beginPath();
      if (side === 'left') {
        c.moveTo(arena.left, arena.top);
        c.lineTo(arena.left, arena.bottom);
      } else if (side === 'right') {
        c.moveTo(arena.right, arena.top);
        c.lineTo(arena.right, arena.bottom);
      } else if (side === 'top') {
        c.moveTo(arena.left, arena.top);
        c.lineTo(arena.right, arena.top);
      } else {
        c.moveTo(arena.left, arena.bottom);
        c.lineTo(arena.right, arena.bottom);
      }
      c.stroke();
      c.restore();
    };
    drawWallFlash('left', wallFlash.left);
    drawWallFlash('right', wallFlash.right);
    drawWallFlash('top', wallFlash.top);
    drawWallFlash('bottom', wallFlash.bottom);

    // Capped directional wall-impact shockwave arcs (<= 8)
    if (wallArcs.length > 0) {
      c.save();
      c.lineCap = 'round';
      for (const arc of wallArcs) {
        const p = 1 - clamp(arc.life / arc.maxLife, 0, 1);
        const eased = 1 - Math.pow(1 - p, 3);
        const rOuter = 6 + (arc.maxRadius - 6) * eased;
        const rInner = Math.max(4, rOuter * 0.62);
        const halfSpread = Math.PI * 0.44;

        c.strokeStyle = theme.accent;
        c.globalAlpha = (1 - p) * 0.85;
        c.lineWidth = Math.max(1, 2.6 * (1 - p * 0.55));
        c.beginPath();
        c.arc(arc.x, arc.y, rOuter, arc.angle - halfSpread, arc.angle + halfSpread);
        c.stroke();

        c.globalAlpha = (1 - p) * 0.42;
        c.lineWidth = 1.4;
        c.beginPath();
        c.arc(arc.x, arc.y, rInner, arc.angle - halfSpread * 0.8, arc.angle + halfSpread * 0.8);
        c.stroke();
      }
      c.restore();
    }

    // Damage edge flash on hazard hit
    if (damageFlash > 0) {
      c.save();
      c.globalAlpha = (damageFlash / 0.38) * 0.46;
      c.strokeStyle = theme.danger;
      c.lineWidth = 8;
      c.strokeRect(arena.left + 4, arena.top + 4, arenaW - 8, arenaH - 8);
      c.restore();
    }

    // The whole dash if nothing gets in the way, and the targets on it
    const lockedTargetIds = new Set<number>();
    let aimPath: DashPath | null = null;
    if (isAiming && slingshot.valid && !ended) {
      aimPath = predictDash(
        {
          x: player.x,
          y: player.y,
          vx: slingshot.dx * slingshot.speed,
          vy: slingshot.dy * slingshot.speed,
        },
        {
          radius: PLAYER_RADIUS,
          bounds: arena,
          restitution: WALL_RESTITUTION,
          drag: PLAYER_DRAG,
          stopSpeed: STOP_SPEED,
        }
      );
      for (let i = 0; i < aimPath.points.length - 1; i++) {
        const p0 = aimPath.points[i];
        const p1 = aimPath.points[i + 1];
        for (const t of targets) {
          if (
            segmentCircleHit(p0.x, p0.y, p1.x, p1.y, t.x, t.y, PLAYER_RADIUS + t.radius)
          ) {
            lockedTargetIds.add(t.id);
          }
        }
      }
    }

    // Render the aim line (behind entities), fading towards its end
    if (aimPath && aimPath.points.length >= 2) {
      const { points, totalLength } = aimPath;
      const strengthAt = (dist: number): number => 1 - 0.68 * (dist / totalLength);
      c.save();
      c.strokeStyle = theme.accent;
      c.fillStyle = theme.accent;
      c.lineWidth = 2.2;
      c.setLineDash([AIM_DASH, AIM_DASH]);
      const flow = (animClock * 42) % (AIM_DASH * 2);

      let done = 0;
      for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[i];
        const p1 = points[i + 1];
        const leg = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        for (let from = 0; from < leg; from += AIM_FADE_STEP) {
          const to = Math.min(leg, from + AIM_FADE_STEP);
          c.globalAlpha = strengthAt(done + from) * 0.9;
          c.lineDashOffset = done + from - flow;
          c.beginPath();
          c.moveTo(p0.x + ((p1.x - p0.x) * from) / leg, p0.y + ((p1.y - p0.y) * from) / leg);
          c.lineTo(p0.x + ((p1.x - p0.x) * to) / leg, p0.y + ((p1.y - p0.y) * to) / leg);
          c.stroke();
        }
        done += leg;

        // Small diamond where the dash meets a wall
        if (i < points.length - 2) {
          drawRegularPolygon(c, p1.x, p1.y, 5, 4, 0);
          c.globalAlpha = strengthAt(done);
          c.fill();
        }
      }
      c.setLineDash([]);

      // Where the dash comes to rest
      const end = points[points.length - 1];
      c.globalAlpha = 0.6;
      c.lineWidth = 1.8;
      c.beginPath();
      c.arc(end.x, end.y, 6, 0, Math.PI * 2);
      c.stroke();
      c.restore();

      // Subtle pull-back slingshot tether & power node
      const pullVisualLen = Math.min(slingshot.pullDist, MAX_PULL) * 0.42;
      const tailX = player.x - slingshot.dx * pullVisualLen;
      const tailY = player.y - slingshot.dy * pullVisualLen;
      c.save();
      c.globalAlpha = 0.5;
      c.strokeStyle = theme.inkMuted;
      c.lineWidth = 1.75;
      c.beginPath();
      c.moveTo(player.x, player.y);
      c.lineTo(tailX, tailY);
      c.stroke();

      c.globalAlpha = 0.85;
      c.fillStyle = theme.accent;
      c.beginPath();
      c.arc(tailX, tailY, 3.5 + slingshot.power * 2.2, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // Render Pulsing Faceted Target Crystals
    const fillBaseAlpha = isLight ? 0.28 : 0.22;
    for (const t of targets) {
      const color = getTargetColor(t);
      const spawnScale = 0.2 + 0.8 * (1 - Math.pow(1 - t.spawnProgress, 3));
      const breathe = 1 + 0.045 * Math.sin(t.pulsePhase);
      const r = t.radius * spawnScale * breathe;
      const isLocked = lockedTargetIds.has(t.id);

      c.save();
      if (t.kind === 'diamond') {
        // Outer crystal fill & bevel stroke
        drawRegularPolygon(c, t.x, t.y, r, 4, t.rot);
        c.globalAlpha = fillBaseAlpha;
        c.fillStyle = color;
        c.fill();
        c.globalAlpha = 1;
        c.strokeStyle = color;
        c.lineWidth = 2;
        c.stroke();

        // Facet lines from vertices to inner core
        const innerR = r * 0.46;
        c.globalAlpha = isLight ? 0.55 : 0.48;
        c.lineWidth = 1.1;
        c.beginPath();
        for (let v = 0; v < 4; v++) {
          const a = t.rot + (v * Math.PI) / 2;
          c.moveTo(t.x + Math.cos(a) * r, t.y + Math.sin(a) * r);
          c.lineTo(t.x + Math.cos(a) * innerR, t.y + Math.sin(a) * innerR);
        }
        c.stroke();

        // Crisp inner crystal heart
        c.globalAlpha = isLight ? 0.85 : 0.92;
        drawRegularPolygon(c, t.x, t.y, innerR, 4, t.rot);
        c.fillStyle = color;
        c.fill();
      } else if (t.kind === 'pentagon') {
        // Pulsing golden halo ring
        const pulse = 0.5 + 0.5 * Math.sin(t.pulsePhase);
        c.globalAlpha = (isLight ? 0.34 : 0.28) * (1 - pulse * 0.45);
        c.strokeStyle = color;
        c.lineWidth = 1.4;
        drawRegularPolygon(c, t.x, t.y, r + 4 + pulse * 3, 5, t.rot);
        c.stroke();

        // Outer faceted golden pentagon
        drawRegularPolygon(c, t.x, t.y, r, 5, t.rot);
        c.globalAlpha = fillBaseAlpha + 0.04;
        c.fillStyle = color;
        c.fill();
        c.globalAlpha = 1;
        c.strokeStyle = color;
        c.lineWidth = 2.2;
        c.stroke();

        // Facet spokes to nested counter-rotating pentagon
        const innerR = r * 0.52;
        c.globalAlpha = isLight ? 0.52 : 0.46;
        c.lineWidth = 1.1;
        c.beginPath();
        for (let v = 0; v < 5; v++) {
          const a = t.rot + (v * Math.PI * 2) / 5;
          c.moveTo(t.x + Math.cos(a) * r, t.y + Math.sin(a) * r);
          c.lineTo(t.x + Math.cos(a) * innerR * 0.88, t.y + Math.sin(a) * innerR * 0.88);
        }
        c.stroke();

        c.globalAlpha = 0.95;
        drawRegularPolygon(c, t.x, t.y, innerR, 5, -t.rot * 0.7);
        c.lineWidth = 1.6;
        c.stroke();
        c.globalAlpha = isLight ? 0.38 : 0.34;
        c.fillStyle = color;
        c.fill();
      } else {
        // Rare Clock Bonus Shard (faceted crystal hexagon + dial ring + clock hands)
        const pulse = 0.5 + 0.5 * Math.sin(t.pulsePhase);
        c.globalAlpha = 0.42 * (1 - pulse * 0.55);
        c.strokeStyle = color;
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(t.x, t.y, r + 4 + pulse * 5.5, 0, Math.PI * 2);
        c.stroke();

        drawRegularPolygon(c, t.x, t.y, r, 6, t.rot * 0.25);
        c.globalAlpha = fillBaseAlpha + 0.04;
        c.fillStyle = color;
        c.fill();
        c.globalAlpha = 1;
        c.strokeStyle = color;
        c.lineWidth = 2.2;
        c.stroke();

        // Inner circular crystal bezel
        c.globalAlpha = 0.45;
        c.lineWidth = 1.2;
        c.beginPath();
        c.arc(t.x, t.y, r * 0.62, 0, Math.PI * 2);
        c.stroke();

        // Crisp clock hands inside shard
        c.globalAlpha = 1;
        c.beginPath();
        c.moveTo(t.x, t.y);
        c.lineTo(t.x, t.y - r * 0.5);
        c.moveTo(t.x, t.y);
        c.lineTo(t.x + r * 0.36, t.y + r * 0.16);
        c.lineWidth = 2;
        c.lineCap = 'round';
        c.stroke();
      }

      // Target lock-on corner brackets when aim preview intersects this target
      if (isLocked) {
        c.globalAlpha = 0.94;
        c.strokeStyle = t.kind === 'pentagon' ? theme.warning : theme.accent;
        c.lineWidth = 2;
        drawLockBrackets(c, t.x, t.y, r, Math.sin(animClock * 5) * 0.08);
      }
      c.restore();
    }

    // Render Menacing Rotating Hazard Rings
    for (const h of hazards) {
      const scale = 0.25 + 0.75 * (1 - Math.pow(1 - h.spawnProgress, 3));
      const r = h.radius * scale;
      const pulse = 0.5 + 0.5 * Math.sin(h.pulsePhase);

      c.save();
      // Outer rotating 4-segment danger ring
      const outerR = r + 5.5 + pulse * 3;
      c.globalAlpha = (isLight ? 0.52 : 0.44) + pulse * 0.32;
      c.strokeStyle = theme.danger;
      c.lineWidth = 1.8;
      c.lineCap = 'round';
      for (let seg = 0; seg < 4; seg++) {
        const startA = h.rot + (seg * Math.PI) / 2;
        c.beginPath();
        c.arc(h.x, h.y, outerR, startA, startA + Math.PI * 0.32);
        c.stroke();
      }

      // Counter-rotating inner octagonal warning halo
      c.globalAlpha = isLight ? 0.36 : 0.32;
      c.lineWidth = 1.25;
      drawRegularPolygon(c, h.x, h.y, r + 2.4, 8, -h.rot * 1.35);
      c.stroke();

      // Translucent hazard core
      c.globalAlpha = isLight ? 0.2 : 0.24;
      c.fillStyle = theme.danger;
      c.beginPath();
      c.arc(h.x, h.y, r, 0, Math.PI * 2);
      c.fill();

      // Solid danger perimeter
      c.globalAlpha = 1;
      c.strokeStyle = theme.danger;
      c.lineWidth = 2.2;
      c.beginPath();
      c.arc(h.x, h.y, r, 0, Math.PI * 2);
      c.stroke();

      // Crisp inner X mark for instant shape readability
      const xLen = r * 0.44;
      c.lineWidth = 2.2;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(h.x - xLen, h.y - xLen);
      c.lineTo(h.x + xLen, h.y + xLen);
      c.moveTo(h.x + xLen, h.y - xLen);
      c.lineTo(h.x - xLen, h.y + xLen);
      c.stroke();
      c.restore();
    }

    // Render Smooth Capped Velocity Ribbon Trail (<= 16 pts)
    const trailColor = chainCount >= 3 ? theme.warning : theme.accent;
    if (trail.length >= 2) {
      c.save();
      c.lineCap = 'round';
      c.lineJoin = 'round';
      const count = trail.length;
      for (let i = 1; i < count; i++) {
        const p0 = trail[i - 1];
        const p1 = trail[i];
        const lifeFrac = clamp(1 - p1.age / TRAIL_MAX_AGE, 0, 1);
        const orderFrac = i / (count - 1);
        const weight = lifeFrac * orderFrac;
        if (weight <= 0.01) continue;

        // Soft outer velocity ribbon
        c.globalAlpha = weight * (isLight ? 0.34 : 0.42);
        c.strokeStyle = trailColor;
        c.lineWidth = Math.max(1.5, PLAYER_RADIUS * 1.15 * weight);
        c.beginPath();
        c.moveTo(p0.x, p0.y);
        c.lineTo(p1.x, p1.y);
        c.stroke();

        // Crisp inner core filament
        c.globalAlpha = weight * (isLight ? 0.65 : 0.78);
        c.lineWidth = Math.max(1, PLAYER_RADIUS * 0.36 * weight);
        c.beginPath();
        c.moveTo(p0.x, p0.y);
        c.lineTo(p1.x, p1.y);
        c.stroke();
      }
      c.restore();
    }

    // Pre-start pulsing rings around player triangle
    if (!hasStarted && !ended) {
      c.save();
      for (let ring = 0; ring < 2; ring++) {
        const phase = (animClock * 0.72 + ring * 0.5) % 1;
        const ringR = PLAYER_RADIUS + 8 + phase * 30;
        c.globalAlpha = (1 - phase) * 0.65;
        c.strokeStyle = theme.accent;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(player.x, player.y, ringR, 0, Math.PI * 2);
        c.stroke();
      }
      c.restore();
    }

    // Shrinking Radial Slow-Motion Stamina Ring around player triangle
    if (!ended && (isAiming || slowMoStamina < SLOW_MO_MAX - 0.01 || slowMoDepletedFlash > 0)) {
      const ratio = clamp(slowMoStamina / SLOW_MO_MAX, 0, 1);
      const ringRadius = PLAYER_RADIUS + 13;
      const staminaColor =
        slowMoDepletedFlash > 0 || ratio <= 0.18
          ? theme.danger
          : ratio <= 0.42
            ? theme.warning
            : theme.accent;

      c.save();
      c.globalAlpha = isLight ? 0.65 : 0.45;
      c.strokeStyle = theme.border;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(player.x, player.y, ringRadius, 0, Math.PI * 2);
      c.stroke();

      if (ratio > 0.005) {
        c.globalAlpha = isAiming ? 0.96 : 0.68;
        c.strokeStyle = staminaColor;
        c.lineWidth = 3.2;
        c.lineCap = 'round';
        c.beginPath();
        c.arc(
          player.x,
          player.y,
          ringRadius,
          -Math.PI / 2,
          -Math.PI / 2 + Math.PI * 2 * ratio
        );
        c.stroke();
      }
      c.restore();
    }

    // Invulnerability ring indicator after hazard hit
    if (player.invulnTimer > 0 && !ended) {
      c.save();
      c.globalAlpha = 0.62;
      c.strokeStyle = theme.danger;
      c.lineWidth = 1.75;
      c.setLineDash([4, 4]);
      c.beginPath();
      c.arc(player.x, player.y, PLAYER_RADIUS + 7, animClock * 4, animClock * 4 + Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
      c.restore();
    }

    // Render Player Chevron Triangle
    {
      const speed = Math.hypot(player.vx, player.vy);
      const stretchX = 1 + Math.min(speed / 4400, 0.28);
      const stretchY = 1 / Math.sqrt(stretchX);
      const blinkAlpha =
        player.invulnTimer > 0 && Math.floor(animClock * 16) % 2 === 0 ? 0.42 : 1;
      const bodyColor = chainCount >= 3 ? theme.warning : theme.accent;

      c.save();
      c.translate(player.x, player.y);
      c.rotate(player.angle);
      c.scale(stretchX, stretchY);
      c.globalAlpha = blinkAlpha;

      c.beginPath();
      c.moveTo(PLAYER_RADIUS * 1.28, 0);
      c.lineTo(-PLAYER_RADIUS * 0.92, PLAYER_RADIUS * 0.86);
      c.lineTo(-PLAYER_RADIUS * 0.46, 0);
      c.lineTo(-PLAYER_RADIUS * 0.92, -PLAYER_RADIUS * 0.86);
      c.closePath();

      c.save();
      c.globalAlpha *= isLight ? 0.3 : 0.26;
      c.fillStyle = bodyColor;
      c.fill();
      c.restore();

      c.strokeStyle = bodyColor;
      c.lineWidth = 2.4;
      c.lineJoin = 'round';
      c.stroke();

      // Inner directional facet & nose core dot
      c.fillStyle = bodyColor;
      c.beginPath();
      c.arc(PLAYER_RADIUS * 0.2, 0, 2.7, 0, Math.PI * 2);
      c.fill();

      c.restore();
    }

    // Render FX (Shockwaves, Particles, Floating Text)
    fx.render(c);

    // Subtle 1-line onboarding whisper (fades smoothly after first slingshot)
    if (whisperAlpha > 0.01 && !ended) {
      const whisperY = Math.min(arena.bottom - 26, player.y + 52);
      drawLabel(
        c,
        isTouch()
          ? t('Hold and drag to aim — let go to dash')
          : t('Hold & drag anywhere to aim — release to dash'),
        arenaCx,
        whisperY,
        {
          color: theme.inkMuted,
          fontSize: Math.min(22, 13 / view.scale),
          fontWeight: 600,
          align: 'center',
          baseline: 'middle',
          alpha: whisperAlpha * 0.94,
        }
      );
    }

    c.restore();
  };

  // =========================================================================
  // Input Handlers (Pointer Capture + Keyboard)
  // =========================================================================
  const onPointerDown = (e: PointerEvent): void => {
    if (destroyed || shellPaused || ended) return;

    // Right-click cancels an active aim
    if (e.button === 2) {
      if (isAiming) {
        releaseAim();
      }
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (activePointerId !== null) return;

    const pos = toArena(e);
    activePointerId = e.pointerId;
    isAiming = true;
    aimAnchor = pos;
    aimCurrent = pos;
    slingshot = { valid: false, power: 0, dx: 0, dy: 0, speed: 0, pullDist: 0 };

    try {
      surface.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable in synthetic tests
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (!isAiming || e.pointerId !== activePointerId) return;
    aimCurrent = toArena(e);
    updateSlingshot();
  };

  const onPointerUp = (e: PointerEvent): void => {
    if (!isAiming || e.pointerId !== activePointerId) return;
    aimCurrent = toArena(e);
    updateSlingshot();
    const shouldLaunch = slingshot.valid && !shellPaused && !ended;
    const launchSnapshot = { ...slingshot };
    releaseAim();
    if (shouldLaunch) {
      launchDash(launchSnapshot);
    }
  };

  const onPointerCancel = (e: PointerEvent): void => {
    if (e.pointerId !== activePointerId) return;
    releaseAim();
  };

  const onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
    if (isAiming) {
      releaseAim();
    }
  };

  const onPlayAgainClick = (): void => {
    playAgainBtn.blur();
    ctx.audio.playClick();
    resetRun();
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed || shellPaused || !ended) return;
    if (e.repeat) return;
    if (e.code === t('Space') || e.code === 'Enter') {
      e.preventDefault();
      ctx.audio.playClick();
      resetRun();
    }
  };

  surface.canvas.addEventListener('pointerdown', onPointerDown);
  surface.canvas.addEventListener('pointermove', onPointerMove);
  surface.canvas.addEventListener('pointerup', onPointerUp);
  surface.canvas.addEventListener('pointercancel', onPointerCancel);
  surface.canvas.addEventListener('contextmenu', onContextMenu);
  playAgainBtn.addEventListener('click', onPlayAgainClick);
  window.addEventListener('keydown', onKeyDown);

  // =========================================================================
  // Game Loop
  // =========================================================================
  const loop = createGameLoop((dt) => {
    update(dt);
    render();
  });

  resetRun();
  render();
  loop.start();

  // =========================================================================
  // Lifecycle Interface
  // =========================================================================
  return {
    pause() {
      if (destroyed || shellPaused) return;
      shellPaused = true;
      submitRun();
      releaseAim();
      loop.stop();
    },
    resume() {
      if (destroyed || !shellPaused) return;
      shellPaused = false;
      loop.start();
    },
    restart() {
      if (destroyed) return;
      resetRun();
      render();
      if (!shellPaused) {
        loop.start();
      }
    },
    losesRun: () => score > 0 && !ended,
    resize(w, h) {
      if (destroyed) return;
      const prevArena = { ...arena };
      const prevW = Math.max(1, prevArena.right - prevArena.left);
      const prevH = Math.max(1, prevArena.bottom - prevArena.top);

      surface.resize(w, h);
      arena = computeArenaBounds(surface.width, surface.height);
      updateView();
      const nextW = Math.max(1, arena.right - arena.left);
      const nextH = Math.max(1, arena.bottom - arena.top);

      const remapX = (oldX: number, pad: number): number => {
        const u = clamp((oldX - prevArena.left) / prevW, 0, 1);
        return clamp(arena.left + u * nextW, arena.left + pad, arena.right - pad);
      };
      const remapY = (oldY: number, pad: number): number => {
        const v = clamp((oldY - prevArena.top) / prevH, 0, 1);
        return clamp(arena.top + v * nextH, arena.top + pad, arena.bottom - pad);
      };

      if (!hasStarted) {
        player.x = (arena.left + arena.right) * 0.5;
        player.y = (arena.top + arena.bottom) * 0.5;
      } else {
        player.x = remapX(player.x, PLAYER_RADIUS);
        player.y = remapY(player.y, PLAYER_RADIUS);
      }

      for (const t of targets) {
        t.x = remapX(t.x, t.radius + 6);
        t.y = remapY(t.y, t.radius + 6);
      }
      for (const h of hazards) {
        h.x = remapX(h.x, h.radius + 6);
        h.y = remapY(h.y, h.radius + 6);
      }

      render();
    },
    onThemeChange(next) {
      theme = next;
      render();
    },
    destroy() {
      if (destroyed) return;
      submitRun();
      destroyed = true;
      releaseAim();
      loop.stop();
      surface.canvas.removeEventListener('pointerdown', onPointerDown);
      surface.canvas.removeEventListener('pointermove', onPointerMove);
      surface.canvas.removeEventListener('pointerup', onPointerUp);
      surface.canvas.removeEventListener('pointercancel', onPointerCancel);
      surface.canvas.removeEventListener('contextmenu', onContextMenu);
      playAgainBtn.removeEventListener('click', onPlayAgainClick);
      window.removeEventListener('keydown', onKeyDown);
      timerWrap.remove();
      endOverlay.remove();
      surface.destroy();
    },
  };
}
