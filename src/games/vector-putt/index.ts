import './style.css';
import { createHiDPICanvas, drawLabel, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import { isTouch } from '../../core/viewport';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import { openConfirm } from '../../core/confirm';
import { readHoleBests, withHoleBest } from './bests';
import { HOLES, TOTAL_PAR } from './levels';
import {
  CUP_RADIUS,
  MAX_LAUNCH_SPEED,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  collectHoleSegments,
  computeTrajectoryPreview,
  createBall,
  getBumperVertices,
  isBallMoving,
  pointInPolygon,
  stepBallPhysics,
  type BallState,
  type HoleDef,
  type SandTrap,
  type Vec2,
  type WallSegment,
} from './physics';
import { t } from './tr';

const CANCEL_DRAG_PX = 12;
const MAX_DRAG_PX = 175;
const BANNER_DURATION = 1.2;
const STROKE_CAP_OVER_PAR = 5;
const MAX_TRAIL_POINTS = 14;
const STROKE_LIMITS = HOLES.map((h) => h.par + STROKE_CAP_OVER_PAR);

/** Tight active course framing inside 960x560 world space (~23% larger on screen) */
const COURSE_MIN_X = 76;
const COURSE_MAX_X = 884;
const COURSE_MIN_Y = 56;
const COURSE_MAX_Y = 514;
const COURSE_SPAN_H = COURSE_MAX_Y - COURSE_MIN_Y;

/** 'scorecard' is the end of a round, or of a hole in practice */
type RoundPhase = 'aiming' | 'rolling' | 'hole-complete' | 'scorecard';

interface BannerInfo {
  title: string;
  subtitle: string;
  tone: 'success' | 'accent' | 'warning' | 'danger';
  elapsed: number;
}

interface ViewportTransform {
  scale: number;
  /** Turned a quarter to the left: the tee is at the bottom of an upright phone */
  upright: boolean;
  offsetX: number;
  offsetY: number;
}

interface WallJoint {
  x: number;
  y: number;
  angled: boolean;
}

interface SandStipple {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

function getHoleOutcome(
  strokes: number,
  par: number,
  sunk: boolean
): { title: string; tone: BannerInfo['tone'] } {
  const diff = strokes - par;
  if (!sunk) {
    return { title: t('Stroke Limit'), tone: 'danger' };
  }
  if (strokes === 1) {
    return { title: t('Hole-in-One!'), tone: 'success' };
  }
  if (diff <= -2) {
    return { title: t('Eagle!'), tone: 'success' };
  }
  if (diff === -1) {
    return { title: t('Birdie!'), tone: 'success' };
  }
  if (diff === 0) {
    return { title: t('Par'), tone: 'accent' };
  }
  if (diff === 1) {
    return { title: t('Bogey'), tone: 'warning' };
  }
  if (diff === 2) {
    return { title: t('Double Bogey'), tone: 'warning' };
  }
  return { title: `+${diff}`, tone: 'danger' };
}

function formatRelativeToPar(diff: number): string {
  if (diff === 0) return t('Even Par');
  return diff < 0 ? t('{n} Under Par', { n: -diff }) : t('{n} Over Par', { n: diff });
}

const strokesText = (n: number): string => t(n === 1 ? '{n} stroke' : '{n} strokes', { n });

function buildWallJoints(segments: readonly WallSegment[]): WallJoint[] {
  const map = new Map<string, WallJoint>();
  const addPoint = (x: number, y: number, angled: boolean): void => {
    const key = `${Math.round(x * 2)},${Math.round(y * 2)}`;
    const existing = map.get(key);
    if (existing) {
      if (angled) existing.angled = true;
    } else {
      map.set(key, { x, y, angled });
    }
  };

  for (const seg of segments) {
    if (seg.kind === 'bumper') continue;
    const isAngled = seg.kind === 'angled';
    addPoint(seg.ax, seg.ay, isAngled);
    addPoint(seg.bx, seg.by, isAngled);
  }
  return Array.from(map.values());
}

function buildSandStipples(holeId: number, traps: readonly SandTrap[]): SandStipple[][] {
  return traps.map((trap, trapIdx) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of trap.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    // Deterministic LCG seeded per hole & trap so sand grains never flicker
    let seed = ((holeId * 7919 + trapIdx * 104729 + 31337) >>> 0) || 1;
    const nextRand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const dots: SandStipple[] = [];
    const step = 11;
    for (let gx = minX + 5; gx <= maxX - 5; gx += step) {
      for (let gy = minY + 5; gy <= maxY - 5; gy += step) {
        const px = gx + (nextRand() - 0.5) * 6.5;
        const py = gy + (nextRand() - 0.5) * 6.5;
        if (pointInPolygon(px, py, trap.points)) {
          dots.push({
            x: px,
            y: py,
            r: 0.95 + nextRand() * 1.15,
            alpha: 0.38 + nextRand() * 0.34,
          });
        }
      }
    }
    return dots;
  });
}

export function createGame(ctx: GameContext): GameInstance {
  const surface = createHiDPICanvas(ctx.container);
  const fx = new FxSystem();
  let theme: ThemePalette = ctx.getTheme();

  let destroyed = false;
  let shellPaused = false;
  let elapsedTime = 0;

  // Course & round state
  let holeIndex = 0;
  let hole: HoleDef = HOLES[0];
  let holeSegments: WallSegment[] = collectHoleSegments(hole);
  let wallJoints: WallJoint[] = buildWallJoints(holeSegments);
  let sandStipples: SandStipple[][] = buildSandStipples(hole.id, hole.sandTraps);
  let ball: BallState = createBall(hole.start.x, hole.start.y);
  let holeStrokes = 0;
  let totalStrokes = 0;
  let holeScores: (number | null)[] = HOLES.map(() => null);
  let phase: RoundPhase = 'aiming';
  let scoreSubmitted = false;

  /** Playing single holes: no round, and nothing to lose */
  let practice = false;
  let holeBests = readHoleBests(ctx.loadState<unknown>(null), STROKE_LIMITS);
  /** Holes with a new best in this round, or in this practice try */
  const newBests = new Set<number>();

  // Diegetic onboarding hint (fades smoothly after first putt)
  let hasTakenFirstPutt = false;

  // Visual animation state
  let cupSinkProgress = 0;
  let banner: BannerInfo | null = null;
  const trail: Vec2[] = [];
  const bumperPulses = new Map<string, number>();
  let boostSfxCooldown = 0;

  // Pointer slingshot state
  let activePointerId: number | null = null;
  let dragStartScreen: Vec2 | null = null;
  let dragCurrScreen: Vec2 | null = null;

  // Viewport transform (tight course framing -> canvas CSS pixels)
  let view: ViewportTransform = { scale: 1, upright: false, offsetX: 0, offsetY: 0 };

  // =========================================================================
  // Floating Studio HUD Pill & Diegetic Hint (DOM inside ctx.container)
  // =========================================================================

  const hudBar = document.createElement('div');
  hudBar.className = 'vp-hud-bar';

  const hudPill = document.createElement('div');
  hudPill.className = 'vp-hud-pill';

  const leftGroup = document.createElement('div');
  leftGroup.className = 'vp-hud-group';
  const hudHoleTag = document.createElement('span');
  hudHoleTag.className = 'vp-hud-hole-tag';
  const hudHoleName = document.createElement('span');
  hudHoleName.className = 'vp-hud-hole-name';
  const hudParChip = document.createElement('span');
  hudParChip.className = 'vp-hud-par';
  leftGroup.append(hudHoleTag, hudHoleName, hudParChip);

  const sep1 = document.createElement('span');
  sep1.className = 'vp-hud-sep';
  sep1.setAttribute('aria-hidden', 'true');

  const hudDotsWrap = document.createElement('div');
  hudDotsWrap.className = 'vp-hud-dots';
  hudDotsWrap.setAttribute('aria-label', t('9-hole progress'));
  const hudDotEls: HTMLSpanElement[] = [];
  for (let i = 0; i < HOLES.length; i++) {
    const dot = document.createElement('span');
    dot.className = 'vp-hud-dot';
    hudDotsWrap.appendChild(dot);
    hudDotEls.push(dot);
  }

  const sep2 = document.createElement('span');
  sep2.className = 'vp-hud-sep';
  sep2.setAttribute('aria-hidden', 'true');

  const hudStrokesEl = document.createElement('span');
  hudStrokesEl.className = 'vp-hud-strokes';

  const makeButton = (
    label: string,
    className: string,
    onClick: (byKeyboard: boolean) => void
  ): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `arcade-btn ${className}`.trim();
    btn.textContent = label;
    btn.addEventListener('click', (e) => {
      btn.blur();
      if (shellPaused || closeConfirm) return;
      ctx.audio.playClick();
      onClick(e.detail === 0);
    });
    return btn;
  };

  const holesBtn = makeButton(t('Practice'), 'vp-hud-btn', (byKeyboard) => openPicker(byKeyboard));
  const roundBtn = makeButton(t('Play a Round'), 'vp-hud-btn', () => restartRound());
  for (const btn of [holesBtn, roundBtn]) {
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    // Reached with Tab: keep the native press, which the shell only allows inside overlays
    btn.addEventListener('keydown', (e) => {
      if (e.code === t('Space') || e.code === 'Enter' || e.code === 'NumpadEnter') e.stopPropagation();
    });
  }

  hudPill.append(leftGroup, sep1, hudDotsWrap, sep2, hudStrokesEl);
  hudBar.append(hudPill, holesBtn, roundBtn);
  ctx.container.appendChild(hudBar);

  const dragHintEl = document.createElement('div');
  dragHintEl.className = 'vp-drag-hint';
  dragHintEl.textContent =
    isTouch()
      ? t('Drag back anywhere to aim & putt · Return to the start to cancel')
      : t('Drag back anywhere to aim & putt · Return to the start or right-click to cancel');
  ctx.container.appendChild(dragHintEl);

  // Scorecard modal DOM (owned inside ctx.container)
  const scorecardOverlay = document.createElement('div');
  scorecardOverlay.className = 'arcade-overlay';
  scorecardOverlay.hidden = true;
  ctx.container.appendChild(scorecardOverlay);

  // The nine holes to practice, above the scorecard; play is frozen while it is open
  const pickerOverlay = document.createElement('div');
  pickerOverlay.className = 'arcade-overlay';
  pickerOverlay.hidden = true;
  ctx.container.appendChild(pickerOverlay);

  const syncFloatingHud = (): void => {
    hudHoleTag.textContent = t('HOLE {n}', { n: practice ? hole.id : `${hole.id}/${HOLES.length}` });
    hudHoleName.textContent = t(hole.name);
    hudParChip.textContent = t('PAR {n}', { n: hole.par });

    const maxStrokes = STROKE_LIMITS[holeIndex];
    hudStrokesEl.textContent = t('Stroke {n}', { n: `${holeStrokes}/${maxStrokes}` });
    hudStrokesEl.className = 'vp-hud-strokes';
    if (holeStrokes === 0) {
      hudStrokesEl.classList.add('is-muted');
    } else if (holeStrokes >= maxStrokes - 1) {
      hudStrokesEl.classList.add('is-danger');
    } else if (holeStrokes > hole.par) {
      hudStrokesEl.classList.add('is-warn');
    }

    for (let i = 0; i < HOLES.length; i++) {
      const dot = hudDotEls[i];
      const sc = holeScores[i];
      const isCurrent = i === holeIndex && phase !== 'scorecard';
      dot.className = 'vp-hud-dot';
      if (sc !== null) {
        const diff = sc - HOLES[i].par;
        if (diff < 0) dot.classList.add('is-birdie');
        else if (diff === 0) dot.classList.add('is-par');
        else if (diff === 1) dot.classList.add('is-bogey');
        else dot.classList.add('is-over');
      } else if (isCurrent) {
        dot.classList.add('is-current');
      }
    }

    // In practice the round's dots make room for the way back to a round
    hudBar.classList.toggle('is-practice', practice);
    holesBtn.textContent = practice ? t('Holes') : t('Practice');
    roundBtn.hidden = !practice;
    hudBar.hidden = phase === 'scorecard';
    dragHintEl.classList.toggle('is-hidden', hasTakenFirstPutt || phase === 'scorecard');
  };

  const updateViewport = (): void => {
    const { width, height } = surface;
    const padX = Math.max(8, Math.min(30, width * 0.025));
    const padTop = Math.max(54, Math.min(64, height * 0.095));
    const upright = height > width * 1.15;
    // Leaves room for the drag hint
    const padBottom = upright && width < 500 ? 60 : Math.max(24, Math.min(38, height * 0.055));
    const availW = Math.max(1, width - padX * 2);
    const availH = Math.max(1, height - padTop - padBottom);
    let [minX, maxX, minY, maxY] = [COURSE_MIN_X, COURSE_MAX_X, COURSE_MIN_Y, COURSE_MAX_Y];
    if (width < 700 || height < 480) {
      // Small screens: frame this hole alone instead of the space the largest hole needs
      const xs = holeSegments.flatMap((seg) => [seg.ax, seg.bx]);
      const ys = holeSegments.flatMap((seg) => [seg.ay, seg.by]);
      const margin = 14;
      minX = Math.min(...xs) - margin;
      maxX = Math.max(...xs) + margin;
      minY = Math.min(...ys) - margin;
      maxY = Math.max(...ys) + margin;
    }
    const spanX = maxX - minX;
    const spanY = maxY - minY;
    const scale = upright
      ? Math.min(availW / spanY, availH / spanX)
      : Math.min(availW / spanX, availH / spanY);
    const midX = width * 0.5;
    const midY = padTop + availH * 0.5;
    const cx = ((minX + maxX) / 2) * scale;
    const cy = ((minY + maxY) / 2) * scale;
    // Upright, a course point (x, y) is drawn at (y, -x)
    view = upright
      ? { scale, upright, offsetX: midX - cy, offsetY: midY + cx }
      : { scale, upright, offsetX: midX - cx, offsetY: midY - cy };
  };

  const syncStageScore = (): void => {
    ctx.showBest(practice ? holeBests[holeIndex] : ctx.getBest());
    if (practice) {
      ctx.onScoreUpdate(holeStrokes, t('Practice · Hole {n}', { n: hole.id }));
    } else if (phase === 'scorecard') {
      ctx.onScoreUpdate(totalStrokes, t('Final · 9/9'));
    } else {
      ctx.onScoreUpdate(totalStrokes, t('Hole {n} · Par {par}', { n: `${hole.id}/${HOLES.length}`, par: hole.par }));
    }
    syncFloatingHud();
  };

  const cancelAim = (): void => {
    if (activePointerId !== null) {
      try {
        if (surface.canvas.hasPointerCapture(activePointerId)) {
          surface.canvas.releasePointerCapture(activePointerId);
        }
      } catch {
        // Ignore if pointer capture is already released
      }
    }
    activePointerId = null;
    dragStartScreen = null;
    dragCurrScreen = null;
  };

  const loadHole = (index: number): void => {
    holeIndex = index;
    hole = HOLES[holeIndex];
    holeSegments = collectHoleSegments(hole);
    updateViewport();
    wallJoints = buildWallJoints(holeSegments);
    sandStipples = buildSandStipples(hole.id, hole.sandTraps);
    ball = createBall(hole.start.x, hole.start.y);
    holeStrokes = 0;
    phase = 'aiming';
    cupSinkProgress = 0;
    banner = null;
    trail.length = 0;
    bumperPulses.clear();
    fx.clear();
    cancelAim();
    syncStageScore();
  };

  const getPullVector = (): {
    pullDist: number;
    power: number;
    dirX: number;
    dirY: number;
    cancelled: boolean;
  } | null => {
    if (!dragStartScreen || !dragCurrScreen) return null;
    const sx = dragStartScreen.x - dragCurrScreen.x;
    const sy = dragStartScreen.y - dragCurrScreen.y;
    // From screen to course directions
    const dx = view.upright ? -sy : sx;
    const dy = view.upright ? sx : sy;
    const dist = Math.hypot(dx, dy);
    if (dist < CANCEL_DRAG_PX) {
      return { pullDist: dist, power: 0, dirX: 0, dirY: 0, cancelled: true };
    }
    const power = Math.min(1, (dist - CANCEL_DRAG_PX) / (MAX_DRAG_PX - CANCEL_DRAG_PX));
    return {
      pullDist: dist,
      power,
      dirX: dx / dist,
      dirY: dy / dist,
      cancelled: false,
    };
  };

  const beginHoleComplete = (sunk: boolean): void => {
    phase = 'hole-complete';
    holeScores[holeIndex] = holeStrokes;
    const improved = sunk ? withHoleBest(holeBests, holeIndex, holeStrokes) : null;
    if (improved) {
      holeBests = improved;
      newBests.add(holeIndex);
      ctx.saveState({ holeBests });
    }
    syncStageScore();

    const outcome = getHoleOutcome(holeStrokes, hole.par, sunk);
    const diff = holeStrokes - hole.par;
    const diffStr = diff === 0 ? 'E' : diff > 0 ? `+${diff}` : `${diff}`;
    banner = {
      title: outcome.title,
      subtitle: t('Hole {n} · {strokes} ({diff})', {
        n: hole.id,
        strokes: strokesText(holeStrokes),
        diff: diffStr,
      }),
      tone: outcome.tone,
      elapsed: 0,
    };

    if (sunk) {
      const burstColor =
        outcome.tone === 'success'
          ? theme.success
          : outcome.tone === 'accent'
            ? theme.accent
            : theme.warning;
      fx.burst(hole.cup.x, hole.cup.y, burstColor, 26, {
        speedMin: 70,
        speedMax: 240,
        size: 4.5,
        life: 0.65,
        shape: 'triangle',
        drag: 2.8,
      });
      fx.burst(hole.cup.x, hole.cup.y, theme.accent, 14, {
        speedMin: 40,
        speedMax: 150,
        size: 3.5,
        life: 0.5,
        shape: 'square',
      });
      fx.shockwave(hole.cup.x, hole.cup.y, burstColor, {
        startRadius: CUP_RADIUS * 0.6,
        maxRadius: 78,
        life: 0.45,
        lineWidth: 3,
      });
      fx.shockwave(hole.cup.x, hole.cup.y, theme.accent, {
        startRadius: CUP_RADIUS * 0.3,
        maxRadius: 48,
        life: 0.35,
        lineWidth: 2,
      });
      fx.shakeScreen(outcome.tone === 'success' ? 4.5 : 2.5, 0.16);
      if (holeStrokes === 1 || diff <= -1) {
        ctx.audio.playWin();
      } else {
        ctx.audio.playScore(1);
      }
    } else {
      ctx.audio.playFail();
    }
  };

  const openScorecard = (): void => {
    phase = 'scorecard';
    banner = null;
    syncStageScore();

    let isNewBest = false;
    if (!scoreSubmitted) {
      scoreSubmitted = true;
      isNewBest = ctx.submitScore(totalStrokes);
      ctx.showBest(ctx.getBest());
    }

    const relPar = totalStrokes - TOTAL_PAR;
    const relClass = relPar < 0 ? 'is-under' : relPar === 0 ? 'is-even' : 'is-over';

    const modal = document.createElement('div');
    modal.className = 'arcade-modal vp-scorecard-modal';

    if (isNewBest) {
      const badge = document.createElement('div');
      badge.className = 'arcade-badge-best';
      badge.textContent = t('★ New Best Round');
      modal.appendChild(badge);
    }

    const heading = document.createElement('h2');
    heading.textContent = t('9-Hole Scorecard');
    modal.appendChild(heading);

    const summary = document.createElement('div');
    summary.className = 'vp-summary-row';

    const totalEl = document.createElement('span');
    totalEl.className = 'vp-total-strokes';
    totalEl.textContent = t('{n} Strokes', { n: totalStrokes });

    const relEl = document.createElement('span');
    relEl.className = `vp-total-rel ${relClass}`;
    relEl.textContent = formatRelativeToPar(relPar);

    summary.append(totalEl, relEl);
    modal.appendChild(summary);

    // 9-Hole Table
    const tableWrap = document.createElement('div');
    tableWrap.className = 'vp-card-table-wrap';

    const table = document.createElement('table');
    table.className = 'vp-card-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const holeTh = document.createElement('th');
    holeTh.textContent = t('Hole');
    headRow.appendChild(holeTh);
    for (const h of HOLES) {
      const th = document.createElement('th');
      th.textContent = String(h.id);
      th.title = t(h.name);
      headRow.appendChild(th);
    }
    const totTh = document.createElement('th');
    totTh.className = 'vp-col-total';
    totTh.textContent = t('Tot');
    headRow.appendChild(totTh);
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');

    // Par row
    const parRow = document.createElement('tr');
    const parLabel = document.createElement('td');
    parLabel.className = 'vp-row-head';
    parLabel.textContent = t('Par');
    parRow.appendChild(parLabel);
    for (const h of HOLES) {
      const td = document.createElement('td');
      td.textContent = String(h.par);
      parRow.appendChild(td);
    }
    const parTotal = document.createElement('td');
    parTotal.className = 'vp-col-total';
    parTotal.textContent = String(TOTAL_PAR);
    parRow.appendChild(parTotal);
    tbody.appendChild(parRow);

    // Strokes row
    const scoreRow = document.createElement('tr');
    const scoreLabel = document.createElement('td');
    scoreLabel.className = 'vp-row-head';
    scoreLabel.textContent = t('Score');
    scoreRow.appendChild(scoreLabel);
    for (let i = 0; i < HOLES.length; i++) {
      const td = document.createElement('td');
      const s = holeScores[i] ?? HOLES[i].par;
      const diff = s - HOLES[i].par;
      const chip = document.createElement('span');
      chip.className = `vp-cell-chip ${
        s === 1 ? 'is-ace' : diff < 0 ? 'is-under' : diff === 0 ? 'is-par' : 'is-over'
      }`;
      chip.textContent = String(s);
      td.appendChild(chip);
      scoreRow.appendChild(td);
    }
    const strokesTotal = document.createElement('td');
    strokesTotal.className = 'vp-col-total';
    strokesTotal.textContent = String(totalStrokes);
    scoreRow.appendChild(strokesTotal);
    tbody.appendChild(scoreRow);

    // Best row: the fewest strokes ever on each hole
    const bestRow = document.createElement('tr');
    const bestLabel = document.createElement('td');
    bestLabel.className = 'vp-row-head';
    bestLabel.textContent = t('Best');
    bestRow.appendChild(bestLabel);
    HOLES.forEach((_, i) => {
      const td = document.createElement('td');
      const isNew = newBests.has(i);
      td.className = isNew ? 'vp-new-best' : '';
      td.textContent = `${isNew ? '★' : ''}${holeBests[i] ?? '–'}`;
      if (isNew) td.setAttribute('aria-label', t('{n}, new best', { n: holeBests[i]! }));
      bestRow.appendChild(td);
    });
    const bestTotal = document.createElement('td');
    bestTotal.className = 'vp-col-total';
    bestTotal.textContent = holeBests.includes(null)
      ? '–'
      : String(holeBests.reduce<number>((sum, best) => sum + (best ?? 0), 0));
    bestRow.appendChild(bestTotal);
    tbody.appendChild(bestRow);

    table.appendChild(tbody);
    tableWrap.appendChild(table);
    modal.appendChild(tableWrap);

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';

    actions.append(
      makeButton(t('Play Again'), 'arcade-btn-primary', () => restartRound()),
      makeButton(t('Practice'), '', openPicker)
    );
    modal.appendChild(actions);

    const keyHint = document.createElement('div');
    keyHint.className = 'vp-hint-key key-hint';
    const kSpace = document.createElement('kbd');
    kSpace.className = 'arcade-kbd';
    kSpace.textContent = t('Space');
    const kEnter = document.createElement('kbd');
    kEnter.className = 'arcade-kbd';
    kEnter.textContent = 'Enter';
    keyHint.append(t('Press'), kSpace, t('or'), kEnter, t('to start a new 9-hole round'));
    modal.appendChild(keyHint);

    scorecardOverlay.replaceChildren(modal);
    scorecardOverlay.hidden = false;
  };

  const openPracticeResult = (): void => {
    const sunk = ball.inCup;
    phase = 'scorecard';
    banner = null;
    syncStageScore();

    const modal = document.createElement('div');
    modal.className = 'arcade-modal vp-practice-modal';
    if (newBests.has(holeIndex)) {
      const badge = document.createElement('div');
      badge.className = 'arcade-badge-best';
      badge.textContent = t('★ New Best');
      modal.appendChild(badge);
    }

    const heading = document.createElement('h2');
    heading.textContent = getHoleOutcome(holeStrokes, hole.par, sunk).title;

    const strokesEl = document.createElement('div');
    strokesEl.className = 'vp-total-strokes';
    strokesEl.textContent = strokesText(holeStrokes);

    const facts = document.createElement('p');
    facts.className = 'vp-practice-facts';
    const best = holeBests[holeIndex];
    facts.textContent = `${t('Hole {n} · Par {par}', { n: hole.id, par: hole.par })} · ${
      best === null ? t('No best yet') : t('Best {n}', { n: best })
    }`;

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';
    actions.append(makeButton(t('Again'), 'arcade-btn-primary', () => startPractice(holeIndex)));
    if (holeIndex + 1 < HOLES.length) {
      actions.append(makeButton(t('Next Hole'), '', () => startPractice(holeIndex + 1)));
    }
    actions.append(
      makeButton(t('Choose Hole'), '', openPicker),
      makeButton(t('Play a Round'), '', () => restartRound())
    );

    modal.append(heading, strokesEl, facts, actions);
    scorecardOverlay.replaceChildren(modal);
    scorecardOverlay.hidden = false;
  };

  const closePicker = (): void => {
    pickerOverlay.hidden = true;
    pickerOverlay.replaceChildren();
  };

  const openPicker = (byKeyboard: boolean): void => {
    cancelAim();
    const modal = document.createElement('div');
    modal.className = 'arcade-modal vp-picker-modal';
    const heading = document.createElement('h2');
    heading.textContent = t('Practise a Hole');

    const grid = document.createElement('div');
    grid.className = 'vp-picker-grid';
    const tiles = HOLES.map((h, i) => {
      const tile = makeButton('', 'vp-picker-tile', () => choosePractice(i));
      const addLine = (className: string, text: string): void => {
        const line = document.createElement('span');
        line.className = className;
        line.textContent = text;
        tile.appendChild(line);
      };
      const best = holeBests[i];
      addLine('vp-picker-num', String(h.id));
      addLine('vp-picker-name', t(h.name));
      addLine('vp-picker-par', t('Par {n}', { n: h.par }));
      addLine('vp-picker-best', t('Best {n}', { n: best ?? '–' }));
      tile.setAttribute(
        'aria-label',
        t(best === null ? 'Hole {n}, {name}, par {par}, no best yet' : 'Hole {n}, {name}, par {par}, best {best}', {
          n: h.id,
          name: t(h.name),
          par: h.par,
          best: best ?? 0,
        })
      );
      if (practice && i === holeIndex) tile.setAttribute('aria-current', 'true');
      return tile;
    });
    grid.append(...tiles);

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';
    actions.append(makeButton(t('Close'), '', closePicker));

    modal.append(heading, grid, actions);
    pickerOverlay.replaceChildren(modal);
    pickerOverlay.hidden = false;
    pickerOverlay.scrollTop = 0;
    if (byKeyboard) tiles[practice ? holeIndex : 0].focus();
  };

  /** Rounds are not saved, so practice asks before it ends one. */
  const choosePractice = (index: number): void => {
    closePicker();
    if (practice || phase === 'scorecard' || totalStrokes === 0) {
      startPractice(index);
      return;
    }
    closeConfirm = openConfirm(ctx.container, {
      title: t('Leave the round?'),
      message: t('Practice on hole {n} ends this round, and it is not saved.', { n: index + 1 }),
      cancelLabel: t('Keep Playing'),
      confirmLabel: t('Leave Round'),
      onCancel: () => {
        closeConfirm = null;
        ctx.audio.playClick();
      },
      onConfirm: () => {
        closeConfirm = null;
        ctx.audio.playClick();
        startPractice(index);
      },
    });
  };

  /** Closes the open restart prompt; play is frozen while this is set */
  let closeConfirm: (() => void) | null = null;

  const requestRestart = (): void => {
    if (closeConfirm) return;
    closePicker();
    if (practice) {
      startPractice(holeIndex);
      return;
    }
    const holesDone = holeScores.filter((s) => s !== null).length;
    if (holesDone === 0 || phase === 'scorecard') {
      restartRound();
      return;
    }
    cancelAim();
    closeConfirm = openConfirm(ctx.container, {
      title: t('Restart the round?'),
      message: t('You will go back to hole 1 and lose this round ({n} of {total} holes done).', {
        n: holesDone,
        total: HOLES.length,
      }),
      cancelLabel: t('Keep Playing'),
      confirmLabel: t('Restart Round'),
      onCancel: () => {
        closeConfirm = null;
        ctx.audio.playClick();
      },
      onConfirm: () => {
        closeConfirm = null;
        ctx.audio.playClick();
        restartRound();
      },
    });
  };

  const startAt = (index: number, asPractice: boolean): void => {
    closePicker();
    scorecardOverlay.hidden = true;
    scorecardOverlay.replaceChildren();
    practice = asPractice;
    totalStrokes = 0;
    holeScores = HOLES.map(() => null);
    newBests.clear();
    scoreSubmitted = false;
    loadHole(index);
    render();
  };

  const restartRound = (): void => startAt(0, false);
  const startPractice = (index: number): void => startAt(index, true);

  // =========================================================================
  // Simulation Tick
  // =========================================================================

  const update = (dt: number): void => {
    elapsedTime += dt;

    if (boostSfxCooldown > 0) {
      boostSfxCooldown = Math.max(0, boostSfxCooldown - dt);
    }

    // Decay bumper hit pulses
    for (const [id, val] of bumperPulses) {
      const next = val - dt * 4.5;
      if (next <= 0) bumperPulses.delete(id);
      else bumperPulses.set(id, next);
    }

    const simDt = fx.update(dt);

    if (phase === 'rolling') {
      // Sample motion trail
      const last = trail[trail.length - 1];
      if (!last || Math.hypot(ball.x - last.x, ball.y - last.y) >= 4) {
        trail.push({ x: ball.x, y: ball.y });
        if (trail.length > MAX_TRAIL_POINTS) trail.shift();
      }

      const events = stepBallPhysics(ball, hole, simDt, holeSegments);
      for (const ev of events) {
        if (ev.type === 'wall') {
          const intensity = Math.min(1, ev.impactSpeed / 520);
          if (intensity > 0.08) {
            ctx.audio.playBounce(intensity);
            const burstColor = ev.angled ? theme.accent : theme.inkMuted;
            fx.burst(ev.x, ev.y, burstColor, ev.angled ? 9 : 5, {
              speedMin: 35,
              speedMax: 120 * Math.max(0.4, intensity),
              size: 2.8,
              life: 0.28,
              shape: 'square',
            });
            if (ev.angled && intensity > 0.35) {
              fx.shockwave(ev.x, ev.y, theme.accent, {
                startRadius: 3,
                maxRadius: 24,
                life: 0.22,
                lineWidth: 1.8,
              });
            }
          }
        } else if (ev.type === 'bumper') {
          bumperPulses.set(ev.bumperId, 1);
          const intensity = Math.min(1, Math.max(0.35, ev.impactSpeed / 420));
          ctx.audio.playBounce(intensity);
          fx.burst(ev.x, ev.y, theme.warning, 10, {
            speedMin: 60,
            speedMax: 180,
            size: 3.4,
            life: 0.34,
            shape: 'triangle',
          });
          fx.shockwave(ev.x, ev.y, theme.warning, {
            startRadius: 5,
            maxRadius: 34,
            life: 0.26,
            lineWidth: 2.2,
          });
          fx.shakeScreen(2.2 * intensity, 0.1);
        } else if (ev.type === 'portal') {
          const pColor = theme.shapes[ev.colorIndex % theme.shapes.length];
          trail.length = 0; // Break motion trail cleanly across teleport
          ctx.audio.playPulse(1.1);
          fx.shockwave(ev.from.x, ev.from.y, pColor, {
            startRadius: 6,
            maxRadius: 42,
            life: 0.32,
            lineWidth: 2.4,
          });
          fx.shockwave(ev.to.x, ev.to.y, pColor, {
            startRadius: 4,
            maxRadius: 46,
            life: 0.36,
            lineWidth: 2.4,
          });
          fx.burst(ev.to.x, ev.to.y, pColor, 14, {
            speedMin: 50,
            speedMax: 165,
            size: 3.2,
            life: 0.36,
            shape: 'circle',
          });
        } else if (ev.type === 'boost') {
          if (boostSfxCooldown <= 0) {
            boostSfxCooldown = 0.22;
            ctx.audio.playPulse(1.4);
            fx.burst(ev.x, ev.y, theme.success, 5, {
              speedMin: 30,
              speedMax: 95,
              size: 2.8,
              life: 0.24,
              shape: 'triangle',
            });
          }
        } else if (ev.type === 'cup') {
          beginHoleComplete(true);
        }
      }

      // Check if ball has come to rest
      if (phase === 'rolling' && !isBallMoving(ball, hole)) {
        trail.length = 0;
        const maxStrokes = STROKE_LIMITS[holeIndex];
        if (holeStrokes >= maxStrokes) {
          beginHoleComplete(false);
        } else {
          phase = 'aiming';
        }
      }
    } else if (phase === 'hole-complete') {
      if (ball.inCup && cupSinkProgress < 1) {
        cupSinkProgress = Math.min(1, cupSinkProgress + dt * 3.8);
      }
      if (banner) {
        banner.elapsed += dt;
        if (banner.elapsed >= BANNER_DURATION) {
          if (practice) {
            openPracticeResult();
          } else if (holeIndex + 1 < HOLES.length) {
            loadHole(holeIndex + 1);
          } else {
            openScorecard();
          }
        }
      }
    }
  };

  // =========================================================================
  // Architectural Studio Rendering (Strict Theme Tokens Only)
  // =========================================================================

  const tracePolygon = (c: CanvasRenderingContext2D, pts: readonly Vec2[]): void => {
    if (pts.length === 0) return;
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      c.lineTo(pts[i].x, pts[i].y);
    }
    c.closePath();
  };

  const renderWorld = (c: CanvasRenderingContext2D): void => {
    const isLight = theme.mode === 'light';

    // 1. Subtle architectural plinth depth offset under fairway polygons
    for (const poly of hole.outlines) {
      c.save();
      c.translate(0, 4);
      tracePolygon(c, poly);
      c.fillStyle = theme.border;
      c.globalAlpha = isLight ? 0.42 : 0.35;
      c.fill();
      c.restore();
    }

    // 2. Fairway outlines with alternating mowed turf bands + drafting grid
    for (const poly of hole.outlines) {
      c.save();
      tracePolygon(c, poly);
      c.fillStyle = theme.surface;
      c.fill();

      c.clip();

      // Alternating mowed fairway bands (subtle architectural stripes)
      const bandWidth = 44;
      c.fillStyle = theme.surfaceAlt;
      c.globalAlpha = isLight ? 0.42 : 0.38;
      for (let bx = COURSE_MIN_X; bx < COURSE_MAX_X; bx += bandWidth * 2) {
        c.fillRect(bx, COURSE_MIN_Y, bandWidth, COURSE_SPAN_H);
      }

      // Fine architectural blueprint grid inside fairway
      c.strokeStyle = theme.grid;
      c.lineWidth = 1;
      c.globalAlpha = isLight ? 0.48 : 0.34;
      c.beginPath();
      for (let gx = 88; gx <= WORLD_WIDTH - 40; gx += 44) {
        c.moveTo(gx, 40);
        c.lineTo(gx, WORLD_HEIGHT - 40);
      }
      for (let gy = 68; gy <= WORLD_HEIGHT - 40; gy += 44) {
        c.moveTo(40, gy);
        c.lineTo(WORLD_WIDTH - 40, gy);
      }
      c.stroke();

      // Crisp inner inset border contour
      tracePolygon(c, poly);
      c.strokeStyle = theme.border;
      c.globalAlpha = isLight ? 0.5 : 0.4;
      c.lineWidth = 10;
      c.stroke();

      c.restore();
    }

    // 3. Stippled sand traps
    for (let tIdx = 0; tIdx < hole.sandTraps.length; tIdx++) {
      const trap = hole.sandTraps[tIdx];
      const dots = sandStipples[tIdx] ?? [];

      c.save();
      tracePolygon(c, trap.points);
      c.fillStyle = theme.warning;
      c.globalAlpha = isLight ? 0.19 : 0.14;
      c.fill();

      c.clip();

      // Recessed edge contour inside bunker
      tracePolygon(c, trap.points);
      c.strokeStyle = theme.warning;
      c.globalAlpha = isLight ? 0.24 : 0.2;
      c.lineWidth = 6;
      c.stroke();

      // Deterministic sand grain stipples
      c.fillStyle = theme.warning;
      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        c.globalAlpha = isLight ? d.alpha * 1.05 : d.alpha * 0.88;
        c.beginPath();
        c.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();

      c.save();
      tracePolygon(c, trap.points);
      c.strokeStyle = theme.warning;
      c.globalAlpha = isLight ? 0.85 : 0.76;
      c.lineWidth = 1.6;
      c.setLineDash([5, 4]);
      c.stroke();
      c.restore();
    }

    // 4. Animated chevron boost pads
    for (const pad of hole.boostPads) {
      const angle = Math.atan2(pad.dirY, pad.dirX);
      c.save();
      c.translate(pad.x, pad.y);
      c.rotate(angle);

      const hw = pad.width * 0.5;
      const hh = pad.height * 0.5;

      // Translucent track bed
      c.fillStyle = theme.success;
      c.globalAlpha = isLight ? 0.17 : 0.14;
      c.fillRect(-hw, -hh, pad.width, pad.height);

      // Subtle side guide rails
      c.fillStyle = theme.success;
      c.globalAlpha = isLight ? 0.28 : 0.22;
      c.fillRect(-hw, -hh, pad.width, 3.5);
      c.fillRect(-hw, hh - 3.5, pad.width, 3.5);

      // Crisp pad frame
      c.strokeStyle = theme.success;
      c.globalAlpha = isLight ? 0.85 : 0.78;
      c.lineWidth = 1.6;
      c.strokeRect(-hw, -hh, pad.width, pad.height);

      // Clipped double-layered marching chevrons
      c.beginPath();
      c.rect(-hw + 3, -hh + 3, pad.width - 6, pad.height - 6);
      c.clip();

      const spacing = 24;
      const shift = (elapsedTime * 78) % spacing;
      c.strokeStyle = theme.success;
      c.lineCap = 'round';
      c.lineJoin = 'round';

      for (let x = -hw - spacing + shift; x <= hw + spacing; x += spacing) {
        const norm = (x + hw) / Math.max(1, pad.width);
        const env = Math.sin(Math.max(0, Math.min(1, norm)) * Math.PI);

        // Soft backing chevron
        c.globalAlpha = (0.16 + 0.26 * env) * (isLight ? 1.1 : 1);
        c.lineWidth = 4.6;
        c.beginPath();
        c.moveTo(x - 7, -hh * 0.54);
        c.lineTo(x + 4.5, 0);
        c.lineTo(x - 7, hh * 0.54);
        c.stroke();

        // Crisp foreground chevron
        c.globalAlpha = 0.42 + 0.55 * env;
        c.lineWidth = 2.1;
        c.beginPath();
        c.moveTo(x - 7, -hh * 0.54);
        c.lineTo(x + 4.5, 0);
        c.lineTo(x - 7, hh * 0.54);
        c.stroke();
      }

      c.restore();
    }

    // 5. Architectural tee pad marker at start position
    c.save();
    c.strokeStyle = theme.inkMuted;
    c.globalAlpha = isLight ? 0.5 : 0.42;
    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(hole.start.x, hole.start.y, 15, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.moveTo(hole.start.x - 5.5, hole.start.y);
    c.lineTo(hole.start.x + 5.5, hole.start.y);
    c.moveTo(hole.start.x, hole.start.y - 5.5);
    c.lineTo(hole.start.x, hole.start.y + 5.5);
    c.stroke();
    c.restore();

    // 6. Rotating concentric warp rings
    for (let pairIdx = 0; pairIdx < hole.portals.length; pairIdx++) {
      const pair = hole.portals[pairIdx];
      const pColor = theme.shapes[pair.colorIndex % theme.shapes.length];
      const cooling = ball.portalCooldown > 0;
      const rot = elapsedTime * (pairIdx % 2 === 0 ? 1.7 : -1.7);
      const breathe = 0.5 + 0.5 * Math.sin(elapsedTime * 3.4 + pairIdx);

      for (const endpoint of [pair.a, pair.b]) {
        c.save();
        c.translate(endpoint.x, endpoint.y);

        // Outer concentric pulse halo ring
        c.strokeStyle = pColor;
        c.globalAlpha = cooling ? 0.14 : 0.22 + breathe * 0.2;
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(0, 0, pair.radius + 3.5 + breathe * 2.5, 0, Math.PI * 2);
        c.stroke();

        // Translucent portal core well
        c.fillStyle = pColor;
        c.globalAlpha = cooling ? 0.1 : isLight ? 0.2 : 0.18;
        c.beginPath();
        c.arc(0, 0, pair.radius, 0, Math.PI * 2);
        c.fill();

        // Outer rotating dashed ring
        c.save();
        c.rotate(rot);
        c.strokeStyle = pColor;
        c.globalAlpha = cooling ? 0.42 : 0.94;
        c.lineWidth = 2.2;
        c.setLineDash([8, 5]);
        c.beginPath();
        c.arc(0, 0, pair.radius, 0, Math.PI * 2);
        c.stroke();
        c.restore();

        // Mid counter-rotating segmented concentric arcs
        c.save();
        c.rotate(-rot * 1.4);
        c.strokeStyle = pColor;
        c.globalAlpha = cooling ? 0.35 : 0.8;
        c.lineWidth = 1.8;
        c.beginPath();
        c.arc(0, 0, pair.radius * 0.72, 0, Math.PI * 0.7);
        c.stroke();
        c.beginPath();
        c.arc(0, 0, pair.radius * 0.72, Math.PI, Math.PI * 1.7);
        c.stroke();
        c.restore();

        // Inner rotating geometric emblem (diamond for Pair 1, triangle for Pair 2)
        c.save();
        c.rotate(rot * 0.9);
        c.strokeStyle = pColor;
        c.globalAlpha = cooling ? 0.35 : 0.88;
        c.lineWidth = 1.7;
        const ir = pair.radius * 0.44;
        c.beginPath();
        if (pairIdx % 2 === 0) {
          c.moveTo(0, -ir);
          c.lineTo(ir, 0);
          c.lineTo(0, ir);
          c.lineTo(-ir, 0);
        } else {
          for (let k = 0; k < 3; k++) {
            const a = (k * Math.PI * 2) / 3 - Math.PI / 2;
            const px = Math.cos(a) * ir * 1.15;
            const py = Math.sin(a) * ir * 1.15;
            if (k === 0) c.moveTo(px, py);
            else c.lineTo(px, py);
          }
        }
        c.closePath();
        c.stroke();
        c.restore();

        // Crisp center pip
        c.fillStyle = pColor;
        c.globalAlpha = cooling ? 0.4 : 0.92;
        c.beginPath();
        c.arc(0, 0, 2.3, 0, Math.PI * 2);
        c.fill();

        c.restore();
      }
    }

    // 7. Cup & softly waving geometric flag
    {
      const cx = hole.cup.x;
      const cy = hole.cup.y;
      const pulse = 0.5 + 0.5 * Math.sin(elapsedTime * 3.2);

      c.save();
      // Pulsing target halo ring
      c.strokeStyle = theme.success;
      c.globalAlpha = (isLight ? 0.32 : 0.26) + pulse * 0.22;
      c.lineWidth = 1.6;
      c.beginPath();
      c.arc(cx, cy, CUP_RADIUS + 4.5 + pulse * 2.6, 0, Math.PI * 2);
      c.stroke();

      // Recessed cup well
      c.globalAlpha = 1;
      c.fillStyle = theme.canvasBg;
      c.beginPath();
      c.arc(cx, cy, CUP_RADIUS, 0, Math.PI * 2);
      c.fill();

      // Inner recessed depth rim
      c.strokeStyle = theme.ink;
      c.globalAlpha = isLight ? 0.2 : 0.26;
      c.lineWidth = 2.4;
      c.beginPath();
      c.arc(cx, cy, CUP_RADIUS - 3.2, 0, Math.PI * 2);
      c.stroke();

      // Inner center pin socket
      c.fillStyle = theme.border;
      c.globalAlpha = 0.65;
      c.beginPath();
      c.arc(cx, cy, 2.5, 0, Math.PI * 2);
      c.fill();

      // Crisp outer cup collar
      c.strokeStyle = theme.success;
      c.globalAlpha = 0.96;
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(cx, cy, CUP_RADIUS, 0, Math.PI * 2);
      c.stroke();

      // Softly waving geometric flag (fades smoothly as ball approaches)
      const distBall = Math.hypot(ball.x - cx, ball.y - cy);
      const flagAlpha = ball.inCup ? 0 : Math.min(1, Math.max(0, (distBall - 22) / 36));
      if (flagAlpha > 0.02) {
        const wave1 = Math.sin(elapsedTime * 4.2) * 2.2;
        const wave2 = Math.cos(elapsedTime * 4.2 - 0.8) * 1.6;

        c.globalAlpha = flagAlpha;
        if (view.upright) {
          // Undo the course's quarter turn so the flag still stands up
          c.translate(cx, cy);
          c.rotate(Math.PI / 2);
          c.translate(-cx, -cy);
        }
        // Mast pole
        c.strokeStyle = theme.ink;
        c.lineWidth = 2;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(cx, cy);
        c.lineTo(cx, cy - 33);
        c.stroke();

        // Top finial dot
        c.fillStyle = theme.ink;
        c.beginPath();
        c.arc(cx, cy - 33.5, 1.8, 0, Math.PI * 2);
        c.fill();

        // Waving geometric pennant
        c.fillStyle = theme.success;
        c.beginPath();
        c.moveTo(cx + 1, cy - 32.5);
        c.quadraticCurveTo(cx + 10, cy - 30.5 + wave1, cx + 19.5, cy - 25.5 + wave2);
        c.quadraticCurveTo(cx + 10, cy - 21 + wave1 * 0.75, cx + 1, cy - 18.5);
        c.closePath();
        c.fill();

        // Crisp pennant accent stripe
        c.strokeStyle = theme.canvasBg;
        c.globalAlpha = flagAlpha * 0.5;
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(cx + 3, cy - 25.5);
        c.quadraticCurveTo(cx + 9.5, cy - 25.5 + wave1 * 0.65, cx + 15.5, cy - 25.5 + wave2 * 0.85);
        c.stroke();
      }
      c.restore();
    }

    // 8. Solid carved obstacle pillars
    if (hole.obstacles) {
      for (const obs of hole.obstacles) {
        c.save();
        tracePolygon(c, obs);
        c.fillStyle = theme.canvasBg;
        c.fill();

        c.clip();
        c.strokeStyle = theme.border;
        c.globalAlpha = isLight ? 0.55 : 0.45;
        c.lineWidth = 1.25;
        c.beginPath();
        for (let d = -WORLD_HEIGHT; d < WORLD_WIDTH + WORLD_HEIGHT; d += 14) {
          c.moveTo(d, WORLD_HEIGHT);
          c.lineTo(d + WORLD_HEIGHT, 0);
        }
        c.stroke();
        c.restore();
      }
    }

    // 9. Double-Beveled Course Walls & Highlighted Angled Ricochet Deflectors
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';

    // Standard walls: outer bevel casing -> solid rail -> crisp inner specular bevel
    for (const seg of holeSegments) {
      if (seg.kind !== 'wall') continue;

      c.strokeStyle = theme.border;
      c.globalAlpha = isLight ? 0.92 : 0.85;
      c.lineWidth = 7;
      c.beginPath();
      c.moveTo(seg.ax, seg.ay);
      c.lineTo(seg.bx, seg.by);
      c.stroke();

      c.strokeStyle = theme.ink;
      c.globalAlpha = 0.92;
      c.lineWidth = 3.6;
      c.beginPath();
      c.moveTo(seg.ax, seg.ay);
      c.lineTo(seg.bx, seg.by);
      c.stroke();

      c.strokeStyle = isLight ? theme.surfaceAlt : theme.surface;
      c.globalAlpha = isLight ? 0.4 : 0.35;
      c.lineWidth = 1.1;
      c.beginPath();
      c.moveTo(seg.ax, seg.ay);
      c.lineTo(seg.bx, seg.by);
      c.stroke();
    }

    // Angled ricochet walls: double-beveled accent rail
    for (const seg of holeSegments) {
      if (seg.kind !== 'angled') continue;

      c.strokeStyle = theme.accent;
      c.globalAlpha = isLight ? 0.24 : 0.26;
      c.lineWidth = 8.5;
      c.beginPath();
      c.moveTo(seg.ax, seg.ay);
      c.lineTo(seg.bx, seg.by);
      c.stroke();

      c.strokeStyle = theme.accent;
      c.globalAlpha = 1;
      c.lineWidth = 3.5;
      c.beginPath();
      c.moveTo(seg.ax, seg.ay);
      c.lineTo(seg.bx, seg.by);
      c.stroke();

      c.strokeStyle = theme.canvasBg;
      c.globalAlpha = isLight ? 0.5 : 0.38;
      c.lineWidth = 1.1;
      c.beginPath();
      c.moveTo(seg.ax, seg.ay);
      c.lineTo(seg.bx, seg.by);
      c.stroke();
    }

    // Bright precision corner joints
    for (let i = 0; i < wallJoints.length; i++) {
      const j = wallJoints[i];
      c.globalAlpha = 1;
      c.fillStyle = j.angled ? theme.accent : theme.ink;
      c.beginPath();
      c.arc(j.x, j.y, j.angled ? 4.4 : 3.9, 0, Math.PI * 2);
      c.fill();

      c.fillStyle = j.angled ? theme.canvasBg : theme.surface;
      c.globalAlpha = j.angled ? 0.92 : 0.85;
      c.beginPath();
      c.arc(j.x, j.y, j.angled ? 1.9 : 1.6, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();

    // 10. Faceted Diamond Bumpers
    for (const bumper of hole.bumpers) {
      const pulse = bumperPulses.get(bumper.id) ?? 0;
      const scale = 1 + pulse * 0.16;
      const verts = getBumperVertices({
        ...bumper,
        rx: bumper.rx * scale,
        ry: bumper.ry * scale,
      });
      const innerVerts = getBumperVertices({
        ...bumper,
        rx: bumper.rx * 0.54 * scale,
        ry: bumper.ry * 0.54 * scale,
      });

      c.save();
      // Subtle outer bezel ring on hit
      if (pulse > 0.02) {
        const ringVerts = getBumperVertices({
          ...bumper,
          rx: bumper.rx * (1.12 + pulse * 0.25),
          ry: bumper.ry * (1.12 + pulse * 0.25),
        });
        tracePolygon(c, ringVerts);
        c.strokeStyle = theme.warning;
        c.globalAlpha = pulse * 0.65;
        c.lineWidth = 1.6;
        c.stroke();
      }

      // Main faceted fill + crisp outer bevel
      tracePolygon(c, verts);
      c.fillStyle = theme.warning;
      c.globalAlpha = (isLight ? 0.26 : 0.2) + pulse * 0.26;
      c.fill();

      c.globalAlpha = 1;
      c.strokeStyle = theme.warning;
      c.lineWidth = 2.5;
      c.lineJoin = 'round';
      c.stroke();

      // Inner jewel facet
      tracePolygon(c, innerVerts);
      c.fillStyle = theme.warning;
      c.globalAlpha = (isLight ? 0.42 : 0.52) + pulse * 0.35;
      c.fill();

      // Center precision pip
      c.fillStyle = theme.canvasBg;
      c.globalAlpha = 0.82;
      c.beginPath();
      c.arc(bumper.x, bumper.y, 2.4, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // 11. Aiming Trajectory Preview, Impact Reticle & Radial Power Arc Gauge
    const pull = phase === 'aiming' ? getPullVector() : null;
    if (pull && !pull.cancelled && pull.power > 0.01) {
      const previewLen = 82 + pull.power * 245;
      const preview = computeTrajectoryPreview(
        { x: ball.x, y: ball.y },
        { x: pull.dirX, y: pull.dirY },
        previewLen,
        hole,
        ball.radius,
        holeSegments
      );

      // Crisper 1-bounce dotted trajectory line
      c.save();
      let walked = 0;
      const dotSpacing = 11;

      for (let i = 0; i < preview.points.length - 1; i++) {
        const a = preview.points[i];
        const b = preview.points[i + 1];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (segLen < 1) continue;
        const ux = (b.x - a.x) / segLen;
        const uy = (b.y - a.y) / segLen;

        for (let d = i === 0 ? 16 : 9; d <= segLen - 3; d += dotSpacing) {
          const px = a.x + ux * d;
          const py = a.y + uy * d;
          const progress = Math.min(1, (walked + d) / previewLen);
          const alpha = (1 - progress * 0.72) * (i === 0 ? 0.94 : 0.74);
          const r = i === 0 ? 2.7 - progress * 0.9 : 2.1 - progress * 0.65;
          c.globalAlpha = Math.max(0.16, alpha);
          c.fillStyle = i === 0 ? theme.accent : theme.ink;
          c.beginPath();
          c.arc(px, py, Math.max(1.2, r), 0, Math.PI * 2);
          c.fill();
        }
        walked += segLen;
      }

      // Impact reticle dot at 1st bounce / target contact point
      if (preview.hitPoint && preview.hitKind) {
        const rx = preview.hitPoint.x;
        const ry = preview.hitPoint.y;
        const markerColor =
          preview.hitKind === 'cup'
            ? theme.success
            : preview.hitKind === 'bumper'
              ? theme.warning
              : preview.hitKind === 'portal'
                ? theme.shapes[1]
                : theme.accent;

        c.globalAlpha = 0.95;
        c.strokeStyle = markerColor;
        c.lineWidth = 1.7;
        c.beginPath();
        c.arc(rx, ry, 6.5, 0, Math.PI * 2);
        c.stroke();

        // 4 subtle crosshair ticks around reticle
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(rx - 9.5, ry);
        c.lineTo(rx - 5.2, ry);
        c.moveTo(rx + 5.2, ry);
        c.lineTo(rx + 9.5, ry);
        c.moveTo(rx, ry - 9.5);
        c.lineTo(rx, ry - 5.2);
        c.moveTo(rx, ry + 5.2);
        c.lineTo(rx, ry + 9.5);
        c.stroke();

        // Solid bright center reticle dot
        c.fillStyle = markerColor;
        c.beginPath();
        c.arc(rx, ry, 2.5, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();

      // Radial Power Arc Gauge around ball + pull-back elastic vector
      const powerColor =
        pull.power < 0.45 ? theme.success : pull.power < 0.8 ? theme.warning : theme.danger;
      const pullVisLen = 19 + pull.power * 76;
      const tailX = ball.x - pull.dirX * pullVisLen;
      const tailY = ball.y - pull.dirY * pullVisLen;

      c.save();
      const gaugeR = ball.radius + 10.5;
      const aimAngle = Math.atan2(pull.dirY, pull.dirX);
      const arcSpan = Math.PI * 1.5; // 270° calibrated gauge centered opposite aim
      const arcStart = aimAngle + Math.PI - arcSpan * 0.5;

      // Track backing arc
      c.strokeStyle = theme.border;
      c.globalAlpha = isLight ? 0.85 : 0.72;
      c.lineWidth = 3.2;
      c.lineCap = 'round';
      c.beginPath();
      c.arc(ball.x, ball.y, gaugeR, arcStart, arcStart + arcSpan);
      c.stroke();

      // Quarter calibration tick marks (25%, 50%, 75%)
      c.strokeStyle = theme.inkMuted;
      c.globalAlpha = 0.55;
      c.lineWidth = 1.2;
      for (let t = 1; t <= 3; t++) {
        const ang = arcStart + (arcSpan * t) / 4;
        c.beginPath();
        c.moveTo(ball.x + Math.cos(ang) * (gaugeR - 3), ball.y + Math.sin(ang) * (gaugeR - 3));
        c.lineTo(ball.x + Math.cos(ang) * (gaugeR + 3), ball.y + Math.sin(ang) * (gaugeR + 3));
        c.stroke();
      }

      // Active power sweep arc
      c.strokeStyle = powerColor;
      c.globalAlpha = 0.98;
      c.lineWidth = 3.6;
      c.beginPath();
      c.arc(ball.x, ball.y, gaugeR, arcStart, arcStart + arcSpan * pull.power);
      c.stroke();

      // Slingshot pull-back elastic tether
      c.strokeStyle = powerColor;
      c.lineWidth = 2.2;
      c.globalAlpha = 0.86;
      c.beginPath();
      c.moveTo(ball.x - pull.dirX * (gaugeR + 2), ball.y - pull.dirY * (gaugeR + 2));
      c.lineTo(tailX, tailY);
      c.stroke();

      // Tail handle ring
      c.fillStyle = theme.surface;
      c.strokeStyle = powerColor;
      c.lineWidth = 2.2;
      c.globalAlpha = 1;
      c.beginPath();
      c.arc(tailX, tailY, 4.5, 0, Math.PI * 2);
      c.fill();
      c.stroke();

      // Power percentage readout near tail
      c.translate(tailX - pull.dirX * 19, tailY - pull.dirY * (view.upright ? 19 : 15));
      if (view.upright) c.rotate(Math.PI / 2);
      drawLabel(
        c,
        `${Math.round(pull.power * 100)}%`,
        0,
        0,
        {
          color: powerColor,
          fontSize: 11.5,
          fontWeight: 800,
          align: 'center',
          baseline: 'middle',
          mono: true,
        }
      );
      c.restore();
    } else if (pull && pull.cancelled) {
      // Subtle cancel indicator around ball
      c.save();
      c.strokeStyle = theme.inkMuted;
      c.globalAlpha = 0.65;
      c.lineWidth = 1.6;
      c.setLineDash([3, 3]);
      c.beginPath();
      c.arc(ball.x, ball.y, ball.radius + 9.5, 0, Math.PI * 2);
      c.stroke();
      c.restore();

      c.save();
      c.translate(ball.x, ball.y);
      if (view.upright) c.rotate(Math.PI / 2);
      drawLabel(c, t('Release to cancel'), 0, -ball.radius - 19, {
        color: theme.inkMuted,
        fontSize: 11.5,
        fontWeight: 600,
        align: 'center',
        baseline: 'middle',
      });
      c.restore();
    }

    // 12. Motion Trail
    if (trail.length > 1 && !ball.inCup) {
      c.save();
      for (let i = 0; i < trail.length; i++) {
        const t = (i + 1) / trail.length;
        c.fillStyle = theme.accent;
        c.globalAlpha = t * (isLight ? 0.3 : 0.28);
        c.beginPath();
        c.arc(trail[i].x, trail[i].y, ball.radius * (0.28 + 0.56 * t), 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }

    // 13. Golf Ball (with cup sink animation)
    const ballScale = ball.inCup ? Math.max(0.15, 1 - cupSinkProgress * 0.85) : 1;
    const ballAlpha = ball.inCup ? Math.max(0, 1 - cupSinkProgress * 0.9) : 1;
    if (ballAlpha > 0.02) {
      const r = ball.radius * ballScale;
      c.save();
      c.globalAlpha = ballAlpha;

      // Crisp outer ball core
      c.fillStyle = theme.ink;
      c.beginPath();
      c.arc(ball.x, ball.y, r, 0, Math.PI * 2);
      c.fill();

      // Inner contrast ring
      c.strokeStyle = theme.canvasBg;
      c.lineWidth = Math.max(1, 2 * ballScale);
      c.beginPath();
      c.arc(ball.x, ball.y, r * 0.62, 0, Math.PI * 2);
      c.stroke();

      // Precision center pip
      c.fillStyle = theme.accent;
      c.beginPath();
      c.arc(ball.x, ball.y, Math.max(1.2, r * 0.27), 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // 14. World FX (particles, shockwaves, floating texts)
    fx.render(c);
  };

  const renderOverlay = (c: CanvasRenderingContext2D): void => {
    const { width, height } = surface;

    // Screen-space anchor cue when actively dragging
    if (phase === 'aiming' && dragStartScreen && dragCurrScreen) {
      const pull = getPullVector();
      c.save();
      c.strokeStyle = pull && !pull.cancelled ? theme.accent : theme.inkMuted;
      c.globalAlpha = 0.42;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(dragStartScreen.x, dragStartScreen.y, CANCEL_DRAG_PX, 0, Math.PI * 2);
      c.stroke();

      c.setLineDash([4, 4]);
      c.beginPath();
      c.moveTo(dragStartScreen.x, dragStartScreen.y);
      c.lineTo(dragCurrScreen.x, dragCurrScreen.y);
      c.stroke();
      c.restore();
    }

    // Crisp 1.2s Hole-Complete Banner
    if (phase === 'hole-complete' && banner) {
      const t = banner.elapsed / BANNER_DURATION;
      const enter = Math.min(1, t / 0.16);
      const exit = t > 0.82 ? Math.max(0, 1 - (t - 0.82) / 0.18) : 1;
      const alpha = enter * exit;
      const ySlide = (1 - enter) * 14;

      const bannerColor =
        banner.tone === 'success'
          ? theme.success
          : banner.tone === 'accent'
            ? theme.accent
            : banner.tone === 'warning'
              ? theme.warning
              : theme.danger;

      const boxW = Math.min(330, width - 40);
      const boxH = 76;
      const bx = (width - boxW) * 0.5;
      const by = height * 0.5 - boxH * 0.5 + ySlide;

      c.save();
      c.globalAlpha = alpha;
      c.fillStyle = theme.surface;
      c.strokeStyle = bannerColor;
      c.lineWidth = 2.2;

      const r = 14;
      c.beginPath();
      c.moveTo(bx + r, by);
      c.lineTo(bx + boxW - r, by);
      c.quadraticCurveTo(bx + boxW, by, bx + boxW, by + r);
      c.lineTo(bx + boxW, by + boxH - r);
      c.quadraticCurveTo(bx + boxW, by + boxH, bx + boxW - r, by + boxH);
      c.lineTo(bx + r, by + boxH);
      c.quadraticCurveTo(bx, by + boxH, bx, by + boxH - r);
      c.lineTo(bx, by + r);
      c.quadraticCurveTo(bx, by, bx + r, by);
      c.closePath();
      c.fill();
      c.stroke();

      drawLabel(c, banner.title, width * 0.5, by + 29, {
        color: bannerColor,
        fontSize: 22,
        fontWeight: 800,
        align: 'center',
        baseline: 'middle',
      });

      drawLabel(c, banner.subtitle, width * 0.5, by + 55, {
        color: theme.inkMuted,
        fontSize: 12.5,
        fontWeight: 600,
        align: 'center',
        baseline: 'middle',
        mono: true,
      });
      c.restore();
    }
  };

  const render = (): void => {
    const { ctx: c, width, height } = surface;
    const isLight = theme.mode === 'light';

    // Canvas backdrop
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    // Mode-aware architectural dot grid (dark: 0.18 / light: 0.55)
    c.save();
    c.fillStyle = isLight ? theme.border : theme.inkMuted;
    c.globalAlpha = isLight ? 0.55 : 0.18;
    const step = 28;
    for (let x = step * 0.5; x < width; x += step) {
      for (let y = step * 0.5; y < height; y += step) {
        c.fillRect(x, y, 1.8, 1.8);
      }
    }
    c.restore();

    // Course world space
    c.save();
    c.translate(view.offsetX, view.offsetY);
    if (view.upright) c.rotate(-Math.PI / 2);
    c.scale(view.scale, view.scale);
    fx.shake.apply(c);
    renderWorld(c);
    c.restore();

    // Screen-space drag cue & hole-complete banner
    renderOverlay(c);
  };

  // =========================================================================
  // Input Handlers (Pointer Capture Slingshot + Right-Click Cancel)
  // =========================================================================

  /** Paused, or a prompt or the hole list is open */
  const isFrozen = (): boolean => shellPaused || closeConfirm !== null || !pickerOverlay.hidden;

  const onPointerDown = (e: PointerEvent): void => {
    if (destroyed || isFrozen() || phase !== 'aiming') return;

    // Right-click cancels active aim
    if (e.button === 2) {
      e.preventDefault();
      if (activePointerId !== null) {
        cancelAim();
        ctx.audio.playClick();
      }
      return;
    }

    if (e.button !== 0 || activePointerId !== null) return;

    const pos = getPointerPos(surface.canvas, e);
    activePointerId = e.pointerId;
    dragStartScreen = pos;
    dragCurrScreen = pos;
    try {
      surface.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture support
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (destroyed || shellPaused || activePointerId !== e.pointerId) return;
    dragCurrScreen = getPointerPos(surface.canvas, e);
  };

  const onPointerUp = (e: PointerEvent): void => {
    if (destroyed || activePointerId !== e.pointerId) return;

    if (!shellPaused && phase === 'aiming') {
      dragCurrScreen = getPointerPos(surface.canvas, e);
      const pull = getPullVector();
      if (pull && !pull.cancelled && pull.power > 0.01) {
        // Launch ball with slight quadratic power curve for precision short putts
        const speed = (0.12 + 0.88 * Math.pow(pull.power, 1.15)) * MAX_LAUNCH_SPEED;
        ball.vx = pull.dirX * speed;
        ball.vy = pull.dirY * speed;
        holeStrokes += 1;
        totalStrokes += 1;
        hasTakenFirstPutt = true;
        phase = 'rolling';
        trail.length = 0;
        syncStageScore();

        ctx.audio.playHit();
        fx.burst(ball.x, ball.y, theme.accent, 8, {
          speedMin: 35,
          speedMax: 115,
          size: 2.8,
          life: 0.25,
          shape: 'circle',
        });
      }
    }

    cancelAim();
  };

  const onPointerCancel = (e: PointerEvent): void => {
    if (activePointerId === e.pointerId) {
      cancelAim();
    }
  };

  const onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
    if (activePointerId !== null) {
      cancelAim();
      ctx.audio.playClick();
    }
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed || isFrozen()) return;
    if (phase === 'scorecard' && (e.code === t('Space') || e.code === 'Enter')) {
      if (!e.repeat) {
        e.preventDefault();
        ctx.audio.playClick();
        if (practice) startPractice(holeIndex);
        else restartRound();
      }
    }
  };

  surface.canvas.addEventListener('pointerdown', onPointerDown);
  surface.canvas.addEventListener('pointermove', onPointerMove);
  surface.canvas.addEventListener('pointerup', onPointerUp);
  surface.canvas.addEventListener('pointercancel', onPointerCancel);
  surface.canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);

  // =========================================================================
  // Game Loop & Lifecycle
  // =========================================================================

  const loop = createGameLoop((dt) => {
    if (destroyed || isFrozen()) return;
    update(dt);
    render();
  });

  loadHole(0);
  render();
  loop.start();

  return {
    pause() {
      if (destroyed || shellPaused) return;
      shellPaused = true;
      cancelAim();
      loop.stop();
      render();
    },
    resume() {
      if (destroyed || !shellPaused) return;
      shellPaused = false;
      loop.start();
    },
    restart() {
      if (destroyed) return;
      requestRestart();
      if (!shellPaused && !loop.isRunning()) {
        loop.start();
      }
    },
    losesRun: (action) =>
      action === 'leave' && !practice && phase !== 'scorecard' && totalStrokes > 0,
    onEscape() {
      if (closeConfirm) {
        closeConfirm();
        closeConfirm = null;
        return true;
      }
      if (pickerOverlay.hidden) return false;
      closePicker();
      return true;
    },
    resize(w, h) {
      if (destroyed) return;
      surface.resize(w, h);
      updateViewport();
      render();
    },
    onThemeChange(next) {
      if (destroyed) return;
      theme = next;
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      loop.stop();
      cancelAim();
      surface.canvas.removeEventListener('pointerdown', onPointerDown);
      surface.canvas.removeEventListener('pointermove', onPointerMove);
      surface.canvas.removeEventListener('pointerup', onPointerUp);
      surface.canvas.removeEventListener('pointercancel', onPointerCancel);
      surface.canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      hudBar.remove();
      dragHintEl.remove();
      scorecardOverlay.remove();
      pickerOverlay.remove();
      closeConfirm?.();
      surface.destroy();
    },
  };
}
