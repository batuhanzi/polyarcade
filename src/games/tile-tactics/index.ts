import './style.css';
import { createHiDPICanvas, drawLabel, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import { isSidewaysPhone, isTouch } from '../../core/viewport';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import { perkOf, type PerkId } from './perks';
import { readSave, toSave } from './save';
import {
  GRID_SIZE,
  advanceToNextWave,
  canUndoTurn,
  cloneState,
  computeAllTelegraphs,
  createInitialGame,
  executeAbility,
  finishEnemyTurn,
  getAbilityTargets,
  getLivingUnits,
  getReachableTiles,
  getUnitAt,
  getUnitById,
  moveWarden,
  offerPerks,
  previewAbility,
  resolveEnemyTurn,
  resolveSingleEnemyAttack,
  undoTurn,
  type AbilityPreview,
  type EnemyActionEvent,
  type GridPos,
  type TacticsState,
  type TelegraphResult,
  type Unit,
  type WardenRole,
} from './tactics';
import { t } from './tr';

interface BoardMetrics {
  tileSize: number;
  originX: number;
  originY: number;
  boardPx: number;
}

interface VisualPos {
  x: number;
  y: number;
}

interface AttackFlash {
  from: GridPos;
  to: GridPos;
  color: string;
  timer: number;
  duration: number;
}

const SAFE_TOP = 64;
const SAFE_BOTTOM = 102;
const ENEMY_STEP_DELAY = 0.32;

const WARDEN_META: Record<WardenRole, { key: string; label: string; ability: string; svg: string }> = {
  striker: {
    key: '1',
    label: t('Striker'),
    ability: t('Push + hit'),
    svg: '<svg viewBox="0 0 20 20" width="16" height="16" fill="none"><polygon points="10,2 18,17 2,17" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  },
  aegis: {
    key: '2',
    label: t('Aegis'),
    ability: t('Shield / Shove'),
    svg: '<svg viewBox="0 0 20 20" width="16" height="16" fill="none"><polygon points="10,2 17,6 17,14 10,18 3,14 3,6" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  },
  shifter: {
    key: '3',
    label: t('Shifter'),
    ability: t('Swap in line'),
    svg: '<svg viewBox="0 0 20 20" width="16" height="16" fill="none"><polygon points="10,2 18,10 10,18 2,10" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  },
};

export function createGame(ctx: GameContext): GameInstance {
  let theme: ThemePalette = ctx.getTheme();
  const saved = readSave(ctx.loadState<unknown>(null));
  let state: TacticsState = saved ?? createInitialGame();
  let shellPaused = false;
  let internalModal: 'none' | 'wave-clear' | 'game-over' = 'none';
  let hasInteracted = saved !== null;
  let selectedWardenId: string | null = 'warden-striker';
  /** Ally just clicked while actorId could target it; a second click on it confirms the ability */
  let allyIntent: { actorId: string; targetId: string } | null = null;
  let hoverTile: GridPos | null = null;
  let activePreview: AbilityPreview | null = null;
  /** Touch: the target whose preview is showing; a second tap on it uses the ability */
  let tappedTarget: GridPos | null = null;
  let elapsed = 0;

  // Enemy sequential resolution queue driven by createGameLoop (respects shellPaused)
  let enemyQueue: string[] = [];
  let enemyStepTimer = 0;

  // Smooth visual position interpolation & transient attack flashes
  const visualPositions = new Map<string, VisualPos>();
  const attackFlashes: AttackFlash[] = [];
  const fx = new FxSystem();

  // DOM skeleton
  const root = document.createElement('div');
  root.className = 'tt-root';

  const canvasHost = document.createElement('div');
  canvasHost.className = 'tt-canvas-host';
  root.appendChild(canvasHost);

  const surface = createHiDPICanvas(canvasHost);

  // Floating Top HUD
  const hudTop = document.createElement('div');
  hudTop.className = 'tt-hud-top';

  const statsPill = document.createElement('div');
  statsPill.className = 'tt-pill';
  statsPill.innerHTML = `
    <div class="tt-stat">
      <span class="tt-stat-label">${t('Wave')}</span>
      <span class="tt-stat-value" data-tt="wave">1</span>
    </div>
    <span class="tt-divider" aria-hidden="true"></span>
    <div class="tt-stat">
      <span class="tt-stat-label">${t('Core')}</span>
      <span class="tt-core-pips" data-tt="core-pips"></span>
      <span class="tt-stat-value" data-tt="core-text">3/3</span>
    </div>
    <span class="tt-divider" aria-hidden="true"></span>
    <span class="tt-phase-tag" data-tt="phase">${t('Your Turn')}</span>
  `;

  const actionsPill = document.createElement('div');
  actionsPill.className = 'tt-pill tt-pill-actions';

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'arcade-btn arcade-btn-sm tt-action-btn';
  undoBtn.innerHTML =
    `${t('Undo')} <span data-tt="undos"></span> <kbd class="arcade-kbd">Z</kbd>`;

  const endTurnBtn = document.createElement('button');
  endTurnBtn.type = 'button';
  endTurnBtn.className = 'arcade-btn arcade-btn-primary arcade-btn-sm tt-action-btn';
  endTurnBtn.innerHTML = `${t('End Turn')} <kbd class="arcade-kbd">${t('Space')}</kbd>`;

  actionsPill.append(undoBtn, endTurnBtn);
  hudTop.append(statsPill, actionsPill);
  root.appendChild(hudTop);

  // Floating Bottom Strip (Hint + 3 Warden Buttons)
  const hudBottom = document.createElement('div');
  hudBottom.className = 'tt-hud-bottom';

  const hintBanner = document.createElement('div');
  hintBanner.className = 'tt-hint-banner';
  hintBanner.textContent = isTouch()
    ? t('Select a Warden · Blue = Move · Amber = Push/Swap · Tap an ally twice to target it')
    : t('Select a Warden · Blue = Move · Amber = Push/Swap · Click an ally twice to target it');

  const wardenStrip = document.createElement('div');
  wardenStrip.className = 'tt-warden-strip';

  const wardenButtons = new Map<WardenRole, HTMLButtonElement>();
  const roles: WardenRole[] = ['striker', 'aegis', 'shifter'];
  for (const role of roles) {
    const meta = WARDEN_META[role];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tt-warden-btn';
    btn.dataset.role = role;
    btn.innerHTML = `
      <kbd class="arcade-kbd">${meta.key}</kbd>
      <span class="tt-warden-glyph">${meta.svg}</span>
      <span>${meta.label}</span>
      <span class="tt-warden-ability">${meta.ability}</span>
      <span class="tt-warden-pips">
        <span class="tt-ap-dot" data-ap="move" title="${t('Move ready')}"></span>
        <span class="tt-ap-dot is-ability" data-ap="act" title="${t('Ability ready')}"></span>
      </span>
    `;
    wardenButtons.set(role, btn);
    wardenStrip.appendChild(btn);
  }

  hudBottom.append(hintBanner, wardenStrip);
  root.appendChild(hudBottom);

  // Internal Modal Overlay (Wave Clear / Game Over)
  const modalOverlay = document.createElement('div');
  modalOverlay.className = 'arcade-overlay';
  modalOverlay.hidden = true;
  root.appendChild(modalOverlay);

  ctx.container.appendChild(root);

  // Refs inside top HUD
  const waveValEl = statsPill.querySelector<HTMLElement>('[data-tt="wave"]')!;
  const corePipsEl = statsPill.querySelector<HTMLElement>('[data-tt="core-pips"]')!;
  const coreTextEl = statsPill.querySelector<HTMLElement>('[data-tt="core-text"]')!;
  const phaseTagEl = statsPill.querySelector<HTMLElement>('[data-tt="phase"]')!;

  // Stop pointer propagation on interactive HUD pills so clicks never hit the canvas
  const stopProp = (e: Event): void => {
    e.stopPropagation();
  };
  for (const el of [statsPill, actionsPill, wardenStrip, modalOverlay]) {
    el.addEventListener('pointerdown', stopProp);
    el.addEventListener('click', stopProp);
  }

  // =========================================================================
  // Helpers: Geometry, Visual Positions, Colors
  // =========================================================================

  function getBoardMetrics(): BoardMetrics {
    const w = surface.width;
    const h = surface.height;
    const availW = Math.max(180, w - 36);
    const safeTop = isSidewaysPhone() ? 6 : SAFE_TOP;
    const safeBottom = isSidewaysPhone() ? 6 : SAFE_BOTTOM;
    const availH = Math.max(180, h - safeTop - safeBottom);
    const tileSize = Math.max(36, Math.floor(Math.min(availW, availH) / GRID_SIZE));
    const boardPx = tileSize * GRID_SIZE;
    const originX = Math.floor((w - boardPx) / 2);
    const originY = Math.floor(safeTop + (availH - boardPx) / 2);
    return { tileSize, originX, originY, boardPx };
  }

  function tileCenter(x: number, y: number, m: BoardMetrics): { cx: number; cy: number } {
    return {
      cx: m.originX + (x + 0.5) * m.tileSize,
      cy: m.originY + (y + 0.5) * m.tileSize,
    };
  }

  function screenToTile(px: number, py: number, m: BoardMetrics): GridPos | null {
    const gx = Math.floor((px - m.originX) / m.tileSize);
    const gy = Math.floor((py - m.originY) / m.tileSize);
    if (gx < 0 || gx >= GRID_SIZE || gy < 0 || gy >= GRID_SIZE) return null;
    return { x: gx, y: gy };
  }

  function syncVisualPositionsSnap(): void {
    visualPositions.clear();
    for (const u of state.units) {
      visualPositions.set(u.id, { x: u.x, y: u.y });
    }
  }

  function getWardenColor(role?: WardenRole): string {
    if (role === 'striker') return theme.shapes[0];
    if (role === 'aegis') return theme.shapes[2];
    return theme.shapes[1]; // Violet: slot 4 is the enemies' red
  }

  function getEnemyColor(archetype?: Unit['archetype']): string {
    if (archetype === 'lancer') return theme.shapes[6];
    if (archetype === 'sniper') return theme.shapes[7];
    if (archetype === 'brute') return theme.danger;
    return theme.danger;
  }

  // =========================================================================
  // HUD & Modal Sync
  // =========================================================================

  function updateScoreHud(): void {
    ctx.onScoreUpdate(state.wavesCleared, t('Wave {n} · Core {hp}', { n: state.wave, hp: `${state.coreHp}/${state.maxCoreHp}` }));
  }

  function updateHudDom(): void {
    waveValEl.textContent = String(state.wave);
    coreTextEl.textContent = `${state.coreHp}/${state.maxCoreHp}`;

    const threatenedCount = computeAllTelegraphs(state).filter((t) => t.hitKind === 'core').length;
    corePipsEl.innerHTML = '';
    for (let i = 0; i < state.maxCoreHp; i++) {
      const pip = document.createElement('span');
      pip.className = 'tt-core-pip';
      if (i >= state.coreHp) {
        pip.classList.add('is-lost');
      } else if (i >= state.coreHp - threatenedCount) {
        pip.classList.add('is-threatened');
      }
      corePipsEl.appendChild(pip);
    }

    if (state.phase === 'enemy-turn') {
      phaseTagEl.textContent = t('Enemy Turn');
      phaseTagEl.classList.add('is-enemy');
    } else if (state.phase === 'wave-clear') {
      phaseTagEl.textContent = t('Wave Clear!');
      phaseTagEl.classList.remove('is-enemy');
    } else if (state.phase === 'game-over') {
      phaseTagEl.textContent = t('Game Over');
      phaseTagEl.classList.add('is-enemy');
    } else {
      phaseTagEl.textContent = t('Turn {n}', { n: state.turn });
      phaseTagEl.classList.remove('is-enemy');
    }

    undoBtn.disabled = !canUndoTurn(state);
    undoBtn.querySelector('[data-tt="undos"]')!.textContent = `(${state.undoRemaining})`;
    endTurnBtn.disabled = state.phase !== 'player-turn';

    if (hasInteracted) {
      hintBanner.classList.add('is-hidden');
    } else {
      hintBanner.classList.remove('is-hidden');
    }

    // Update Warden ability strip
    for (const role of roles) {
      const btn = wardenButtons.get(role)!;
      const unit = getUnitById(state, `warden-${role}`);
      const glyph = btn.querySelector<HTMLElement>('.tt-warden-glyph')!;
      glyph.style.color = getWardenColor(role);

      if (!unit) {
        btn.disabled = true;
        btn.classList.remove('is-selected', 'is-spent');
        continue;
      }

      btn.disabled = state.phase !== 'player-turn';
      btn.classList.toggle('is-selected', selectedWardenId === unit.id);
      btn.classList.toggle('is-spent', unit.moved && unit.acted);

      const moveDot = btn.querySelector<HTMLElement>('[data-ap="move"]')!;
      const actDot = btn.querySelector<HTMLElement>('[data-ap="act"]')!;
      moveDot.classList.toggle('is-used', unit.moved);
      actDot.classList.toggle('is-used', unit.acted);
    }

    updateScoreHud();
  }

  function describePerks(): string {
    const taken = Object.entries(state.perks).filter(([, n]) => n > 0);
    if (taken.length === 0) return '';
    const names = taken.map(([id, n]) => t(perkOf(id as PerkId).name) + (n > 1 ? ` ×${n}` : ''));
    return `<p class="tt-perks-owned">${t('Your upgrades: {list}', { list: names.join(', ') })}</p>`;
  }

  function showModal(kind: 'wave-clear' | 'game-over', isNewBest = false): void {
    internalModal = kind;
    modalOverlay.hidden = false;

    if (kind === 'wave-clear') {
      modalOverlay.innerHTML = `
        <div class="arcade-modal">
          <h2>${t('Wave {n} Cleared', { n: state.wave })}</h2>
          <p>${t(state.offers.length > 0 ? 'Pick an upgrade for the rest of this run.' : 'Every upgrade is yours.')} ${t('Your Wardens are fully healed.')}</p>
          ${isNewBest ? `<div class="arcade-badge-best">${t('New Personal Best!')}</div>` : ''}
          <div class="tt-modal-stats">
            <div class="tt-modal-stat">
              <span class="tt-modal-stat-label">${t('Waves')}</span>
              <span class="tt-modal-stat-val">${state.wavesCleared}</span>
            </div>
            <div class="tt-modal-stat">
              <span class="tt-modal-stat-label">${t('Core HP')}</span>
              <span class="tt-modal-stat-val">${state.coreHp}/${state.maxCoreHp}</span>
            </div>
          </div>
          ${
            state.offers.length > 0
              ? `<div class="tt-perks">${state.offers
                  .map((id, i) => {
                    const { name, text } = perkOf(id);
                    return `<button type="button" class="tt-perk" data-perk="${id}">
                      <kbd class="arcade-kbd">${i + 1}</kbd>
                      <strong>${t(name)}</strong>
                      <span>${t(text)}</span>
                    </button>`;
                  })
                  .join('')}</div>`
              : `<div class="arcade-modal-actions">
                  <button type="button" class="arcade-btn arcade-btn-primary" data-perk="">
                    ${t('Start Wave {n}', { n: state.wave + 1 })} <kbd class="arcade-kbd">${t('Space')}</kbd>
                  </button>
                </div>`
          }
          ${describePerks()}
        </div>
      `;
      for (const btn of modalOverlay.querySelectorAll<HTMLButtonElement>('[data-perk]')) {
        btn.addEventListener('click', () => {
          btn.blur();
          proceedToNextWave((btn.dataset.perk || null) as PerkId | null);
        });
      }
    } else {
      const [title, reason] =
        state.coreHp <= 0
          ? [t('Core Destroyed'), t('The core ran out of health.')]
          : [t('Wardens Defeated'), t('All three Wardens fell.')];
      modalOverlay.innerHTML = `
        <div class="arcade-modal">
          <h2>${title}</h2>
          <p>${reason}</p>
          ${isNewBest ? `<div class="arcade-badge-best">${t('New Personal Best!')}</div>` : ''}
          <div class="tt-modal-stats">
            <div class="tt-modal-stat">
              <span class="tt-modal-stat-label">${t('Waves Cleared')}</span>
              <span class="tt-modal-stat-val">${state.wavesCleared}</span>
            </div>
            <div class="tt-modal-stat">
              <span class="tt-modal-stat-label">${t('Reached')}</span>
              <span class="tt-modal-stat-val">${t('Wave {n}', { n: state.wave })}</span>
            </div>
          </div>
          <div class="arcade-modal-actions">
            <button type="button" class="arcade-btn arcade-btn-primary" data-tt-modal="restart">
              ${t('Play Again')} <kbd class="arcade-kbd">${t('Space')}</kbd>
            </button>
          </div>
          ${describePerks()}
        </div>
      `;
      const restartBtn = modalOverlay.querySelector<HTMLButtonElement>('[data-tt-modal="restart"]');
      restartBtn?.addEventListener('click', () => {
        restartBtn.blur();
        restartGame();
      });
    }
  }

  function hideModal(): void {
    internalModal = 'none';
    modalOverlay.hidden = true;
    modalOverlay.innerHTML = '';
  }

  function refreshPreview(): void {
    if (
      state.phase !== 'player-turn' ||
      !selectedWardenId ||
      !hoverTile ||
      shellPaused ||
      internalModal !== 'none'
    ) {
      activePreview = null;
      return;
    }
    activePreview = previewAbility(state, selectedWardenId, hoverTile.x, hoverTile.y);
  }

  function autoSelectNextReadyWarden(): void {
    const current = selectedWardenId ? getUnitById(state, selectedWardenId) : undefined;
    if (current && (!current.moved || !current.acted)) return;
    const nextReady = getLivingUnits(state, 'warden').find((w) => !w.moved || !w.acted);
    selectedWardenId = nextReady ? nextReady.id : current?.id ?? null;
  }

  // =========================================================================
  // Game Actions & Enemy Resolution Stepper
  // =========================================================================

  function triggerWaveClear(): void {
    ctx.audio.playLevelUp();
    const isBest = ctx.submitScore(state.wavesCleared);
    offerPerks(state);
    save();
    updateHudDom();
    showModal('wave-clear', isBest);
  }

  /** A finished run is dropped, so the next visit starts fresh. */
  function save(): void {
    if (state.phase === 'game-over') ctx.clearState();
    else ctx.saveState(toSave(state));
  }

  function triggerGameOver(): void {
    ctx.audio.playFail();
    const isBest = state.wavesCleared > 0 && ctx.submitScore(state.wavesCleared);
    save();
    updateHudDom();
    showModal('game-over', isBest);
  }

  function proceedToNextWave(perk: PerkId | null): void {
    hideModal();
    state = advanceToNextWave(state, perk);
    tappedTarget = null;
    save();
    enemyQueue = [];
    attackFlashes.length = 0;
    fx.clear();
    allyIntent = null;
    selectedWardenId = 'warden-striker';
    activePreview = null;
    syncVisualPositionsSnap();
    ctx.audio.playClick();
    updateHudDom();
  }

  function restartGame(): void {
    hideModal();
    state = createInitialGame();
    tappedTarget = null;
    save();
    enemyQueue = [];
    enemyStepTimer = 0;
    attackFlashes.length = 0;
    fx.clear();
    hasInteracted = false;
    allyIntent = null;
    selectedWardenId = 'warden-striker';
    activePreview = null;
    syncVisualPositionsSnap();
    updateHudDom();
  }

  function startEnemyTurn(): void {
    if (state.phase !== 'player-turn' || shellPaused || internalModal !== 'none') return;
    hasInteracted = true;
    allyIntent = null;
    activePreview = null;
    tappedTarget = null;
    // Saved as already played out, so leaving during the enemy turn can't take the turn back
    const played = cloneState(state);
    resolveEnemyTurn(played);
    if (played.phase === 'wave-clear') offerPerks(played);
    if (played.phase === 'game-over') ctx.clearState();
    else ctx.saveState(toSave(played));
    state.phase = 'enemy-turn';
    enemyQueue = getLivingUnits(state, 'enemy').map((e) => e.id);
    enemyStepTimer = 0.12;
    ctx.audio.playClick();
    updateHudDom();
  }

  function handleEnemyActionFx(ev: EnemyActionEvent): void {
    const m = getBoardMetrics();
    const endTile = ev.impactTile ?? ev.pathTiles[ev.pathTiles.length - 1] ?? ev.origin;
    const fromPt = tileCenter(ev.origin.x, ev.origin.y, m);
    const toPt = tileCenter(endTile.x, endTile.y, m);

    const beamColor =
      ev.hitKind === 'core' || ev.hitKind === 'warden'
        ? theme.danger
        : ev.hitKind === 'enemy'
          ? theme.warning
          : theme.inkMuted;

    attackFlashes.push({
      from: ev.origin,
      to: endTile,
      color: beamColor,
      timer: 0,
      duration: 0.28,
    });

    if (ev.hitKind === 'core') {
      ctx.audio.playHit();
      fx.burst(toPt.cx, toPt.cy, theme.danger, 16);
      fx.shockwave(toPt.cx, toPt.cy, theme.danger, { maxRadius: m.tileSize * 0.72, life: 0.35 });
      fx.floatText(toPt.cx, toPt.cy - 12, t('CORE -1'), theme.danger, { size: 15, life: 0.9 });
      fx.shakeScreen(7, 0.22);
    } else if (ev.blockedByShield) {
      ctx.audio.playMerge(3);
      fx.shockwave(toPt.cx, toPt.cy, theme.shapes[2], { maxRadius: m.tileSize * 0.65, life: 0.3 });
      fx.floatText(toPt.cx, toPt.cy - 12, t('BLOCKED!'), theme.shapes[2], { size: 14, life: 0.85 });
    } else if (ev.hitKind === 'warden' || ev.hitKind === 'enemy') {
      ctx.audio.playHit();
      const burstColor = ev.hitKind === 'enemy' ? theme.warning : theme.danger;
      fx.burst(toPt.cx, toPt.cy, burstColor, 14);
      fx.floatText(
        toPt.cx,
        toPt.cy - 12,
        ev.targetKo ? t('-{n} KO!', { n: ev.damage }) : `-${ev.damage}`,
        burstColor,
        { size: 15, life: 0.85 },
      );
      fx.shakeScreen(4.5, 0.16);
    } else {
      ctx.audio.playBounce(0.35);
      fx.burst(fromPt.cx + (toPt.cx - fromPt.cx) * 0.8, fromPt.cy + (toPt.cy - fromPt.cy) * 0.8, theme.inkMuted, 5);
    }
  }

  function handleTileClick(tile: GridPos): void {
    if (state.phase !== 'player-turn' || shellPaused || internalModal !== 'none') return;
    hasInteracted = true;

    const clickedUnit = getUnitAt(state, tile.x, tile.y);
    let selected = selectedWardenId ? getUnitById(state, selectedWardenId) : undefined;

    // Clicking an ally selects it. Clicking the same ally again applies the previous Warden's
    // ability to it, so a selection click can never push or swap a friend by accident.
    const intent = allyIntent;
    allyIntent = null;
    if (clickedUnit?.team === 'warden') {
      if (intent?.targetId === clickedUnit.id && selected?.id === clickedUnit.id) {
        selectedWardenId = intent.actorId;
        selected = getUnitById(state, intent.actorId);
      } else if (
        selected &&
        selected.id !== clickedUnit.id &&
        getAbilityTargets(state, selected.id).some((t) => t.x === tile.x && t.y === tile.y)
      ) {
        allyIntent = { actorId: selected.id, targetId: clickedUnit.id };
        const verb =
          selected.role === 'striker' ? t('AGAIN: PUSH') : selected.role === 'aegis' ? t('AGAIN: SHIELD') : t('AGAIN: SWAP');
        const pt = tileCenter(tile.x, tile.y, getBoardMetrics());
        fx.floatText(pt.cx, pt.cy - 14, verb, theme.warning, { size: 13, life: 1.1 });
        selected = undefined;
      }
    }

    // 1. If a Warden is selected and clicked tile is a valid Ability target -> execute ability!
    if (selected && !selected.acted) {
      const abilityTargets = getAbilityTargets(state, selected.id);
      if (abilityTargets.some((t) => t.x === tile.x && t.y === tile.y)) {
        const m = getBoardMetrics();
        const ev = executeAbility(state, selected.id, tile.x, tile.y);
        if (ev) {
          const pt = tileCenter(tile.x, tile.y, m);
          if (ev.kind === 'swap') {
            ctx.audio.playMerge(2);
            fx.shockwave(pt.cx, pt.cy, getWardenColor('shifter'), { maxRadius: m.tileSize * 0.65, life: 0.3 });
            fx.floatText(pt.cx, pt.cy - 14, t('SWAP!'), getWardenColor('shifter'), { size: 14, life: 0.75 });
          } else if (ev.kind === 'shield') {
            ctx.audio.playMerge(4);
            fx.shockwave(pt.cx, pt.cy, theme.shapes[2], { maxRadius: m.tileSize * 0.65, life: 0.3 });
            fx.floatText(pt.cx, pt.cy - 14, t('SHIELDED'), theme.shapes[2], { size: 14, life: 0.75 });
          } else if (ev.pushResult) {
            const p = ev.pushResult;
            const destPt = tileCenter(p.to.x, p.to.y, m);
            if (p.outcome === 'pit-ko') {
              ctx.audio.playScore(4);
              fx.burst(destPt.cx, destPt.cy, theme.warning, 18);
              fx.shockwave(destPt.cx, destPt.cy, theme.warning, { maxRadius: m.tileSize * 0.8, life: 0.38 });
              fx.floatText(destPt.cx, destPt.cy - 14, t('PIT KO!'), theme.warning, { size: 16, life: 0.95 });
              fx.shakeScreen(6, 0.2);
            } else if (p.outcome === 'wall-crash' || p.outcome === 'unit-crash') {
              ctx.audio.playHit();
              fx.burst(pt.cx, pt.cy, theme.warning, 14);
              fx.floatText(pt.cx, pt.cy - 14, ev.summaryBadge, theme.warning, { size: 14, life: 0.85 });
              fx.shakeScreen(4.5, 0.16);
            } else {
              ctx.audio.playBounce(0.75);
              fx.burst(destPt.cx, destPt.cy, theme.accent, 8);
              fx.floatText(destPt.cx, destPt.cy - 14, ev.summaryBadge, theme.accent, { size: 13, life: 0.75 });
            }
          }

          activePreview = null;
          if ((state.phase as string) === 'wave-clear') {
            triggerWaveClear();
            return;
          }
          save();
          autoSelectNextReadyWarden();
          refreshPreview();
          updateHudDom();
          return;
        }
      }
    }

    // 2. If clicked a living Warden -> select it
    if (clickedUnit && clickedUnit.team === 'warden') {
      selectedWardenId = clickedUnit.id;
      ctx.audio.playClick();
      refreshPreview();
      updateHudDom();
      return;
    }

    // 3. If a Warden is selected and clicked a reachable floor tile -> move it
    if (selected && !selected.moved) {
      if (moveWarden(state, selected.id, tile.x, tile.y)) {
        ctx.audio.playBounce(0.35);
        save();
        refreshPreview();
        updateHudDom();
        return;
      }
    }
  }

  function handleUndo(): void {
    if (!canUndoTurn(state) || shellPaused || internalModal !== 'none') return;
    if (undoTurn(state)) {
      allyIntent = null;
      tappedTarget = null;
      ctx.audio.playClick();
      save();
      activePreview = null;
      syncVisualPositionsSnap();
      if (!selectedWardenId || !getUnitById(state, selectedWardenId)) {
        selectedWardenId = getLivingUnits(state, 'warden')[0]?.id ?? null;
      }
      updateHudDom();
    }
  }

  // =========================================================================
  // Event Listeners
  // =========================================================================

  undoBtn.addEventListener('click', () => {
    undoBtn.blur();
    handleUndo();
  });

  endTurnBtn.addEventListener('click', () => {
    endTurnBtn.blur();
    startEnemyTurn();
  });

  for (const role of roles) {
    const btn = wardenButtons.get(role)!;
    btn.addEventListener('click', () => {
      btn.blur();
      if (state.phase !== 'player-turn' || shellPaused || internalModal !== 'none') return;
      const unit = getUnitById(state, `warden-${role}`);
      if (unit) {
        selectedWardenId = unit.id;
        ctx.audio.playClick();
        refreshPreview();
        updateHudDom();
      }
    });
  }

  const onPointerMove = (e: PointerEvent): void => {
    if (shellPaused || internalModal !== 'none') return;
    const pos = getPointerPos(surface.canvas, e);
    const tile = screenToTile(pos.x, pos.y, getBoardMetrics());
    if (tile?.x !== hoverTile?.x || tile?.y !== hoverTile?.y) {
      hoverTile = tile;
      refreshPreview();
    }
  };

  const onPointerLeave = (e: PointerEvent): void => {
    // Lifting a finger also counts as leaving; the preview it opened must stay
    if (e.pointerType === 'touch') return;
    hoverTile = null;
    activePreview = null;
  };

  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    if (shellPaused || internalModal !== 'none') return;
    const pos = getPointerPos(surface.canvas, e);
    const tile = screenToTile(pos.x, pos.y, getBoardMetrics());
    if (!tile) return;
    if (e.pointerType === 'touch' && !confirmsTap(tile)) return;
    handleTileClick(tile);
  };

  /** A finger has no hover: the first tap on an enemy shows the result, the second does it. */
  function confirmsTap(tile: GridPos): boolean {
    const again = tappedTarget?.x === tile.x && tappedTarget.y === tile.y;
    tappedTarget = null;
    hoverTile = tile;
    refreshPreview();
    if (again || !activePreview || getUnitAt(state, tile.x, tile.y)?.team !== 'enemy') return true;
    tappedTarget = tile;
    ctx.audio.playClick();
    return false;
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (shellPaused) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (internalModal !== 'none') {
      if (e.code === t('Space') || e.code === 'Enter') {
        e.preventDefault();
        if (e.repeat) return;
        // With upgrades on offer, Space must not pick one by accident
        if (internalModal === 'wave-clear' && state.offers.length === 0) proceedToNextWave(null);
        else if (internalModal === 'game-over') restartGame();
      } else if (internalModal === 'wave-clear' && /^Digit[1-3]$/.test(e.code) && !e.repeat) {
        const perk = state.offers[Number(e.code.slice(-1)) - 1];
        if (perk) proceedToNextWave(perk);
      }
      return;
    }

    if (e.code === t('Space')) {
      e.preventDefault();
      if (!e.repeat) startEnemyTurn();
    } else if (e.code === 'KeyZ') {
      e.preventDefault();
      if (!e.repeat) handleUndo();
    } else if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
      const role = roles[Number(e.code.slice(-1)) - 1];
      const unit = getUnitById(state, `warden-${role}`);
      if (unit && state.phase === 'player-turn') {
        selectedWardenId = unit.id;
        ctx.audio.playClick();
        refreshPreview();
        updateHudDom();
      }
    } else if (e.code === 'Tab' && state.phase === 'player-turn') {
      e.preventDefault();
      const living = getLivingUnits(state, 'warden');
      if (living.length > 0) {
        const idx = living.findIndex((w) => w.id === selectedWardenId);
        selectedWardenId = living[(idx + 1) % living.length].id;
        ctx.audio.playClick();
        refreshPreview();
        updateHudDom();
      }
    }
  };

  surface.canvas.addEventListener('pointermove', onPointerMove);
  surface.canvas.addEventListener('pointerleave', onPointerLeave);
  surface.canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('keydown', onKeyDown);

  // =========================================================================
  // Canvas Rendering Helpers (Theme-token palette, dual-stroke ribbons)
  // =========================================================================

  function drawRoundedRect(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
  }

  function drawPolygonPath(
    c: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    sides: number,
    rotation = -Math.PI / 2,
  ): void {
    c.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rotation + (i * Math.PI * 2) / sides;
      const px = cx + Math.cos(a) * radius;
      const py = cy + Math.sin(a) * radius;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
  }

  function drawDotGrid(c: CanvasRenderingContext2D, w: number, h: number): void {
    const spacing = 26;
    c.save();
    c.fillStyle = theme.grid;
    c.globalAlpha = theme.mode === 'dark' ? 0.18 : 0.55;
    for (let y = spacing / 2; y < h; y += spacing) {
      for (let x = spacing / 2; x < w; x += spacing) {
        c.fillRect(Math.floor(x), Math.floor(y), 2, 2);
      }
    }
    c.restore();
  }

  function drawVoidPit(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
  ): void {
    const pad = 4;
    const rx = x + pad;
    const ry = y + pad;
    const rw = size - pad * 2;
    const rh = size - pad * 2;

    c.save();
    // Recessed base fill: inkMuted in Light, deep slate bg in Dark
    drawRoundedRect(c, rx, ry, rw, rh, 8);
    c.fillStyle = theme.mode === 'light' ? theme.inkMuted : theme.bg;
    c.globalAlpha = theme.mode === 'light' ? 0.34 : 0.94;
    c.fill();

    // Inner inset well
    const inset = 5;
    drawRoundedRect(c, rx + inset, ry + inset, rw - inset * 2, rh - inset * 2, 5);
    c.fillStyle = theme.mode === 'light' ? theme.inkMuted : theme.bg;
    c.globalAlpha = theme.mode === 'light' ? 0.48 : 1;
    c.fill();

    // Clipped diagonal inner hazard lines
    c.save();
    drawRoundedRect(c, rx + inset, ry + inset, rw - inset * 2, rh - inset * 2, 5);
    c.clip();
    c.strokeStyle = theme.mode === 'light' ? theme.ink : theme.inkMuted;
    c.globalAlpha = theme.mode === 'light' ? 0.28 : 0.24;
    c.lineWidth = 2;
    const step = 11;
    for (let d = -rh; d < rw + rh; d += step) {
      c.beginPath();
      c.moveTo(rx + d, ry);
      c.lineTo(rx + d - rh, ry + rh);
      c.stroke();
    }
    c.restore();

    // Crisp recessed bevel border
    drawRoundedRect(c, rx, ry, rw, rh, 8);
    c.globalAlpha = theme.mode === 'light' ? 0.7 : 0.85;
    c.strokeStyle = theme.mode === 'light' ? theme.inkMuted : theme.border;
    c.lineWidth = 2;
    c.stroke();

    // Subtle "PIT" micro-glyph
    drawLabel(c, t('VOID'), x + size / 2, y + size / 2, {
      color: theme.mode === 'light' ? theme.ink : theme.inkMuted,
      fontSize: Math.max(9, Math.floor(size * 0.14)),
      fontWeight: 800,
      align: 'center',
      baseline: 'middle',
      alpha: theme.mode === 'light' ? 0.68 : 0.55,
    });
    c.restore();
  }

  function drawWallTile(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
  ): void {
    const pad = 4;
    const rx = x + pad;
    const ry = y + pad;
    const rw = size - pad * 2;
    const rh = size - pad * 2;

    c.save();
    drawRoundedRect(c, rx, ry, rw, rh, 8);
    c.fillStyle = theme.surfaceAlt;
    c.fill();
    c.strokeStyle = theme.inkMuted;
    c.globalAlpha = 0.55;
    c.lineWidth = 2;
    c.stroke();

    // Raised inner block bevel
    const inset = Math.max(7, Math.floor(size * 0.14));
    drawRoundedRect(c, rx + inset, ry + inset, rw - inset * 2, rh - inset * 2, 4);
    c.globalAlpha = 0.35;
    c.strokeStyle = theme.ink;
    c.lineWidth = 1.5;
    c.stroke();
    c.restore();
  }

  function drawCoreTile(
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    threatened: boolean,
  ): void {
    const pad = 4;
    const cx = x + size / 2;
    const cy = y + size / 2;
    const color = threatened ? theme.danger : theme.success;

    c.save();
    drawRoundedRect(c, x + pad, y + pad, size - pad * 2, size - pad * 2, 8);
    c.fillStyle = theme.surface;
    c.fill();

    c.globalAlpha = threatened ? 0.24 : 0.14;
    c.fillStyle = color;
    c.fill();

    c.globalAlpha = 0.9;
    c.strokeStyle = color;
    c.lineWidth = threatened ? 2.5 : 1.8;
    c.stroke();

    // Inner pulsing core diamond
    const pulse = 1 + Math.sin(elapsed * (threatened ? 7 : 3)) * 0.08;
    drawPolygonPath(c, cx, cy, size * 0.22 * pulse, 4, 0);
    c.globalAlpha = 0.3;
    c.fillStyle = color;
    c.fill();
    c.globalAlpha = 1;
    c.lineWidth = 2;
    c.stroke();

    drawPolygonPath(c, cx, cy, size * 0.09, 4, 0);
    c.fillStyle = color;
    c.fill();
    c.restore();
  }

  function drawTelegraphArrow(
    c: CanvasRenderingContext2D,
    tg: TelegraphResult,
    m: BoardMetrics,
    alphaScale = 1,
    isPreview = false,
  ): void {
    if (tg.pathTiles.length === 0) return;
    const start = tileCenter(tg.origin.x, tg.origin.y, m);
    const tipTile = tg.impactTile ?? tg.pathTiles[tg.pathTiles.length - 1];
    const end = tileCenter(tipTile.x, tipTile.y, m);

    const color =
      tg.hitKind === 'core' || tg.hitKind === 'warden'
        ? theme.danger
        : tg.hitKind === 'enemy'
          ? theme.warning
          : theme.inkMuted;

    // Offset start slightly out of unit center
    const len = Math.hypot(end.cx - start.cx, end.cy - start.cy);
    if (len < 1) return;
    const ux = (end.cx - start.cx) / len;
    const uy = (end.cy - start.cy) / len;
    const sx = start.cx + ux * (m.tileSize * 0.26);
    const sy = start.cy + uy * (m.tileSize * 0.26);
    const ex = end.cx - ux * (m.tileSize * 0.14);
    const ey = end.cy - uy * (m.tileSize * 0.14);

    c.save();
    // Pass 1: Soft outer ribbon for crisp visibility
    c.beginPath();
    c.moveTo(sx, sy);
    c.lineTo(ex, ey);
    c.strokeStyle = color;
    c.globalAlpha = (isPreview ? 0.3 : 0.22) * alphaScale;
    c.lineWidth = 7;
    c.lineCap = 'round';
    c.stroke();

    // Pass 2: Animated marching-ants dashed core
    c.beginPath();
    c.moveTo(sx, sy);
    c.lineTo(ex, ey);
    c.strokeStyle = color;
    c.globalAlpha = 0.92 * alphaScale;
    c.lineWidth = isPreview ? 3 : 2.5;
    c.setLineDash([7, 5]);
    c.lineDashOffset = -elapsed * 26;
    c.stroke();
    c.setLineDash([]);

    // Arrowhead
    const headLen = Math.max(8, m.tileSize * 0.15);
    const angle = Math.atan2(ey - sy, ex - sx);
    c.beginPath();
    c.moveTo(ex, ey);
    c.lineTo(ex - headLen * Math.cos(angle - 0.5), ey - headLen * Math.sin(angle - 0.5));
    c.lineTo(ex - headLen * Math.cos(angle + 0.5), ey - headLen * Math.sin(angle + 0.5));
    c.closePath();
    c.fillStyle = color;
    c.globalAlpha = 0.95 * alphaScale;
    c.fill();

    // Impact reticle if hitting a Core or Unit
    if (tg.hitKind === 'core' || tg.hitKind === 'warden' || tg.hitKind === 'enemy') {
      const pulse = 0.28 + Math.sin(elapsed * 6) * 0.04;
      c.beginPath();
      c.arc(end.cx, end.cy, m.tileSize * pulse, 0, Math.PI * 2);
      c.strokeStyle = color;
      c.globalAlpha = 0.72 * alphaScale;
      c.lineWidth = 2;
      c.stroke();
    }
    c.restore();
  }

  function drawUnit(
    c: CanvasRenderingContext2D,
    unit: Unit,
    m: BoardMetrics,
    isSelected: boolean,
    alphaOverride?: number,
    overridePos?: VisualPos,
  ): void {
    const vp = overridePos ?? visualPositions.get(unit.id) ?? { x: unit.x, y: unit.y };
    const cx = m.originX + (vp.x + 0.5) * m.tileSize;
    const cy = m.originY + (vp.y + 0.5) * m.tileSize;
    const r = m.tileSize * 0.28;
    const isSpent = unit.team === 'warden' && unit.moved && unit.acted;
    const baseAlpha = alphaOverride ?? (isSpent ? 0.58 : 1);

    const color = unit.team === 'warden' ? getWardenColor(unit.role) : getEnemyColor(unit.archetype);

    c.save();
    c.globalAlpha = baseAlpha;

    // Selection halo
    if (isSelected) {
      const ringR = r + 7 + Math.sin(elapsed * 5) * 1.5;
      c.beginPath();
      c.arc(cx, cy, ringR, 0, Math.PI * 2);
      c.strokeStyle = theme.accent;
      c.lineWidth = 2.4;
      c.stroke();
    }

    // Shield hexagon barrier
    if (unit.shielded) {
      drawPolygonPath(c, cx, cy, r + 6, 6, Math.PI / 6);
      c.strokeStyle = theme.shapes[2];
      c.lineWidth = 2.4;
      c.stroke();
      c.globalAlpha = baseAlpha * 0.14;
      c.fillStyle = theme.shapes[2];
      c.fill();
      c.globalAlpha = baseAlpha;
    }

    // Unit silhouette
    if (unit.team === 'warden') {
      if (unit.role === 'striker') {
        drawPolygonPath(c, cx, cy + 2, r * 1.08, 3, -Math.PI / 2);
      } else if (unit.role === 'aegis') {
        drawPolygonPath(c, cx, cy, r, 6, -Math.PI / 2);
      } else {
        drawPolygonPath(c, cx, cy, r * 1.05, 4, -Math.PI / 2);
      }
    } else {
      if (unit.archetype === 'dart') {
        drawPolygonPath(c, cx, cy - 1, r * 1.02, 3, Math.PI / 2);
      } else if (unit.archetype === 'lancer') {
        drawPolygonPath(c, cx, cy, r, 5, Math.PI / 2);
      } else if (unit.archetype === 'sniper') {
        drawPolygonPath(c, cx, cy, r * 0.98, 8, Math.PI / 8);
      } else {
        drawPolygonPath(c, cx, cy, r * 1.08, 4, Math.PI / 4);
      }
    }

    c.fillStyle = color;
    c.globalAlpha = baseAlpha * (theme.mode === 'light' ? 0.24 : 0.3);
    c.fill();

    c.globalAlpha = baseAlpha;
    c.strokeStyle = color;
    c.lineWidth = 2.5;
    c.lineJoin = 'round';
    c.stroke();

    // Inner core dot for readability
    c.beginPath();
    c.arc(cx, cy, Math.max(2.5, r * 0.22), 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();

    // Compact HP pips at bottom of tile
    if (alphaOverride === undefined) {
      const pipW = 7;
      const pipH = 3.5;
      const gap = 3;
      const totalW = unit.maxHp * pipW + (unit.maxHp - 1) * gap;
      const startX = cx - totalW / 2;
      const pipY = m.originY + (vp.y + 1) * m.tileSize - 11;

      for (let i = 0; i < unit.maxHp; i++) {
        c.fillStyle = i < unit.hp ? color : theme.border;
        c.globalAlpha = i < unit.hp ? 0.95 : 0.45;
        c.fillRect(startX + i * (pipW + gap), pipY, pipW, pipH);
      }
    }

    c.restore();
  }

  function drawPreviewCallout(
    c: CanvasRenderingContext2D,
    tile: GridPos,
    preview: AbilityPreview,
    m: BoardMetrics,
  ): void {
    const pt = tileCenter(tile.x, tile.y, m);
    const savedCore = preview.coreHitsAfter < preview.coreHitsBefore;
    const text =
      (savedCore ? `${preview.summaryBadge} · ${t('CORE SAVED')}` : preview.summaryBadge) +
      (tappedTarget ? ` · ${t('TAP AGAIN')}` : '');

    c.save();
    c.font = '700 12px system-ui, -apple-system, sans-serif';
    const textW = c.measureText(text).width;
    const padX = 10;
    const pillW = textW + padX * 2;
    const pillH = 24;
    const px = Math.max(8, Math.min(surface.width - pillW - 8, pt.cx - pillW / 2));
    const py = Math.max((isSidewaysPhone() ? 14 : SAFE_TOP) + 4, pt.cy - m.tileSize * 0.62 - pillH / 2);

    const accent =
      preview.bumpOutcome === 'pit-ko' || savedCore
        ? theme.success
        : preview.bumpOutcome === 'wall-crash' || preview.bumpOutcome === 'unit-crash'
          ? theme.warning
          : theme.accent;

    drawRoundedRect(c, px, py, pillW, pillH, 999);
    c.fillStyle = theme.surface;
    c.fill();
    c.strokeStyle = accent;
    c.lineWidth = 2;
    c.stroke();

    drawLabel(c, text, px + pillW / 2, py + pillH / 2, {
      color: theme.ink,
      fontSize: 12,
      fontWeight: 700,
      align: 'center',
      baseline: 'middle',
    });
    c.restore();
  }

  function render(): void {
    const { ctx: c, width, height } = surface;
    const m = getBoardMetrics();

    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);
    drawDotGrid(c, width, height);

    c.save();
    fx.shake.apply(c);

    // Board outer frame
    c.save();
    drawRoundedRect(c, m.originX - 8, m.originY - 8, m.boardPx + 16, m.boardPx + 16, 14);
    c.fillStyle = theme.surfaceAlt;
    c.globalAlpha = theme.mode === 'dark' ? 0.55 : 0.72;
    c.fill();
    c.globalAlpha = 1;
    c.strokeStyle = theme.border;
    c.lineWidth = 1.5;
    c.stroke();
    c.restore();

    const currentTelegraphs = computeAllTelegraphs(state);
    const threatenedCores = new Set<string>(
      currentTelegraphs
        .filter((t) => t.hitKind === 'core' && t.impactTile)
        .map((t) => `${t.impactTile!.x},${t.impactTile!.y}`),
    );

    // 1. Draw 5x5 Tiles
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        const tx = m.originX + x * m.tileSize;
        const ty = m.originY + y * m.tileSize;
        const kind = state.grid[y][x];

        if (kind === 'pit') {
          drawVoidPit(c, tx, ty, m.tileSize);
        } else if (kind === 'wall') {
          drawWallTile(c, tx, ty, m.tileSize);
        } else if (kind === 'core') {
          drawCoreTile(c, tx, ty, m.tileSize, threatenedCores.has(`${x},${y}`));
        } else {
          const pad = 4;
          c.save();
          drawRoundedRect(c, tx + pad, ty + pad, m.tileSize - pad * 2, m.tileSize - pad * 2, 8);
          c.fillStyle = theme.surface;
          c.fill();
          c.strokeStyle = theme.border;
          c.lineWidth = 1.25;
          c.stroke();
          c.restore();
        }
      }
    }

    // 2. Highlight Reachable Move Tiles (Blue) & Ability Target Tiles (Amber)
    if (state.phase === 'player-turn' && selectedWardenId) {
      const reachable = getReachableTiles(state, selectedWardenId);
      const targets = getAbilityTargets(state, selectedWardenId);

      for (const tile of reachable) {
        const tx = m.originX + tile.x * m.tileSize + 4;
        const ty = m.originY + tile.y * m.tileSize + 4;
        const sz = m.tileSize - 8;
        const isHov = hoverTile?.x === tile.x && hoverTile?.y === tile.y;
        c.save();
        drawRoundedRect(c, tx, ty, sz, sz, 8);
        c.fillStyle = theme.accent;
        c.globalAlpha = isHov ? 0.26 : 0.12;
        c.fill();
        c.globalAlpha = isHov ? 0.95 : 0.65;
        c.strokeStyle = theme.accent;
        c.lineWidth = isHov ? 2.4 : 1.6;
        c.stroke();
        c.restore();
      }

      for (const tile of targets) {
        const tx = m.originX + tile.x * m.tileSize + 4;
        const ty = m.originY + tile.y * m.tileSize + 4;
        const sz = m.tileSize - 8;
        const isHov = hoverTile?.x === tile.x && hoverTile?.y === tile.y;
        c.save();
        drawRoundedRect(c, tx, ty, sz, sz, 8);
        c.fillStyle = theme.warning;
        c.globalAlpha = isHov ? 0.28 : 0.14;
        c.fill();
        c.globalAlpha = isHov ? 1 : 0.8;
        c.strokeStyle = theme.warning;
        c.lineWidth = isHov ? 2.6 : 1.8;
        c.stroke();
        c.restore();
      }
    }

    // 3. Draw Telegraphs (dimmed if hover preview is active, then draw preview's redirected telegraphs!)
    if (activePreview) {
      for (const tg of currentTelegraphs) {
        drawTelegraphArrow(c, tg, m, 0.2, false);
      }
      const previewTelegraphs = computeAllTelegraphs(activePreview.resultingState);
      for (const tg of previewTelegraphs) {
        drawTelegraphArrow(c, tg, m, 1, true);
      }
    } else {
      for (const tg of currentTelegraphs) {
        drawTelegraphArrow(c, tg, m, 1, false);
      }
    }

    // 4. Draw Units
    for (const unit of state.units) {
      if (unit.hp <= 0) continue;
      drawUnit(c, unit, m, unit.id === selectedWardenId);
    }

    // 5. Draw Hover Preview Ghost & Consequence Callout
    if (activePreview && hoverTile) {
      if (activePreview.pushResult && activePreview.pushResult.outcome === 'moved') {
        const movedUnit = getUnitById(activePreview.resultingState, activePreview.targetId);
        if (movedUnit) {
          drawUnit(c, movedUnit, m, false, 0.48, {
            x: activePreview.pushResult.to.x,
            y: activePreview.pushResult.to.y,
          });
        }
      } else if (activePreview.kind === 'swap' && selectedWardenId) {
        const warden = getUnitById(state, selectedWardenId);
        if (warden) {
          const a = tileCenter(warden.x, warden.y, m);
          const b = tileCenter(hoverTile.x, hoverTile.y, m);
          c.save();
          c.beginPath();
          c.moveTo(a.cx, a.cy);
          c.lineTo(b.cx, b.cy);
          c.strokeStyle = getWardenColor('shifter');
          c.lineWidth = 2.6;
          c.setLineDash([6, 4]);
          c.stroke();
          c.restore();
        }
      }
      drawPreviewCallout(c, hoverTile, activePreview, m);
    }

    // 6. Transient Enemy Attack Beam Flashes
    for (const flash of attackFlashes) {
      const t = 1 - flash.timer / flash.duration;
      const a = tileCenter(flash.from.x, flash.from.y, m);
      const b = tileCenter(flash.to.x, flash.to.y, m);
      c.save();
      c.beginPath();
      c.moveTo(a.cx, a.cy);
      c.lineTo(b.cx, b.cy);
      c.strokeStyle = flash.color;
      c.globalAlpha = Math.max(0, t * 0.85);
      c.lineWidth = 6 * t + 2;
      c.lineCap = 'round';
      c.stroke();
      c.restore();
    }

    // 7. FxSystem Particles / Shockwaves / Floating Text
    fx.render(c);

    c.restore();
  }

  // =========================================================================
  // Game Loop (createGameLoop)
  // =========================================================================

  const loop = createGameLoop((dt) => {
    const simDt = fx.update(dt);
    elapsed += simDt;

    // Smoothly interpolate unit visual positions
    const lerpSpeed = Math.min(1, simDt * 18);
    for (const u of state.units) {
      const vp = visualPositions.get(u.id);
      if (!vp) {
        visualPositions.set(u.id, { x: u.x, y: u.y });
      } else {
        vp.x += (u.x - vp.x) * lerpSpeed;
        vp.y += (u.y - vp.y) * lerpSpeed;
      }
    }

    // Update attack flashes
    for (let i = attackFlashes.length - 1; i >= 0; i--) {
      attackFlashes[i].timer += simDt;
      if (attackFlashes[i].timer >= attackFlashes[i].duration) {
        attackFlashes.splice(i, 1);
      }
    }

    // Sequential enemy turn resolution
    if (state.phase === 'enemy-turn' && internalModal === 'none') {
      enemyStepTimer -= simDt;
      if (enemyStepTimer <= 0) {
        if (enemyQueue.length > 0 && state.coreHp > 0) {
          const nextId = enemyQueue.shift()!;
          const ev = resolveSingleEnemyAttack(state, nextId);
          if (ev) {
            handleEnemyActionFx(ev);
            updateHudDom();
            enemyStepTimer = ENEMY_STEP_DELAY;
          } else {
            enemyStepTimer = 0.04;
          }
        } else {
          const nextPhase = finishEnemyTurn(state);
          if (nextPhase === 'game-over') {
            triggerGameOver();
          } else if (nextPhase === 'wave-clear') {
            triggerWaveClear();
          } else {
            autoSelectNextReadyWarden();
            updateHudDom();
          }
        }
      }
    }

    render();
  });

  // Boot
  syncVisualPositionsSnap();
  updateHudDom();
  if (state.phase === 'wave-clear') showModal('wave-clear');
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
    restart() {
      restartGame();
    },
    losesRun: (action) =>
      action === 'restart' &&
      internalModal !== 'game-over' &&
      (state.wave > 1 ||
        state.turn > 1 ||
        state.wavesCleared > 0 ||
        getLivingUnits(state, 'warden').some((w) => w.moved || w.acted)),
    resize(w, h) {
      surface.resize(w, h);
      render();
    },
    onThemeChange(next) {
      theme = next;
      updateHudDom();
      render();
    },
    destroy() {
      loop.stop();
      surface.canvas.removeEventListener('pointermove', onPointerMove);
      surface.canvas.removeEventListener('pointerleave', onPointerLeave);
      surface.canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      surface.destroy();
      root.remove();
    },
  };
}
