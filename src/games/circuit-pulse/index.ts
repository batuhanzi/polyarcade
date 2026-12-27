import { createHiDPICanvas, drawLabel, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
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
}

const DEFAULT_CAMPAIGN: SavedCampaign = {
  version: 1,
  unlockedLevel: 1,
  highestCleared: 0,
  currentLevel: 1,
  stars: {},
};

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
    // Diamond
    c.moveTo(cx, cy - r);
    c.lineTo(cx + r, cy);
    c.lineTo(cx, cy + r);
    c.lineTo(cx - r, cy);
    c.closePath();
  } else if (color === 'amber') {
    // Upward triangle
    c.moveTo(cx, cy - r * 1.08);
    c.lineTo(cx + r * 0.98, cy + r * 0.75);
    c.lineTo(cx - r * 0.98, cy + r * 0.75);
    c.closePath();
  } else if (color === 'magenta') {
    // Hexagon
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
  } else {
    // Neutral circle
    c.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
  }
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function createGame(ctx: GameContext): GameInstance {
  let theme: ThemePalette = ctx.getTheme();
  const campaign: SavedCampaign = sanitizeCampaign(
    ctx.loadState<SavedCampaign>(DEFAULT_CAMPAIGN)
  );
  const fx = new FxSystem();

  // DOM Shell inside ctx.container
  const root = document.createElement('div');
  root.className = 'cp-root';

  const toolbar = document.createElement('div');
  toolbar.className = 'cp-toolbar';

  // Left: Level selector
  const navGroup = document.createElement('div');
  navGroup.className = 'cp-group';

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'arcade-btn arcade-btn-sm';
  prevBtn.textContent = '‹';
  prevBtn.title = 'Previous level ([)';
  prevBtn.setAttribute('aria-label', 'Previous level');

  const levelBtn = document.createElement('button');
  levelBtn.type = 'button';
  levelBtn.className = 'cp-level-btn';
  levelBtn.title = 'Choose unlocked level';

  const levelNumEl = document.createElement('span');
  const levelStarEl = document.createElement('span');
  const levelNameEl = document.createElement('span');
  levelNameEl.className = 'cp-level-name';
  levelBtn.append(levelNumEl, levelStarEl, levelNameEl);

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'arcade-btn arcade-btn-sm';
  nextBtn.textContent = '›';
  nextBtn.title = 'Next level (])';
  nextBtn.setAttribute('aria-label', 'Next level');

  navGroup.append(prevBtn, levelBtn, nextBtn);

  // Center: Moves / Par + Targets
  const statsGroup = document.createElement('div');
  statsGroup.className = 'cp-group';

  const movesPill = document.createElement('div');
  movesPill.className = 'cp-pill';
  const movesLbl = document.createElement('span');
  movesLbl.className = 'cp-pill-label';
  movesLbl.textContent = 'Moves';
  const movesVal = document.createElement('span');
  movesVal.className = 'cp-pill-value';
  movesPill.append(movesLbl, movesVal);

  const targetsPill = document.createElement('div');
  targetsPill.className = 'cp-pill';
  const targetsLbl = document.createElement('span');
  targetsLbl.className = 'cp-pill-label';
  targetsLbl.textContent = 'Targets';
  const targetsVal = document.createElement('span');
  targetsVal.className = 'cp-pill-value';
  targetsPill.append(targetsLbl, targetsVal);

  statsGroup.append(movesPill, targetsPill);

  // Right: Undo + Reset
  const actionsGroup = document.createElement('div');
  actionsGroup.className = 'cp-group';

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'arcade-btn arcade-btn-sm';
  undoBtn.textContent = 'Undo';
  undoBtn.title = 'Undo last rotation (Z)';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'arcade-btn arcade-btn-sm';
  resetBtn.textContent = 'Reset Level';
  resetBtn.title = 'Reset current puzzle (R)';

  actionsGroup.append(undoBtn, resetBtn);
  toolbar.append(navGroup, statsGroup, actionsGroup);

  // Level Picker Popover
  const pickerPopover = document.createElement('div');
  pickerPopover.className = 'cp-picker-popover';
  pickerPopover.hidden = true;

  // Canvas Host
  const canvasHost = document.createElement('div');
  canvasHost.className = 'cp-canvas-host';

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
  clearHeading.textContent = 'Circuit Complete!';

  const clearSub = document.createElement('p');

  const clearStats = document.createElement('div');
  clearStats.className = 'cp-modal-stats';

  const modalMovesBox = document.createElement('div');
  modalMovesBox.className = 'cp-modal-stat';
  const modalMovesLbl = document.createElement('span');
  modalMovesLbl.className = 'cp-modal-stat-label';
  modalMovesLbl.textContent = 'Moves';
  const modalMovesVal = document.createElement('span');
  modalMovesVal.className = 'cp-modal-stat-val';
  modalMovesBox.append(modalMovesLbl, modalMovesVal);

  const modalParBox = document.createElement('div');
  modalParBox.className = 'cp-modal-stat';
  const modalParLbl = document.createElement('span');
  modalParLbl.className = 'cp-modal-stat-label';
  modalParLbl.textContent = 'Par';
  const modalParVal = document.createElement('span');
  modalParVal.className = 'cp-modal-stat-val';
  modalParBox.append(modalParLbl, modalParVal);

  clearStats.append(modalMovesBox, modalParBox);

  const clearActions = document.createElement('div');
  clearActions.className = 'arcade-modal-actions';

  const nextLevelModalBtn = document.createElement('button');
  nextLevelModalBtn.type = 'button';
  nextLevelModalBtn.className = 'arcade-btn arcade-btn-primary';
  nextLevelModalBtn.textContent = 'Next Level →';

  const replayModalBtn = document.createElement('button');
  replayModalBtn.type = 'button';
  replayModalBtn.className = 'arcade-btn';
  replayModalBtn.textContent = 'Replay';

  clearActions.append(nextLevelModalBtn, replayModalBtn);

  const clearHint = document.createElement('div');
  clearHint.className = 'cp-modal-hint';
  clearHint.textContent = 'Press Space or Enter for Next Level';

  clearModal.append(
    clearBadge,
    clearHeading,
    clearSub,
    clearStats,
    clearActions,
    clearHint
  );
  clearOverlay.append(clearModal);

  root.append(toolbar, pickerPopover, canvasHost, clearOverlay);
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
  let whisperAlpha = 1;
  let hasInteractedThisLevel = false;

  let shellPaused = false;
  let clearPendingTimer: number | null = null;
  let clearModalOpen = false;
  let destroyed = false;

  const saveCampaign = (): void => {
    ctx.saveState(campaign);
  };

  const computeMetrics = (): BoardMetrics => {
    const padX = 24;
    const padTop = 20;
    const padBottom = 42;
    const availW = Math.max(80, surface.width - padX * 2);
    const availH = Math.max(80, surface.height - padTop - padBottom);
    const cell = Math.max(
      24,
      Math.min(78, Math.floor(Math.min(availW / grid.width, availH / grid.height)))
    );
    const boardW = cell * grid.width;
    const boardH = cell * grid.height;
    const originX = Math.floor((surface.width - boardW) / 2);
    const originY = Math.floor(padTop + (availH - boardH) / 2);
    return { originX, originY, cell, boardW, boardH };
  };

  const syncHud = (): void => {
    const id = currentLevelDef.id;
    const labelStr =
      id <= HANDCRAFTED_COUNT
        ? `Lv ${id} / ${HANDCRAFTED_COUNT}`
        : `Lv ${id} · Endless`;
    levelNumEl.textContent = labelStr;
    levelNameEl.textContent = currentLevelDef.name;

    const starRank = campaign.stars[id] ?? 0;
    if (starRank >= 2) {
      levelStarEl.className = 'cp-star';
      levelStarEl.textContent = '★';
      levelStarEl.title = 'Par achieved!';
    } else if (starRank === 1) {
      levelStarEl.className = 'cp-star-dim';
      levelStarEl.textContent = '★';
      levelStarEl.title = 'Cleared (beat Par for gold star)';
    } else {
      levelStarEl.className = '';
      levelStarEl.textContent = '';
      levelStarEl.title = '';
    }

    movesVal.textContent = `${moves} / ${currentLevelDef.par}`;
    targetsVal.textContent = `${trace.litTargetCount} / ${trace.totalTargetCount}`;
    targetsPill.classList.toggle('is-lit', trace.solved);

    prevBtn.disabled = id <= 1;
    nextBtn.disabled = id >= campaign.unlockedLevel;
    undoBtn.disabled = undoStack.length === 0 || clearModalOpen || clearPendingTimer !== null;

    ctx.onScoreUpdate(
      campaign.highestCleared,
      `Lv. ${id} · Moves ${moves}/${currentLevelDef.par}`
    );
  };

  const renderPicker = (): void => {
    if (pickerPopover.hidden) return;
    pickerPopover.replaceChildren();

    const header = document.createElement('div');
    header.className = 'cp-picker-header';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = `Campaign (${Math.min(campaign.highestCleared, HANDCRAFTED_COUNT)}/${HANDCRAFTED_COUNT})`;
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

    // Endless Mode section (unlocked once Lv 15 cleared)
    if (campaign.unlockedLevel > HANDCRAFTED_COUNT) {
      const endlessRow = document.createElement('div');
      endlessRow.className = 'cp-picker-endless';
      const endlessLbl = document.createElement('span');
      endlessLbl.style.fontSize = '0.8rem';
      endlessLbl.style.color = 'var(--ink-muted)';
      endlessLbl.textContent = `Endless unlocked up to Lv. ${campaign.unlockedLevel}`;
      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'arcade-btn arcade-btn-sm arcade-btn-primary';
      jumpBtn.textContent = `Play Lv ${campaign.unlockedLevel}`;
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
    currentLevelDef = getLevelByNumber(safeNum);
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
    whisperAlpha = preserveInteractionHint ? 0 : 1;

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
        ? 'Campaign Mastered!'
        : `Level ${currentLevelDef.id} Complete`;
    clearSub.textContent =
      currentLevelDef.id === HANDCRAFTED_COUNT
        ? `${currentLevelDef.name} solved — Endless Mode (Lv 16+) unlocked!`
        : currentLevelDef.name;

    if (isPar && isNewHighest) {
      clearBadge.textContent = '★ Par! · New Best Level';
      clearBadge.hidden = false;
    } else if (isPar) {
      clearBadge.textContent = '★ Par!';
      clearBadge.hidden = false;
    } else if (isNewHighest) {
      clearBadge.textContent = 'New Best Level!';
      clearBadge.hidden = false;
    } else {
      clearBadge.hidden = true;
    }

    modalMovesVal.textContent = String(moves);
    modalParVal.textContent = String(currentLevelDef.par);
    nextLevelModalBtn.textContent =
      currentLevelDef.id === HANDCRAFTED_COUNT ? 'Enter Endless Lv 16 →' : 'Next Level →';
    clearOverlay.hidden = false;
    syncHud();
  };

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

    // Celebratory bursts on every lit target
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
      isPar ? '★ PAR!' : 'SOLVED!',
      isPar ? theme.warning : theme.success,
      { size: 22, life: 0.85, vy: -38 }
    );

    clearPendingTimer = 0.42;
    syncHud();
    // Stash flags via closure for when timer completes
    pendingClearIsPar = isPar;
    pendingClearIsNewHighest = isNewHighest;
  };

  let pendingClearIsPar = false;
  let pendingClearIsNewHighest = false;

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
      ctx.audio.playPulse(520 + nextLit.size * 90);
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
    moves = Math.max(0, moves - 1);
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
  // Canvas Rendering (Zero #fff/#000, Zero shadowBlur, Zero lighter)
  // =========================================================================

  const drawTileBase = (
    c: CanvasRenderingContext2D,
    tile: Tile,
    x: number,
    y: number,
    cell: number,
    isHover: boolean,
    pop: number
  ): void => {
    const inset = Math.max(2, cell * 0.065);
    const rx = x + inset;
    const ry = y + inset;
    const rw = cell - inset * 2;
    const rh = cell - inset * 2;
    const radius = Math.max(4, cell * 0.14);

    if (tile.kind === 'empty') {
      return;
    }

    if (tile.kind === 'wall') {
      roundedRectPath(c, rx, ry, rw, rh, radius);
      c.fillStyle = theme.surfaceAlt;
      c.fill();
      c.strokeStyle = theme.border;
      c.lineWidth = 1.5;
      c.stroke();

      // Subtle architectural diagonal hatch
      c.save();
      roundedRectPath(c, rx + 2, ry + 2, rw - 4, rh - 4, Math.max(2, radius - 2));
      c.clip();
      c.strokeStyle = theme.border;
      c.globalAlpha = theme.mode === 'dark' ? 0.55 : 0.7;
      c.lineWidth = 1.25;
      const step = Math.max(8, cell * 0.24);
      for (let d = -rh; d < rw + rh; d += step) {
        c.beginPath();
        c.moveTo(rx + d, ry);
        c.lineTo(rx + d - rh, ry + rh);
        c.stroke();
      }
      c.restore();
      return;
    }

    const scale = 1 + pop * 0.055;
    c.save();
    c.translate(x + cell / 2, y + cell / 2);
    c.scale(scale, scale);
    c.translate(-(x + cell / 2), -(y + cell / 2));

    if (tile.rotatable) {
      // Rotatable card with corner ticks & hover highlight
      roundedRectPath(c, rx, ry, rw, rh, radius);
      c.fillStyle = theme.surface;
      c.fill();

      if (isHover) {
        c.save();
        c.globalAlpha = theme.mode === 'dark' ? 0.14 : 0.1;
        c.fillStyle = theme.accent;
        c.fill();
        c.restore();
      }

      c.strokeStyle = isHover ? theme.accent : theme.border;
      c.lineWidth = isHover ? 2 : 1.5;
      c.stroke();

      // Distinct 4 corner L-ticks signifying rotatable interaction
      const tickOff = Math.max(4, cell * 0.13);
      const tickLen = Math.max(4, cell * 0.11);
      c.strokeStyle = isHover ? theme.accent : theme.inkMuted;
      c.globalAlpha = isHover ? 0.95 : 0.65;
      c.lineWidth = 1.6;
      c.lineCap = 'round';
      const x0 = x + tickOff;
      const y0 = y + tickOff;
      const x1 = x + cell - tickOff;
      const y1 = y + cell - tickOff;

      c.beginPath();
      // Top-left
      c.moveTo(x0, y0 + tickLen);
      c.lineTo(x0, y0);
      c.lineTo(x0 + tickLen, y0);
      // Top-right
      c.moveTo(x1 - tickLen, y0);
      c.lineTo(x1, y0);
      c.lineTo(x1, y0 + tickLen);
      // Bottom-right
      c.moveTo(x1, y1 - tickLen);
      c.lineTo(x1, y1);
      c.lineTo(x1 - tickLen, y1);
      // Bottom-left
      c.moveTo(x0 + tickLen, y1);
      c.lineTo(x0, y1);
      c.lineTo(x0, y1 - tickLen);
      c.stroke();
    } else if (tile.kind === 'mirror' || tile.kind === 'splitter') {
      // Fixed relay plate with corner rivet pins
      roundedRectPath(c, rx, ry, rw, rh, radius);
      c.fillStyle = theme.surfaceAlt;
      c.fill();
      c.strokeStyle = theme.border;
      c.lineWidth = 1.25;
      c.stroke();

      const pinOff = Math.max(6, cell * 0.17);
      const pinR = Math.max(1.6, cell * 0.036);
      c.fillStyle = theme.inkMuted;
      c.globalAlpha = 0.58;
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

  const drawBeams = (c: CanvasRenderingContext2D, m: BoardMetrics): void => {
    if (trace.segments.length === 0) return;

    const isDark = theme.mode === 'dark';
    const auraW = Math.max(6, m.cell * 0.24);
    const midW = Math.max(3.5, m.cell * 0.11);
    const coreW = Math.max(1.8, m.cell * 0.048);
    const dashLen = Math.max(6, m.cell * 0.2);
    const gapLen = Math.max(8, m.cell * 0.28);
    const flowOffset = -(animTime * m.cell * 1.45);

    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';

    // Pass 1: Wide translucent aura
    c.globalAlpha = isDark ? 0.2 : 0.13;
    c.lineWidth = auraW;
    for (const seg of trace.segments) {
      c.strokeStyle = beamHex(seg.color, theme);
      c.beginPath();
      c.moveTo(m.originX + seg.fromX * m.cell, m.originY + seg.fromY * m.cell);
      c.lineTo(m.originX + seg.toX * m.cell, m.originY + seg.toY * m.cell);
      c.stroke();
    }

    // Pass 2: Mid intensity beam
    c.globalAlpha = isDark ? 0.52 : 0.4;
    c.lineWidth = midW;
    for (const seg of trace.segments) {
      c.strokeStyle = beamHex(seg.color, theme);
      c.beginPath();
      c.moveTo(m.originX + seg.fromX * m.cell, m.originY + seg.fromY * m.cell);
      c.lineTo(m.originX + seg.toX * m.cell, m.originY + seg.toY * m.cell);
      c.stroke();
    }

    // Pass 3: Crisp core beam
    c.globalAlpha = 0.96;
    c.lineWidth = coreW;
    for (const seg of trace.segments) {
      c.strokeStyle = beamHex(seg.color, theme);
      c.beginPath();
      c.moveTo(m.originX + seg.fromX * m.cell, m.originY + seg.fromY * m.cell);
      c.lineTo(m.originX + seg.toX * m.cell, m.originY + seg.toY * m.cell);
      c.stroke();
    }

    // Pass 4: Animated directional flowing dashes
    c.setLineDash([dashLen, gapLen]);
    c.lineDashOffset = flowOffset;
    c.lineWidth = Math.max(1.5, coreW * 0.9);
    c.strokeStyle = theme.ink;
    c.globalAlpha = isDark ? 0.72 : 0.38;
    for (const seg of trace.segments) {
      c.beginPath();
      c.moveTo(m.originX + seg.fromX * m.cell, m.originY + seg.fromY * m.cell);
      c.lineTo(m.originX + seg.toX * m.cell, m.originY + seg.toY * m.cell);
      c.stroke();
    }
    c.setLineDash([]);

    // Pass 5: Impact sparks at walls, splitter shields, and edges
    for (const imp of trace.impacts) {
      if (imp.kind === 'target') continue;
      const ix = m.originX + imp.x * m.cell;
      const iy = m.originY + imp.y * m.cell;
      const col = beamHex(imp.color, theme);
      const pulse = 0.85 + 0.25 * Math.sin(animTime * 9 + ix);

      c.globalAlpha = isDark ? 0.35 : 0.24;
      c.fillStyle = col;
      c.beginPath();
      c.arc(ix, iy, Math.max(4, m.cell * 0.11) * pulse, 0, Math.PI * 2);
      c.fill();

      c.globalAlpha = 0.95;
      c.beginPath();
      c.arc(ix, iy, Math.max(2, m.cell * 0.05), 0, Math.PI * 2);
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
    const pop = tilePops[idx] ?? 0;

    if (tile.kind === 'mirror') {
      const angle = visualAngles[idx] ?? tile.rot * (Math.PI / 2);
      const len = cell * 0.33;
      const scale = 1 + pop * 0.08;

      c.save();
      c.translate(cx, cy);
      c.rotate(angle);
      c.scale(scale, scale);

      // Backing metallic housing along '/' (-len,+len) -> (+len,-len)
      c.strokeStyle = theme.border;
      c.lineWidth = Math.max(5.5, cell * 0.14);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-len, len);
      c.lineTo(len, -len);
      c.stroke();

      // Reflective specular edge
      c.strokeStyle = tile.rotatable ? theme.ink : theme.inkMuted;
      c.lineWidth = Math.max(2.4, cell * 0.062);
      c.beginPath();
      c.moveTo(-len * 0.92, len * 0.92);
      c.lineTo(len * 0.92, -len * 0.92);
      c.stroke();

      // Accent prism glint in center
      c.fillStyle = tile.rotatable ? theme.accent : theme.inkMuted;
      c.beginPath();
      c.arc(0, 0, Math.max(2.4, cell * 0.058), 0, Math.PI * 2);
      c.fill();

      c.restore();
      return;
    }

    if (tile.kind === 'splitter') {
      const angle = visualAngles[idx] ?? tile.rot * (Math.PI / 2);
      const arm = cell * 0.34;
      const shieldY = cell * 0.24;
      const shieldHalfW = cell * 0.26;
      const diamond = cell * 0.15;
      const scale = 1 + pop * 0.08;

      c.save();
      c.translate(cx, cy);
      c.rotate(angle);
      c.scale(scale, scale);

      // 3 open conduit arms (N, E, W in local rot=0 space)
      c.strokeStyle = theme.inkMuted;
      c.lineWidth = Math.max(3, cell * 0.085);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, -arm);
      c.moveTo(-arm, 0);
      c.lineTo(arm, 0);
      c.stroke();

      // Open port collars
      c.fillStyle = theme.ink;
      const portR = Math.max(2, cell * 0.048);
      for (const [px, py] of [
        [0, -arm],
        [arm, 0],
        [-arm, 0],
      ]) {
        c.beginPath();
        c.arc(px, py, portR, 0, Math.PI * 2);
        c.fill();
      }

      // Closed metallic back shield on S (+shieldY)
      c.strokeStyle = theme.border;
      c.lineWidth = Math.max(4.5, cell * 0.11);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-shieldHalfW, shieldY);
      c.lineTo(shieldHalfW, shieldY);
      c.stroke();

      c.strokeStyle = theme.inkMuted;
      c.lineWidth = Math.max(1.5, cell * 0.036);
      c.beginPath();
      c.moveTo(-shieldHalfW * 0.8, shieldY);
      c.lineTo(shieldHalfW * 0.8, shieldY);
      c.stroke();

      // Center diamond prism crystal
      c.beginPath();
      c.moveTo(0, -diamond);
      c.lineTo(diamond, 0);
      c.lineTo(0, diamond);
      c.lineTo(-diamond, 0);
      c.closePath();
      c.fillStyle = theme.surface;
      c.fill();
      c.save();
      c.globalAlpha = 0.28;
      c.fillStyle = theme.accent;
      c.fill();
      c.restore();
      c.strokeStyle = tile.rotatable ? theme.accent : theme.inkMuted;
      c.lineWidth = 1.8;
      c.stroke();

      c.restore();
      return;
    }

    if (tile.kind === 'source') {
      const col = beamHex(
        tile.color === 'amber' || tile.color === 'magenta' ? tile.color : 'cyan',
        theme
      );
      const r = cell * 0.34;
      const dx = DX[tile.rot];
      const dy = DY[tile.rot];

      c.save();
      // Emitter octagonal housing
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

      // Directional nozzle cap
      const nx = cx + dx * (r * 0.96);
      const ny = cy + dy * (r * 0.96);
      c.fillStyle = col;
      c.beginPath();
      c.arc(nx, ny, Math.max(3, cell * 0.085), 0, Math.PI * 2);
      c.fill();

      // Pulsing core
      const pulse = 0.9 + 0.12 * Math.sin(animTime * 5);
      c.save();
      c.globalAlpha = 0.28;
      c.fillStyle = col;
      c.beginPath();
      c.arc(cx, cy, r * 0.65 * pulse, 0, Math.PI * 2);
      c.fill();
      c.restore();

      c.fillStyle = col;
      drawColorGlyph(
        c,
        tile.color === 'amber' || tile.color === 'magenta' ? tile.color : 'cyan',
        cx,
        cy,
        cell * 0.14
      );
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
      // Octagonal optical lens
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
      c.globalAlpha = theme.mode === 'dark' ? 0.25 : 0.18;
      c.fillStyle = col;
      c.fill();
      c.restore();

      c.strokeStyle = col;
      c.lineWidth = 2.2;
      c.stroke();

      // Inner colorblind-friendly glyph
      drawColorGlyph(c, fColor, cx, cy, cell * 0.13);
      c.strokeStyle = col;
      c.lineWidth = 1.8;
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
      const r = cell * 0.32;
      const scale = 1 + pop * 0.12;

      c.save();
      c.translate(cx, cy);
      c.scale(scale, scale);

      if (satisfied) {
        const pulse = 1 + 0.1 * Math.sin(animTime * 6.5);
        c.save();
        c.globalAlpha = theme.mode === 'dark' ? 0.26 : 0.18;
        c.fillStyle = col;
        c.beginPath();
        c.arc(0, 0, r * 1.24 * pulse, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }

      // Base ring
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.fillStyle = theme.surface;
      c.fill();

      if (satisfied) {
        c.save();
        c.globalAlpha = theme.mode === 'dark' ? 0.34 : 0.24;
        c.fillStyle = col;
        c.fill();
        c.restore();
      }

      c.strokeStyle = col;
      c.lineWidth = satisfied ? 2.6 : 2;
      if (req === 'any' && !satisfied) {
        c.setLineDash([4, 3]);
      }
      c.stroke();
      c.setLineDash([]);

      // Wrong-color mismatch cue
      if (wrongColorOnly) {
        c.strokeStyle = theme.danger;
        c.lineWidth = 1.6;
        c.setLineDash([3, 3]);
        c.beginPath();
        c.arc(0, 0, r * 1.18, 0, Math.PI * 2);
        c.stroke();
        c.setLineDash([]);
      }

      // Center emblem
      drawColorGlyph(c, req, 0, 0, cell * 0.145);
      if (satisfied) {
        c.fillStyle = col;
        c.fill();
      } else {
        c.strokeStyle = col;
        c.lineWidth = 1.7;
        c.stroke();
      }

      c.restore();
    }
  };

  const render = (): void => {
    const { ctx: c, width, height } = surface;
    const m = computeMetrics();

    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    c.save();
    fx.shake.apply(c);

    // Outer board chassis
    const framePad = 8;
    roundedRectPath(
      c,
      m.originX - framePad,
      m.originY - framePad,
      m.boardW + framePad * 2,
      m.boardH + framePad * 2,
      14
    );
    c.fillStyle = theme.bg;
    c.fill();
    c.strokeStyle = trace.solved ? theme.success : theme.border;
    c.lineWidth = trace.solved ? 2 : 1.5;
    c.stroke();

    // Subtle grid lines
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

    // Layer 1: Tile bases (cards, corner ticks, pins, walls)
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

    // Layer 2: Laser beams with flowing dashes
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

    // Layer 5: Diegetic onboarding / level whisper (fades after first action)
    const hintText = currentLevelDef.hint;
    if (hintText && whisperAlpha > 0.02) {
      drawLabel(c, hintText, width / 2, m.originY + m.boardH + 26, {
        color: theme.inkMuted,
        fontSize: 12.5,
        fontWeight: 500,
        align: 'center',
        baseline: 'middle',
        alpha: whisperAlpha,
        maxWidth: width - 32,
      });
    } else if (!clearModalOpen) {
      // Subtle legend strip below board when whisper is gone
      const legend =
        currentLevelDef.procedural
          ? `Endless Lv. ${currentLevelDef.id} · Click: Rotate CW · Right-click: CCW · Z: Undo`
          : 'Click: Rotate CW · Right-click: CCW · Z: Undo';
      drawLabel(c, legend, width / 2, m.originY + m.boardH + 26, {
        color: theme.inkMuted,
        fontSize: 11.5,
        fontWeight: 500,
        align: 'center',
        baseline: 'middle',
        alpha: 0.72,
        maxWidth: width - 32,
      });
    }

    c.restore();
  };

  // =========================================================================
  // Game Loop
  // =========================================================================

  const loop = createGameLoop((dt) => {
    const simDt = fx.update(dt);
    animTime += simDt;

    // Smooth visual rotation interpolation & pop decay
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

    if (hasInteractedThisLevel && whisperAlpha > 0) {
      whisperAlpha = Math.max(0, whisperAlpha - simDt * 2.8);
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
    const pos = getPointerPos(surface.canvas, e);
    const idx = hitTestTile(pos.x, pos.y);
    if (idx < 0) {
      pickerPopover.hidden = true;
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

  // Toolbar & Modal buttons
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
