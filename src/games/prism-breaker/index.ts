import { createHiDPICanvas, drawLabel, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import { isSidewaysPhone, isTouch } from '../../core/viewport';
import { formatInteger, getLang } from '../../core/i18n';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import {
  INITIAL_LIVES,
  PADDLE_KEY_SPEED,
  createInitialState,
  fireLaserPulse,
  getWaveTitle,
  launchStuckBalls,
  movePaddleTo,
  setLaunchAngle,
  stepGame,
  type Ball,
  type Brick,
  type Capsule,
  type GameState,
  type PowerUpType,
  type StepEvent,
} from './bricks';
import { POWERUP_ICONS, POWERUP_NAMES, explainPowerUp, readSave } from './powerups';
import { angleTowards, launchesOnRelease, movePress, startPress, type TouchPress } from './touch';
import './style.css';
import { t } from './tr';

interface ViewportTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

const SAFE_TOP = 54;
const SAFE_SIDE = 18;
const SAFE_BOTTOM = 16;
/** How long the text about a new power-up stays, in seconds */
const NOTICE_SECONDS = 3.2;

function drawRoundedRect(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.lineTo(x + w - rad, y);
  c.arcTo(x + w, y, x + w, y + rad, rad);
  c.lineTo(x + w, y + h - rad);
  c.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  c.lineTo(x + rad, y + h);
  c.arcTo(x, y + h, x, y + h - rad, rad);
  c.lineTo(x, y + rad);
  c.arcTo(x, y, x + rad, y, rad);
  c.closePath();
}

const waveBanner = (wave: number): string =>
  `${t('WAVE {n}', { n: wave })} · ${getWaveTitle(wave).toLocaleUpperCase(getLang())}`;

export function createGame(ctx: GameContext): GameInstance {
  const surface = createHiDPICanvas(ctx.container);
  const fx = new FxSystem();

  const iconPaths: Record<PowerUpType, Path2D> = {
    M: new Path2D(POWERUP_ICONS.M),
    W: new Path2D(POWERUP_ICONS.W),
    P: new Path2D(POWERUP_ICONS.P),
    L: new Path2D(POWERUP_ICONS.L),
  };

  let theme: ThemePalette = ctx.getTheme();
  const wantsTall = (): boolean => surface.height > surface.width * 1.15;
  let state: GameState = createInitialState(1, wantsTall());
  let destroyed = false;
  let shellPaused = false;
  let isNewBest = false;
  let hintAlpha = 1;
  let waveBannerTimer = 1.6;
  let waveBannerText = waveBanner(1);
  let animClock = 0;
  let lastHudKey = '';
  let lastScoreKey = '';

  // Input state
  let keyLeft = false;
  let keyRight = false;
  let pointerDown = false;
  let spaceHeld = false;
  /** Arena x where an aiming press began; the paddle holds still until release launches */
  let aimAnchorX: number | null = null;
  /** The finger that moves the paddle or aims while a ball waits on it */
  let touchPress: TouchPress | null = null;
  /** Steering by keyboard sets the angle, so stop the idle sweep until the next launch */
  let keyboardAimed = false;

  const save = readSave(ctx.loadState<unknown>(null));
  /** Power-ups caught for the first time and still to be explained; the first one is on screen */
  let notices: PowerUpType[] = [];
  let noticeTimer = 0;

  const showNextNotice = (): void => {
    if (notices.length === 0) return;
    noticeTimer = NOTICE_SECONDS;
    save.explained.push(notices[0]);
    ctx.saveState(save);
  };

  const explainOnce = (type: PowerUpType): void => {
    if (save.explained.includes(type) || notices.includes(type)) return;
    notices.push(type);
    if (notices.length === 1) showNextNotice();
  };

  let view: ViewportTransform = { scale: 1, offsetX: 0, offsetY: SAFE_TOP };

  const computeViewport = (): void => {
    // On a phone held sideways the HUD stands beside the arena
    const safeTop = isSidewaysPhone() ? 6 : SAFE_TOP;
    const safeBottom = isSidewaysPhone() ? 6 : SAFE_BOTTOM;
    const safeSide = wantsTall() ? 10 : SAFE_SIDE;
    const availW = Math.max(240, surface.width - safeSide * 2);
    const availH = Math.max(200, surface.height - safeTop - safeBottom);
    const scale = Math.min(availW / state.arenaWidth, availH / state.arenaHeight);
    const drawW = state.arenaWidth * scale;
    const drawH = state.arenaHeight * scale;
    view = {
      scale,
      offsetX: (surface.width - drawW) / 2,
      offsetY: safeTop + (availH - drawH) / 2,
    };
  };

  computeViewport();

  // =========================================================================
  // Floating Top HUD Pill (Wave · Lives · Active Power-ups + Combo Pill)
  // =========================================================================
  const hudWrap = document.createElement('div');
  hudWrap.className = 'pb-hud-wrap';

  const hudPill = document.createElement('div');
  hudPill.className = 'pb-hud-pill';

  const waveEl = document.createElement('span');
  waveEl.className = 'pb-wave';

  const sep1 = document.createElement('span');
  sep1.className = 'pb-hud-sep';
  sep1.textContent = '·';

  const livesEl = document.createElement('span');
  livesEl.className = 'pb-lives';

  const sep2 = document.createElement('span');
  sep2.className = 'pb-hud-sep';
  sep2.textContent = '·';
  sep2.hidden = true;

  const powerUpsEl = document.createElement('span');
  powerUpsEl.className = 'pb-powerups';

  hudPill.append(waveEl, sep1, livesEl, sep2, powerUpsEl);

  const comboPillEl = document.createElement('div');
  comboPillEl.className = 'pb-combo-pill';
  comboPillEl.hidden = true;

  hudWrap.append(hudPill, comboPillEl);
  ctx.container.appendChild(hudWrap);

  // =========================================================================
  // Game Over Overlay (Shared .arcade-overlay / .arcade-modal)
  // =========================================================================
  const overlayEl = document.createElement('div');
  overlayEl.className = 'arcade-overlay';
  overlayEl.hidden = true;

  const modalEl = document.createElement('div');
  modalEl.className = 'arcade-modal';

  const bestBadgeEl = document.createElement('div');
  bestBadgeEl.className = 'arcade-badge-best';
  bestBadgeEl.textContent = t('NEW BEST!');
  bestBadgeEl.hidden = true;

  const modalTitleEl = document.createElement('h2');
  modalTitleEl.textContent = t('Prism Shattered');

  const modalSubEl = document.createElement('p');

  const statsEl = document.createElement('div');
  statsEl.className = 'pb-stats';

  const makeStat = (label: string, accent = false): { card: HTMLDivElement; value: HTMLSpanElement } => {
    const card = document.createElement('div');
    card.className = 'pb-stat-card';
    const lbl = document.createElement('span');
    lbl.className = 'pb-stat-label';
    lbl.textContent = label;
    const val = document.createElement('span');
    val.className = accent ? 'pb-stat-value pb-stat-value-accent' : 'pb-stat-value';
    val.textContent = '0';
    card.append(lbl, val);
    return { card, value: val };
  };

  const statScore = makeStat(t('Score'), true);
  const statWave = makeStat(t('Wave'));
  const statCombo = makeStat(t('Best Combo'));
  statsEl.append(statScore.card, statWave.card, statCombo.card);

  const actionsEl = document.createElement('div');
  actionsEl.className = 'arcade-modal-actions';

  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'arcade-btn arcade-btn-primary';
  retryBtn.textContent = t('Play Again');
  actionsEl.appendChild(retryBtn);

  const keyHintEl = document.createElement('div');
  keyHintEl.className = 'pb-key-hint key-hint';
  keyHintEl.innerHTML =
    t('Press {space} or {enter} to retry', {
      space: `<span class="arcade-kbd">${t('Space')}</span>`,
      enter: '<span class="arcade-kbd">Enter</span>',
    });

  modalEl.append(bestBadgeEl, modalTitleEl, modalSubEl, statsEl, actionsEl, keyHintEl);
  overlayEl.appendChild(modalEl);
  ctx.container.appendChild(overlayEl);

  // =========================================================================
  // HUD & Score Sync
  // =========================================================================
  const getComboMultiplier = (): number =>
    Math.min(8, 1 + Math.floor(Math.max(0, state.combo - 1) / 2));

  const syncScoreHud = (force = false): void => {
    const mult = getComboMultiplier();
    const sublabel =
      state.combo >= 2 ? `${t('Wave {n}', { n: state.wave })} · ×${mult}` : t('Wave {n}', { n: state.wave });
    const key = `${state.score}|${sublabel}`;
    if (!force && key === lastScoreKey) return;
    lastScoreKey = key;
    ctx.onScoreUpdate(state.score, sublabel);
  };

  const syncFloatingHud = (force = false): void => {
    const wSec = Math.ceil(state.powerUps.wide);
    const pSec = Math.ceil(state.powerUps.piercing);
    const lSec = Math.ceil(state.powerUps.laser);
    const mult = getComboMultiplier();
    const key = `${state.wave}|${state.lives}|${wSec}|${pSec}|${lSec}|${state.combo}|${mult}`;
    if (!force && key === lastHudKey) return;
    lastHudKey = key;

    waveEl.textContent = t('Wave {n}', { n: state.wave });

    livesEl.textContent = '';
    for (let i = 0; i < INITIAL_LIVES; i++) {
      const heart = document.createElement('span');
      heart.textContent = '♥';
      if (i >= state.lives) {
        heart.className = 'pb-lives-empty';
      }
      livesEl.appendChild(heart);
    }

    powerUpsEl.textContent = '';
    const chips: Array<{ cls: string; type: PowerUpType; seconds: number }> = [];
    if (wSec > 0) chips.push({ cls: 'pb-pu-chip pb-pu-chip--wide', type: 'W', seconds: wSec });
    if (pSec > 0) chips.push({ cls: 'pb-pu-chip pb-pu-chip--piercing', type: 'P', seconds: pSec });
    if (lSec > 0) chips.push({ cls: 'pb-pu-chip pb-pu-chip--laser', type: 'L', seconds: lSec });

    sep2.hidden = chips.length === 0;
    for (const ch of chips) {
      const el = document.createElement('span');
      el.className = ch.cls;
      el.innerHTML = `<svg class="pb-pu-icon" viewBox="0 0 16 16" role="img" aria-label="${t(POWERUP_NAMES[ch.type])}"><path d="${POWERUP_ICONS[ch.type]}"/></svg>`;
      el.append(`${ch.seconds}s`);
      powerUpsEl.appendChild(el);
    }

    if (state.combo >= 2) {
      comboPillEl.hidden = false;
      comboPillEl.textContent = t('×{n} COMBO ({hits})', { n: mult, hits: state.combo });
    } else {
      comboPillEl.hidden = true;
    }
  };

  const showGameOverModal = (): void => {
    bestBadgeEl.hidden = !isNewBest;
    modalTitleEl.textContent = t('Prism Shattered');
    modalSubEl.textContent = t('Reached Wave {n} ({name}) · {count} prisms shattered', {
      n: state.wave,
      name: getWaveTitle(state.wave),
      count: state.bricksBroken,
    });
    statScore.value.textContent = formatInteger(state.score);
    statWave.value.textContent = String(state.wave);
    statCombo.value.textContent = state.bestCombo > 0 ? `${state.bestCombo}` : '—';
    overlayEl.hidden = false;
  };

  // =========================================================================
  // Power-Up Color Mapping (Theme-Aware Palette Tokens)
  // =========================================================================
  const getPowerUpColor = (type: PowerUpType): string => {
    switch (type) {
      case 'M':
        return theme.success;
      case 'W':
        return theme.accent;
      case 'P':
        return theme.warning;
      case 'L':
        return theme.danger;
    }
  };

  // =========================================================================
  // Event Handler -> FxSystem + Audio + Score Submission
  // =========================================================================
  const handleEvents = (events: StepEvent[]): void => {
    for (const ev of events) {
      switch (ev.type) {
        case 'wall_bounce':
          ctx.audio.playBounce(0.35);
          break;
        case 'paddle_bounce':
          ctx.audio.playBounce(ev.intensity);
          fx.particles.burst(ev.x, ev.y, theme.accent, 6, {
            speedMin: 40,
            speedMax: 130,
            size: 2.5,
            life: 0.24,
            shape: 'circle',
          });
          break;
        case 'brick_hit':
          if (ev.indestructible) {
            ctx.audio.playBounce(0.6);
            fx.particles.burst(ev.x, ev.y, theme.inkMuted, 5, {
              speedMin: 50,
              speedMax: 140,
              size: 2.5,
              life: 0.22,
              shape: 'square',
            });
          } else {
            ctx.audio.playHit();
            fx.particles.burst(ev.x, ev.y, theme.shapes[ev.colorSlot], 7, {
              speedMin: 55,
              speedMax: 160,
              size: 3,
              life: 0.26,
              shape: 'triangle',
            });
          }
          break;
        case 'brick_break': {
          const col = theme.shapes[ev.colorSlot];
          ctx.audio.playScore(Math.min(12, ev.combo));
          fx.burst(ev.x, ev.y, col, 14, {
            speedMin: 70,
            speedMax: 240,
            size: 4.5,
            life: 0.42,
            shape: 'triangle',
            gravity: 160,
          });
          fx.shockwave(ev.x, ev.y, col, {
            startRadius: 8,
            maxRadius: 34,
            life: 0.28,
            lineWidth: 2,
          });
          if (ev.combo >= 4) {
            fx.shakeScreen(2.2, 0.12);
          }
          fx.floatText(ev.x, ev.y - 6, `+${ev.points}`, col, {
            size: ev.combo >= 4 ? 14 : 12,
            life: 0.55,
            vy: -42,
            weight: '800',
          });
          break;
        }
        case 'capsule_spawn':
          ctx.audio.playPulse(1.2);
          break;
        case 'powerup_pickup': {
          const col = getPowerUpColor(ev.powerUp);
          ctx.audio.playMerge(ev.powerUp === 'M' ? 4 : 2);
          fx.shockwave(ev.x, ev.y, col, {
            startRadius: 10,
            maxRadius: 48,
            life: 0.34,
            lineWidth: 2.5,
          });
          fx.floatText(ev.x, ev.y - 14, t(ev.label), col, {
            size: 15,
            life: 0.95,
            vy: -48,
            weight: '800',
          });
          explainOnce(ev.powerUp);
          break;
        }
        case 'laser_fire':
          ctx.audio.playPulse(1.7);
          fx.particles.burst(ev.x1, ev.y, theme.danger, 3, {
            speedMin: 30,
            speedMax: 90,
            size: 2,
            life: 0.16,
          });
          fx.particles.burst(ev.x2, ev.y, theme.danger, 3, {
            speedMin: 30,
            speedMax: 90,
            size: 2,
            life: 0.16,
          });
          break;
        case 'life_lost':
          ctx.audio.playFail();
          fx.shakeScreen(7, 0.28);
          fx.floatText(
            state.arenaWidth / 2,
            state.arenaHeight * 0.62,
            ev.livesLeft > 0 ? t(ev.livesLeft === 1 ? '{n} LIFE LEFT' : '{n} LIVES LEFT', { n: ev.livesLeft })
              : t('LAST PRISM LOST'),
            theme.danger,
            { size: 17, life: 1.0, vy: -30, weight: '800' }
          );
          break;
        case 'wave_clear': {
          ctx.audio.playLevelUp();
          const best = ctx.submitScore(state.score);
          if (best) isNewBest = true;
          fx.shockwave(state.arenaWidth / 2, state.arenaHeight * 0.35, theme.success, {
            startRadius: 24,
            maxRadius: 180,
            life: 0.55,
            lineWidth: 3,
          });
          fx.floatText(
            state.arenaWidth / 2,
            state.arenaHeight * 0.42,
            t('WAVE {n} CLEAR! +{bonus}', { n: ev.wave, bonus: ev.bonus }),
            theme.success,
            { size: 18, life: 1.2, vy: -36, weight: '800' }
          );
          waveBannerTimer = 1.9;
          waveBannerText = waveBanner(state.wave);
          break;
        }
        case 'game_over': {
          const best = ctx.submitScore(ev.finalScore);
          if (best) isNewBest = true;
          syncScoreHud(true);
          syncFloatingHud(true);
          showGameOverModal();
          break;
        }
      }
    }
  };

  // =========================================================================
  // Reset / Restart
  // =========================================================================
  /** Keeps the score of a run that is paused, restarted or left before the next wave clear. */
  const submitRun = (): void => {
    if (!state.gameOver && state.score > 0 && ctx.submitScore(state.score)) isNewBest = true;
  };

  const resetGame = (): void => {
    submitRun();
    state = createInitialState(1, wantsTall());
    computeViewport();
    isNewBest = false;
    hintAlpha = 1;
    waveBannerTimer = 1.6;
    waveBannerText = waveBanner(1);
    keyLeft = false;
    keyRight = false;
    pointerDown = false;
    aimAnchorX = null;
    touchPress = null;
    keyboardAimed = false;
    notices = [];
    noticeTimer = 0;
    spaceHeld = false;
    overlayEl.hidden = true;
    fx.clear();
    syncScoreHud(true);
    syncFloatingHud(true);
  };

  // =========================================================================
  // Input Handlers (Pointer + Keyboard)
  // =========================================================================
  const toArena = (e: PointerEvent): { x: number; y: number } => {
    const pos = getPointerPos(surface.canvas, e);
    return { x: (pos.x - view.offsetX) / view.scale, y: (pos.y - view.offsetY) / view.scale };
  };

  const hasStuckBall = (): boolean => state.balls.some((b) => b.stuckToPaddle);

  const followTouch = (mode: TouchPress['mode'], x: number, y: number): void => {
    if (mode === 'move') {
      movePaddleTo(state, x);
      return;
    }
    const ball = state.balls.find((b) => b.stuckToPaddle);
    if (ball) setLaunchAngle(state, angleTowards(ball.x, ball.y, x, y));
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (destroyed || shellPaused || state.gameOver) return;
    const { x: ax, y: ay } = toArena(e);
    if (touchPress) {
      if (e.pointerId !== touchPress.id) return;
      movePress(touchPress, ax, ay, state.paddle.y, view.scale);
      followTouch(touchPress.mode, ax, ay);
      return;
    }
    if (aimAnchorX !== null) {
      const dx = ax - aimAnchorX;
      // Ignore the jitter of a plain click, which launches at the angle already shown
      if (Math.abs(dx) > 6) setLaunchAngle(state, dx / 130);
      return;
    }
    movePaddleTo(state, ax);
  };

  const triggerPrimaryAction = (): void => {
    if (destroyed || shellPaused || state.gameOver) return;
    const launched = launchStuckBalls(state);
    if (launched) {
      ctx.audio.playClick();
      return;
    }
    const laserEv = fireLaserPulse(state);
    if (laserEv) {
      handleEvents([laserEv]);
    }
  };

  const onPointerDown = (e: PointerEvent): void => {
    if (destroyed || shellPaused || state.gameOver) return;
    if (e.button !== 0) return;
    const { x: ax, y: ay } = toArena(e);
    if (e.pointerType === 'touch' && hasStuckBall()) {
      if (touchPress) return;
      touchPress = startPress(e.pointerId, ax, ay, e.timeStamp, state.paddle.y, view.scale);
      followTouch(touchPress.mode, ax, ay);
      return;
    }
    movePaddleTo(state, ax);
    if (hasStuckBall()) {
      aimAnchorX = ax;
      try {
        surface.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Aiming still works while the pointer stays over the canvas
      }
      return;
    }
    pointerDown = true;
    triggerPrimaryAction();
  };

  const onPointerUp = (e: PointerEvent): void => {
    pointerDown = false;
    if (touchPress?.id === e.pointerId) {
      const launches = launchesOnRelease(touchPress, e.timeStamp);
      touchPress = null;
      if (launches && hasStuckBall()) triggerPrimaryAction();
      return;
    }
    if (aimAnchorX === null) return;
    aimAnchorX = null;
    if (hasStuckBall()) triggerPrimaryAction();
  };

  const onPointerCancel = (): void => {
    pointerDown = false;
    aimAnchorX = null;
    touchPress = null;
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed || shellPaused) return;
    if (state.gameOver) {
      if (e.code === t('Space') || e.code === 'Enter') {
        e.preventDefault();
        // Space is hold-to-fire: a held key must not skip the results
        if (e.repeat) return;
        ctx.audio.playClick();
        resetGame();
      }
      return;
    }

    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      keyLeft = true;
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      keyRight = true;
    } else if (e.code === t('Space')) {
      e.preventDefault();
      spaceHeld = true;
      if (!e.repeat) {
        triggerPrimaryAction();
      }
    }
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      keyLeft = false;
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      keyRight = false;
    } else if (e.code === t('Space')) {
      spaceHeld = false;
    }
  };

  const onRetryClick = (e: MouseEvent): void => {
    e.stopPropagation();
    ctx.audio.playClick();
    resetGame();
  };

  surface.canvas.addEventListener('pointermove', onPointerMove);
  surface.canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  retryBtn.addEventListener('click', onRetryClick);

  // =========================================================================
  // Rendering Helpers (Mode-Aware Daylight & Dark Contrast)
  // =========================================================================
  const renderDotGrid = (c: CanvasRenderingContext2D, w: number, h: number): void => {
    const spacing = 26;
    c.save();
    c.fillStyle = theme.grid;
    c.globalAlpha = theme.mode === 'light' ? 0.55 : 0.18;
    const dotR = theme.mode === 'light' ? 1.35 : 1.2;
    for (let y = spacing / 2; y < h; y += spacing) {
      for (let x = spacing / 2; x < w; x += spacing) {
        c.fillRect(x - dotR / 2, y - dotR / 2, dotR, dotR);
      }
    }
    c.restore();
  };

  const renderBrick = (c: CanvasRenderingContext2D, brick: Brick): void => {
    const { x, y, w, h } = brick;
    const baseColor = brick.indestructible
      ? theme.inkMuted
      : theme.shapes[brick.colorSlot];

    c.save();
    drawRoundedRect(c, x, y, w, h, 4);

    if (brick.indestructible) {
      // Metallic geometric bumper
      c.fillStyle = theme.surfaceAlt;
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = theme.inkMuted;
      c.stroke();

      // Diagonal hazard bevel lines
      c.save();
      c.clip();
      c.strokeStyle = theme.border;
      c.lineWidth = 1.5;
      for (let sx = x - h; sx < x + w + h; sx += 10) {
        c.beginPath();
        c.moveTo(sx, y + h);
        c.lineTo(sx + h, y);
        c.stroke();
      }
      c.restore();

      // Center diamond rivet
      const mx = x + w / 2;
      const my = y + h / 2;
      c.beginPath();
      c.moveTo(mx, my - 4);
      c.lineTo(mx + 4, my);
      c.lineTo(mx, my + 4);
      c.lineTo(mx - 4, my);
      c.closePath();
      c.fillStyle = brick.hitFlash > 0 ? theme.accent : theme.inkMuted;
      c.fill();
      c.restore();
      return;
    }

    // Saturated prism fill (deeper fill in light mode for crisp readability)
    const hpRatio = brick.hp / Math.max(1, brick.maxHp);
    c.fillStyle = baseColor;
    c.globalAlpha = theme.mode === 'light' ? 0.24 + hpRatio * 0.22 : 0.22 + hpRatio * 0.2;
    c.fill();

    // Faceted top highlight triangle strip (geometric prism sheen)
    c.globalAlpha = theme.mode === 'light' ? 0.16 : 0.18;
    c.beginPath();
    c.moveTo(x + 2, y + 2);
    c.lineTo(x + w - 2, y + 2);
    c.lineTo(x + w - 8, y + h * 0.45);
    c.lineTo(x + 8, y + h * 0.45);
    c.closePath();
    c.fillStyle = baseColor;
    c.fill();

    // Hit flash overlay
    if (brick.hitFlash > 0) {
      c.globalAlpha = brick.hitFlash * 0.45;
      c.fillStyle = theme.ink;
      drawRoundedRect(c, x, y, w, h, 4);
      c.fill();
    }

    // Crisp 1.5px saturated border
    c.globalAlpha = 1;
    drawRoundedRect(c, x, y, w, h, 4);
    c.lineWidth = 1.5;
    c.strokeStyle = baseColor;
    c.stroke();

    // Multi-HP pip indicators (centered diamond pips for 2+ HP bricks)
    if (brick.maxHp >= 2) {
      const pipCount = brick.hp;
      const spacing = 8;
      const startX = x + w / 2 - ((pipCount - 1) * spacing) / 2;
      const cy = y + h / 2;
      c.fillStyle = theme.mode === 'light' ? theme.ink : baseColor;
      c.globalAlpha = theme.mode === 'light' ? 0.78 : 0.92;
      for (let i = 0; i < pipCount; i++) {
        const px = startX + i * spacing;
        c.beginPath();
        c.moveTo(px, cy - 3);
        c.lineTo(px + 3, cy);
        c.lineTo(px, cy + 3);
        c.lineTo(px - 3, cy);
        c.closePath();
        c.fill();
      }
    }

    c.restore();
  };

  const renderPaddle = (c: CanvasRenderingContext2D): void => {
    const { x, y, width, height } = state.paddle;
    const left = x - width / 2;
    const accent =
      state.powerUps.laser > 0
        ? theme.danger
        : state.powerUps.piercing > 0
          ? theme.warning
          : theme.accent;

    c.save();

    // Curved geometric deflector body
    c.beginPath();
    c.moveTo(left + 8, y + height);
    c.lineTo(left, y + height * 0.55);
    c.quadraticCurveTo(x, y - 4, left + width, y + height * 0.55);
    c.lineTo(left + width - 8, y + height);
    c.closePath();

    c.fillStyle = accent;
    c.globalAlpha = theme.mode === 'light' ? 0.24 : 0.26;
    c.fill();

    c.globalAlpha = 1;
    c.lineWidth = 2;
    c.strokeStyle = accent;
    c.stroke();

    // Inner core line
    c.beginPath();
    c.moveTo(left + 16, y + height * 0.62);
    c.lineTo(left + width - 16, y + height * 0.62);
    c.strokeStyle = theme.ink;
    c.globalAlpha = theme.mode === 'light' ? 0.5 : 0.45;
    c.lineWidth = 2;
    c.lineCap = 'round';
    c.stroke();

    // Twin laser emitters when Laser Pulse is active
    if (state.powerUps.laser > 0) {
      c.globalAlpha = 1;
      c.fillStyle = theme.danger;
      const e1 = left + 8;
      const e2 = left + width - 12;
      c.fillRect(e1, y - 5, 4, 7);
      c.fillRect(e2, y - 5, 4, 7);
    }

    c.restore();
  };

  const renderLaunchArrow = (c: CanvasRenderingContext2D, ball: Ball): void => {
    const len = 68;
    const dx = Math.sin(state.launchAngle);
    const dy = -Math.cos(state.launchAngle);
    const sx = ball.x + dx * (ball.radius + 5);
    const sy = ball.y + dy * (ball.radius + 5);
    const ex = ball.x + dx * len;
    const ey = ball.y + dy * len;

    c.save();
    c.strokeStyle = theme.accent;
    c.lineWidth = 2;
    c.setLineDash([5, 5]);
    c.lineDashOffset = -animClock * 26;
    c.beginPath();
    c.moveTo(sx, sy);
    c.lineTo(ex, ey);
    c.stroke();
    c.setLineDash([]);

    // Arrowhead
    const headLen = 9;
    const angle = Math.atan2(dy, dx);
    c.fillStyle = theme.accent;
    c.beginPath();
    c.moveTo(ex, ey);
    c.lineTo(
      ex - Math.cos(angle - 0.5) * headLen,
      ey - Math.sin(angle - 0.5) * headLen
    );
    c.lineTo(
      ex - Math.cos(angle + 0.5) * headLen,
      ey - Math.sin(angle + 0.5) * headLen
    );
    c.closePath();
    c.fill();
    c.restore();
  };

  const renderBall = (c: CanvasRenderingContext2D, ball: Ball): void => {
    const piercing = state.powerUps.piercing > 0;
    const ballFill = piercing ? theme.warning : theme.accent;

    // Capped velocity trail
    if (ball.trail.length > 1) {
      c.save();
      for (let i = 0; i < ball.trail.length; i++) {
        const pt = ball.trail[i];
        const t = (i + 1) / (ball.trail.length + 1);
        c.beginPath();
        c.arc(pt.x, pt.y, ball.radius * (0.35 + t * 0.45), 0, Math.PI * 2);
        c.fillStyle = ballFill;
        c.globalAlpha = t * (theme.mode === 'light' ? 0.28 : 0.24);
        c.fill();
      }
      c.restore();
    }

    if (ball.stuckToPaddle) {
      renderLaunchArrow(c, ball);
    }

    // Crisp theme.ink-ringed ball (high contrast on both Dark Slate & Daylight Office!)
    c.save();
    c.beginPath();
    c.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
    c.fillStyle = ballFill;
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = theme.ink;
    c.stroke();

    // Inner specular dot
    c.beginPath();
    c.arc(ball.x - 2, ball.y - 2, 2.2, 0, Math.PI * 2);
    c.fillStyle = theme.canvasBg;
    c.globalAlpha = 0.72;
    c.fill();
    c.restore();
  };

  const drawIcon = (
    c: CanvasRenderingContext2D,
    type: PowerUpType,
    x: number,
    y: number,
    size: number,
    color: string
  ): void => {
    c.save();
    c.translate(x - size / 2, y - size / 2);
    c.scale(size / 16, size / 16);
    c.fillStyle = color;
    c.fill(iconPaths[type]);
    c.restore();
  };

  const renderCapsule = (c: CanvasRenderingContext2D, cap: Capsule): void => {
    const col = getPowerUpColor(cap.type);

    c.save();
    // As wide as the part that can be caught, and taller, so the icon stays readable on a phone
    c.beginPath();
    c.arc(cap.x, cap.y, cap.width / 2, 0, Math.PI * 2);
    c.fillStyle = theme.surface;
    c.fill();

    c.fillStyle = col;
    c.globalAlpha = theme.mode === 'light' ? 0.2 : 0.25;
    c.fill();

    c.globalAlpha = 1;
    c.lineWidth = 1.8;
    c.strokeStyle = col;
    c.stroke();

    drawIcon(c, cap.type, cap.x, cap.y, 17, theme.mode === 'light' ? theme.ink : col);
    c.restore();
  };

  const renderNotice = (c: CanvasRenderingContext2D, type: PowerUpType): void => {
    const y = state.arenaHeight * 0.64;
    const fontSize = Math.min(24, Math.max(16, 14 / view.scale));
    c.save();
    c.globalAlpha = Math.min(1, noticeTimer / 0.4);
    drawIcon(c, type, state.arenaWidth / 2, y - fontSize * 1.5, fontSize * 1.5, getPowerUpColor(type));
    drawLabel(c, explainPowerUp(type, isTouch()), state.arenaWidth / 2, y, {
      color: theme.ink,
      fontSize,
      fontWeight: '700',
      align: 'center',
      baseline: 'middle',
    });
    c.restore();
  };

  const render = (): void => {
    const { ctx: c, width, height } = surface;

    // 1. Background + mode-aware dot grid
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);
    renderDotGrid(c, width, height);

    // 2. Transform into logical playfield
    c.save();
    c.translate(view.offsetX, view.offsetY);
    c.scale(view.scale, view.scale);

    // Apply FX screen shake inside playfield
    fx.shake.apply(c);

    // Arena frame
    c.save();
    drawRoundedRect(c, 0, 0, state.arenaWidth, state.arenaHeight, 12);
    c.fillStyle = theme.surface;
    c.globalAlpha = theme.mode === 'light' ? 0.35 : 0.24;
    c.fill();
    c.globalAlpha = 1;
    c.lineWidth = 1.5;
    c.strokeStyle = theme.border;
    c.stroke();
    c.restore();

    // Subtle danger baseline along the bottom
    c.save();
    c.strokeStyle = theme.danger;
    c.globalAlpha = theme.mode === 'light' ? 0.28 : 0.22;
    c.lineWidth = 2;
    c.setLineDash([6, 6]);
    c.beginPath();
    c.moveTo(14, state.arenaHeight - 2);
    c.lineTo(state.arenaWidth - 14, state.arenaHeight - 2);
    c.stroke();
    c.restore();

    // Bricks
    for (const brick of state.bricks) {
      renderBrick(c, brick);
    }

    // Lasers
    if (state.lasers.length > 0) {
      c.save();
      c.fillStyle = theme.danger;
      for (const bolt of state.lasers) {
        drawRoundedRect(
          c,
          bolt.x - bolt.width / 2,
          bolt.y,
          bolt.width,
          bolt.height,
          2
        );
        c.fill();
      }
      c.restore();
    }

    // Power-up capsules
    for (const cap of state.capsules) {
      renderCapsule(c, cap);
    }

    // Paddle
    renderPaddle(c);

    // Balls
    for (const ball of state.balls) {
      renderBall(c, ball);
    }

    // FxSystem (particles, shockwaves, floating texts)
    fx.render(c);

    // Wave banner
    if (waveBannerTimer > 0 && !state.gameOver) {
      const alpha = Math.min(1, waveBannerTimer / 0.45);
      drawLabel(c, waveBannerText, state.arenaWidth / 2, state.arenaHeight * 0.56, {
        color: theme.inkMuted,
        fontSize: 13,
        fontWeight: '800',
        align: 'center',
        baseline: 'middle',
        mono: true,
        alpha: alpha * 0.85,
      });
    }

    if (notices.length > 0 && !state.gameOver) renderNotice(c, notices[0]);

    // Fading diegetic onboarding hint before first launch
    if (hintAlpha > 0.01 && !state.gameOver) {
      const lines = isTouch()
        ? [t('Touch above the paddle to aim, let go to launch'), t('Slide the paddle to move it')]
        : [t('Move Mouse or A / D to steer · Drag to aim · Click or Space to launch')];
      const fontSize = isTouch() ? Math.min(26, 13 / view.scale) : 14;
      // Two lines start higher, clear of the launch arrow
      const top = state.arenaHeight * (lines.length > 1 ? 0.68 : 0.72);
      lines.forEach((line, i) => {
        drawLabel(c, line, state.arenaWidth / 2, top + i * fontSize * 1.6, {
          color: theme.inkMuted,
          fontSize,
          fontWeight: '600',
          align: 'center',
          baseline: 'middle',
          alpha: hintAlpha,
        });
      });
    }

    c.restore();
  };

  // =========================================================================
  // Main Game Loop
  // =========================================================================
  const loop = createGameLoop((rawDt) => {
    if (destroyed || shellPaused) return;

    animClock += rawDt;
    const simDt = fx.update(rawDt);

    if (waveBannerTimer > 0) {
      waveBannerTimer = Math.max(0, waveBannerTimer - rawDt);
    }

    if (noticeTimer > 0) {
      noticeTimer = Math.max(0, noticeTimer - rawDt);
      if (noticeTimer === 0) {
        notices.shift();
        showNextNotice();
      }
    }

    if (state.hasStarted && hintAlpha > 0) {
      hintAlpha = Math.max(0, hintAlpha - rawDt * 2.2);
    }

    if (!state.gameOver) {
      // Keyboard paddle steering
      const dir = (keyRight ? 1 : 0) - (keyLeft ? 1 : 0);
      if (!hasStuckBall()) keyboardAimed = false;
      if (dir !== 0) {
        movePaddleTo(state, state.paddle.x + dir * PADDLE_KEY_SPEED * simDt);
        // Subtle aim tilt when steering with keyboard before launch
        if (hasStuckBall()) {
          keyboardAimed = true;
          setLaunchAngle(state, state.launchAngle + dir * 1.15 * simDt);
        }
      } else if (aimAnchorX === null && touchPress?.mode !== 'aim' && !keyboardAimed && hasStuckBall()) {
        // Gentle idle aim sweep until player aims
        setLaunchAngle(state, Math.sin(animClock * 1.45) * 0.52);
      }

      // Hold-to-fire convenience when Laser Pulse is active
      if ((pointerDown || spaceHeld) && state.powerUps.laser > 0 && state.hasStarted) {
        const laserEv = fireLaserPulse(state);
        if (laserEv) handleEvents([laserEv]);
      }

      const events = stepGame(state, simDt);
      if (events.length > 0) {
        handleEvents(events);
      }
    }

    syncScoreHud();
    syncFloatingHud();
    render();
  });

  syncScoreHud(true);
  syncFloatingHud(true);
  render();
  loop.start();

  return {
    pause() {
      if (shellPaused) return;
      shellPaused = true;
      submitRun();
      keyLeft = false;
      keyRight = false;
      pointerDown = false;
      aimAnchorX = null;
      touchPress = null;
      spaceHeld = false;
      loop.stop();
    },
    resume() {
      if (!shellPaused || destroyed) return;
      shellPaused = false;
      loop.start();
    },
    restart() {
      resetGame();
      render();
    },
    losesRun: () => state.score > 0 && !state.gameOver,
    resize(w, h) {
      surface.resize(w, h);
      // Turning the phone before the first launch switches the arena; a running game keeps its own
      if (!state.hasStarted && state.score === 0 && wantsTall() !== state.arenaHeight > state.arenaWidth) {
        state = createInitialState(1, wantsTall());
      }
      computeViewport();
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
      loop.stop();
      surface.canvas.removeEventListener('pointermove', onPointerMove);
      surface.canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      retryBtn.removeEventListener('click', onRetryClick);
      hudWrap.remove();
      overlayEl.remove();
      surface.destroy();
    },
  };
}
