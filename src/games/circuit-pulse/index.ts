import { createHiDPICanvas, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import { isSidewaysPhone, isTouch } from '../../core/viewport';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import { generateProceduralLevel } from './generator';
import { HANDCRAFTED_COUNT, HANDCRAFTED_LEVELS } from './levels';
import {
  DX,
  DY,
  rotateDirCW,
  traceBeams,
  type BeamColor,
  type Dir,
  type GridState,
  type LevelDef,
  type RaytraceResult,
  type TargetColor,
  type Tile,
} from './raytrace';
import './style.css';
import { t } from './tr';

interface SavedCampaign {
  version: 1;
  unlockedLevel: number;
  highestCleared: number;
  currentLevel: number;
  /** Map of levelId -> 1 (cleared) | 2 (cleared at or under par ★) */
  stars: Record<number, number>;
}

interface UndoEntry {
  idx: number;
  prevRot: Dir;
}

interface BoardMetrics {
  originX: number;
  originY: number;
  cell: number;
  boardW: number;
  boardH: number;
  framePad: number;
}

const DEFAULT_CAMPAIGN: SavedCampaign = {
  version: 1,
  unlockedLevel: 1,
  highestCleared: 0,
  currentLevel: 1,
  stars: {},
};

const SAFE_TOP = 68;
/** Upright phones stack the controls in three rows (the 580px rule in style.css) */
const SAFE_TOP_NARROW = 134;
const NARROW_WIDTH = 580;
const SAFE_BOTTOM = 56;
const SAFE_SIDE = 24;
/** On a phone held sideways the controls sit beside the board, not above and below it */
const SIDEWAYS_SIDE = 208;

function sanitizeCampaign(raw: Partial<SavedCampaign> | null | undefined): SavedCampaign {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CAMPAIGN, stars: {} };
  }
  const unlockedLevel =
    typeof raw.unlockedLevel === 'number' && Number.isFinite(raw.unlockedLevel)
      ? Math.max(1, Math.floor(raw.unlockedLevel))
      : 1;
  const highestCleared =
    typeof raw.highestCleared === 'number' && Number.isFinite(raw.highestCleared)
      ? Math.max(0, Math.floor(raw.highestCleared))
      : 0;
  const maxAllowed = Math.max(unlockedLevel, highestCleared + 1);
  const currentLevel =
    typeof raw.currentLevel === 'number' && Number.isFinite(raw.currentLevel)
      ? Math.min(maxAllowed, Math.max(1, Math.floor(raw.currentLevel)))
      : 1;
  const stars: Record<number, number> = {};
  if (raw.stars && typeof raw.stars === 'object') {
    for (const [k, v] of Object.entries(raw.stars)) {
      const id = Number(k);
      if (Number.isInteger(id) && id >= 1 && (v === 1 || v === 2)) {
        stars[id] = v;
      }
    }
  }
  return {
    version: 1,
    unlockedLevel: maxAllowed,
    highestCleared,
    currentLevel,
    stars,
  };
}

function getLevelByNumber(levelNum: number): LevelDef {
  if (levelNum >= 1 && levelNum <= HANDCRAFTED_COUNT) {
    return HANDCRAFTED_LEVELS[levelNum - 1];
  }
  return generateProceduralLevel(levelNum);
}

function beamHex(color: BeamColor, theme: ThemePalette): string {
  switch (color) {
    case 'cyan':
      return theme.shapes[5];
    case 'amber':
      return theme.shapes[3];
    case 'magenta':
      return theme.shapes[7];
  }
}

function targetHex(color: TargetColor, theme: ThemePalette): string {
  return color === 'any' ? theme.ink : beamHex(color, theme);
}

function roundedRectPath(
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
  c.quadraticCurveTo(x + w, y, x + w, y + rad);
  c.lineTo(x + w, y + h - rad);
  c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  c.lineTo(x + rad, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rad);
  c.lineTo(x, y + rad);
  c.quadraticCurveTo(x, y, x + rad, y);
  c.closePath();
}

function drawColorGlyph(
  c: CanvasRenderingContext2D,
  color: TargetColor,
  cx: number,
  cy: number,
  r: number
): void {
  c.beginPath();
  if (color === 'cyan') {
    c.moveTo(cx, cy - r);
    c.lineTo(cx + r, cy);
    c.lineTo(cx, cy + r);
    c.lineTo(cx - r, cy);
    c.closePath();
  } else if (color === 'amber') {
    c.moveTo(cx, cy - r * 1.08);
    c.lineTo(cx + r * 0.98, cy + r * 0.75);
    c.lineTo(cx - r * 0.98, cy + r * 0.75);
    c.closePath();
  } else if (color === 'magenta') {
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
  } else {
    c.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
  }
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function shieldPointerLeak(el: HTMLElement): void {
  const stop = (e: Event): void => {
    e.stopPropagation();
  };
  el.addEventListener('pointerdown', stop);
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
}

function makeKbd(label: string): HTMLElement {
  const kbd = document.createElement('kbd');
  kbd.className = 'arcade-kbd';
  kbd.textContent = label;
  return kbd;
}

/** Generated levels carry a number after their name */
const levelName = ({ name, id, procedural }: LevelDef): string =>
  procedural ? `${t(name)} #${id - HANDCRAFTED_COUNT}` : t(name);

export function createGame(ctx: GameContext): GameInstance {
  let theme: ThemePalette = ctx.getTheme();
  const campaign: SavedCampaign = sanitizeCampaign(
    ctx.loadState<SavedCampaign>(DEFAULT_CAMPAIGN)
  );
  const fx = new FxSystem();

  // DOM Shell inside ctx.container
  const root = document.createElement('div');
  root.className = 'cp-root';

  // Full-bleed Canvas Host (floating HUD pills layer cleanly on top)
  const canvasHost = document.createElement('div');
  canvasHost.className = 'cp-canvas-host';

  // Floating Top Studio HUD Row
  const hudTop = document.createElement('div');
  hudTop.className = 'cp-hud-top';

  // Island 1 (Top-Left): Level Picker Pill
  const navIsland = document.createElement('div');
  navIsland.className = 'cp-island';
  shieldPointerLeak(navIsland);

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'arcade-btn arcade-btn-sm cp-nav-step';
  prevBtn.textContent = '‹';
  prevBtn.title = t('Previous level ([)');
  prevBtn.setAttribute('aria-label', t('Previous level'));

  const levelBtn = document.createElement('button');
  levelBtn.type = 'button';
  levelBtn.className = 'cp-level-btn';
  levelBtn.title = t('Choose unlocked level');

  const levelNumEl = document.createElement('span');
  const levelStarEl = document.createElement('span');
  const levelNameEl = document.createElement('span');
  levelNameEl.className = 'cp-level-name';
  const levelCaretEl = document.createElement('span');
  levelCaretEl.className = 'cp-level-caret';
  levelCaretEl.textContent = '▾';
  levelBtn.append(levelNumEl, levelStarEl, levelNameEl, levelCaretEl);

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'arcade-btn arcade-btn-sm cp-nav-step';
  nextBtn.textContent = '›';
  nextBtn.title = t('Next level (])');
  nextBtn.setAttribute('aria-label', t('Next level'));

  navIsland.append(prevBtn, levelBtn, nextBtn);

  // Island 2 (Top-Center): Moves/Par & Targets Pill
  const statsIsland = document.createElement('div');
  statsIsland.className = 'cp-island cp-island-stats';
  shieldPointerLeak(statsIsland);

  const movesStat = document.createElement('div');
  movesStat.className = 'cp-stat';
  const movesLbl = document.createElement('span');
  movesLbl.className = 'cp-stat-label';
  movesLbl.textContent = t('Moves');
  const movesVal = document.createElement('span');
  movesVal.className = 'cp-stat-value';
  movesStat.append(movesLbl, movesVal);

  const statDivider = document.createElement('span');
  statDivider.className = 'cp-island-divider';

  const targetsStat = document.createElement('div');
  targetsStat.className = 'cp-stat';
  const targetsLbl = document.createElement('span');
  targetsLbl.className = 'cp-stat-label';
  targetsLbl.textContent = t('Targets');
  const targetsVal = document.createElement('span');
  targetsVal.className = 'cp-stat-value';
  targetsStat.append(targetsLbl, targetsVal);

  statsIsland.append(movesStat, statDivider, targetsStat);

  // Island 3 (Top-Right): Undo & Reset Pill
  const actionsIsland = document.createElement('div');
  actionsIsland.className = 'cp-island';
  shieldPointerLeak(actionsIsland);

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'arcade-btn arcade-btn-sm cp-action-btn';
  undoBtn.title = isTouch()
    ? t('Undo last rotation. The move still counts.')
    : t('Undo last rotation (Z). The move still counts.');
  const undoLbl = document.createElement('span');
  undoLbl.textContent = t('Undo');
  undoBtn.append(undoLbl, makeKbd('Z'));

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'arcade-btn arcade-btn-sm cp-action-btn';
  resetBtn.title = t('Reset current puzzle (R)');
  const resetLbl = document.createElement('span');
  resetLbl.textContent = t('Reset');
  resetBtn.append(resetLbl, makeKbd('R'));

  actionsIsland.append(undoBtn, resetBtn);
  hudTop.append(navIsland, statsIsland, actionsIsland);

  // Level Picker Popover
  const pickerPopover = document.createElement('div');
  pickerPopover.className = 'cp-picker-popover';
  pickerPopover.hidden = true;
  shieldPointerLeak(pickerPopover);

  // Floating Bottom High-Contrast Hint Pill
  const hudBottom = document.createElement('div');
  hudBottom.className = 'cp-hud-bottom';
  const hintPill = document.createElement('div');
  hintPill.className = 'cp-hint-pill';
  shieldPointerLeak(hintPill);
  hudBottom.append(hintPill);

  // Level Clear Modal Overlay
  const clearOverlay = document.createElement('div');
  clearOverlay.className = 'arcade-overlay';
  clearOverlay.hidden = true;

  const clearModal = document.createElement('div');
  clearModal.className = 'arcade-modal';

  const clearBadge = document.createElement('div');
  clearBadge.className = 'arcade-badge-best';
  clearBadge.hidden = true;

  const clearHeading = document.createElement('h2');
  clearHeading.textContent = t('Circuit Complete!');

  const clearSub = document.createElement('p');

  const clearStats = document.createElement('div');
  clearStats.className = 'cp-modal-stats';

  const modalMovesBox = document.createElement('div');
  modalMovesBox.className = 'cp-modal-stat';
  const modalMovesLbl = document.createElement('span');
  modalMovesLbl.className = 'cp-modal-stat-label';
  modalMovesLbl.textContent = t('Moves');
  const modalMovesVal = document.createElement('span');
  modalMovesVal.className = 'cp-modal-stat-val';
  modalMovesBox.append(modalMovesLbl, modalMovesVal);

  const modalParBox = document.createElement('div');
  modalParBox.className = 'cp-modal-stat';
  const modalParLbl = document.createElement('span');
  modalParLbl.className = 'cp-modal-stat-label';
  modalParLbl.textContent = t('Par');
  const modalParVal = document.createElement('span');
  modalParVal.className = 'cp-modal-stat-val';
  modalParBox.append(modalParLbl, modalParVal);

  clearStats.append(modalMovesBox, modalParBox);

  const clearActions = document.createElement('div');
  clearActions.className = 'arcade-modal-actions';

  const nextLevelModalBtn = document.createElement('button');
  nextLevelModalBtn.type = 'button';
  nextLevelModalBtn.className = 'arcade-btn arcade-btn-primary';
  nextLevelModalBtn.textContent = t('Next Level →');

  const replayModalBtn = document.createElement('button');
  replayModalBtn.type = 'button';
  replayModalBtn.className = 'arcade-btn';
  replayModalBtn.textContent = t('Replay');

  clearActions.append(nextLevelModalBtn, replayModalBtn);

  const clearHint = document.createElement('div');
  clearHint.className = 'cp-modal-hint key-hint';
  clearHint.textContent = t('Press Space or Enter for Next Level');

  clearModal.append(
    clearBadge,
    clearHeading,
    clearSub,
    clearStats,
    clearActions,
    clearHint
  );
  clearOverlay.append(clearModal);

  root.append(canvasHost, hudTop, pickerPopover, hudBottom, clearOverlay);
  ctx.container.replaceChildren(root);

  const surface = createHiDPICanvas(canvasHost);

  // Active Puzzle Runtime State
  let currentLevelDef: LevelDef = getLevelByNumber(campaign.currentLevel);
  let grid: GridState = {
    width: currentLevelDef.width,
    height: currentLevelDef.height,
    tiles: currentLevelDef.tiles.map((t) => ({ ...t })),
  };
  let trace: RaytraceResult = traceBeams(grid);
  let prevLitTargets = new Set<string>();
  let visualAngles: number[] = [];
  let tilePops: number[] = [];
  let moves = 0;
  let undoStack: UndoEntry[] = [];
  let hoverIdx = -1;
  let animTime = 0;
  let hasInteractedThisLevel = false;

  let shellPaused = false;
  let clearPendingTimer: number | null = null;
  let clearModalOpen = false;
  let destroyed = false;

  const saveCampaign = (): void => {
    ctx.saveState(campaign);
  };

  /**
   * Enlarged board layout strictly bounded within [SAFE_TOP, height - SAFE_BOTTOM]
   * and [SAFE_SIDE, width - SAFE_SIDE], including the outer chassis frame padding,
   * so tiles & target halos never collide with the floating HUD pills on 1280x720+.
   */
  const computeMetrics = (): BoardMetrics => {
    const framePad = 10;
    const sideways = isSidewaysPhone();
    const safeSide = sideways ? SIDEWAYS_SIDE : SAFE_SIDE;
    const safeTop = sideways ? 4 : surface.width <= NARROW_WIDTH ? SAFE_TOP_NARROW : SAFE_TOP;
    const safeBottom = sideways ? 4 : SAFE_BOTTOM;
    const availW = Math.max(80, surface.width - safeSide * 2 - framePad * 2);
    const availH = Math.max(80, surface.height - safeTop - safeBottom - framePad * 2);
    const cell = Math.max(
      26,
      Math.min(104, Math.floor(Math.min(availW / grid.width, availH / grid.height)))
    );
    const boardW = cell * grid.width;
    const boardH = cell * grid.height;
    const originX = Math.floor((surface.width - boardW) / 2);
    const originY = Math.floor(safeTop + framePad + (availH - boardH) / 2);
    return { originX, originY, cell, boardW, boardH, framePad };
  };

  const syncHintPill = (): void => {
    hintPill.replaceChildren();
    // Level 1's own hint is about clicking; the touch line below says the same for fingers
    const levelHint = isTouch() && currentLevelDef.id === 1 ? undefined : currentLevelDef.hint && t(currentLevelDef.hint);
    if (levelHint && !hasInteractedThisLevel) {
      const dot = document.createElement('span');
      dot.className = 'cp-hint-dot';
      const txt = document.createElement('span');
      txt.className = 'cp-hint-text';
      txt.textContent = levelHint;
      hintPill.append(dot, txt);
      return;
    }

    const addItem = (keys: string, label: string, withSep: boolean): void => {
      if (withSep) {
        const sep = document.createElement('span');
        sep.className = 'cp-hint-sep';
        sep.textContent = '·';
        hintPill.append(sep);
      }
      hintPill.append(makeKbd(keys));
      const span = document.createElement('span');
      span.textContent = label;
      hintPill.append(span);
    };

    if (isTouch()) {
      hintPill.textContent = t('Tap a tile to rotate it. Undone moves still count.');
      return;
    }
    addItem(t('Click'), t('Rotate CW'), false);
    addItem(t('Right-Click'), t('CCW'), true);
    addItem('Z', t('Undo (move still counts)'), true);
    addItem('R', t('Reset'), true);
  };

  const syncHud = (): void => {
    const id = currentLevelDef.id;
    const labelStr =
      id <= HANDCRAFTED_COUNT
        ? t('Lv {n}', { n: `${id}/${HANDCRAFTED_COUNT}` })
        : t('Lv {n} · Endless', { n: id });
    levelNumEl.textContent = labelStr;
    levelNameEl.textContent = levelName(currentLevelDef);

    const starRank = campaign.stars[id] ?? 0;
    if (starRank >= 2) {
      levelStarEl.className = 'cp-star';
      levelStarEl.textContent = '★';
      levelStarEl.title = t('Par achieved!');
    } else if (starRank === 1) {
      levelStarEl.className = 'cp-star-dim';
      levelStarEl.textContent = '★';
      levelStarEl.title = t('Cleared (beat Par for gold star)');
    } else {
      levelStarEl.className = '';
      levelStarEl.textContent = '';
      levelStarEl.title = '';
    }

    movesVal.textContent = `${moves} / ${currentLevelDef.par}`;
    targetsVal.textContent = `${trace.litTargetCount} / ${trace.totalTargetCount}`;
    statsIsland.classList.toggle('is-lit', trace.solved);
    targetsStat.classList.toggle('is-lit', trace.solved);

    prevBtn.disabled = id <= 1;
    nextBtn.disabled = id >= campaign.unlockedLevel;
    undoBtn.disabled = undoStack.length === 0 || clearModalOpen || clearPendingTimer !== null;

    syncHintPill();

    // Clean Stage sublabel (no duplicate Lv. X next to Stage CLEARED Lv. X)
    ctx.onScoreUpdate(
      campaign.highestCleared,
      t('Moves {n}', { n: `${moves}/${currentLevelDef.par}` })
    );
  };

  const renderPicker = (): void => {
    if (pickerPopover.hidden) return;
    pickerPopover.replaceChildren();

    const header = document.createElement('div');
    header.className = 'cp-picker-header';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = t('Campaign ({n})', {
      n: `${Math.min(campaign.highestCleared, HANDCRAFTED_COUNT)}/${HANDCRAFTED_COUNT}`,
    });
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'arcade-btn arcade-btn-sm';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      closeBtn.blur();
      pickerPopover.hidden = true;
    });
    header.append(titleSpan, closeBtn);

    const gridEl = document.createElement('div');
    gridEl.className = 'cp-picker-grid';

    for (let i = 1; i <= HANDCRAFTED_COUNT; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cp-picker-cell';
      const unlocked = i <= campaign.unlockedLevel;
      const star = campaign.stars[i] ?? 0;
      if (i === currentLevelDef.id) btn.classList.add('is-current');
      if (star >= 1) btn.classList.add('is-cleared');
      btn.disabled = !unlocked;

      const num = document.createElement('span');
      num.textContent = String(i);
      const st = document.createElement('span');
      st.className = star >= 2 ? 'cp-star' : 'cp-star-dim';
      st.textContent = star >= 2 ? '★' : star === 1 ? '✓' : '·';
      btn.append(num, st);

      if (unlocked) {
        btn.addEventListener('click', () => {
          btn.blur();
          ctx.audio.playClick();
          pickerPopover.hidden = true;
          loadLevel(i);
        });
      }
      gridEl.append(btn);
    }

    pickerPopover.append(header, gridEl);

    if (campaign.unlockedLevel > HANDCRAFTED_COUNT) {
      const endlessRow = document.createElement('div');
      endlessRow.className = 'cp-picker-endless';
      const endlessLbl = document.createElement('span');
      endlessLbl.className = 'cp-picker-endless-label';
      endlessLbl.textContent = t('Endless unlocked up to Lv. {n}', { n: campaign.unlockedLevel });
      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'arcade-btn arcade-btn-sm arcade-btn-primary';
      jumpBtn.textContent = t('Play Lv {n}', { n: campaign.unlockedLevel });
      jumpBtn.addEventListener('click', () => {
        jumpBtn.blur();
        ctx.audio.playClick();
        pickerPopover.hidden = true;
        loadLevel(campaign.unlockedLevel);
      });
      endlessRow.append(endlessLbl, jumpBtn);
      pickerPopover.append(endlessRow);
    }
  };

  const resetClearState = (): void => {
    clearPendingTimer = null;
    clearModalOpen = false;
    clearOverlay.hidden = true;
  };

  const loadLevel = (levelNum: number, preserveInteractionHint = false): void => {
    const safeNum = Math.max(1, Math.min(campaign.unlockedLevel, Math.floor(levelNum)));
    if (currentLevelDef.id !== safeNum) currentLevelDef = getLevelByNumber(safeNum);
    campaign.currentLevel = safeNum;
    saveCampaign();

    grid = {
      width: currentLevelDef.width,
      height: currentLevelDef.height,
      tiles: currentLevelDef.tiles.map((t) => ({ ...t })),
    };
    visualAngles = grid.tiles.map((t) => t.rot * (Math.PI / 2));
    tilePops = grid.tiles.map(() => 0);
    moves = 0;
    undoStack = [];
    hoverIdx = -1;
    hasInteractedThisLevel = preserveInteractionHint;

    resetClearState();
    fx.clear();
    trace = traceBeams(grid);
    prevLitTargets = new Set(
      trace.targets.filter((t) => t.satisfied).map((t) => `${t.x},${t.y}`)
    );

    syncHud();
    renderPicker();
    render();
  };

  const showClearModal = (isPar: boolean, isNewHighest: boolean): void => {
    clearModalOpen = true;
    clearHeading.textContent =
      currentLevelDef.id === HANDCRAFTED_COUNT
        ? t('Campaign Mastered!')
        : t('Level {n} Complete', { n: currentLevelDef.id });
    clearSub.textContent =
      currentLevelDef.id === HANDCRAFTED_COUNT
        ? t('{name} solved — Endless Mode (Lv 16+) unlocked!', { name: levelName(currentLevelDef) })
        : levelName(currentLevelDef);

    if (isPar && isNewHighest) {
      clearBadge.textContent = t('★ Par! · New Best Level');
      clearBadge.hidden = false;
    } else if (isPar) {
      clearBadge.textContent = t('★ Par!');
      clearBadge.hidden = false;
    } else if (isNewHighest) {
      clearBadge.textContent = t('New Best Level!');
      clearBadge.hidden = false;
    } else {
      clearBadge.hidden = true;
    }

    modalMovesVal.textContent = String(moves);
    modalParVal.textContent = String(currentLevelDef.par);
    nextLevelModalBtn.textContent =
      currentLevelDef.id === HANDCRAFTED_COUNT ? t('Enter Endless Lv 16 →') : t('Next Level →');
    clearOverlay.hidden = false;
    syncHud();
  };

  let pendingClearIsPar = false;
  let pendingClearIsNewHighest = false;

  const triggerLevelSolved = (): void => {
    const id = currentLevelDef.id;
    const isPar = moves <= currentLevelDef.par;
    const prevRank = campaign.stars[id] ?? 0;
    campaign.stars[id] = Math.max(prevRank, isPar ? 2 : 1);

    if (id + 1 > campaign.unlockedLevel) {
      campaign.unlockedLevel = id + 1;
    }

    let isNewHighest = false;
    if (id > campaign.highestCleared) {
      campaign.highestCleared = id;
      isNewHighest = ctx.submitScore(campaign.highestCleared);
    }

    saveCampaign();
    ctx.audio.playWin();

    const m = computeMetrics();
    for (const t of trace.targets) {
      const cx = m.originX + (t.x + 0.5) * m.cell;
      const cy = m.originY + (t.y + 0.5) * m.cell;
      const col = targetHex(t.required, theme);
      fx.burst(cx, cy, col, 18, {
        speedMin: 70,
        speedMax: 220,
        size: 4.5,
        life: 0.6,
        shape: 'triangle',
      });
      fx.shockwave(cx, cy, col, {
        startRadius: m.cell * 0.2,
        maxRadius: m.cell * 1.15,
        life: 0.45,
        lineWidth: 2.5,
      });
    }
    fx.floatText(
      m.originX + m.boardW / 2,
      m.originY + m.boardH / 2 - 12,
      isPar ? t('★ PAR!') : t('SOLVED!'),
      isPar ? theme.warning : theme.success,
      { size: 22, life: 0.85, vy: -38 }
    );

    clearPendingTimer = 0.42;
    pendingClearIsPar = isPar;
    pendingClearIsNewHighest = isNewHighest;
    syncHud();
  };

  const recomputeTraceAndFeedback = (clickedIdx: number): void => {
    trace = traceBeams(grid);
    const m = computeMetrics();
    const nextLit = new Set<string>();
    let newlyLitCount = 0;

    for (const t of trace.targets) {
      const key = `${t.x},${t.y}`;
      if (t.satisfied) {
        nextLit.add(key);
        if (!prevLitTargets.has(key)) {
          newlyLitCount++;
          const cx = m.originX + (t.x + 0.5) * m.cell;
          const cy = m.originY + (t.y + 0.5) * m.cell;
          const col = targetHex(t.required, theme);
          tilePops[t.y * grid.width + t.x] = 1;
          fx.burst(cx, cy, col, 10, {
            speedMin: 40,
            speedMax: 130,
            size: 3.5,
            life: 0.4,
            shape: 'circle',
          });
          fx.shockwave(cx, cy, col, {
            startRadius: m.cell * 0.18,
            maxRadius: m.cell * 0.78,
            life: 0.32,
            lineWidth: 2,
          });
        }
      }
    }
    prevLitTargets = nextLit;

    if (clickedIdx >= 0) {
      const cx = m.originX + ((clickedIdx % grid.width) + 0.5) * m.cell;
      const cy = m.originY + (Math.floor(clickedIdx / grid.width) + 0.5) * m.cell;
      fx.shockwave(cx, cy, theme.accent, {
        startRadius: m.cell * 0.14,
        maxRadius: m.cell * 0.56,
        life: 0.24,
        lineWidth: 1.8,
      });
    }

    if (trace.solved) {
      triggerLevelSolved();
    } else if (newlyLitCount > 0) {
      ctx.audio.playPulse(1 + nextLit.size * 0.15);
      syncHud();
    } else {
      ctx.audio.playClick();
      syncHud();
    }
  };

  const rotateTileAt = (idx: number, step: 1 | -1): void => {
    if (shellPaused || clearModalOpen || clearPendingTimer !== null) return;
    if (idx < 0 || idx >= grid.tiles.length) return;
    const tile = grid.tiles[idx];

    if (!tile.rotatable) {
      if (tile.kind !== 'empty') {
        fx.shakeScreen(2.2, 0.09);
        ctx.audio.playClick();
      }
      return;
    }

    pickerPopover.hidden = true;
    hasInteractedThisLevel = true;
    const prevRot = tile.rot;
    undoStack.push({ idx, prevRot });
    tile.rot = rotateDirCW(tile.rot, step);
    tilePops[idx] = 1;
    moves++;

    recomputeTraceAndFeedback(idx);
  };

  const undoLastMove = (): void => {
    if (shellPaused || clearModalOpen || clearPendingTimer !== null) return;
    const entry = undoStack.pop();
    if (!entry) return;
    grid.tiles[entry.idx].rot = entry.prevRot;
    tilePops[entry.idx] = 0.85;
    trace = traceBeams(grid);
    prevLitTargets = new Set(
      trace.targets.filter((t) => t.satisfied).map((t) => `${t.x},${t.y}`)
    );
    ctx.audio.playClick();
    syncHud();
  };

  const hitTestTile = (px: number, py: number): number => {
    const m = computeMetrics();
    const gx = Math.floor((px - m.originX) / m.cell);
    const gy = Math.floor((py - m.originY) / m.cell);
    if (gx < 0 || gy < 0 || gx >= grid.width || gy >= grid.height) return -1;
    return gy * grid.width + gx;
  };

  // =========================================================================
  // Studio Canvas Rendering (Strictly ThemePalette tokens only)
  // =========================================================================

  const drawBackdropDots = (
    c: CanvasRenderingContext2D,
    width: number,
    height: number
  ): void => {
    const spacing = 28;
    const isDark = theme.mode === 'dark';
    c.save();
    c.fillStyle = theme.border;
    c.globalAlpha = isDark ? 0.18 : 0.55;
    const startX = Math.floor((width % spacing) / 2);
    const startY = Math.floor((height % spacing) / 2);
    for (let y = startY; y < height; y += spacing) {
      for (let x = startX; x < width; x += spacing) {
        c.fillRect(x, y, 1.5, 1.5);
      }
    }
    c.restore();
  };

  const drawTileBase = (
    c: CanvasRenderingContext2D,
    tile: Tile,
    x: number,
    y: number,
    cell: number,
    isHover: boolean,
    pop: number
  ): void => {
    if (tile.kind === 'empty') return;

    const isDark = theme.mode === 'dark';
    const inset = Math.max(2.5, cell * 0.068);
    const rx = x + inset;
    const ry = y + inset;
    const rw = cell - inset * 2;
    const rh = cell - inset * 2;
    const radius = Math.max(5, cell * 0.14);

    if (tile.kind === 'wall') {
      // Chamfered architectural blocker with subtle bevel
      roundedRectPath(c, rx, ry, rw, rh, radius);
      c.fillStyle = theme.surfaceAlt;
      c.fill();
      c.strokeStyle = theme.border;
      c.lineWidth = 1.5;
      c.stroke();

      // Inner recessed face + diagonal hatch
      const pad = Math.max(3, cell * 0.065);
      c.save();
      roundedRectPath(
        c,
        rx + pad,
        ry + pad,
        rw - pad * 2,
        rh - pad * 2,
        Math.max(2, radius - 2)
      );
      c.clip();
      c.strokeStyle = theme.border;
      c.globalAlpha = isDark ? 0.55 : 0.72;
      c.lineWidth = 1.25;
      const step = Math.max(8, cell * 0.22);
      for (let d = -rh; d < rw + rh; d += step) {
        c.beginPath();
        c.moveTo(rx + d, ry);
        c.lineTo(rx + d - rh, ry + rh);
        c.stroke();
      }
      c.restore();

      roundedRectPath(
        c,
        rx + pad,
        ry + pad,
        rw - pad * 2,
        rh - pad * 2,
        Math.max(2, radius - 2)
      );
      c.strokeStyle = theme.border;
      c.globalAlpha = isDark ? 0.45 : 0.6;
      c.lineWidth = 1;
      c.stroke();
      c.globalAlpha = 1;
      return;
    }

    const scale = 1 + pop * 0.055;
    c.save();
    c.translate(x + cell / 2, y + cell / 2);
    c.scale(scale, scale);
    c.translate(-(x + cell / 2), -(y + cell / 2));

    if (tile.rotatable) {
      // Beveled rotatable turret housing (outer base lip + raised top face)
      const lipOffset = Math.max(1.5, cell * 0.025);
      roundedRectPath(c, rx, ry + lipOffset, rw, rh, radius);
      c.fillStyle = theme.border;
      c.globalAlpha = isDark ? 0.55 : 0.48;
      c.fill();
      c.globalAlpha = 1;

      roundedRectPath(c, rx, ry, rw, rh, radius);
      c.fillStyle = theme.surface;
      c.fill();

      // Subtle inner bevel highlight ring
      const innerPad = Math.max(2.5, cell * 0.048);
      roundedRectPath(
        c,
        rx + innerPad,
        ry + innerPad,
        rw - innerPad * 2,
        rh - innerPad * 2,
        Math.max(3, radius - 2)
      );
      c.strokeStyle = isHover ? theme.accent : theme.ink;
      c.globalAlpha = isHover ? (isDark ? 0.3 : 0.22) : isDark ? 0.07 : 0.06;
      c.lineWidth = 1;
      c.stroke();
      c.globalAlpha = 1;

      if (isHover) {
        roundedRectPath(c, rx, ry, rw, rh, radius);
        c.save();
        c.globalAlpha = isDark ? 0.14 : 0.1;
        c.fillStyle = theme.accent;
        c.fill();
        c.restore();
      }

      // Outer beveled stroke
      roundedRectPath(c, rx, ry, rw, rh, radius);
      c.strokeStyle = isHover ? theme.accent : theme.border;
      c.lineWidth = isHover ? 2 : 1.5;
      c.stroke();

      // Faint precision turntable ring etched in center
      c.save();
      c.strokeStyle = isHover ? theme.accent : theme.border;
      c.globalAlpha = isHover ? 0.45 : isDark ? 0.4 : 0.55;
      c.lineWidth = 1;
      c.setLineDash([3, 3]);
      c.beginPath();
      c.arc(x + cell / 2, y + cell / 2, cell * 0.27, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
      c.restore();

      // Distinct 4 corner L-ticks signifying rotatable interaction
      const tickOff = Math.max(4.5, cell * 0.13);
      const tickLen = Math.max(4.5, cell * 0.11);
      c.strokeStyle = isHover ? theme.accent : theme.inkMuted;
      c.globalAlpha = isHover ? 0.96 : 0.68;
      c.lineWidth = 1.75;
      c.lineCap = 'round';
      const x0 = x + tickOff;
      const y0 = y + tickOff;
      const x1 = x + cell - tickOff;
      const y1 = y + cell - tickOff;

      c.beginPath();
      c.moveTo(x0, y0 + tickLen);
      c.lineTo(x0, y0);
      c.lineTo(x0 + tickLen, y0);

      c.moveTo(x1 - tickLen, y0);
      c.lineTo(x1, y0);
      c.lineTo(x1, y0 + tickLen);

      c.moveTo(x1, y1 - tickLen);
      c.lineTo(x1, y1);
      c.lineTo(x1 - tickLen, y1);

      c.moveTo(x0 + tickLen, y1);
      c.lineTo(x0, y1);
      c.lineTo(x0, y1 - tickLen);
      c.stroke();
    } else if (tile.kind === 'mirror' || tile.kind === 'splitter') {
      // Recessed bolted fixed relay plate with corner rivets
      roundedRectPath(c, rx, ry, rw, rh, radius);
      c.fillStyle = theme.surfaceAlt;
      c.fill();
      c.strokeStyle = theme.border;
      c.lineWidth = 1.25;
      c.stroke();

      const pinOff = Math.max(6.5, cell * 0.17);
      const pinR = Math.max(1.8, cell * 0.034);
      c.fillStyle = theme.inkMuted;
      c.globalAlpha = 0.62;
      const pins: Array<[number, number]> = [
        [x + pinOff, y + pinOff],
        [x + cell - pinOff, y + pinOff],
        [x + cell - pinOff, y + cell - pinOff],
        [x + pinOff, y + cell - pinOff],
      ];
      for (const [px, py] of pins) {
        c.beginPath();
        c.arc(px, py, pinR, 0, Math.PI * 2);
        c.fill();
      }
    }

    c.restore();
  };

  /**
   * Mode-aware 3-layer luminous laser beams:
   * - Dark Slate: broad soft aura + bright mid + vivid core + glowing directional packets inside core.
   * - Daylight Office: tighter 0.24 saturated halo + rich mid + deep saturated `palette.shapes` core
   *   + darker narrow energy packets strictly enclosed inside the core (high contrast on light canvas).
   */
  const drawBeams = (c: CanvasRenderingContext2D, m: BoardMetrics): void => {
    if (trace.segments.length === 0) return;

    const isDark = theme.mode === 'dark';
    const haloW = isDark
      ? Math.max(7, m.cell * 0.23)
      : Math.max(5.5, m.cell * 0.155);
    const midW = isDark
      ? Math.max(4, m.cell * 0.105)
      : Math.max(3.6, m.cell * 0.09);
    const coreW = isDark
      ? Math.max(2, m.cell * 0.048)
      : Math.max(2.4, m.cell * 0.054);
    const packetW = Math.max(1.2, coreW * 0.56);
    const dashLen = Math.max(6, m.cell * 0.18);
    const gapLen = Math.max(9, m.cell * 0.28);
    const flowOffset = -(animTime * m.cell * 1.65);

    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';

    // Layer 1: Mode-aware luminous halo
    c.globalAlpha = isDark ? 0.22 : 0.24;
    c.lineWidth = haloW;
    for (const seg of trace.segments) {
      c.strokeStyle = beamHex(seg.color, theme);
      c.beginPath();
      c.moveTo(m.originX + seg.fromX * m.cell, m.originY + seg.fromY * m.cell);
      c.lineTo(m.originX + seg.toX * m.cell, m.originY + seg.toY * m.cell);
      c.stroke();
    }

    // Layer 2: Saturated mid beam
    c.globalAlpha = isDark ? 0.58 : 0.62;
    c.lineWidth = midW;
    for (const seg of trace.segments) {
      c.strokeStyle = beamHex(seg.color, theme);
      c.beginPath();
      c.moveTo(m.originX + seg.fromX * m.cell, m.originY + seg.fromY * m.cell);
      c.lineTo(m.originX + seg.toX * m.cell, m.originY + seg.toY * m.cell);
      c.stroke();
    }

    // Layer 3: Crisp core beam
    c.globalAlpha = 0.98;
    c.lineWidth = coreW;
    for (const seg of trace.segments) {
      c.strokeStyle = beamHex(seg.color, theme);
      c.beginPath();
      c.moveTo(m.originX + seg.fromX * m.cell, m.originY + seg.fromY * m.cell);
      c.lineTo(m.originX + seg.toX * m.cell, m.originY + seg.toY * m.cell);
      c.stroke();
    }

    // Directional flowing energy packets strictly narrower than & enclosed inside the core
    c.setLineDash([dashLen, gapLen]);
    c.lineDashOffset = flowOffset;
    c.lineWidth = packetW;
    c.strokeStyle = theme.ink;
    c.globalAlpha = isDark ? 0.78 : 0.42;
    for (const seg of trace.segments) {
      c.beginPath();
      c.moveTo(m.originX + seg.fromX * m.cell, m.originY + seg.fromY * m.cell);
      c.lineTo(m.originX + seg.toX * m.cell, m.originY + seg.toY * m.cell);
      c.stroke();
    }
    c.setLineDash([]);

    // Impact sparks at walls, splitter shields, and board edges
    for (const imp of trace.impacts) {
      if (imp.kind === 'target') continue;
      const ix = m.originX + imp.x * m.cell;
      const iy = m.originY + imp.y * m.cell;
      const col = beamHex(imp.color, theme);
      const pulse = 0.86 + 0.22 * Math.sin(animTime * 9 + ix);

      c.globalAlpha = isDark ? 0.34 : 0.25;
      c.fillStyle = col;
      c.beginPath();
      c.arc(ix, iy, Math.max(4, m.cell * 0.1) * pulse, 0, Math.PI * 2);
      c.fill();

      c.globalAlpha = 0.95;
      c.beginPath();
      c.arc(ix, iy, Math.max(2, m.cell * 0.046), 0, Math.PI * 2);
      c.fill();
    }

    c.restore();
  };

  const drawTileForeground = (
    c: CanvasRenderingContext2D,
    tile: Tile,
    idx: number,
    gx: number,
    gy: number,
    m: BoardMetrics,
    targetLookup: Map<number, RaytraceResult['targets'][number]>
  ): void => {
    const cx = m.originX + (gx + 0.5) * m.cell;
    const cy = m.originY + (gy + 0.5) * m.cell;
    const cell = m.cell;
    const isDark = theme.mode === 'dark';
    const pop = tilePops[idx] ?? 0;

    if (tile.kind === 'mirror') {
      const angle = visualAngles[idx] ?? tile.rot * (Math.PI / 2);
      const len = cell * 0.32;
      const scale = 1 + pop * 0.08;

      c.save();
      c.translate(cx, cy);
      c.rotate(angle);
      c.scale(scale, scale);

      // Beveled outer cradle housing along '/' (-len,+len) -> (+len,-len)
      c.strokeStyle = theme.border;
      c.lineWidth = Math.max(6.5, cell * 0.145);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-len, len);
      c.lineTo(len, -len);
      c.stroke();

      // Inner structural bezel
      c.strokeStyle = theme.surfaceAlt;
      c.lineWidth = Math.max(4.2, cell * 0.095);
      c.beginPath();
      c.moveTo(-len * 0.94, len * 0.94);
      c.lineTo(len * 0.94, -len * 0.94);
      c.stroke();

      // Crisp specular mirror bar
      c.strokeStyle = tile.rotatable ? theme.ink : theme.inkMuted;
      c.lineWidth = Math.max(2.2, cell * 0.052);
      c.beginPath();
      c.moveTo(-len * 0.88, len * 0.88);
      c.lineTo(len * 0.88, -len * 0.88);
      c.stroke();

      // Precision end-caps
      const capR = Math.max(2.2, cell * 0.044);
      c.fillStyle = tile.rotatable ? theme.accent : theme.inkMuted;
      for (const [ex, ey] of [
        [-len * 0.92, len * 0.92],
        [len * 0.92, -len * 0.92],
      ]) {
        c.beginPath();
        c.arc(ex, ey, capR, 0, Math.PI * 2);
        c.fill();
      }

      // Center pivot jewel
      c.fillStyle = theme.surface;
      c.beginPath();
      c.arc(0, 0, Math.max(3.4, cell * 0.072), 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = tile.rotatable ? theme.accent : theme.inkMuted;
      c.lineWidth = 1.6;
      c.stroke();

      c.restore();
      return;
    }

    if (tile.kind === 'splitter') {
      const angle = visualAngles[idx] ?? tile.rot * (Math.PI / 2);
      const arm = cell * 0.34;
      const shieldY = cell * 0.24;
      const shieldHalfW = cell * 0.27;
      const diamond = cell * 0.155;
      const scale = 1 + pop * 0.08;

      c.save();
      c.translate(cx, cy);
      c.rotate(angle);
      c.scale(scale, scale);

      // Outer conduit casing (N, E, W in local rot=0 space)
      c.strokeStyle = theme.border;
      c.lineWidth = Math.max(5.5, cell * 0.12);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, -arm);
      c.moveTo(-arm, 0);
      c.lineTo(arm, 0);
      c.stroke();

      // Inner optical channel
      c.strokeStyle = theme.inkMuted;
      c.lineWidth = Math.max(2.4, cell * 0.055);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, -arm);
      c.moveTo(-arm, 0);
      c.lineTo(arm, 0);
      c.stroke();

      // Open port collars
      const portR = Math.max(2.6, cell * 0.052);
      for (const [px, py] of [
        [0, -arm],
        [arm, 0],
        [-arm, 0],
      ]) {
        c.fillStyle = theme.surface;
        c.beginPath();
        c.arc(px, py, portR, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = tile.rotatable ? theme.accent : theme.inkMuted;
        c.lineWidth = 1.5;
        c.stroke();
      }

      // Beveled closed metallic back shield on S (+shieldY)
      c.strokeStyle = theme.border;
      c.lineWidth = Math.max(5.5, cell * 0.115);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-shieldHalfW, shieldY);
      c.lineTo(shieldHalfW, shieldY);
      c.stroke();

      c.strokeStyle = theme.inkMuted;
      c.lineWidth = Math.max(1.8, cell * 0.038);
      c.beginPath();
      c.moveTo(-shieldHalfW * 0.82, shieldY);
      c.lineTo(shieldHalfW * 0.82, shieldY);
      c.stroke();

      // Dual-layered central diamond prism crystal
      c.beginPath();
      c.moveTo(0, -diamond);
      c.lineTo(diamond, 0);
      c.lineTo(0, diamond);
      c.lineTo(-diamond, 0);
      c.closePath();
      c.fillStyle = theme.surface;
      c.fill();
      c.save();
      c.globalAlpha = isDark ? 0.3 : 0.22;
      c.fillStyle = theme.accent;
      c.fill();
      c.restore();
      c.strokeStyle = tile.rotatable ? theme.accent : theme.inkMuted;
      c.lineWidth = 1.8;
      c.stroke();

      // Inner crystal facet
      const innerD = diamond * 0.45;
      c.beginPath();
      c.moveTo(0, -innerD);
      c.lineTo(innerD, 0);
      c.lineTo(0, innerD);
      c.lineTo(-innerD, 0);
      c.closePath();
      c.fillStyle = tile.rotatable ? theme.accent : theme.inkMuted;
      c.globalAlpha = 0.7;
      c.fill();

      c.restore();
      return;
    }

    if (tile.kind === 'source') {
      const sColor: BeamColor =
        tile.color === 'amber' || tile.color === 'magenta' ? tile.color : 'cyan';
      const col = beamHex(sColor, theme);
      const r = cell * 0.33;
      const dx = DX[tile.rot];
      const dy = DY[tile.rot];

      c.save();

      // Pulsing outward emitter halo rings (2 staggered waves)
      for (let w = 0; w < 2; w++) {
        const phase = (animTime * 0.75 + w * 0.5) % 1;
        const ringR = r * (0.95 + phase * 0.42);
        c.strokeStyle = col;
        c.lineWidth = 1.6;
        c.globalAlpha = (1 - phase) * (isDark ? 0.38 : 0.28);
        c.beginPath();
        c.arc(cx, cy, ringR, 0, Math.PI * 2);
        c.stroke();
      }
      c.globalAlpha = 1;

      // Emitter octagonal chassis
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI / 4) * i + Math.PI / 8;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
      c.fillStyle = theme.surfaceAlt;
      c.fill();
      c.strokeStyle = col;
      c.lineWidth = 2.2;
      c.stroke();

      // Subtle inner rotating charge ring
      c.save();
      c.translate(cx, cy);
      c.rotate(animTime * 0.9);
      c.strokeStyle = col;
      c.globalAlpha = isDark ? 0.48 : 0.42;
      c.lineWidth = 1.4;
      c.setLineDash([4, 4]);
      c.beginPath();
      c.arc(0, 0, r * 0.68, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
      c.restore();

      // Directional nozzle emitter tip
      const nx = cx + dx * (r * 0.98);
      const ny = cy + dy * (r * 0.98);
      c.fillStyle = col;
      c.beginPath();
      c.arc(nx, ny, Math.max(3.2, cell * 0.082), 0, Math.PI * 2);
      c.fill();

      // Breathing core energy aura
      const pulse = 0.9 + 0.12 * Math.sin(animTime * 5.2);
      c.save();
      c.globalAlpha = isDark ? 0.3 : 0.22;
      c.fillStyle = col;
      c.beginPath();
      c.arc(cx, cy, r * 0.58 * pulse, 0, Math.PI * 2);
      c.fill();
      c.restore();

      // Crisp center colorblind-friendly glyph
      c.fillStyle = col;
      drawColorGlyph(c, sColor, cx, cy, cell * 0.135);
      c.fill();
      c.restore();
      return;
    }

    if (tile.kind === 'filter') {
      const fColor: BeamColor =
        tile.color === 'amber' || tile.color === 'magenta' ? tile.color : 'cyan';
      const col = beamHex(fColor, theme);
      const r = cell * 0.31;

      c.save();
      // Outer octagonal prism lens
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI / 4) * i + Math.PI / 8;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
      c.fillStyle = theme.surface;
      c.fill();

      c.save();
      c.globalAlpha = isDark ? 0.26 : 0.2;
      c.fillStyle = col;
      c.fill();
      c.restore();

      c.strokeStyle = col;
      c.lineWidth = 2.2;
      c.stroke();

      // Inner optical lens ring
      c.save();
      c.globalAlpha = isDark ? 0.45 : 0.35;
      c.strokeStyle = col;
      c.lineWidth = 1.2;
      c.beginPath();
      c.arc(cx, cy, r * 0.68, 0, Math.PI * 2);
      c.stroke();
      c.restore();

      // Center colorblind-friendly glyph
      drawColorGlyph(c, fColor, cx, cy, cell * 0.13);
      c.strokeStyle = col;
      c.lineWidth = 1.9;
      c.stroke();
      c.restore();
      return;
    }

    if (tile.kind === 'target') {
      const status = targetLookup.get(idx);
      const req: TargetColor = tile.color ?? 'any';
      const col = targetHex(req, theme);
      const satisfied = status?.satisfied ?? false;
      const wrongColorOnly = !satisfied && (status?.receivedColors.length ?? 0) > 0;
      const r = cell * 0.31;
      const scale = 1 + pop * 0.12;

      c.save();
      c.translate(cx, cy);
      c.scale(scale, scale);

      if (satisfied) {
        // Active pulsing dual-ring satisfied halo
        const pulse = 1 + 0.09 * Math.sin(animTime * 6.2);
        c.save();
        c.globalAlpha = isDark ? 0.26 : 0.2;
        c.fillStyle = col;
        c.beginPath();
        c.arc(0, 0, r * 1.24 * pulse, 0, Math.PI * 2);
        c.fill();
        c.restore();

        const wave = (animTime * 0.85) % 1;
        c.save();
        c.strokeStyle = col;
        c.lineWidth = 1.6;
        c.globalAlpha = (1 - wave) * (isDark ? 0.5 : 0.38);
        c.beginPath();
        c.arc(0, 0, r * (1.02 + wave * 0.4), 0, Math.PI * 2);
        c.stroke();
        c.restore();
      } else {
        // Slowly rotating outer receiver reticle
        c.save();
        c.rotate(-animTime * 0.55);
        c.strokeStyle = col;
        c.globalAlpha = isDark ? 0.32 : 0.28;
        c.lineWidth = 1.3;
        c.setLineDash([4, 5]);
        c.beginPath();
        c.arc(0, 0, r * 1.16, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
        c.restore();
      }

      // Base receiver housing
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.fillStyle = theme.surface;
      c.fill();

      if (satisfied) {
        c.save();
        c.globalAlpha = isDark ? 0.34 : 0.25;
        c.fillStyle = col;
        c.fill();
        c.restore();
      }

      c.strokeStyle = col;
      c.lineWidth = satisfied ? 2.6 : 2.1;
      if (req === 'any' && !satisfied) {
        c.setLineDash([4, 3]);
      }
      c.stroke();
      c.setLineDash([]);

      // Wrong-color mismatch cue
      if (wrongColorOnly) {
        c.strokeStyle = theme.danger;
        c.lineWidth = 1.8;
        c.setLineDash([3, 3]);
        c.beginPath();
        c.arc(0, 0, r * 1.2, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
      }

      // Center emblem
      drawColorGlyph(c, req, 0, 0, cell * 0.14);
      if (satisfied) {
        c.fillStyle = col;
        c.fill();
      } else {
        c.strokeStyle = col;
        c.lineWidth = 1.8;
        c.stroke();
      }

      c.restore();
    }
  };

  const render = (): void => {
    const { ctx: c, width, height } = surface;
    const m = computeMetrics();
    const isDark = theme.mode === 'dark';

    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    drawBackdropDots(c, width, height);

    c.save();
    fx.shake.apply(c);

    // Outer recessed studio board chassis
    const fx0 = m.originX - m.framePad;
    const fy0 = m.originY - m.framePad;
    const fw = m.boardW + m.framePad * 2;
    const fh = m.boardH + m.framePad * 2;

    // Subtle chassis drop edge
    roundedRectPath(c, fx0, fy0 + 3, fw, fh, 16);
    c.fillStyle = theme.border;
    c.globalAlpha = isDark ? 0.35 : 0.4;
    c.fill();
    c.globalAlpha = 1;

    roundedRectPath(c, fx0, fy0, fw, fh, 16);
    c.fillStyle = theme.bg;
    c.fill();
    c.strokeStyle = trace.solved ? theme.success : theme.border;
    c.lineWidth = trace.solved ? 2.2 : 1.5;
    c.stroke();

    // Subtle inner well border
    roundedRectPath(c, m.originX - 1, m.originY - 1, m.boardW + 2, m.boardH + 2, 10);
    c.strokeStyle = theme.grid;
    c.lineWidth = 1;
    c.stroke();

    // Crisp board grid lines
    c.strokeStyle = theme.grid;
    c.lineWidth = 1;
    c.beginPath();
    for (let x = 1; x < grid.width; x++) {
      const lx = m.originX + x * m.cell + 0.5;
      c.moveTo(lx, m.originY);
      c.lineTo(lx, m.originY + m.boardH);
    }
    for (let y = 1; y < grid.height; y++) {
      const ly = m.originY + y * m.cell + 0.5;
      c.moveTo(m.originX, ly);
      c.lineTo(m.originX + m.boardW, ly);
    }
    c.stroke();

    // Subtle intersection dots inside grid
    c.fillStyle = theme.border;
    c.globalAlpha = isDark ? 0.45 : 0.65;
    for (let y = 1; y < grid.height; y++) {
      for (let x = 1; x < grid.width; x++) {
        c.fillRect(m.originX + x * m.cell - 1, m.originY + y * m.cell - 1, 2.5, 2.5);
      }
    }
    c.globalAlpha = 1;

    // Layer 1: Tile bases (beveled rotatable cards, corner ticks, pins, walls)
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const idx = y * grid.width + x;
        drawTileBase(
          c,
          grid.tiles[idx],
          m.originX + x * m.cell,
          m.originY + y * m.cell,
          m.cell,
          idx === hoverIdx,
          tilePops[idx] ?? 0
        );
      }
    }

    // Layer 2: Mode-aware 3-layer luminous laser beams
    drawBeams(c, m);

    // Layer 3: Tile optical hardware (mirrors, splitters, sources, filters, targets)
    const targetLookup = new Map<number, RaytraceResult['targets'][number]>();
    for (const t of trace.targets) {
      targetLookup.set(t.y * grid.width + t.x, t);
    }
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const idx = y * grid.width + x;
        const tile = grid.tiles[idx];
        if (tile.kind !== 'empty' && tile.kind !== 'wall') {
          drawTileForeground(c, tile, idx, x, y, m, targetLookup);
        }
      }
    }

    // Layer 4: FX particles, shockwaves, floating texts
    fx.render(c);

    c.restore();
  };

  // =========================================================================
  // Game Loop
  // =========================================================================

  const loop = createGameLoop((dt) => {
    const simDt = fx.update(dt);
    animTime += simDt;

    const lerpRate = 1 - Math.exp(-22 * simDt);
    for (let i = 0; i < grid.tiles.length; i++) {
      const targetAngle = grid.tiles[i].rot * (Math.PI / 2);
      const delta = shortestAngleDelta(visualAngles[i] ?? targetAngle, targetAngle);
      if (Math.abs(delta) < 0.002) {
        visualAngles[i] = targetAngle;
      } else {
        visualAngles[i] += delta * lerpRate;
      }

      if (tilePops[i] > 0) {
        tilePops[i] = Math.max(0, tilePops[i] - simDt * 5.2);
      }
    }

    if (clearPendingTimer !== null) {
      clearPendingTimer -= simDt;
      if (clearPendingTimer <= 0) {
        clearPendingTimer = null;
        showClearModal(pendingClearIsPar, pendingClearIsNewHighest);
      }
    }

    render();
  });

  // =========================================================================
  // Event Listeners
  // =========================================================================

  const onPointerMove = (e: PointerEvent): void => {
    if (shellPaused || clearModalOpen) {
      hoverIdx = -1;
      surface.canvas.style.cursor = 'default';
      return;
    }
    const pos = getPointerPos(surface.canvas, e);
    const idx = hitTestTile(pos.x, pos.y);
    hoverIdx = idx;
    const isRot = idx >= 0 && grid.tiles[idx]?.rotatable;
    surface.canvas.style.cursor = isRot ? 'pointer' : 'default';
  };

  const onPointerLeave = (): void => {
    hoverIdx = -1;
    surface.canvas.style.cursor = 'default';
  };

  const onPointerDown = (e: PointerEvent): void => {
    if (shellPaused || clearModalOpen || clearPendingTimer !== null) return;
    if (e.button !== 0 && e.button !== 2) return;
    if (!pickerPopover.hidden) {
      pickerPopover.hidden = true;
      return;
    }
    const pos = getPointerPos(surface.canvas, e);
    const idx = hitTestTile(pos.x, pos.y);
    if (idx < 0) {
      return;
    }
    e.preventDefault();
    rotateTileAt(idx, e.button === 2 ? -1 : 1);
  };

  const onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed || shellPaused) return;

    if (clearModalOpen) {
      if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) {
        e.preventDefault();
        ctx.audio.playClick();
        loadLevel(currentLevelDef.id + 1);
      }
      return;
    }

    if (e.code === 'KeyZ' && !e.repeat) {
      e.preventDefault();
      undoLastMove();
      return;
    }

    if (e.code === 'BracketLeft' && !e.repeat && currentLevelDef.id > 1) {
      e.preventDefault();
      ctx.audio.playClick();
      loadLevel(currentLevelDef.id - 1);
      return;
    }

    if (
      e.code === 'BracketRight' &&
      !e.repeat &&
      currentLevelDef.id < campaign.unlockedLevel
    ) {
      e.preventDefault();
      ctx.audio.playClick();
      loadLevel(currentLevelDef.id + 1);
    }
  };

  surface.canvas.addEventListener('pointermove', onPointerMove);
  surface.canvas.addEventListener('pointerleave', onPointerLeave);
  surface.canvas.addEventListener('pointerdown', onPointerDown);
  surface.canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);

  const wireBtn = (btn: HTMLButtonElement, fn: () => void): void => {
    btn.addEventListener('click', () => {
      btn.blur();
      fn();
    });
  };

  wireBtn(prevBtn, () => {
    if (currentLevelDef.id <= 1) return;
    ctx.audio.playClick();
    pickerPopover.hidden = true;
    loadLevel(currentLevelDef.id - 1);
  });

  wireBtn(nextBtn, () => {
    if (currentLevelDef.id >= campaign.unlockedLevel) return;
    ctx.audio.playClick();
    pickerPopover.hidden = true;
    loadLevel(currentLevelDef.id + 1);
  });

  wireBtn(levelBtn, () => {
    ctx.audio.playClick();
    pickerPopover.hidden = !pickerPopover.hidden;
    renderPicker();
  });

  wireBtn(undoBtn, () => {
    undoLastMove();
  });

  wireBtn(resetBtn, () => {
    ctx.audio.playClick();
    pickerPopover.hidden = true;
    loadLevel(currentLevelDef.id, true);
  });

  wireBtn(nextLevelModalBtn, () => {
    ctx.audio.playClick();
    loadLevel(currentLevelDef.id + 1);
  });

  wireBtn(replayModalBtn, () => {
    ctx.audio.playClick();
    loadLevel(currentLevelDef.id, true);
  });

  const hostResizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (destroyed) return;
          surface.resize();
          render();
        })
      : null;
  hostResizeObserver?.observe(canvasHost);

  // Boot current saved level
  loadLevel(campaign.currentLevel);
  loop.start();

  // =========================================================================
  // GameInstance Contract
  // =========================================================================

  return {
    pause() {
      if (shellPaused) return;
      shellPaused = true;
      loop.stop();
    },
    resume() {
      if (!shellPaused || destroyed) return;
      shellPaused = false;
      loop.start();
    },
    restart() {
      // Stage restart resets ONLY the current puzzle's rotations (never wipes campaign progress!)
      pickerPopover.hidden = true;
      loadLevel(currentLevelDef.id, true);
    },
    resize() {
      surface.resize();
      render();
    },
    onThemeChange(nextPalette) {
      theme = nextPalette;
      render();
    },
    destroy() {
      destroyed = true;
      loop.stop();
      hostResizeObserver?.disconnect();
      surface.canvas.removeEventListener('pointermove', onPointerMove);
      surface.canvas.removeEventListener('pointerleave', onPointerLeave);
      surface.canvas.removeEventListener('pointerdown', onPointerDown);
      surface.canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      surface.destroy();
      root.remove();
    },
  };
}
