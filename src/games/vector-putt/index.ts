import './style.css';
import { createHiDPICanvas, drawLabel, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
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
  stepBallPhysics,
  type BallState,
  type HoleDef,
  type Vec2,
  type WallSegment,
} from './physics';

const CANCEL_DRAG_PX = 12;
const MAX_DRAG_PX = 175;
const BANNER_DURATION = 1.2;
const STROKE_CAP_OVER_PAR = 5;
const MAX_TRAIL_POINTS = 14;

type RoundPhase = 'aiming' | 'rolling' | 'hole-complete' | 'scorecard';

interface BannerInfo {
  title: string;
  subtitle: string;
  tone: 'success' | 'accent' | 'warning' | 'danger';
  elapsed: number;
}

interface ViewportTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

function getHoleOutcome(
  strokes: number,
  par: number,
  sunk: boolean
): { title: string; tone: BannerInfo['tone'] } {
  const diff = strokes - par;
  if (!sunk) {
    return { title: 'Stroke Limit', tone: 'danger' };
  }
  if (strokes === 1) {
    return { title: 'Hole-in-One!', tone: 'success' };
  }
  if (diff <= -2) {
    return { title: 'Eagle!', tone: 'success' };
  }
  if (diff === -1) {
    return { title: 'Birdie!', tone: 'success' };
  }
  if (diff === 0) {
    return { title: 'Par', tone: 'accent' };
  }
  if (diff === 1) {
    return { title: 'Bogey', tone: 'warning' };
  }
  if (diff === 2) {
    return { title: 'Double Bogey', tone: 'warning' };
  }
  return { title: `+${diff}`, tone: 'danger' };
}

function formatRelativeToPar(diff: number): string {
  if (diff === 0) return 'Even Par';
  return diff < 0 ? `${diff} Under Par` : `+${diff} Over Par`;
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
  let ball: BallState = createBall(hole.start.x, hole.start.y);
  let holeStrokes = 0;
  let totalStrokes = 0;
  let holeScores: (number | null)[] = HOLES.map(() => null);
  let phase: RoundPhase = 'aiming';
  let scoreSubmitted = false;

  // Diegetic onboarding hint (fades smoothly after first putt)
  let hasTakenFirstPutt = false;
  let hintAlpha = 1;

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

  // Viewport transform (world 960x560 -> canvas CSS pixels)
  let view: ViewportTransform = { scale: 1, offsetX: 0, offsetY: 0 };

  // Scorecard modal DOM (owned inside ctx.container)
  const scorecardOverlay = document.createElement('div');
  scorecardOverlay.className = 'arcade-overlay';
  scorecardOverlay.hidden = true;
  ctx.container.appendChild(scorecardOverlay);

  const updateViewport = (): void => {
    const { width, height } = surface;
    const padX = Math.max(14, Math.min(34, width * 0.035));
    const padTop = Math.max(46, Math.min(60, height * 0.095));
    const padBottom = Math.max(26, Math.min(40, height * 0.065));
    const availW = Math.max(1, width - padX * 2);
    const availH = Math.max(1, height - padTop - padBottom);
    const scale = Math.min(availW / WORLD_WIDTH, availH / WORLD_HEIGHT);
    const offsetX = (width - WORLD_WIDTH * scale) * 0.5;
    const offsetY = padTop + (availH - WORLD_HEIGHT * scale) * 0.5;
    view = { scale, offsetX, offsetY };
  };

  const syncStageScore = (): void => {
    if (phase === 'scorecard') {
      ctx.onScoreUpdate(totalStrokes, `Final · 9/9`);
    } else {
      ctx.onScoreUpdate(totalStrokes, `Hole ${hole.id}/${HOLES.length} · Par ${hole.par}`);
    }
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
    const dx = dragStartScreen.x - dragCurrScreen.x;
    const dy = dragStartScreen.y - dragCurrScreen.y;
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
    const outcome = getHoleOutcome(holeStrokes, hole.par, sunk);
    const diff = holeStrokes - hole.par;
    const diffStr = diff === 0 ? 'E' : diff > 0 ? `+${diff}` : `${diff}`;
    banner = {
      title: outcome.title,
      subtitle: `Hole ${hole.id} · ${holeStrokes} ${holeStrokes === 1 ? 'stroke' : 'strokes'} (${diffStr})`,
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
    }

    const relPar = totalStrokes - TOTAL_PAR;
    const relClass = relPar < 0 ? 'is-under' : relPar === 0 ? 'is-even' : 'is-over';

    const modal = document.createElement('div');
    modal.className = 'arcade-modal vp-scorecard-modal';

    if (isNewBest) {
      const badge = document.createElement('div');
      badge.className = 'arcade-badge-best';
      badge.textContent = '★ New Best Round';
      modal.appendChild(badge);
    }

    const heading = document.createElement('h2');
    heading.textContent = '9-Hole Scorecard';
    modal.appendChild(heading);

    const summary = document.createElement('div');
    summary.className = 'vp-summary-row';

    const totalEl = document.createElement('span');
    totalEl.className = 'vp-total-strokes';
    totalEl.textContent = `${totalStrokes} Strokes`;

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
    holeTh.textContent = 'Hole';
    headRow.appendChild(holeTh);
    for (const h of HOLES) {
      const th = document.createElement('th');
      th.textContent = String(h.id);
      th.title = h.name;
      headRow.appendChild(th);
    }
    const totTh = document.createElement('th');
    totTh.className = 'vp-col-total';
    totTh.textContent = 'Tot';
    headRow.appendChild(totTh);
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');

    // Par row
    const parRow = document.createElement('tr');
    const parLabel = document.createElement('td');
    parLabel.className = 'vp-row-head';
    parLabel.textContent = 'Par';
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
    scoreLabel.textContent = 'Score';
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

    table.appendChild(tbody);
    tableWrap.appendChild(table);
    modal.appendChild(tableWrap);

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';

    const playAgainBtn = document.createElement('button');
    playAgainBtn.type = 'button';
    playAgainBtn.className = 'arcade-btn arcade-btn-primary';
    playAgainBtn.textContent = 'Play Again';
    playAgainBtn.addEventListener('click', () => {
      playAgainBtn.blur();
      ctx.audio.playClick();
      restartRound();
    });

    actions.appendChild(playAgainBtn);
    modal.appendChild(actions);

    const keyHint = document.createElement('div');
    keyHint.className = 'vp-hint-key';
    keyHint.textContent = 'Press Space or Enter to start a new 9-hole round';
    modal.appendChild(keyHint);

    scorecardOverlay.replaceChildren(modal);
    scorecardOverlay.hidden = false;
  };

  const restartRound = (): void => {
    scorecardOverlay.hidden = true;
    scorecardOverlay.replaceChildren();
    totalStrokes = 0;
    holeScores = HOLES.map(() => null);
    scoreSubmitted = false;
    loadHole(0);
    render();
  };

  // =========================================================================
  // Simulation Tick
  // =========================================================================

  const update = (dt: number): void => {
    elapsedTime += dt;

    if (boostSfxCooldown > 0) {
      boostSfxCooldown = Math.max(0, boostSfxCooldown - dt);
    }

    if (hasTakenFirstPutt && hintAlpha > 0) {
      hintAlpha = Math.max(0, hintAlpha - dt * 1.8);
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
            fx.burst(ev.x, ev.y, burstColor, ev.angled ? 8 : 5, {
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
          ctx.audio.playPulse(520);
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
            ctx.audio.playPulse(660);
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
      if (phase === 'rolling' && !isBallMoving(ball)) {
        trail.length = 0;
        const maxStrokes = hole.par + STROKE_CAP_OVER_PAR;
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
          if (holeIndex + 1 < HOLES.length) {
            loadHole(holeIndex + 1);
          } else {
            openScorecard();
          }
        }
      }
    }
  };

  // =========================================================================
  // Rendering (100% Theme Tokens, Zero shadowBlur, Zero 'lighter')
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
    // 1. Fairway outlines
    for (const poly of hole.outlines) {
      c.save();
      tracePolygon(c, poly);
      c.fillStyle = theme.surface;
      c.fill();

      // Clipped subtle geometric grid inside fairway
      c.clip();
      c.strokeStyle = theme.grid;
      c.lineWidth = 1;
      c.globalAlpha = theme.mode === 'dark' ? 0.55 : 0.7;
      c.beginPath();
      for (let gx = 80; gx <= WORLD_WIDTH - 40; gx += 40) {
        c.moveTo(gx, 40);
        c.lineTo(gx, WORLD_HEIGHT - 40);
      }
      for (let gy = 60; gy <= WORLD_HEIGHT - 40; gy += 40) {
        c.moveTo(40, gy);
        c.lineTo(WORLD_WIDTH - 40, gy);
      }
      c.stroke();
      c.restore();
    }

    // 2. Sand traps (hatched geometric bunkers)
    for (const trap of hole.sandTraps) {
      c.save();
      tracePolygon(c, trap.points);
      c.fillStyle = theme.warning;
      c.globalAlpha = theme.mode === 'dark' ? 0.14 : 0.16;
      c.fill();

      c.clip();
      c.strokeStyle = theme.warning;
      c.globalAlpha = theme.mode === 'dark' ? 0.25 : 0.3;
      c.lineWidth = 1.25;
      c.beginPath();
      for (let d = -WORLD_HEIGHT; d < WORLD_WIDTH + WORLD_HEIGHT; d += 12) {
        c.moveTo(d, 0);
        c.lineTo(d + WORLD_HEIGHT, WORLD_HEIGHT);
      }
      c.stroke();
      c.restore();

      c.save();
      tracePolygon(c, trap.points);
      c.strokeStyle = theme.warning;
      c.globalAlpha = 0.72;
      c.lineWidth = 1.5;
      c.setLineDash([5, 4]);
      c.stroke();
      c.restore();
    }

    // 3. Boost pads (directional marching chevrons)
    for (const pad of hole.boostPads) {
      const angle = Math.atan2(pad.dirY, pad.dirX);
      c.save();
      c.translate(pad.x, pad.y);
      c.rotate(angle);

      const hw = pad.width * 0.5;
      const hh = pad.height * 0.5;
      c.fillStyle = theme.success;
      c.globalAlpha = theme.mode === 'dark' ? 0.14 : 0.15;
      c.fillRect(-hw, -hh, pad.width, pad.height);

      c.strokeStyle = theme.success;
      c.globalAlpha = 0.72;
      c.lineWidth = 1.6;
      c.strokeRect(-hw, -hh, pad.width, pad.height);

      // Animated marching chevrons clipped inside pad
      c.beginPath();
      c.rect(-hw + 2, -hh + 2, pad.width - 4, pad.height - 4);
      c.clip();

      const spacing = 26;
      const shift = (elapsedTime * 72) % spacing;
      c.strokeStyle = theme.success;
      c.lineWidth = 2.2;
      c.lineCap = 'round';
      c.lineJoin = 'round';

      for (let x = -hw - spacing + shift; x <= hw + spacing; x += spacing) {
        const norm = (x + hw) / Math.max(1, pad.width);
        c.globalAlpha = 0.35 + 0.55 * Math.sin(Math.max(0, Math.min(1, norm)) * Math.PI);
        c.beginPath();
        c.moveTo(x - 7, -hh * 0.52);
        c.lineTo(x + 4, 0);
        c.lineTo(x - 7, hh * 0.52);
        c.stroke();
      }

      c.restore();
    }

    // 4. Tee marker at start position
    c.save();
    c.strokeStyle = theme.inkMuted;
    c.globalAlpha = 0.4;
    c.lineWidth = 1.4;
    c.beginPath();
    c.arc(hole.start.x, hole.start.y, 14, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.moveTo(hole.start.x - 5, hole.start.y);
    c.lineTo(hole.start.x + 5, hole.start.y);
    c.moveTo(hole.start.x, hole.start.y - 5);
    c.lineTo(hole.start.x, hole.start.y + 5);
    c.stroke();
    c.restore();

    // 5. Linked warp portals
    for (let pairIdx = 0; pairIdx < hole.portals.length; pairIdx++) {
      const pair = hole.portals[pairIdx];
      const pColor = theme.shapes[pair.colorIndex % theme.shapes.length];
      const cooling = ball.portalCooldown > 0;
      const rot = elapsedTime * (pairIdx % 2 === 0 ? 1.8 : -1.8);

      for (const endpoint of [pair.a, pair.b]) {
        c.save();
        c.translate(endpoint.x, endpoint.y);

        // Translucent core well
        c.fillStyle = pColor;
        c.globalAlpha = cooling ? 0.1 : 0.2;
        c.beginPath();
        c.arc(0, 0, pair.radius, 0, Math.PI * 2);
        c.fill();

        // Rotating dashed outer ring
        c.save();
        c.rotate(rot);
        c.strokeStyle = pColor;
        c.globalAlpha = cooling ? 0.45 : 0.92;
        c.lineWidth = 2.2;
        c.setLineDash([7, 5]);
        c.beginPath();
        c.arc(0, 0, pair.radius, 0, Math.PI * 2);
        c.stroke();
        c.restore();

        // Counter-rotating inner geometric emblem (diamond for Pair 1, triangle for Pair 2)
        c.save();
        c.rotate(-rot * 1.35);
        c.strokeStyle = pColor;
        c.globalAlpha = cooling ? 0.35 : 0.85;
        c.lineWidth = 1.8;
        const ir = pair.radius * 0.52;
        c.beginPath();
        if (pairIdx % 2 === 0) {
          c.moveTo(0, -ir);
          c.lineTo(ir, 0);
          c.lineTo(0, ir);
          c.lineTo(-ir, 0);
        } else {
          for (let k = 0; k < 3; k++) {
            const a = (k * Math.PI * 2) / 3 - Math.PI / 2;
            const px = Math.cos(a) * ir * 1.1;
            const py = Math.sin(a) * ir * 1.1;
            if (k === 0) c.moveTo(px, py);
            else c.lineTo(px, py);
          }
        }
        c.closePath();
        c.stroke();
        c.restore();

        c.restore();
      }
    }

    // 6. Cup & geometric flag pin
    {
      const cx = hole.cup.x;
      const cy = hole.cup.y;
      const pulse = 0.5 + 0.5 * Math.sin(elapsedTime * 3.2);

      c.save();
      // Subtle target ring around cup
      c.strokeStyle = theme.success;
      c.globalAlpha = 0.28 + pulse * 0.22;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(cx, cy, CUP_RADIUS + 4 + pulse * 2.5, 0, Math.PI * 2);
      c.stroke();

      // Recessed cup well
      c.globalAlpha = 1;
      c.fillStyle = theme.canvasBg;
      c.beginPath();
      c.arc(cx, cy, CUP_RADIUS, 0, Math.PI * 2);
      c.fill();

      // Inner cup depth rim
      c.strokeStyle = theme.ink;
      c.globalAlpha = 0.22;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, CUP_RADIUS - 3, 0, Math.PI * 2);
      c.stroke();

      // Outer crisp success rim
      c.strokeStyle = theme.success;
      c.globalAlpha = 0.95;
      c.lineWidth = 2.4;
      c.beginPath();
      c.arc(cx, cy, CUP_RADIUS, 0, Math.PI * 2);
      c.stroke();

      // Minimalist flag pin (fades smoothly as ball approaches)
      const distBall = Math.hypot(ball.x - cx, ball.y - cy);
      const flagAlpha = ball.inCup ? 0 : Math.min(1, Math.max(0, (distBall - 24) / 38));
      if (flagAlpha > 0.02) {
        c.globalAlpha = flagAlpha;
        c.strokeStyle = theme.ink;
        c.lineWidth = 2;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(cx, cy);
        c.lineTo(cx, cy - 30);
        c.stroke();

        c.fillStyle = theme.success;
        c.beginPath();
        c.moveTo(cx + 1, cy - 30);
        c.lineTo(cx + 17, cy - 23.5);
        c.lineTo(cx + 1, cy - 17);
        c.closePath();
        c.fill();
      }
      c.restore();
    }

    // 7. Solid carved obstacle pillars
    if (hole.obstacles) {
      for (const obs of hole.obstacles) {
        c.save();
        tracePolygon(c, obs);
        c.fillStyle = theme.canvasBg;
        c.fill();

        c.clip();
        c.strokeStyle = theme.border;
        c.globalAlpha = 0.45;
        c.lineWidth = 1.2;
        c.beginPath();
        for (let d = -WORLD_HEIGHT; d < WORLD_WIDTH + WORLD_HEIGHT; d += 14) {
          c.moveTo(d, WORLD_HEIGHT);
          c.lineTo(d + WORLD_HEIGHT, 0);
        }
        c.stroke();
        c.restore();
      }
    }

    // 8. Course Walls & Highlighted Angled Ricochet Deflectors
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';

    // Standard walls first
    for (const seg of holeSegments) {
      if (seg.kind !== 'wall') continue;
      c.strokeStyle = theme.border;
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(seg.ax, seg.ay);
      c.lineTo(seg.bx, seg.by);
      c.stroke();

      c.strokeStyle = theme.ink;
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(seg.ax, seg.ay);
      c.lineTo(seg.bx, seg.by);
      c.stroke();
    }

    // Angled ricochet walls highlighted in accent color
    for (const seg of holeSegments) {
      if (seg.kind !== 'angled') continue;
      c.strokeStyle = theme.accent;
      c.globalAlpha = 0.25;
      c.lineWidth = 7;
      c.beginPath();
      c.moveTo(seg.ax, seg.ay);
      c.lineTo(seg.bx, seg.by);
      c.stroke();

      c.globalAlpha = 1;
      c.strokeStyle = theme.accent;
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(seg.ax, seg.ay);
      c.lineTo(seg.bx, seg.by);
      c.stroke();
    }
    c.restore();

    // 9. Diamond Bumpers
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
        rx: bumper.rx * 0.48 * scale,
        ry: bumper.ry * 0.48 * scale,
      });

      c.save();
      tracePolygon(c, verts);
      c.fillStyle = theme.warning;
      c.globalAlpha = (theme.mode === 'dark' ? 0.2 : 0.18) + pulse * 0.28;
      c.fill();

      c.globalAlpha = 1;
      c.strokeStyle = theme.warning;
      c.lineWidth = 2.4;
      c.lineJoin = 'round';
      c.stroke();

      tracePolygon(c, innerVerts);
      c.fillStyle = theme.warning;
      c.globalAlpha = 0.55 + pulse * 0.4;
      c.fill();
      c.restore();
    }

    // 10. Aiming Trajectory Preview & Power Meter
    const pull = phase === 'aiming' ? getPullVector() : null;
    if (pull && !pull.cancelled && pull.power > 0.01) {
      const previewLen = 75 + pull.power * 230;
      const preview = computeTrajectoryPreview(
        { x: ball.x, y: ball.y },
        { x: pull.dirX, y: pull.dirY },
        previewLen,
        hole,
        ball.radius,
        holeSegments
      );

      // Dotted 1-bounce trajectory line
      c.save();
      let walked = 0;
      const totalApprox = previewLen;
      const dotSpacing = 12;

      for (let i = 0; i < preview.points.length - 1; i++) {
        const a = preview.points[i];
        const b = preview.points[i + 1];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (segLen < 1) continue;
        const ux = (b.x - a.x) / segLen;
        const uy = (b.y - a.y) / segLen;

        for (let d = i === 0 ? 15 : 8; d <= segLen; d += dotSpacing) {
          const px = a.x + ux * d;
          const py = a.y + uy * d;
          const progress = Math.min(1, (walked + d) / totalApprox);
          const alpha = (1 - progress * 0.78) * (i === 0 ? 0.9 : 0.72);
          const r = i === 0 ? 2.6 - progress * 0.8 : 2.1 - progress * 0.6;
          c.globalAlpha = Math.max(0.12, alpha);
          c.fillStyle = i === 0 ? theme.accent : theme.ink;
          c.beginPath();
          c.arc(px, py, Math.max(1.2, r), 0, Math.PI * 2);
          c.fill();
        }
        walked += segLen;
      }

      // Bounce / target indicator marker
      if (preview.hitPoint && preview.hitKind) {
        const markerColor =
          preview.hitKind === 'cup'
            ? theme.success
            : preview.hitKind === 'bumper'
              ? theme.warning
              : preview.hitKind === 'portal'
                ? theme.shapes[1]
                : theme.accent;
        c.globalAlpha = 0.9;
        c.strokeStyle = markerColor;
        c.lineWidth = 1.8;
        c.beginPath();
        c.arc(preview.hitPoint.x, preview.hitPoint.y, 5.5, 0, Math.PI * 2);
        c.stroke();
      }
      c.restore();

      // Slingshot pull-back vector + radial power arc around ball
      const powerColor =
        pull.power < 0.45 ? theme.success : pull.power < 0.8 ? theme.warning : theme.danger;
      const pullVisLen = 18 + pull.power * 82;
      const tailX = ball.x - pull.dirX * pullVisLen;
      const tailY = ball.y - pull.dirY * pullVisLen;

      c.save();
      // Pull-back line
      c.strokeStyle = powerColor;
      c.lineWidth = 2.4;
      c.lineCap = 'round';
      c.globalAlpha = 0.88;
      c.beginPath();
      c.moveTo(ball.x - pull.dirX * (ball.radius + 4), ball.y - pull.dirY * (ball.radius + 4));
      c.lineTo(tailX, tailY);
      c.stroke();

      // Tail handle ring
      c.fillStyle = powerColor;
      c.beginPath();
      c.arc(tailX, tailY, 4.5, 0, Math.PI * 2);
      c.fill();

      // Power arc gauge around ball
      const startAng = Math.atan2(-pull.dirY, -pull.dirX) - Math.PI * 0.5;
      c.strokeStyle = theme.border;
      c.globalAlpha = 0.65;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(ball.x, ball.y, ball.radius + 8, 0, Math.PI * 2);
      c.stroke();

      c.strokeStyle = powerColor;
      c.globalAlpha = 0.95;
      c.lineWidth = 3.2;
      c.beginPath();
      c.arc(ball.x, ball.y, ball.radius + 8, startAng, startAng + Math.PI * 2 * pull.power);
      c.stroke();

      // Power percentage label next to pull handle
      drawLabel(
        c,
        `${Math.round(pull.power * 100)}%`,
        tailX - pull.dirX * 18,
        tailY - pull.dirY * 14,
        {
          color: powerColor,
          fontSize: 12,
          fontWeight: 700,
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
      c.globalAlpha = 0.6;
      c.lineWidth = 1.6;
      c.setLineDash([3, 3]);
      c.beginPath();
      c.arc(ball.x, ball.y, ball.radius + 9, 0, Math.PI * 2);
      c.stroke();
      c.restore();

      drawLabel(c, 'Release to cancel', ball.x, ball.y - ball.radius - 18, {
        color: theme.inkMuted,
        fontSize: 11.5,
        fontWeight: 600,
        align: 'center',
        baseline: 'middle',
      });
    }

    // 11. Motion Trail
    if (trail.length > 1 && !ball.inCup) {
      c.save();
      for (let i = 0; i < trail.length; i++) {
        const t = (i + 1) / trail.length;
        c.fillStyle = theme.accent;
        c.globalAlpha = t * 0.28;
        c.beginPath();
        c.arc(trail[i].x, trail[i].y, ball.radius * (0.3 + 0.55 * t), 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }

    // 12. Golf Ball (with cup sink animation)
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
      c.arc(ball.x, ball.y, Math.max(1.2, r * 0.26), 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // 13. World FX (particles, shockwaves, floating texts)
    fx.render(c);
  };

  const renderHud = (c: CanvasRenderingContext2D): void => {
    const { width, height } = surface;
    const hudY = Math.max(22, Math.min(28, height * 0.045));
    const sidePad = Math.max(16, Math.min(28, width * 0.03));

    // Top-left: Hole index + Name + Par
    drawLabel(c, `HOLE ${hole.id}/${HOLES.length}`, sidePad, hudY, {
      color: theme.accent,
      fontSize: 12,
      fontWeight: 800,
      align: 'left',
      baseline: 'middle',
      mono: true,
    });

    drawLabel(c, `${hole.name} · Par ${hole.par}`, sidePad + 72, hudY, {
      color: theme.ink,
      fontSize: 13.5,
      fontWeight: 700,
      align: 'left',
      baseline: 'middle',
    });

    // Top-right: 9-hole progress pips + Current hole strokes
    const maxStrokes = hole.par + STROKE_CAP_OVER_PAR;
    const strokeText = `Stroke ${holeStrokes}/${maxStrokes}`;
    const strokeColor =
      holeStrokes === 0
        ? theme.inkMuted
        : holeStrokes <= hole.par
          ? theme.ink
          : holeStrokes >= maxStrokes - 1
            ? theme.danger
            : theme.warning;

    drawLabel(c, strokeText, width - sidePad, hudY, {
      color: strokeColor,
      fontSize: 12.5,
      fontWeight: 700,
      align: 'right',
      baseline: 'middle',
      mono: true,
    });

    // Compact 9-hole progress strip (hide on ultra-narrow screens)
    if (width >= 520) {
      const pipSize = 7;
      const pipGap = 5;
      const stripW = HOLES.length * pipSize + (HOLES.length - 1) * pipGap;
      const stripStartX = width - sidePad - 102 - stripW;

      c.save();
      for (let i = 0; i < HOLES.length; i++) {
        const px = stripStartX + i * (pipSize + pipGap);
        const py = hudY - pipSize * 0.5;
        const sc = holeScores[i];
        const isCurrent = i === holeIndex && phase !== 'scorecard';

        if (sc !== null) {
          const diff = sc - HOLES[i].par;
          c.fillStyle =
            diff < 0
              ? theme.success
              : diff === 0
                ? theme.accent
                : diff === 1
                  ? theme.warning
                  : theme.danger;
          c.globalAlpha = 0.95;
          c.fillRect(px, py, pipSize, pipSize);
        } else if (isCurrent) {
          c.fillStyle = theme.ink;
          c.globalAlpha = 0.9;
          c.fillRect(px, py, pipSize, pipSize);
        } else {
          c.strokeStyle = theme.border;
          c.globalAlpha = 0.9;
          c.lineWidth = 1.4;
          c.strokeRect(px + 0.5, py + 0.5, pipSize - 1, pipSize - 1);
        }
      }
      c.restore();
    }

    // Diegetic 1-line drag hint (fades cleanly after first putt)
    if (hintAlpha > 0.02 && phase !== 'scorecard') {
      drawLabel(
        c,
        'Drag back anywhere to aim & putt · Drag back or right-click to cancel',
        width * 0.5,
        height - Math.max(14, Math.min(20, height * 0.032)),
        {
          color: theme.inkMuted,
          fontSize: 12.5,
          fontWeight: 600,
          align: 'center',
          baseline: 'middle',
          alpha: hintAlpha * 0.88,
          maxWidth: width - 32,
        }
      );
    }

    // Screen-space anchor cue when actively dragging
    if (phase === 'aiming' && dragStartScreen && dragCurrScreen) {
      const pull = getPullVector();
      c.save();
      c.strokeStyle = pull && !pull.cancelled ? theme.accent : theme.inkMuted;
      c.globalAlpha = 0.4;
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

      const boxW = Math.min(320, width - 40);
      const boxH = 74;
      const bx = (width - boxW) * 0.5;
      const by = height * 0.5 - boxH * 0.5 + ySlide;

      c.save();
      c.globalAlpha = alpha;
      c.fillStyle = theme.surface;
      c.strokeStyle = bannerColor;
      c.lineWidth = 2;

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

      drawLabel(c, banner.title, width * 0.5, by + 28, {
        color: bannerColor,
        fontSize: 22,
        fontWeight: 800,
        align: 'center',
        baseline: 'middle',
      });

      drawLabel(c, banner.subtitle, width * 0.5, by + 53, {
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

    // Canvas backdrop
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    // Subtle outer dot grid for architectural depth
    c.save();
    c.fillStyle = theme.grid;
    c.globalAlpha = theme.mode === 'dark' ? 0.65 : 0.8;
    const step = 32;
    for (let x = step * 0.5; x < width; x += step) {
      for (let y = step * 0.5; y < height; y += step) {
        c.fillRect(x, y, 1.5, 1.5);
      }
    }
    c.restore();

    // Course world space
    c.save();
    c.translate(view.offsetX, view.offsetY);
    c.scale(view.scale, view.scale);
    fx.shake.apply(c);
    renderWorld(c);
    c.restore();

    // Screen-space HUD, anchor cue & hole banner
    renderHud(c);
  };

  // =========================================================================
  // Input Handlers (Pointer Capture Slingshot + Right-Click Cancel)
  // =========================================================================

  const onPointerDown = (e: PointerEvent): void => {
    if (destroyed || shellPaused || phase !== 'aiming') return;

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
    if (destroyed || shellPaused) return;
    if (phase === 'scorecard' && (e.code === 'Space' || e.code === 'Enter')) {
      if (!e.repeat) {
        e.preventDefault();
        ctx.audio.playClick();
        restartRound();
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
    if (destroyed || shellPaused) return;
    update(dt);
    render();
  });

  updateViewport();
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
      restartRound();
      if (!shellPaused && !loop.isRunning()) {
        loop.start();
      }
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
      scorecardOverlay.remove();
      surface.destroy();
    },
  };
}
