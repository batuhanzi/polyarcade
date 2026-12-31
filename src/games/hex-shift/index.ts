import { createHiDPICanvas, drawLabel, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import { isSidewaysPhone, isTouch } from '../../core/viewport';
import { formatInteger } from '../../core/i18n';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import {
  HEX_CELL_COUNT,
  HEX_CELLS,
  HEX_DIRS,
  axialToPixel,
  createInitialBoard,
  createRng,
  createUndoSnapshot,
  directionFromVector,
  getMaxTile,
  hasAnyValidMove,
  isValidBoard,
  randomRngState,
  readRngState,
  restoreUndoSnapshot,
  slideBoard,
  spawnRandomTile,
  type HexDir,
  type MergeEvent,
  type SlideAnimation,
  type UndoSnapshot,
} from './hex-logic';
import './style.css';
import { t } from './tr';

interface SavedHexState {
  version: 1;
  board: number[];
  score: number;
  moves: number;
  reached2048: boolean;
  undoSnapshot: UndoSnapshot | null;
  /** Missing in older saves, which then get a new one */
  rng: number;
}

type ModalMode = 'none' | 'win2048' | 'gameover' | 'confirm-restart';

interface ActiveSlide {
  elapsed: number;
  duration: number;
  animations: SlideAnimation[];
  merges: MergeEvent[];
  mergePopElapsed: number;
  spawnedIdx: number;
  spawnValue: number;
  spawnDelay: number;
  spawnElapsed: number;
}

interface ActiveBump {
  dir: HexDir;
  elapsed: number;
  duration: number;
}

interface BoardMetrics {
  cx: number;
  cy: number;
  hexR: number;
  chevronDist: number;
  chevronR: number;
}

const SLIDE_DURATION = 0.13;
const MERGE_POP_DURATION = 0.13;
const SPAWN_DURATION = 0.1;
const SPAWN_DELAY = 0.065;
const BUMP_DURATION = 0.095;
const CHEVRON_FLASH_DURATION = 0.15;

const SAFE_TOP = 64;
const SAFE_BOTTOM = 44;
const SAFE_SIDE = 24;

const KEY_TO_DIR: Readonly<Record<string, HexDir>> = {
  KeyQ: 'Q',
  KeyW: 'W',
  KeyE: 'E',
  KeyA: 'A',
  KeyS: 'S',
  KeyD: 'D',
};

function easeOutCubic(t: number): number {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u;
}

function easeOutBack(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function getTileTier(value: number): number {
  if (value <= 2) return 0;
  return Math.max(0, Math.round(Math.log2(value)) - 1);
}

function getTileColor(value: number, theme: ThemePalette): string {
  if (value === 2048) return theme.warning;
  const tier = getTileTier(value);
  return theme.shapes[tier % theme.shapes.length];
}

function traceFlatTopHex(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number
): void {
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i;
    const vx = x + radius * Math.cos(angle);
    const vy = y + radius * Math.sin(angle);
    if (i === 0) c.moveTo(vx, vy);
    else c.lineTo(vx, vy);
  }
  c.closePath();
}

function sanitizeSavedState(raw: unknown): SavedHexState | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<SavedHexState>;
  if (obj.version !== 1) return null;
  if (!isValidBoard(obj.board)) return null;

  // Ensure the saved board actually has at least one tile
  let hasTile = false;
  for (let i = 0; i < HEX_CELL_COUNT; i++) {
    if (obj.board[i] > 0) {
      hasTile = true;
      break;
    }
  }
  if (!hasTile) return null;

  const score =
    typeof obj.score === 'number' && Number.isFinite(obj.score) && obj.score >= 0
      ? Math.floor(obj.score)
      : 0;
  const moves =
    typeof obj.moves === 'number' && Number.isFinite(obj.moves) && obj.moves >= 0
      ? Math.floor(obj.moves)
      : 0;
  const reached2048 = Boolean(obj.reached2048);

  let undoSnapshot: UndoSnapshot | null = null;
  if (
    obj.undoSnapshot &&
    typeof obj.undoSnapshot === 'object' &&
    isValidBoard(obj.undoSnapshot.board) &&
    typeof obj.undoSnapshot.score === 'number' &&
    Number.isFinite(obj.undoSnapshot.score) &&
    obj.undoSnapshot.score >= 0 &&
    typeof obj.undoSnapshot.moves === 'number' &&
    Number.isFinite(obj.undoSnapshot.moves) &&
    obj.undoSnapshot.moves >= 0
  ) {
    undoSnapshot = {
      board: [...obj.undoSnapshot.board],
      score: Math.floor(obj.undoSnapshot.score),
      moves: Math.floor(obj.undoSnapshot.moves),
      rng: readRngState(obj.undoSnapshot.rng),
    };
  }

  return {
    version: 1,
    board: [...obj.board],
    score,
    moves,
    reached2048,
    undoSnapshot,
    rng: readRngState(obj.rng),
  };
}

export function createGame(ctx: GameContext): GameInstance {
  let theme: ThemePalette = ctx.getTheme();
  const fx = new FxSystem();

  // Root DOM layout
  const root = document.createElement('div');
  root.className = 'hs-root';

  const canvasHost = document.createElement('div');
  canvasHost.className = 'hs-canvas-host';
  root.appendChild(canvasHost);

  // Floating top HUD pills
  const hudTop = document.createElement('div');
  hudTop.className = 'hs-hud-top';

  const statsPill = document.createElement('div');
  statsPill.className = 'hs-pill';
  statsPill.addEventListener('pointerdown', (e) => e.stopPropagation());

  const maxStat = document.createElement('span');
  maxStat.className = 'hs-stat';
  const maxDot = document.createElement('span');
  maxDot.className = 'hs-tile-dot';
  const maxLabel = document.createElement('span');
  maxLabel.textContent = t('Max');
  const maxValEl = document.createElement('span');
  maxValEl.className = 'hs-stat-val';
  maxStat.append(maxDot, maxLabel, maxValEl);

  const divider = document.createElement('span');
  divider.className = 'hs-divider';

  const movesStat = document.createElement('span');
  movesStat.className = 'hs-stat';
  const movesLabel = document.createElement('span');
  movesLabel.textContent = t('Moves');
  const movesValEl = document.createElement('span');
  movesValEl.className = 'hs-stat-val';
  movesStat.append(movesLabel, movesValEl);

  statsPill.append(maxStat, divider, movesStat);

  const controlsPill = document.createElement('div');
  controlsPill.className = 'hs-pill';
  controlsPill.addEventListener('pointerdown', (e) => e.stopPropagation());

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'hs-undo-btn';
  undoBtn.innerHTML = `${t('Undo')} <kbd class="arcade-kbd">Z</kbd>`;
  controlsPill.appendChild(undoBtn);

  hudTop.append(statsPill, controlsPill);
  root.appendChild(hudTop);

  // Fading onboarding hint
  const hintEl = document.createElement('div');
  hintEl.className = 'hs-hint';
  hintEl.textContent = isTouch()
    ? t('Swipe or tap an arrow to slide · Merge to 2048')
    : t('Slide with Q W E / A S D, drag, or click outer chevrons · Merge to 2048');
  root.appendChild(hintEl);

  // Modal overlay (reuses shared .arcade-overlay / .arcade-modal classes)
  const overlayEl = document.createElement('div');
  overlayEl.className = 'arcade-overlay';
  overlayEl.style.display = 'none';
  overlayEl.addEventListener('pointerdown', (e) => e.stopPropagation());

  const modalEl = document.createElement('div');
  modalEl.className = 'arcade-modal';
  overlayEl.appendChild(modalEl);
  root.appendChild(overlayEl);

  ctx.container.appendChild(root);
  const surface = createHiDPICanvas(canvasHost);

  // Game state
  let board: number[] = [];
  let score = 0;
  let moves = 0;
  let reached2048 = false;
  let undoSnapshot: UndoSnapshot | null = null;
  let rngState = randomRngState();
  let isNewBestModal = false;

  let shellPaused = false;
  let activeModal: ModalMode = 'none';
  /** Modal to return to if the player cancels the restart prompt */
  let modalBeforeConfirm: ModalMode = 'none';
  let activeSlide: ActiveSlide | null = null;
  let activeBump: ActiveBump | null = null;
  let initialSpawnTimer = 0;
  let initialSpawnIndices: number[] = [];

  let hoveredDir: HexDir | null = null;
  let swipePreviewDir: HexDir | null = null;
  let flashDir: HexDir | null = null;
  let flashTimer = 0;

  // Pointer drag state
  let pointerId: number | null = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragConsumed = false;

  let metrics: BoardMetrics = computeMetrics(surface.width, surface.height);

  function computeMetrics(w: number, h: number): BoardMetrics {
    const availW = Math.max(120, w - SAFE_SIDE * 2);
    const sideways = isSidewaysPhone();
    const safeTop = sideways ? 4 : SAFE_TOP;
    const availH = Math.max(120, h - safeTop - (sideways ? 4 : SAFE_BOTTOM));
    const hexR = Math.max(18, Math.min(availW / 9.6, availH / 10.9, 52));
    const chevronDist = hexR * 4.78;
    const chevronR = Math.max(18, hexR * 0.57);
    const cx = w * 0.5;
    const cy = safeTop + availH * 0.5;
    return { cx, cy, hexR, chevronDist, chevronR };
  }

  function cellCenter(idx: number): { x: number; y: number } {
    const cell = HEX_CELLS[idx];
    const p = axialToPixel(cell.q, cell.r, metrics.hexR);
    return { x: metrics.cx + p.x, y: metrics.cy + p.y };
  }

  function chevronCenter(dir: HexDir): { x: number; y: number } {
    const vec = HEX_DIRS.find((d) => d.dir === dir)!;
    return {
      x: metrics.cx + vec.ux * metrics.chevronDist,
      y: metrics.cy + vec.uy * metrics.chevronDist,
    };
  }

  function hitTestChevron(px: number, py: number): HexDir | null {
    const hitR = metrics.chevronR * 1.15;
    const hitR2 = hitR * hitR;
    for (const vec of HEX_DIRS) {
      const cx = metrics.cx + vec.ux * metrics.chevronDist;
      const cy = metrics.cy + vec.uy * metrics.chevronDist;
      const dx = px - cx;
      const dy = py - cy;
      if (dx * dx + dy * dy <= hitR2) {
        return vec.dir;
      }
    }
    return null;
  }

  function persistState(): void {
    const payload: SavedHexState = {
      version: 1,
      board: [...board],
      score,
      moves,
      reached2048,
      undoSnapshot,
      rng: rngState,
    };
    ctx.saveState(payload);
  }

  function syncHud(): void {
    const maxTile = getMaxTile(board);
    maxValEl.textContent = String(maxTile);
    maxDot.style.background = getTileColor(Math.max(2, maxTile), theme);
    movesValEl.textContent = String(moves);
    undoBtn.disabled = undoSnapshot === null || !canUndoNow();
    ctx.onScoreUpdate(score, t('Max {n}', { n: maxTile }));

    if (moves > 0) {
      hintEl.classList.add('hs-hint--hidden');
    } else {
      hintEl.classList.remove('hs-hint--hidden');
    }
  }

  function canUndoNow(): boolean {
    return activeModal === 'none' || activeModal === 'gameover';
  }

  function setModal(mode: ModalMode): void {
    activeModal = mode;
    if (mode === 'none') {
      overlayEl.style.display = 'none';
      modalEl.innerHTML = '';
      syncHud();
      return;
    }

    const maxTile = getMaxTile(board);
    overlayEl.style.display = 'flex';

    if (mode === 'win2048') {
      modalEl.innerHTML = `
        <div class="arcade-badge-best">${t('2048 Reached')}</div>
        <h2>${t('Hex Shift Mastery')}</h2>
        <p>${t('You forged the {n} hex tile! Keep pushing into Endless mode or start a fresh honeycomb.', { n: '<strong>2048</strong>' })}</p>
        <div class="hs-modal-stats">
          <div class="hs-modal-stat">
            <span class="hs-modal-stat-label">${t('Score')}</span>
            <span class="hs-modal-stat-val">${formatInteger(score)}</span>
          </div>
          <div class="hs-modal-stat">
            <span class="hs-modal-stat-label">${t('Max Tile')}</span>
            <span class="hs-modal-stat-val">${maxTile}</span>
          </div>
          <div class="hs-modal-stat">
            <span class="hs-modal-stat-label">${t('Moves')}</span>
            <span class="hs-modal-stat-val">${moves}</span>
          </div>
        </div>
        <div class="arcade-modal-actions">
          <button type="button" class="arcade-btn arcade-btn-primary" data-action="continue">${t('Continue Endless')}</button>
          <button type="button" class="arcade-btn" data-action="restart">${t('New Game')}</button>
        </div>
      `;
    } else if (mode === 'confirm-restart') {
      modalEl.innerHTML = `
        <h2>${t('Start a new game?')}</h2>
        <p>${t(
          moves === 1
            ? 'Your current game ({score} points, {n} move) will be lost.'
            : 'Your current game ({score} points, {n} moves) will be lost.',
          { score: formatInteger(score), n: moves }
        )}</p>
        <div class="arcade-modal-actions">
          <button type="button" class="arcade-btn arcade-btn-primary" data-action="cancel">${t('Keep Playing')}</button>
          <button type="button" class="arcade-btn arcade-btn-danger" data-action="restart">${t('New Game')}</button>
        </div>
      `;
    } else {
      const bestBadge = isNewBestModal
        ? `<div class="arcade-badge-best">${t('New Personal Best')}</div>`
        : '';
      const undoAction =
        undoSnapshot !== null
          ? `<button type="button" class="arcade-btn" data-action="undo">${t('Undo Last Move')}</button>`
          : '';
      modalEl.innerHTML = `
        ${bestBadge}
        <h2>${t('No Moves Left')}</h2>
        <p>${t('The honeycomb is locked. Review your final run, undo the last slide, or deal a fresh grid.')}</p>
        <div class="hs-modal-stats">
          <div class="hs-modal-stat">
            <span class="hs-modal-stat-label">${t('Score')}</span>
            <span class="hs-modal-stat-val">${formatInteger(score)}</span>
          </div>
          <div class="hs-modal-stat">
            <span class="hs-modal-stat-label">${t('Max Tile')}</span>
            <span class="hs-modal-stat-val">${maxTile}</span>
          </div>
          <div class="hs-modal-stat">
            <span class="hs-modal-stat-label">${t('Moves')}</span>
            <span class="hs-modal-stat-val">${moves}</span>
          </div>
        </div>
        <div class="arcade-modal-actions">
          ${undoAction}
          <button type="button" class="arcade-btn arcade-btn-primary" data-action="restart">${t('Play Again')}</button>
        </div>
      `;
    }

    modalEl.querySelectorAll<HTMLButtonElement>('button[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        if (action === 'continue') {
          ctx.audio.playClick();
          setModal('none');
          // The board can already be locked when the 2048 tile appears
          if (!hasAnyValidMove(board)) endGame();
        } else if (action === 'cancel') {
          ctx.audio.playClick();
          setModal(modalBeforeConfirm);
        } else if (action === 'undo') {
          performUndo();
        } else if (action === 'restart') {
          ctx.audio.playClick();
          resetFreshGame(true);
        }
      });
    });

    syncHud();
  }

  function initFromSavedOrFresh(): void {
    const saved = sanitizeSavedState(ctx.loadState<SavedHexState | null>(null));
    if (saved) {
      board = saved.board;
      score = saved.score;
      moves = saved.moves;
      reached2048 = saved.reached2048;
      undoSnapshot = saved.undoSnapshot;
      rngState = saved.rng;
      initialSpawnIndices = [];
      initialSpawnTimer = 0;
      activeSlide = null;
      activeBump = null;
      fx.clear();

      if (!hasAnyValidMove(board)) {
        showGameOver();
      } else {
        setModal('none');
      }
      syncHud();
      return;
    }

    resetFreshGame(false);
  }

  /** Only when the run ends or the player leaves it: points that are undone must not count */
  function submitRun(): void {
    if (score > 0) ctx.submitScore(score);
  }

  function resetFreshGame(clearPersisted: boolean): void {
    submitRun();
    if (clearPersisted) {
      ctx.clearState();
    }
    const init = createInitialBoard();
    board = init.board;
    score = 0;
    moves = 0;
    reached2048 = false;
    undoSnapshot = null;
    rngState = randomRngState();
    isNewBestModal = false;
    activeSlide = null;
    activeBump = null;
    initialSpawnIndices = init.spawnedIndices;
    initialSpawnTimer = SPAWN_DURATION;
    fx.clear();
    setModal('none');
    persistState();
    syncHud();
  }

  function completePendingAnimation(): void {
    activeSlide = null;
    initialSpawnTimer = 0;
    initialSpawnIndices = [];
  }

  function attemptSlide(dir: HexDir): void {
    if (shellPaused || activeModal !== 'none') return;

    // Snap any in-flight slide so rapid inputs feel instant and lossless
    if (activeSlide) {
      completePendingAnimation();
    }

    flashDir = dir;
    flashTimer = CHEVRON_FLASH_DURATION;

    const result = slideBoard(board, dir);
    if (!result.moved) {
      activeBump = { dir, elapsed: 0, duration: BUMP_DURATION };
      ctx.audio.playHit();
      return;
    }

    // Save 1-step undo snapshot strictly before mutating state
    undoSnapshot = createUndoSnapshot(board, score, moves, rngState);

    score += result.scoreDelta;
    moves += 1;

    // Spawn 1 new tile strictly because moved === true
    const rng = createRng(rngState);
    const spawned = spawnRandomTile(result.board, rng.next);
    rngState = rng.state();
    board = spawned.board;

    activeSlide = {
      elapsed: 0,
      duration: SLIDE_DURATION,
      animations: result.animations,
      merges: result.merges,
      mergePopElapsed: 0,
      spawnedIdx: spawned.spawnedIdx,
      spawnValue: spawned.value,
      spawnDelay: SPAWN_DELAY,
      spawnElapsed: 0,
    };

    // Audio & FX feedback
    if (result.merges.length > 0) {
      let maxMergeVal = 0;
      for (const m of result.merges) {
        if (m.value > maxMergeVal) maxMergeVal = m.value;
        const pos = cellCenter(m.idx);
        const col = getTileColor(m.value, theme);
        const burstCount = m.value >= 128 ? 14 : m.value >= 16 ? 8 : 5;
        fx.burst(pos.x, pos.y, col, burstCount, {
          speedMin: 40,
          speedMax: m.value >= 128 ? 180 : 120,
          size: m.value >= 128 ? 4.5 : 3.2,
          life: 0.36,
          shape: 'triangle',
        });
        if (m.value >= 128) {
          fx.shockwave(pos.x, pos.y, col, {
            startRadius: metrics.hexR * 0.55,
            maxRadius: metrics.hexR * 1.9,
            life: 0.32,
            lineWidth: 2.5,
          });
        }
        fx.floatText(pos.x, pos.y - metrics.hexR * 0.35, `+${m.value}`, col, {
          size: m.value >= 64 ? 16 : 13,
          life: 0.58,
          vy: -42,
        });
      }
      const tier = Math.min(8, getTileTier(maxMergeVal));
      ctx.audio.playMerge(tier);
      if (maxMergeVal >= 256) {
        fx.shakeScreen(Math.min(5, 2 + tier * 0.35), 0.14);
      }
    } else {
      ctx.audio.playClick();
    }

    persistState();
    syncHud();

    // Check 2048 celebration milestone (once per run)
    const maxTile = getMaxTile(board);
    if (!reached2048 && maxTile >= 2048) {
      reached2048 = true;
      ctx.audio.playWin();
      fx.burst(metrics.cx, metrics.cy, theme.warning, 26, {
        speedMin: 80,
        speedMax: 260,
        size: 5,
        life: 0.65,
        shape: 'triangle',
      });
      persistState();
      setModal('win2048');
      return;
    }

    // Check Game Over
    if (!hasAnyValidMove(board)) endGame();
  }

  function endGame(): void {
    ctx.audio.playFail();
    showGameOver();
  }

  /** The card still offers Undo, so it only compares the score; leaving the card submits it */
  function showGameOver(): void {
    isNewBestModal = score > (ctx.getBest() ?? 0);
    setModal('gameover');
  }

  function performUndo(): void {
    if (shellPaused || undoSnapshot === null || !canUndoNow()) return;
    const restored = restoreUndoSnapshot(undoSnapshot);
    board = restored.board;
    score = restored.score;
    moves = restored.moves;
    rngState = restored.rng;
    undoSnapshot = null;
    activeSlide = null;
    activeBump = null;
    ctx.audio.playBounce(0.6);
    if (activeModal === 'gameover') {
      setModal('none');
    }
    persistState();
    syncHud();
  }

  // Event listeners
  const onUndoClick = (): void => {
    undoBtn.blur();
    performUndo();
  };
  undoBtn.addEventListener('click', onUndoClick);

  const onKeyDown = (e: KeyboardEvent): void => {
    if (shellPaused) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.code === 'KeyZ') {
      if (undoSnapshot !== null && canUndoNow()) {
        e.preventDefault();
        performUndo();
      }
      return;
    }

    const dir = KEY_TO_DIR[e.code];
    if (dir && activeModal === 'none') {
      e.preventDefault();
      if (!e.repeat) attemptSlide(dir);
    }
  };
  window.addEventListener('keydown', onKeyDown);

  const onPointerDown = (e: PointerEvent): void => {
    if (shellPaused || activeModal !== 'none') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const pos = getPointerPos(surface.canvas, e);
    const chevron = hitTestChevron(pos.x, pos.y);
    if (chevron) {
      attemptSlide(chevron);
      return;
    }

    pointerId = e.pointerId;
    dragStartX = pos.x;
    dragStartY = pos.y;
    dragConsumed = false;
    swipePreviewDir = null;
    try {
      surface.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without capture support
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    const pos = getPointerPos(surface.canvas, e);

    if (pointerId === e.pointerId && !dragConsumed) {
      const dx = pos.x - dragStartX;
      const dy = pos.y - dragStartY;
      swipePreviewDir = directionFromVector(dx, dy, 16);
      const triggerDir = directionFromVector(dx, dy, 34);
      if (triggerDir) {
        dragConsumed = true;
        swipePreviewDir = null;
        attemptSlide(triggerDir);
      }
      return;
    }

    if (shellPaused || activeModal !== 'none') {
      hoveredDir = null;
      surface.canvas.style.cursor = 'default';
      return;
    }

    hoveredDir = hitTestChevron(pos.x, pos.y);
    surface.canvas.style.cursor = hoveredDir ? 'pointer' : 'grab';
  };

  const onPointerUp = (e: PointerEvent): void => {
    if (pointerId !== e.pointerId) return;
    const pos = getPointerPos(surface.canvas, e);
    if (!dragConsumed) {
      const dir = directionFromVector(pos.x - dragStartX, pos.y - dragStartY, 22);
      if (dir) {
        attemptSlide(dir);
      }
    }
    pointerId = null;
    dragConsumed = false;
    swipePreviewDir = null;
    try {
      if (surface.canvas.hasPointerCapture(e.pointerId)) {
        surface.canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const onPointerLeave = (): void => {
    hoveredDir = null;
    if (pointerId === null) {
      surface.canvas.style.cursor = 'default';
    }
  };

  surface.canvas.addEventListener('pointerdown', onPointerDown);
  surface.canvas.addEventListener('pointermove', onPointerMove);
  surface.canvas.addEventListener('pointerup', onPointerUp);
  surface.canvas.addEventListener('pointercancel', onPointerUp);
  surface.canvas.addEventListener('pointerleave', onPointerLeave);

  // Rendering helpers
  function drawDotGrid(c: CanvasRenderingContext2D, w: number, h: number): void {
    const spacing = 26;
    c.save();
    c.fillStyle = theme.border;
    c.globalAlpha = theme.mode === 'light' ? 0.55 : 0.18;
    const offsetX = (w % spacing) * 0.5;
    const offsetY = (h % spacing) * 0.5;
    for (let x = offsetX; x < w; x += spacing) {
      for (let y = offsetY; y < h; y += spacing) {
        c.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    c.restore();
  }

  function drawFacetedTile(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    value: number,
    scale = 1
  ): void {
    if (value <= 0 || scale <= 0.02) return;
    const r = radius * scale;
    const color = getTileColor(value, theme);
    const isLowTier = value <= 4;
    const isHighTier = value >= 256;
    const isCrownTier = value >= 2048;

    c.save();

    // Base flat-top hexagon
    traceFlatTopHex(c, x, y, r);
    if (isLowTier) {
      c.fillStyle = theme.surface;
      c.fill();
      c.save();
      c.globalAlpha = theme.mode === 'dark' ? 0.22 : 0.14;
      c.fillStyle = color;
      c.fill();
      c.restore();
    } else {
      c.fillStyle = color;
      c.fill();
    }

    // Faceted geometric interior planes (clipped to hex)
    c.save();
    traceFlatTopHex(c, x, y, r);
    c.clip();

    // Upper-left bright geometric facet
    c.beginPath();
    c.moveTo(x - r, y);
    c.lineTo(x - r * 0.5, y - r * 0.866);
    c.lineTo(x + r * 0.5, y - r * 0.866);
    c.lineTo(x, y);
    c.closePath();
    c.fillStyle = isLowTier ? color : theme.canvasBg;
    c.globalAlpha = isLowTier
      ? theme.mode === 'dark'
        ? 0.12
        : 0.08
      : theme.mode === 'dark'
        ? 0.16
        : 0.13;
    c.fill();

    // Lower-right subtle shaded geometric facet
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + r * 0.5, y + r * 0.866);
    c.lineTo(x - r * 0.5, y + r * 0.866);
    c.lineTo(x, y);
    c.closePath();
    c.fillStyle = theme.ink;
    c.globalAlpha = isLowTier ? 0.05 : theme.mode === 'dark' ? 0.12 : 0.1;
    c.fill();
    c.restore();

    // Outer crisp stroke
    traceFlatTopHex(c, x, y, r);
    c.strokeStyle = isLowTier ? color : theme.mode === 'dark' ? theme.canvasBg : theme.ink;
    c.globalAlpha = isLowTier ? 0.9 : 0.22;
    c.lineWidth = isLowTier ? 2 : 1.5;
    c.stroke();

    // High-tier inner geometric ring (256+) & crown facet (2048+)
    if (isHighTier) {
      c.globalAlpha = isCrownTier ? 0.72 : 0.34;
      traceFlatTopHex(c, x, y, r * 0.8);
      c.strokeStyle = theme.canvasBg;
      c.lineWidth = isCrownTier ? 2 : 1.3;
      c.stroke();
    }

    // Crisp tabular-nums value label
    const text = String(value);
    const digits = text.length;
    const fontScale =
      digits <= 2 ? 0.56 : digits === 3 ? 0.45 : digits === 4 ? 0.37 : 0.31;
    const fontSize = Math.max(11, Math.round(r * fontScale));
    const textColor = isLowTier ? theme.ink : theme.canvasBg;

    c.globalAlpha = 1;
    drawLabel(c, text, x, y + 0.5, {
      color: textColor,
      fontSize,
      fontWeight: 800,
      align: 'center',
      baseline: 'middle',
      mono: digits >= 4,
    });

    c.restore();
  }

  function drawChevrons(c: CanvasRenderingContext2D): void {
    const r = metrics.chevronR;
    const touch = isTouch();
    for (const vec of HEX_DIRS) {
      const pos = chevronCenter(vec.dir);
      const isHovered = hoveredDir === vec.dir;
      const isPreview = swipePreviewDir === vec.dir;
      const isFlashing = flashDir === vec.dir && flashTimer > 0;
      const active = isFlashing || isPreview;
      const angle = Math.atan2(vec.uy, vec.ux);

      c.save();
      c.translate(pos.x, pos.y);

      const scale = isFlashing ? 0.92 : isHovered || isPreview ? 1.07 : 1;
      c.scale(scale, scale);

      // Outer flat-top hex button
      traceFlatTopHex(c, 0, 0, r);
      c.fillStyle = active
        ? theme.accent
        : isHovered
          ? theme.surfaceAlt
          : theme.surface;
      c.fill();

      c.strokeStyle =
        active || isHovered ? theme.accent : theme.border;
      c.lineWidth = active || isHovered ? 2 : 1.5;
      c.stroke();

      // Directional chevron arrow pointing outward along the slide axis
      c.save();
      c.rotate(angle);
      const arrowX = touch ? r * 0.12 : r * 0.52;
      const arrowSize = r * (touch ? 0.36 : 0.22);
      c.beginPath();
      c.moveTo(arrowX - arrowSize, -arrowSize);
      c.lineTo(arrowX + arrowSize * 0.45, 0);
      c.lineTo(arrowX - arrowSize, arrowSize);
      c.strokeStyle = active
        ? theme.canvasBg
        : isHovered
          ? theme.accent
          : theme.inkMuted;
      c.lineWidth = 2.2;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.stroke();
      c.restore();

      // Stamped keycap letter (Q W E A S D) slightly offset inward from arrow
      const letterOffset = -r * 0.14;
      drawLabel(
        c,
        touch ? '' : vec.dir,
        vec.ux * letterOffset,
        vec.uy * letterOffset + 0.5,
        {
          color: active ? theme.canvasBg : isHovered ? theme.accent : theme.ink,
          fontSize: Math.max(11, Math.round(r * 0.56)),
          fontWeight: 800,
          align: 'center',
          baseline: 'middle',
        }
      );

      c.restore();
    }
  }

  function render(): void {
    const { ctx: c, width, height } = surface;
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    drawDotGrid(c, width, height);

    c.save();
    fx.shake.apply(c);

    // Subtle directional nudge when a move is blocked
    if (activeBump) {
      const vec = HEX_DIRS.find((d) => d.dir === activeBump!.dir)!;
      const t = activeBump.elapsed / activeBump.duration;
      const bumpOffset = Math.sin(t * Math.PI) * 5;
      c.translate(vec.ux * bumpOffset, vec.uy * bumpOffset);
    }

    // Outer honeycomb backing frame
    c.save();
    const frameR = metrics.hexR * 4.22;
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i + Math.PI / 6;
      const vx = metrics.cx + frameR * Math.cos(a);
      const vy = metrics.cy + frameR * Math.sin(a);
      if (i === 0) c.moveTo(vx, vy);
      else c.lineTo(vx, vy);
    }
    c.closePath();
    c.fillStyle = theme.surface;
    c.globalAlpha = theme.mode === 'dark' ? 0.55 : 0.72;
    c.fill();
    c.globalAlpha = 1;
    c.strokeStyle = theme.border;
    c.lineWidth = 1.5;
    c.stroke();
    c.restore();

    // 19 recessed flat-top hex sockets
    const socketR = metrics.hexR * 0.92;
    for (let i = 0; i < HEX_CELL_COUNT; i++) {
      const pos = cellCenter(i);
      traceFlatTopHex(c, pos.x, pos.y, socketR);
      c.fillStyle = theme.mode === 'dark' ? theme.canvasBg : theme.surfaceAlt;
      c.fill();
      c.strokeStyle = theme.border;
      c.lineWidth = 1.4;
      c.stroke();
    }

    // Tiles
    const tileR = metrics.hexR * 0.89;
    if (activeSlide) {
      const slideT = Math.min(1, activeSlide.elapsed / activeSlide.duration);
      const easedSlide = easeOutCubic(slideT);

      if (slideT < 1) {
        // Draw sliding tiles smoothly from source to destination
        for (const anim of activeSlide.animations) {
          const from = cellCenter(anim.fromIdx);
          const to = cellCenter(anim.toIdx);
          const x = from.x + (to.x - from.x) * easedSlide;
          const y = from.y + (to.y - from.y) * easedSlide;
          drawFacetedTile(c, x, y, tileR, anim.value, 1);
        }
      } else {
        // Slide finished: render settled board with merge-pop scale on merged cells
        const mergedSet = new Set<number>();
        for (const m of activeSlide.merges) {
          mergedSet.add(m.idx);
        }
        const popT = Math.min(1, activeSlide.mergePopElapsed / MERGE_POP_DURATION);
        const popScale = 1 + 0.17 * Math.sin(popT * Math.PI);

        for (let i = 0; i < HEX_CELL_COUNT; i++) {
          const val = board[i];
          if (val <= 0) continue;
          if (i === activeSlide.spawnedIdx) continue;
          const pos = cellCenter(i);
          const scale = mergedSet.has(i) ? popScale : 1;
          drawFacetedTile(c, pos.x, pos.y, tileR, val, scale);
        }
      }

      // Draw distinct 100ms new-tile scale-in animation
      if (activeSlide.spawnedIdx >= 0 && activeSlide.elapsed >= activeSlide.spawnDelay) {
        const spawnT = Math.min(1, activeSlide.spawnElapsed / SPAWN_DURATION);
        const scale = 0.2 + 0.8 * easeOutBack(spawnT);
        const pos = cellCenter(activeSlide.spawnedIdx);
        drawFacetedTile(c, pos.x, pos.y, tileR, activeSlide.spawnValue, scale);
      }
    } else {
      // Steady state (or initial board spawn scale-in)
      const initialSet =
        initialSpawnTimer > 0 ? new Set(initialSpawnIndices) : null;
      const initT =
        initialSpawnTimer > 0
          ? 1 - Math.max(0, initialSpawnTimer / SPAWN_DURATION)
          : 1;
      const initScale = 0.2 + 0.8 * easeOutBack(initT);

      for (let i = 0; i < HEX_CELL_COUNT; i++) {
        const val = board[i];
        if (val <= 0) continue;
        const pos = cellCenter(i);
        const scale = initialSet && initialSet.has(i) ? initScale : 1;
        drawFacetedTile(c, pos.x, pos.y, tileR, val, scale);
      }
    }

    // 6 clickable outer-rim directional chevrons
    drawChevrons(c);

    // FX layer (particles, shockwaves, floating merge scores)
    fx.render(c);

    c.restore();
  }

  function update(dt: number): void {
    const simDt = fx.update(dt);

    if (flashTimer > 0) {
      flashTimer = Math.max(0, flashTimer - simDt);
      if (flashTimer === 0) flashDir = null;
    }

    if (activeBump) {
      activeBump.elapsed += simDt;
      if (activeBump.elapsed >= activeBump.duration) {
        activeBump = null;
      }
    }

    if (initialSpawnTimer > 0) {
      initialSpawnTimer = Math.max(0, initialSpawnTimer - simDt);
      if (initialSpawnTimer === 0) {
        initialSpawnIndices = [];
      }
    }

    if (activeSlide) {
      activeSlide.elapsed += simDt;
      if (activeSlide.elapsed >= activeSlide.duration) {
        activeSlide.mergePopElapsed += simDt;
      }
      if (activeSlide.elapsed >= activeSlide.spawnDelay) {
        activeSlide.spawnElapsed += simDt;
      }

      const slideDone = activeSlide.elapsed >= activeSlide.duration;
      const popDone =
        activeSlide.merges.length === 0 ||
        activeSlide.mergePopElapsed >= MERGE_POP_DURATION;
      const spawnDone =
        activeSlide.spawnedIdx < 0 ||
        activeSlide.spawnElapsed >= SPAWN_DURATION;

      if (slideDone && popDone && spawnDone) {
        activeSlide = null;
      }
    }
  }

  const loop = createGameLoop((dt) => {
    update(dt);
    render();
  });

  initFromSavedOrFresh();
  render();
  loop.start();

  return {
    pause() {
      shellPaused = true;
      loop.stop();
    },
    resume() {
      shellPaused = false;
      loop.start();
    },
    onEscape() {
      if (activeModal !== 'confirm-restart') return false;
      setModal(modalBeforeConfirm);
      return true;
    },
    restart() {
      if (activeModal === 'confirm-restart') return;
      if (moves > 0 && activeModal !== 'gameover') {
        modalBeforeConfirm = activeModal;
        setModal('confirm-restart');
      } else {
        resetFreshGame(true);
      }
      render();
    },
    resize(w, h) {
      surface.resize(w, h);
      metrics = computeMetrics(surface.width, surface.height);
      render();
    },
    onThemeChange(next) {
      theme = next;
      syncHud();
      render();
    },
    destroy() {
      submitRun();
      loop.stop();
      window.removeEventListener('keydown', onKeyDown);
      undoBtn.removeEventListener('click', onUndoClick);
      surface.canvas.removeEventListener('pointerdown', onPointerDown);
      surface.canvas.removeEventListener('pointermove', onPointerMove);
      surface.canvas.removeEventListener('pointerup', onPointerUp);
      surface.canvas.removeEventListener('pointercancel', onPointerUp);
      surface.canvas.removeEventListener('pointerleave', onPointerLeave);
      surface.destroy();
      root.remove();
    },
  };
}
