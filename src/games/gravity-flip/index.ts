import { openConfirm } from '../../core/confirm';
import './style.css';
import { createHiDPICanvas, drawLabel } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import { isSidewaysPhone, isTouch } from '../../core/viewport';
import { formatFixed, getLang } from '../../core/i18n';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import {
  CHAMBERS,
  PLAY_BOTTOM,
  PLAY_LEFT,
  PLAY_RIGHT,
  PLAY_TOP,
  WORLD_H,
  WORLD_W,
  type BoostZone,
  type ChamberDef,
  type CheckpointDef,
  type FlipOrb,
  type GravityDir,
  type LaserBarrier,
  type Rect,
  type SpikeStrip,
} from './chambers';
import {
  PLAYER_H,
  PLAYER_W,
  createGhostRecorder,
  createPlayer,
  evaluateLaser,
  recordGhostTick,
  sampleGhostPosition,
  stepPlayer,
  type GhostRecorder,
  type PlayerState,
} from './physics';
import { parseSavedState, recordClear, roundTime } from './progress';
import { t } from './tr';

interface ViewportTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

interface TrailPoint {
  x: number;
  y: number;
  life: number;
}

interface DeathMarker {
  x: number;
  y: number;
  life: number;
  maxLife: number;
}

const RESPAWN_DELAY = 0.15;
const CHAMBER_TRANSITION_FLASH = 0.35;
const SAFE_TOP_PX = 54;
const SAFE_BOTTOM_PX = 22;
const SAFE_SIDE_PX = 18;
const MAX_TRAIL_POINTS = 14;
const RESULT_HOLD = 1;
/** Shorter in practice, where the player wants to retry at once */
const PRACTICE_RESULT_HOLD = 0.5;

function drawRoundedRect(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.lineTo(x + w - rad, y);
  c.quadraticCurveTo(x + w, y, x + w, y + rad);
  c.lineTo(x + w, y + h - rad);
  c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  c.lineTo(x + rad, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rad);
  c.lineTo(x, y + rad);
  c.quadraticCurveTo(x, y, x + rad, y);
  c.closePath();
}

export function createGame(ctx: GameContext): GameInstance {
  const surface = createHiDPICanvas(ctx.container);
  const fx = new FxSystem();
  let theme: ThemePalette = ctx.getTheme();

  let destroyed = false;
  let shellPaused = false;
  let phase: 'playing' | 'finished' = 'playing';
  /** Seconds until the result can be dismissed, so a last flip doesn't skip it */
  let resultHold = 0;

  // Persistent PB & ghost
  let saved = parseSavedState(ctx.loadState<unknown>(null));

  // Run state
  /** One chamber on its own: runTime then times that chamber only */
  let practice = false;
  let chamberIdx = 0;
  let chamber: ChamberDef = CHAMBERS[0];
  let player: PlayerState = createPlayer(
    chamber.spawn.x,
    chamber.spawn.y,
    chamber.spawn.gDir
  );
  let activeCheckpoint: CheckpointDef | null = null;
  let runStarted = false;
  let runTime = 0;
  let chamberTime = 0;
  let visualTime = 0;
  let deaths = 0;
  let flips = 0;
  let respawnTimer = 0;
  let transitionFlash = 0;
  let squashX = 1;
  let squashY = 1;
  let scoreUpdateAccum = 0;
  let recorder: GhostRecorder = createGhostRecorder();
  const trail: TrailPoint[] = [];
  let deathMarker: DeathMarker | null = null;
  const orbPulseTimers = new Map<string, number>();

  // Input state
  const keysDown = new Set<string>();
  let pendingFlipPress = false;

  // Viewport transform
  let view: ViewportTransform = { scale: 1, offsetX: 0, offsetY: 0 };

  // =========================================================================
  // Floating HUD Pill, Diegetic Hint & Finish Modal
  // =========================================================================

  const hudBar = document.createElement('div');
  hudBar.className = 'gf-hud-bar';

  const hudPill = document.createElement('div');
  hudPill.className = 'gf-hud-pill';
  hudPill.addEventListener('pointerdown', (e) => e.stopPropagation());

  const hudGroup = document.createElement('div');
  hudGroup.className = 'gf-hud-group';
  const hudTag = document.createElement('span');
  hudTag.className = 'gf-hud-tag';
  const hudName = document.createElement('span');
  hudName.className = 'gf-hud-name';
  hudGroup.append(hudTag, hudName);

  const sep1 = document.createElement('span');
  sep1.className = 'gf-hud-sep';
  sep1.setAttribute('aria-hidden', 'true');

  const stepsWrap = document.createElement('div');
  stepsWrap.className = 'gf-hud-steps';
  stepsWrap.setAttribute('aria-label', t('12-chamber progress'));
  const stepEls: HTMLSpanElement[] = [];
  for (let i = 0; i < CHAMBERS.length; i++) {
    const dot = document.createElement('span');
    dot.className = 'gf-hud-step';
    stepsWrap.appendChild(dot);
    stepEls.push(dot);
  }

  const sep2 = document.createElement('span');
  sep2.className = 'gf-hud-sep';
  sep2.setAttribute('aria-hidden', 'true');

  const hudDeaths = document.createElement('span');
  hudDeaths.className = 'gf-hud-stat';

  const hudPb = document.createElement('span');
  hudPb.className = 'gf-hud-pb';

  hudPill.append(hudGroup, sep1, stepsWrap, sep2, hudDeaths, hudPb);

  const practiceBtn = document.createElement('button');
  practiceBtn.type = 'button';
  practiceBtn.className = 'gf-practice-btn';
  practiceBtn.title = isTouch() ? t('Choose a chamber') : t('Choose a chamber (L)');
  practiceBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
  practiceBtn.addEventListener('keydown', (e) => {
    // Reached with Tab: the key presses the button instead of flipping gravity
    if (e.code === 'Space' || e.code === 'Enter') e.stopPropagation();
  });
  practiceBtn.addEventListener('click', () => {
    practiceBtn.blur();
    if (shellPaused || chooser || closeConfirm || phase !== 'playing') return;
    ctx.audio.playClick();
    openChooser();
  });

  hudBar.append(hudPill, practiceBtn);
  ctx.container.appendChild(hudBar);

  const hintEl = document.createElement('div');
  hintEl.className = 'gf-hint';
  hintEl.textContent = window.matchMedia('(pointer: coarse)').matches
    ? t('Hold ◀ ▶ to move · Tap the chamber to flip')
    : t('A/D or Arrows to move · Space or Click to flip gravity');
  const turnTip = document.createElement('span');
  turnTip.className = 'gf-turn-tip';
  turnTip.textContent = t('Turn your phone sideways for a bigger view');
  hintEl.append(turnTip);
  ctx.container.appendChild(hintEl);

  // Hold-to-run buttons, shown by CSS only when the primary pointer is touch
  const touchPad = document.createElement('div');
  touchPad.className = 'gf-touch-pad';
  for (const [code, label, glyph] of [
    ['TouchLeft', t('Move left'), '◀'],
    ['TouchRight', t('Move right'), '▶'],
  ] as const) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gf-touch-btn';
    btn.textContent = glyph;
    btn.setAttribute('aria-label', label);
    const release = (): void => {
      keysDown.delete(code);
    };
    btn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (!shellPaused && !closeConfirm && !chooser && phase === 'playing') keysDown.add(code);
    });
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    touchPad.appendChild(btn);
  }
  ctx.container.appendChild(touchPad);

  const finishOverlay = document.createElement('div');
  finishOverlay.className = 'arcade-overlay';
  finishOverlay.hidden = true;
  finishOverlay.addEventListener('pointerdown', (e) => e.stopPropagation());

  const finishModal = document.createElement('div');
  finishModal.className = 'arcade-modal';
  finishOverlay.appendChild(finishModal);
  ctx.container.appendChild(finishOverlay);

  // =========================================================================
  // Layout & HUD Sync Helpers
  // =========================================================================

  function computeViewport(): void {
    // On a phone held sideways the HUD and buttons stand beside the chamber
    const sideways = isSidewaysPhone();
    const safeTop = sideways ? 6 : SAFE_TOP_PX;
    const safeBottom = sideways ? 6 : SAFE_BOTTOM_PX;
    const safeSide = sideways ? 92 : surface.width < 500 ? 6 : SAFE_SIDE_PX;
    const availW = Math.max(100, surface.width - safeSide * 2);
    const availH = Math.max(100, surface.height - safeTop - safeBottom);
    const scale = Math.min(availW / WORLD_W, availH / WORLD_H);
    const drawnW = WORLD_W * scale;
    const drawnH = WORLD_H * scale;
    view = {
      scale,
      offsetX: (surface.width - drawnW) * 0.5,
      offsetY: safeTop + (availH - drawnH) * 0.5,
    };
  }

  function syncHud(): void {
    const numStr = String(chamberIdx + 1).padStart(2, '0');
    hudTag.textContent = t('CH {n}', { n: `${numStr}/${CHAMBERS.length}` });
    hudName.textContent = t(chamber.name);
    hudDeaths.textContent = t(deaths === 1 ? '{n} slip' : '{n} slips', { n: deaths });

    const best = practice ? saved.chamberBests[chamberIdx] : saved.pbTime;
    hudPb.hidden = best === null;
    if (best !== null) {
      hudPb.textContent = practice
        ? t('Best {n}s', { n: formatFixed(best, 2) })
        : t('PB {n}s', { n: formatFixed(best, 1) });
    }

    practiceBtn.textContent = practice ? t('Chambers') : t('Practice');
    stepsWrap.hidden = practice;
    sep1.hidden = practice;

    for (let i = 0; i < stepEls.length; i++) {
      const el = stepEls[i];
      el.classList.toggle('is-done', i < chamberIdx || phase === 'finished');
      el.classList.toggle('is-current', i === chamberIdx && phase === 'playing');
    }

    hintEl.classList.toggle('is-hidden', runStarted || phase === 'finished');
  }

  const runInfo = () => ({ n: chamberIdx + 1, total: CHAMBERS.length, time: formatFixed(runTime, 1) });

  function reportScore(): void {
    ctx.onScoreUpdate(
      runTime,
      practice
        ? t('Practice · Chamber {n}', { n: chamberIdx + 1 })
        : t('Chamber {n}', { n: `${chamberIdx + 1}/${CHAMBERS.length}` })
    );
  }

  // =========================================================================
  // Chamber & Run Lifecycle
  // =========================================================================

  function loadChamber(idx: number): void {
    chamberIdx = idx;
    chamber = CHAMBERS[idx];
    activeCheckpoint = null;
    chamberTime = 0;
    respawnTimer = 0;
    transitionFlash = CHAMBER_TRANSITION_FLASH;
    trail.length = 0;
    deathMarker = null;
    orbPulseTimers.clear();
    player = createPlayer(chamber.spawn.x, chamber.spawn.y, chamber.spawn.gDir);
    player.grounded = true;
    syncHud();
    reportScore();
  }

  function respawnInChamber(): void {
    const spawnX = activeCheckpoint ? activeCheckpoint.x : chamber.spawn.x;
    const spawnY = activeCheckpoint ? activeCheckpoint.y : chamber.spawn.y;
    const spawnGDir: GravityDir = activeCheckpoint
      ? activeCheckpoint.gDir
      : chamber.spawn.gDir;

    player = createPlayer(spawnX, spawnY, spawnGDir);
    player.grounded = true;
    trail.length = 0;
    squashX = 1.2;
    squashY = 0.8;
    fx.shockwave(spawnX + PLAYER_W * 0.5, spawnY + PLAYER_H * 0.5, theme.accent, {
      startRadius: 4,
      maxRadius: 34,
      life: 0.24,
      lineWidth: 2,
    });
  }

  function makeButton(label: string, primary: boolean, action: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = primary ? 'arcade-btn arcade-btn-primary' : 'arcade-btn';
    btn.textContent = label;
    btn.addEventListener('click', () => {
      btn.blur();
      ctx.audio.playClick();
      action();
    });
    return btn;
  }

  let resultBtns: HTMLButtonElement[] = [];

  function showResultButtons(hold: number, buttons: HTMLButtonElement[]): void {
    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';
    actions.append(...buttons);
    finishModal.appendChild(actions);
    resultHold = hold;
    resultBtns = buttons;
    for (const btn of buttons) btn.disabled = true;
  }

  function showPracticeResult(time: number, previousBest: number | null): void {
    phase = 'finished';
    finishOverlay.hidden = false;
    finishModal.innerHTML = '';

    const isNewBest = previousBest === null || time < previousBest;
    if (isNewBest) {
      const badge = document.createElement('span');
      badge.className = 'arcade-badge-best';
      badge.textContent = t('New Chamber Best');
      finishModal.appendChild(badge);
    }

    const title = document.createElement('h2');
    title.textContent = t('Chamber {n} Cleared', { n: chamberIdx + 1 });
    const sub = document.createElement('p');
    sub.className = 'gf-modal-sub';
    sub.textContent = t(chamber.name);
    if (previousBest !== null) {
      const diff = formatFixed(Math.abs(time - previousBest), 2);
      sub.textContent += isNewBest
        ? ` · ${t('{n}s faster than before', { n: diff })}`
        : time > previousBest
          ? ` · ${t('{n}s slower than your best', { n: diff })}`
          : ` · ${t('Same as your best')}`;
    }

    const stats = document.createElement('div');
    stats.className = 'gf-modal-stats';
    stats.innerHTML = `
      <div class="gf-stat-card">
        <span class="gf-stat-label">${t('Time')}</span>
        <span class="gf-stat-value is-accent">${t('{n}s', { n: formatFixed(time, 2) })}</span>
      </div>
      <div class="gf-stat-card">
        <span class="gf-stat-label">${t('Best')}</span>
        <span class="gf-stat-value">${t('{n}s', { n: formatFixed(Math.min(time, previousBest ?? time), 2) })}</span>
      </div>
      <div class="gf-stat-card">
        <span class="gf-stat-label">${t('Slips')}</span>
        <span class="gf-stat-value">${deaths}</span>
      </div>
    `;
    finishModal.append(title, sub, stats);

    const buttons = [
      makeButton(isTouch() ? t('Again') : t('Again (Space)'), true, () => startPractice(chamberIdx)),
    ];
    if (chamberIdx + 1 < CHAMBERS.length) {
      buttons.push(makeButton(t('Next Chamber'), false, () => startPractice(chamberIdx + 1)));
    }
    // The chooser also offers a full run
    buttons.push(makeButton(t('Choose Chamber'), false, openChooser));
    showResultButtons(PRACTICE_RESULT_HOLD, buttons);
    syncHud();
  }

  function showFinishScorecard(totalTimeSec: number, isNewBest: boolean): void {
    phase = 'finished';
    finishOverlay.hidden = false;
    finishModal.innerHTML = '';

    if (isNewBest) {
      const badge = document.createElement('span');
      badge.className = 'arcade-badge-best';
      badge.textContent = t('New Personal Best');
      finishModal.appendChild(badge);
    }

    const title = document.createElement('h2');
    title.textContent = t('All 12 Chambers Cleared');
    finishModal.appendChild(title);

    const sub = document.createElement('p');
    sub.className = 'gf-modal-sub';
    sub.textContent =
      isNewBest
        ? t('Your ghost replay has been updated for future runs.')
        : saved.pbTime !== null
          ? t('Personal Best: {best}s (+{diff}s)', {
              best: formatFixed(saved.pbTime, 2),
              diff: formatFixed(Math.max(0, totalTimeSec - saved.pbTime), 2),
            })
          : t('Clean gravity-inversion run complete.');
    finishModal.appendChild(sub);

    const stats = document.createElement('div');
    stats.className = 'gf-modal-stats';
    stats.innerHTML = `
      <div class="gf-stat-card">
        <span class="gf-stat-label">${t('Final Time')}</span>
        <span class="gf-stat-value is-accent">${t('{n}s', { n: formatFixed(totalTimeSec, 2) })}</span>
      </div>
      <div class="gf-stat-card">
        <span class="gf-stat-label">${t('Slips')}</span>
        <span class="gf-stat-value">${deaths}</span>
      </div>
      <div class="gf-stat-card">
        <span class="gf-stat-label">${t('Flips')}</span>
        <span class="gf-stat-value is-success">${flips}</span>
      </div>
    `;
    finishModal.appendChild(stats);

    showResultButtons(RESULT_HOLD, [
      makeButton(isTouch() ? t('Play Again') : t('Play Again (Space)'), true, resetFullRun),
      makeButton(t('Practice'), false, openChooser),
    ]);
    syncHud();
  }

  function completeRun(): void {
    const finalTime = Math.max(0.1, Number(runTime.toFixed(2)));
    // STRICTLY submit score only on Chamber 12 completion
    const isNewBest = ctx.submitScore(finalTime);
    if (isNewBest || saved.pbTime === null || finalTime < saved.pbTime) {
      saved = { ...saved, pbTime: finalTime, ghost: recorder.samples.slice() };
      ctx.saveState(saved);
    }
    ctx.showBest(ctx.getBest());

    ctx.onScoreUpdate(finalTime, t('12/12 Cleared'));
    ctx.audio.playWin();
    fx.burst(chamber.exit.x, chamber.exit.y, theme.success, 26, {
      speedMin: 80,
      speedMax: 280,
      size: 5,
      life: 0.7,
      shape: 'square',
    });
    fx.shockwave(chamber.exit.x, chamber.exit.y, theme.success, {
      startRadius: 10,
      maxRadius: 96,
      life: 0.45,
      lineWidth: 3,
    });
    showFinishScorecard(finalTime, isNewBest);
  }

  /** Closes the open restart prompt; the run and its timer are frozen while this is set */
  let closeConfirm: (() => void) | null = null;

  const runAtStake = (): boolean => !practice && phase === 'playing' && chamberIdx > 0;

  function requestRestart(): void {
    if (closeConfirm) return;
    closeChooser();
    if (practice) {
      startPractice(chamberIdx);
      return;
    }
    if (!runAtStake()) {
      resetFullRun();
      return;
    }
    keysDown.clear();
    pendingFlipPress = false;
    closeConfirm = openConfirm(ctx.container, {
      title: t('Restart the run?'),
      message: t('You will go back to chamber 1 and lose this run (chamber {n} of {total}, {time}s).', runInfo()),
      cancelLabel: t('Keep Playing'),
      confirmLabel: t('Restart Run'),
      onCancel: () => {
        closeConfirm = null;
        ctx.audio.playClick();
      },
      onConfirm: () => {
        closeConfirm = null;
        ctx.audio.playClick();
        resetFullRun();
      },
    });
  }

  function resetFullRun(): void {
    if (practice) ctx.showBest(ctx.getBest());
    practice = false;
    startAt(0);
  }

  function startPractice(idx: number): void {
    practice = true;
    startAt(idx);
    ctx.showBest(saved.chamberBests[idx]);
  }

  function startAt(idx: number): void {
    phase = 'playing';
    finishOverlay.hidden = true;
    runStarted = false;
    runTime = 0;
    deaths = 0;
    flips = 0;
    scoreUpdateAccum = 0;
    pendingFlipPress = false;
    keysDown.clear();
    fx.clear();
    recorder = createGhostRecorder();
    saved = parseSavedState(ctx.loadState<unknown>(null));
    loadChamber(idx);
  }

  // =========================================================================
  // Chamber Chooser (the game is frozen while it is open)
  // =========================================================================

  let chooser: HTMLElement | null = null;

  function closeChooser(): void {
    if (!chooser) return;
    chooser.remove();
    chooser = null;
    finishOverlay.hidden = phase !== 'finished';
  }

  function openChooser(): void {
    keysDown.clear();
    pendingFlipPress = false;
    finishOverlay.hidden = true;

    chooser = document.createElement('div');
    chooser.className = 'arcade-overlay';
    chooser.addEventListener('pointerdown', (e) => e.stopPropagation());

    const title = document.createElement('h2');
    title.textContent = t('Practise a Chamber');
    const sub = document.createElement('p');
    sub.className = 'gf-modal-sub';
    sub.textContent = t('Reach a chamber to unlock it. Best times come from runs and practice.');

    const grid = document.createElement('div');
    grid.className = 'gf-chooser-grid';
    CHAMBERS.forEach((def, i) => {
      const locked = i >= saved.reached;
      const best = saved.chamberBests[i];
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'gf-chooser-cell';
      cell.classList.toggle('is-current', i === chamberIdx);
      cell.disabled = locked;
      cell.setAttribute(
        'aria-label',
        t(
          locked
            ? 'Chamber {n}, {name}, locked'
            : best === null
              ? 'Chamber {n}, {name}, no time yet'
              : 'Chamber {n}, {name}, best {time}s',
          { n: def.id, name: t(def.name), time: formatFixed(best ?? 0, 2) }
        )
      );
      for (const [part, text] of [
        ['num', String(def.id)],
        ['name', t(def.name)],
        ['time', locked ? t('Locked') : best === null ? '–' : t('{n}s', { n: formatFixed(best, 2) })],
      ]) {
        const el = document.createElement('span');
        el.className = `gf-chooser-${part}`;
        el.textContent = text;
        cell.appendChild(el);
      }
      cell.addEventListener('click', () => {
        ctx.audio.playClick();
        choosePractice(i);
      });
      grid.appendChild(cell);
    });

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';
    if (practice) {
      actions.appendChild(
        makeButton(t('Play a Run'), true, () => {
          closeChooser();
          resetFullRun();
        })
      );
    }
    actions.appendChild(makeButton(t('Close'), false, closeChooser));

    const modal = document.createElement('div');
    modal.className = 'arcade-modal gf-chooser';
    modal.append(title, sub, grid, actions);
    chooser.appendChild(modal);
    ctx.container.appendChild(chooser);
    (grid.children[chamberIdx] as HTMLElement).focus({ preventScroll: true });
  }

  /** Arrow keys move through the grid; the shell lets Space and Enter press the focused button */
  function moveChooserFocus(code: string): void {
    const cells = Array.from(
      chooser?.querySelectorAll<HTMLButtonElement>('.gf-chooser-cell') ?? []
    );
    const cols = cells.filter((cell) => cell.offsetTop === cells[0].offsetTop).length;
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[code];
    if (delta === undefined) return;
    const from = cells.indexOf(document.activeElement as HTMLButtonElement);
    cells[from < 0 ? 0 : from + delta]?.focus();
  }

  function choosePractice(idx: number): void {
    closeChooser();
    if (!runAtStake()) {
      startPractice(idx);
      return;
    }
    closeConfirm = openConfirm(ctx.container, {
      title: t('Leave the run?'),
      message: t('Practice ends this run (chamber {n} of {total}, {time}s).', runInfo()),
      cancelLabel: t('Keep Playing'),
      confirmLabel: t('Start Practice'),
      onCancel: () => {
        closeConfirm = null;
        ctx.audio.playClick();
      },
      onConfirm: () => {
        closeConfirm = null;
        ctx.audio.playClick();
        startPractice(idx);
      },
    });
  }

  // =========================================================================
  // Input Handling
  // =========================================================================

  function getMoveX(): -1 | 0 | 1 {
    const left = keysDown.has('ArrowLeft') || keysDown.has('KeyA') || keysDown.has('TouchLeft');
    const right = keysDown.has('ArrowRight') || keysDown.has('KeyD') || keysDown.has('TouchRight');
    if (left && !right) return -1;
    if (right && !left) return 1;
    return 0;
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (destroyed || shellPaused || closeConfirm) return;

    if (chooser) {
      if (e.code === 'KeyL' && !e.repeat) closeChooser();
      else moveChooserFocus(e.code);
      return;
    }

    if (e.code === 'KeyL' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (phase === 'finished' && resultHold > 0) return;
      ctx.audio.playClick();
      openChooser();
      return;
    }

    if (phase === 'finished') {
      if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) {
        e.preventDefault();
        if (resultHold > 0) return;
        ctx.audio.playClick();
        if (practice) startPractice(chamberIdx);
        else resetFullRun();
      }
      return;
    }

    if (
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'Space'
    ) {
      e.preventDefault();
    }

    keysDown.add(e.code);

    if (
      (e.code === 'Space' ||
        e.code === 'KeyW' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown') &&
      !e.repeat
    ) {
      pendingFlipPress = true;
    }
  }

  function onKeyUp(e: KeyboardEvent): void {
    keysDown.delete(e.code);
  }

  function onWindowBlur(): void {
    keysDown.clear();
    pendingFlipPress = false;
  }

  function onCanvasPointerDown(e: PointerEvent): void {
    if (destroyed || shellPaused || closeConfirm || chooser || phase !== 'playing') return;
    if (e.button !== 0) return;
    pendingFlipPress = true;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  surface.canvas.addEventListener('pointerdown', onCanvasPointerDown);

  // =========================================================================
  // Simulation Tick
  // =========================================================================

  function update(dt: number): void {
    visualTime += dt;
    const simDt = fx.update(dt);

    // Decay visual effects
    if (transitionFlash > 0) {
      transitionFlash = Math.max(0, transitionFlash - dt);
    }
    squashX += (1 - squashX) * Math.min(1, dt * 14);
    squashY += (1 - squashY) * Math.min(1, dt * 14);

    if (deathMarker) {
      deathMarker.life -= dt;
      if (deathMarker.life <= 0) {
        deathMarker = null;
      }
    }

    for (const [id, t] of orbPulseTimers) {
      const next = t - dt;
      if (next <= 0) {
        orbPulseTimers.delete(id);
      } else {
        orbPulseTimers.set(id, next);
      }
    }

    for (let i = trail.length - 1; i >= 0; i--) {
      trail[i].life -= dt;
      if (trail[i].life <= 0) {
        trail.splice(i, 1);
      }
    }

    if (phase === 'finished' && resultHold > 0) {
      resultHold -= dt;
      if (resultHold <= 0) for (const btn of resultBtns) btn.disabled = false;
    }

    if (phase !== 'playing' || simDt <= 0) {
      pendingFlipPress = false;
      return;
    }

    const moveX = getMoveX();
    const flipPressed = pendingFlipPress;
    pendingFlipPress = false;

    // Freeze run timer until first movement or flip
    if (!runStarted) {
      if (moveX !== 0 || flipPressed) {
        runStarted = true;
        syncHud();
      } else {
        return;
      }
    }

    runTime += simDt;
    chamberTime += simDt;
    scoreUpdateAccum += simDt;
    if (scoreUpdateAccum >= 0.05) {
      scoreUpdateAccum = 0;
      reportScore();
    }

    // Handle crisp 0.15s respawn pause
    if (respawnTimer > 0) {
      respawnTimer -= simDt;
      if (respawnTimer <= 0) {
        respawnTimer = 0;
        respawnInChamber();
      }
      // The run timer keeps going, so the ghost must too or it drifts ahead after each death
      recordGhostTick(recorder, simDt, chamberIdx, player.x, player.y);
      return;
    }

    const step = stepPlayer(
      player,
      { moveX, flipPressed },
      chamber,
      simDt,
      chamberTime
    );

    // Record PB ghost at 10 Hz
    recordGhostTick(recorder, simDt, chamberIdx, player.x, player.y);

    // Trail emission
    if (Math.hypot(player.vx, player.vy) > 90) {
      trail.push({
        x: player.x + PLAYER_W * 0.5,
        y: player.y + PLAYER_H * 0.5,
        life: 0.18,
      });
      if (trail.length > MAX_TRAIL_POINTS) {
        trail.shift();
      }
    }

    if (step.flipped) {
      flips += 1;
      squashX = 0.78;
      squashY = 1.24;
      const cx = player.x + PLAYER_W * 0.5;
      const cy = player.y + PLAYER_H * 0.5;
      ctx.audio.playPulse(player.gDir === -1 ? 1.25 : 0.88);
      fx.burst(cx, cy, theme.accent, 6, {
        speedMin: 40,
        speedMax: 130,
        size: 3,
        life: 0.24,
        shape: 'square',
      });
    }

    if (step.orbTriggeredId) {
      orbPulseTimers.set(step.orbTriggeredId, 0.35);
      const orb = chamber.orbs.find((o) => o.id === step.orbTriggeredId);
      if (orb) {
        ctx.audio.playScore(2);
        fx.shockwave(orb.x, orb.y, theme.shapes[0], {
          startRadius: orb.r * 0.6,
          maxRadius: orb.r * 2.4,
          life: 0.28,
          lineWidth: 2.4,
        });
      }
    }

    if (step.landed) {
      squashX = 1.22;
      squashY = 0.78;
      ctx.audio.playBounce(0.35);
    }

    if (step.checkpointId && activeCheckpoint?.id !== step.checkpointId) {
      const cp = chamber.checkpoints.find((c) => c.id === step.checkpointId) ?? null;
      if (cp) {
        activeCheckpoint = cp;
        ctx.audio.playScore(1);
        fx.shockwave(cp.x + PLAYER_W * 0.5, cp.y + PLAYER_H * 0.5, theme.success, {
          startRadius: 6,
          maxRadius: 42,
          life: 0.34,
          lineWidth: 2.2,
        });
        fx.floatText(cp.x + PLAYER_W * 0.5, cp.y - 10, t('CHECKPOINT'), theme.success, {
          size: 11,
          life: 0.7,
          vy: -32,
        });
      }
    }

    if (step.died) {
      deaths += 1;
      respawnTimer = RESPAWN_DELAY;
      deathMarker = {
        x: step.deathX,
        y: step.deathY,
        life: 0.85,
        maxLife: 0.85,
      };
      ctx.audio.playFail();
      fx.shakeScreen(5.5, 0.14);
      fx.burst(step.deathX, step.deathY, theme.danger, 16, {
        speedMin: 70,
        speedMax: 240,
        size: 4,
        life: 0.38,
        shape: 'triangle',
      });
      fx.shockwave(step.deathX, step.deathY, theme.danger, {
        startRadius: 4,
        maxRadius: 38,
        life: 0.24,
        lineWidth: 2.4,
      });
      syncHud();
      return;
    }

    if (step.reachedExit) {
      const time = roundTime(chamberTime);
      const previousBest = saved.chamberBests[chamberIdx];
      saved = recordClear(saved, chamberIdx, time).saved;
      ctx.saveState(saved);

      if (practice || chamberIdx + 1 < CHAMBERS.length) {
        ctx.audio.playLevelUp();
        fx.burst(chamber.exit.x, chamber.exit.y, theme.success, 18, {
          speedMin: 70,
          speedMax: 220,
          size: 4,
          life: 0.45,
          shape: 'square',
        });
        fx.shockwave(chamber.exit.x, chamber.exit.y, theme.success, {
          startRadius: 8,
          maxRadius: 64,
          life: 0.34,
          lineWidth: 2.5,
        });
        if (practice) {
          ctx.onScoreUpdate(time, t('Practice · Chamber {n}', { n: chamberIdx + 1 }));
          ctx.showBest(saved.chamberBests[chamberIdx]);
          showPracticeResult(time, previousBest);
        } else {
          loadChamber(chamberIdx + 1);
        }
      } else {
        completeRun();
      }
    }
  }

  // =========================================================================
  // Canvas 2D Rendering (Dark Slate & Daylight Office calibrated)
  // =========================================================================

  function renderDotGrid(c: CanvasRenderingContext2D): void {
    const spacing = 28;
    const dotAlpha = theme.mode === 'light' ? 0.55 : 0.18;
    c.save();
    c.fillStyle = theme.grid;
    c.globalAlpha = dotAlpha;
    for (let x = PLAY_LEFT + 14; x < PLAY_RIGHT; x += spacing) {
      for (let y = PLAY_TOP + 14; y < PLAY_BOTTOM; y += spacing) {
        c.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    c.restore();
  }

  function renderChamberWatermark(c: CanvasRenderingContext2D): void {
    const numStr = String(chamber.id).padStart(2, '0');
    drawLabel(c, numStr, WORLD_W * 0.5, WORLD_H * 0.5 - 8, {
      color: theme.inkMuted,
      fontSize: 120,
      fontWeight: 800,
      align: 'center',
      baseline: 'middle',
      mono: true,
      alpha: theme.mode === 'light' ? 0.08 : 0.06,
    });
    drawLabel(c, t(chamber.subtitle).toLocaleUpperCase(getLang()), WORLD_W * 0.5, PLAY_TOP + 22, {
      color: theme.inkMuted,
      fontSize: 11,
      fontWeight: 700,
      align: 'center',
      baseline: 'middle',
      mono: true,
      alpha: theme.mode === 'light' ? 0.65 : 0.5,
    });
  }

  function renderPlatforms(c: CanvasRenderingContext2D): void {
    const fill = theme.mode === 'light' ? theme.surfaceAlt : theme.surface;
    const bevel = theme.mode === 'light' ? theme.border : theme.grid;

    for (let i = 0; i < chamber.platforms.length; i++) {
      const p: Rect = chamber.platforms[i];
      const isOuter = i < 4;

      c.save();
      c.fillStyle = fill;
      if (isOuter) {
        c.fillRect(p.x, p.y, p.w, p.h);
      } else {
        drawRoundedRect(c, p.x, p.y, p.w, p.h, 4);
        c.fill();
      }

      // Crisp geometric border
      c.strokeStyle = theme.border;
      c.lineWidth = isOuter ? 1.5 : 1.75;
      if (isOuter) {
        c.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);
      } else {
        drawRoundedRect(c, p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1, 4);
        c.stroke();
      }

      // Inner architectural bevel line
      if (!isOuter && p.w >= 20 && p.h >= 16) {
        c.strokeStyle = bevel;
        c.globalAlpha = theme.mode === 'light' ? 0.7 : 0.45;
        c.lineWidth = 1;
        c.strokeRect(p.x + 4, p.y + 4, p.w - 8, p.h - 8);
      }
      c.restore();
    }
  }

  function renderBoostZones(c: CanvasRenderingContext2D): void {
    const boostColor = theme.shapes[2];
    for (const b of chamber.boosts) {
      renderBoostZone(c, b, boostColor);
    }
  }

  function renderBoostZone(
    c: CanvasRenderingContext2D,
    b: BoostZone,
    color: string
  ): void {
    c.save();
    drawRoundedRect(c, b.x, b.y, b.w, b.h, 6);
    c.fillStyle = color;
    c.globalAlpha = theme.mode === 'light' ? 0.14 : 0.12;
    c.fill();

    c.globalAlpha = theme.mode === 'light' ? 0.55 : 0.4;
    c.strokeStyle = color;
    c.lineWidth = 1.4;
    c.setLineDash([6, 4]);
    c.stroke();
    c.setLineDash([]);

    // Scrolling directional chevrons
    c.beginPath();
    c.rect(b.x + 2, b.y + 2, b.w - 4, b.h - 4);
    c.clip();

    const dir = b.vx >= 0 ? 1 : -1;
    const step = 28;
    const scroll = ((visualTime * 110) % step) * dir;
    const cy = b.y + b.h * 0.5;
    const chevH = Math.min(14, b.h * 0.28);

    c.strokeStyle = color;
    c.lineWidth = 2;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.globalAlpha = theme.mode === 'light' ? 0.78 : 0.62;

    for (let x = b.x - step + scroll; x <= b.x + b.w + step; x += step) {
      c.beginPath();
      c.moveTo(x - dir * 7, cy - chevH);
      c.lineTo(x + dir * 5, cy);
      c.lineTo(x - dir * 7, cy + chevH);
      c.stroke();
    }
    c.restore();
  }

  function renderSpikes(c: CanvasRenderingContext2D): void {
    for (const s of chamber.spikes) {
      renderSpikeStrip(c, s);
    }
  }

  function renderSpikeStrip(c: CanvasRenderingContext2D, s: SpikeStrip): void {
    c.save();
    const isHorizontal = s.dir === 'up' || s.dir === 'down';
    const span = isHorizontal ? s.w : s.h;
    const toothSize = 18;
    const count = Math.max(1, Math.round(span / toothSize));
    const step = span / count;

    c.fillStyle = theme.danger;
    c.strokeStyle = theme.danger;
    c.lineWidth = 1.6;
    c.lineJoin = 'miter';

    for (let i = 0; i < count; i++) {
      c.beginPath();
      if (s.dir === 'up') {
        const x0 = s.x + i * step;
        c.moveTo(x0 + 1, s.y + s.h);
        c.lineTo(x0 + step * 0.5, s.y);
        c.lineTo(x0 + step - 1, s.y + s.h);
      } else if (s.dir === 'down') {
        const x0 = s.x + i * step;
        c.moveTo(x0 + 1, s.y);
        c.lineTo(x0 + step * 0.5, s.y + s.h);
        c.lineTo(x0 + step - 1, s.y);
      } else if (s.dir === 'left') {
        const y0 = s.y + i * step;
        c.moveTo(s.x + s.w, y0 + 1);
        c.lineTo(s.x, y0 + step * 0.5);
        c.lineTo(s.x + s.w, y0 + step - 1);
      } else {
        const y0 = s.y + i * step;
        c.moveTo(s.x, y0 + 1);
        c.lineTo(s.x + s.w, y0 + step * 0.5);
        c.lineTo(s.x, y0 + step - 1);
      }
      c.closePath();

      c.globalAlpha = theme.mode === 'light' ? 0.32 : 0.28;
      c.fill();
      c.globalAlpha = 0.95;
      c.stroke();
    }
    c.restore();
  }

  function renderLasers(c: CanvasRenderingContext2D): void {
    for (const laser of chamber.lasers) {
      renderLaserBarrier(c, laser);
    }
  }

  function renderLaserBarrier(c: CanvasRenderingContext2D, laser: LaserBarrier): void {
    const ev = evaluateLaser(laser, chamberTime);
    c.save();

    if (ev.active) {
      // Outer high-contrast ribbon
      c.strokeStyle = theme.danger;
      c.globalAlpha = theme.mode === 'light' ? 0.28 : 0.26;
      c.lineWidth = 10;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(ev.x1, ev.y1);
      c.lineTo(ev.x2, ev.y2);
      c.stroke();

      // Core beam
      c.globalAlpha = 0.98;
      c.strokeStyle = theme.danger;
      c.lineWidth = 3.2;
      c.beginPath();
      c.moveTo(ev.x1, ev.y1);
      c.lineTo(ev.x2, ev.y2);
      c.stroke();

      // Inner bright core
      c.strokeStyle = theme.warning;
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(ev.x1, ev.y1);
      c.lineTo(ev.x2, ev.y2);
      c.stroke();
    } else if (ev.warning) {
      // Telegraph dashed beam before activating
      c.strokeStyle = theme.warning;
      c.globalAlpha = 0.85;
      c.lineWidth = 2;
      c.setLineDash([6, 5]);
      c.beginPath();
      c.moveTo(ev.x1, ev.y1);
      c.lineTo(ev.x2, ev.y2);
      c.stroke();
      c.setLineDash([]);
    } else {
      // Dormant guide line
      c.strokeStyle = theme.inkMuted;
      c.globalAlpha = 0.2;
      c.lineWidth = 1;
      c.setLineDash([3, 6]);
      c.beginPath();
      c.moveTo(ev.x1, ev.y1);
      c.lineTo(ev.x2, ev.y2);
      c.stroke();
      c.setLineDash([]);
    }

    // Emitter caps
    const capColor = ev.active ? theme.danger : ev.warning ? theme.warning : theme.inkMuted;
    c.globalAlpha = 1;
    for (const [ex, ey] of [
      [ev.x1, ev.y1],
      [ev.x2, ev.y2],
    ]) {
      c.fillStyle = theme.surface;
      c.strokeStyle = capColor;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(ex, ey, 5.5, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    c.restore();
  }

  function renderFlipOrbs(c: CanvasRenderingContext2D): void {
    for (const orb of chamber.orbs) {
      renderFlipOrb(c, orb);
    }
  }

  function renderFlipOrb(c: CanvasRenderingContext2D, orb: FlipOrb): void {
    const used = player.usedOrbIds.has(orb.id);
    const pulse = orbPulseTimers.get(orb.id) ?? 0;
    const color = used ? theme.inkMuted : theme.shapes[0];
    const scale = 1 + pulse * 0.45;

    c.save();
    c.translate(orb.x, orb.y);
    c.scale(scale, scale);

    // Outer rotating dashed ring
    c.save();
    c.rotate(visualTime * 1.6);
    c.strokeStyle = color;
    c.globalAlpha = used ? 0.35 : 0.85;
    c.lineWidth = 2;
    c.setLineDash([6, 5]);
    c.beginPath();
    c.arc(0, 0, orb.r, 0, Math.PI * 2);
    c.stroke();
    c.restore();

    // Soft interior disc
    c.fillStyle = color;
    c.globalAlpha = used ? 0.08 : theme.mode === 'light' ? 0.18 : 0.2;
    c.beginPath();
    c.arc(0, 0, orb.r - 3, 0, Math.PI * 2);
    c.fill();

    // Inner double-arrow / diamond flip glyph
    c.globalAlpha = used ? 0.4 : 1;
    c.strokeStyle = color;
    c.lineWidth = 2.2;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    // Up chevron
    c.moveTo(-5, -2);
    c.lineTo(0, -8);
    c.lineTo(5, -2);
    // Down chevron
    c.moveTo(-5, 2);
    c.lineTo(0, 8);
    c.lineTo(5, 2);
    c.stroke();

    c.restore();
  }

  function renderCheckpoints(c: CanvasRenderingContext2D): void {
    for (const cp of chamber.checkpoints) {
      const isActive = activeCheckpoint?.id === cp.id;
      const cx = cp.x + PLAYER_W * 0.5;
      const cy = cp.y + PLAYER_H * 0.5;
      const color = isActive ? theme.success : theme.inkMuted;

      c.save();
      c.translate(cx, cy);

      if (isActive) {
        const ringR = 16 + Math.sin(visualTime * 5) * 2.5;
        c.strokeStyle = theme.success;
        c.globalAlpha = 0.35;
        c.lineWidth = 1.6;
        c.beginPath();
        c.arc(0, 0, ringR, 0, Math.PI * 2);
        c.stroke();
      }

      // Vertical beacon diamond
      c.globalAlpha = isActive ? 0.26 : 0.12;
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0, -13);
      c.lineTo(10, 0);
      c.lineTo(0, 13);
      c.lineTo(-10, 0);
      c.closePath();
      c.fill();

      c.globalAlpha = isActive ? 1 : 0.72;
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.stroke();

      c.fillStyle = color;
      c.beginPath();
      c.arc(0, 0, 3, 0, Math.PI * 2);
      c.fill();

      c.restore();
    }
  }

  function renderExitPortal(c: CanvasRenderingContext2D): void {
    const { x, y, r } = chamber.exit;
    c.save();
    c.translate(x, y);

    // Outer halo ring
    const breathe = 1 + Math.sin(visualTime * 4) * 0.06;
    c.strokeStyle = theme.success;
    c.globalAlpha = theme.mode === 'light' ? 0.32 : 0.28;
    c.lineWidth = 4;
    c.beginPath();
    c.arc(0, 0, r * breathe, 0, Math.PI * 2);
    c.stroke();

    // Rotating outer dashed ring
    c.save();
    c.rotate(visualTime * 2.2);
    c.strokeStyle = theme.success;
    c.globalAlpha = 0.95;
    c.lineWidth = 2.4;
    c.setLineDash([8, 6]);
    c.beginPath();
    c.arc(0, 0, r * 0.86, 0, Math.PI * 2);
    c.stroke();
    c.restore();

    // Counter-rotating inner diamond
    c.save();
    c.rotate(-visualTime * 2.8);
    const d = r * 0.48;
    c.fillStyle = theme.success;
    c.globalAlpha = theme.mode === 'light' ? 0.28 : 0.3;
    c.beginPath();
    c.moveTo(0, -d);
    c.lineTo(d, 0);
    c.lineTo(0, d);
    c.lineTo(-d, 0);
    c.closePath();
    c.fill();
    c.globalAlpha = 1;
    c.strokeStyle = theme.accent;
    c.lineWidth = 1.8;
    c.stroke();
    c.restore();

    c.restore();
  }

  function renderGhost(c: CanvasRenderingContext2D): void {
    if (practice || saved.ghost.length === 0 || !runStarted) return;
    const pos = sampleGhostPosition(saved.ghost, runTime, chamberIdx);
    if (!pos) return;

    c.save();
    c.globalAlpha = 0.28;
    c.fillStyle = theme.accent;
    drawRoundedRect(c, pos.x, pos.y, PLAYER_W, PLAYER_H, 5);
    c.fill();

    c.strokeStyle = theme.ink;
    c.lineWidth = 1.6;
    c.setLineDash([3, 3]);
    c.stroke();
    c.setLineDash([]);

    drawLabel(c, t('PB'), pos.x + PLAYER_W * 0.5, pos.y - 6, {
      color: theme.ink,
      fontSize: 9,
      fontWeight: 800,
      align: 'center',
      baseline: 'bottom',
      mono: true,
      alpha: 0.9,
    });
    c.restore();
  }

  function renderDeathMarker(c: CanvasRenderingContext2D): void {
    if (!deathMarker) return;
    const t = Math.max(0, deathMarker.life / deathMarker.maxLife);
    c.save();
    c.translate(deathMarker.x, deathMarker.y);
    c.globalAlpha = t * 0.85;
    c.strokeStyle = theme.danger;
    c.lineWidth = 2.2;
    c.lineCap = 'round';

    const r = 7 + (1 - t) * 4;
    c.beginPath();
    c.moveTo(-r, -r);
    c.lineTo(r, r);
    c.moveTo(r, -r);
    c.lineTo(-r, r);
    c.stroke();

    c.lineWidth = 1.3;
    c.beginPath();
    c.arc(0, 0, r + 4, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }

  function renderPlayer(c: CanvasRenderingContext2D): void {
    // Motion ribbon trail
    if (trail.length > 1) {
      c.save();
      for (let i = 0; i < trail.length; i++) {
        const pt = trail[i];
        const a = Math.max(0, pt.life / 0.18) * 0.26;
        const size = 4 + (i / trail.length) * 6;
        c.fillStyle = theme.accent;
        c.globalAlpha = a;
        c.fillRect(pt.x - size * 0.5, pt.y - size * 0.5, size, size);
      }
      c.restore();
    }

    // Hide body during 0.15s death-shatter pause
    if (respawnTimer > 0) return;

    const cx = player.x + PLAYER_W * 0.5;
    const cy = player.y + PLAYER_H * 0.5;

    c.save();
    c.translate(cx, cy);
    c.scale(squashX, squashY);

    // Body
    drawRoundedRect(c, -PLAYER_W * 0.5, -PLAYER_H * 0.5, PLAYER_W, PLAYER_H, 5);
    c.fillStyle = theme.accent;
    c.fill();

    // Crisp outer rim for Daylight Office & Dark Slate legibility
    c.strokeStyle = theme.ink;
    c.lineWidth = 1.8;
    c.stroke();

    // Gravity direction chevron inside runner
    const dir = player.gDir;
    c.strokeStyle = theme.canvasBg;
    c.lineWidth = 2.4;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(-5, -dir * 2);
    c.lineTo(0, dir * 4);
    c.lineTo(5, -dir * 2);
    c.stroke();

    // Subtle facing visor dot
    c.fillStyle = theme.canvasBg;
    c.beginPath();
    c.arc(player.facing * 5.5, -dir * 5.5, 1.8, 0, Math.PI * 2);
    c.fill();

    c.restore();
  }

  function render(): void {
    const { ctx: c, width, height } = surface;

    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    c.save();
    c.translate(view.offsetX, view.offsetY);
    c.scale(view.scale, view.scale);
    fx.shake.apply(c);

    // Playfield background subtle contrast plate
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, WORLD_W, WORLD_H);

    renderDotGrid(c);
    renderChamberWatermark(c);
    renderBoostZones(c);
    renderPlatforms(c);
    renderSpikes(c);
    renderLasers(c);
    renderCheckpoints(c);
    renderFlipOrbs(c);
    renderExitPortal(c);
    renderGhost(c);
    renderDeathMarker(c);
    renderPlayer(c);
    fx.render(c);

    // Subtle chamber transition pulse border
    if (transitionFlash > 0) {
      c.save();
      c.strokeStyle = theme.accent;
      c.globalAlpha = (transitionFlash / CHAMBER_TRANSITION_FLASH) * 0.55;
      c.lineWidth = 4;
      c.strokeRect(
        PLAY_LEFT + 2,
        PLAY_TOP + 2,
        PLAY_RIGHT - PLAY_LEFT - 4,
        PLAY_BOTTOM - PLAY_TOP - 4
      );
      c.restore();
    }

    c.restore();
  }

  // =========================================================================
  // Game Loop & Instance Contract
  // =========================================================================

  computeViewport();
  loadChamber(0);

  const loop = createGameLoop((dt) => {
    if (destroyed || shellPaused || closeConfirm || chooser) return;
    update(dt);
    render();
  });

  loop.start();
  render();

  return {
    pause() {
      if (shellPaused) return;
      shellPaused = true;
      keysDown.clear();
      pendingFlipPress = false;
      loop.stop();
    },
    resume() {
      if (!shellPaused || destroyed) return;
      shellPaused = false;
      loop.start();
    },
    restart() {
      if (destroyed) return;
      requestRestart();
      if (!shellPaused && !loop.isRunning()) {
        loop.start();
      }
      render();
    },
    losesRun: (action) => action === 'leave' && runAtStake(),
    onEscape() {
      if (chooser) {
        closeChooser();
        return true;
      }
      if (!closeConfirm) return false;
      closeConfirm();
      closeConfirm = null;
      return true;
    },
    resize(w, h) {
      surface.resize(w, h);
      computeViewport();
      render();
    },
    onThemeChange(next) {
      theme = next;
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      loop.stop();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      surface.canvas.removeEventListener('pointerdown', onCanvasPointerDown);
      hudBar.remove();
      hintEl.remove();
      touchPad.remove();
      finishOverlay.remove();
      closeConfirm?.();
      chooser?.remove();
      surface.destroy();
    },
  };
}
