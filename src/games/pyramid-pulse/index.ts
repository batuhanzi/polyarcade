import './style.css';
import { isSidewaysPhone, isTouch } from '../../core/viewport';
import { formatInteger } from '../../core/i18n';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import {
  PYRAMID_CARD_COUNT,
  PYRAMID_ROWS,
  canDrawOrRecycle,
  cardRefsEqual,
  clearPair,
  clearSoloTen,
  countPyramidRemaining,
  createDeal,
  drawFromStock,
  findValidMoves,
  getCardAt,
  isCardExposed,
  undoMove,
  type Card,
  type CardRef,
  type PyramidState,
  type SuitType,
  type ValidMove,
} from './pyramid-engine';
import { t } from './tr';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return hex;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function formatNum(n: number): string {
  return formatInteger(n);
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

const SUIT_INDEX: Record<SuitType, number> = {
  circle: 0,
  triangle: 1,
  square: 2,
  diamond: 3,
};

function suitSvg(suit: SuitType, exposed: boolean, mini = false): string {
  const idx = SUIT_INDEX[suit];
  const stroke = exposed ? `var(--pp-suit-${idx})` : 'currentColor';
  const fill = exposed ? `var(--pp-suit-${idx}-soft)` : 'none';
  const core = exposed ? `var(--pp-suit-${idx})` : 'currentColor';

  if (mini) {
    switch (suit) {
      case 'circle':
        return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/>
          <circle cx="12" cy="12" r="2.6" fill="${core}"/>
        </svg>`;
      case 'triangle':
        return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <polygon points="12,3.5 21,19.5 3,19.5" fill="${fill}" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round"/>
        </svg>`;
      case 'square':
        return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4.5" y="4.5" width="15" height="15" rx="2.5" fill="${fill}" stroke="${stroke}" stroke-width="2.4"/>
        </svg>`;
      case 'diamond':
        return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <polygon points="12,3 21,12 12,21 3,12" fill="${fill}" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round"/>
        </svg>`;
    }
  }

  switch (suit) {
    case 'circle':
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <circle cx="24" cy="24" r="17" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/>
        <circle cx="24" cy="24" r="9.5" stroke="${stroke}" stroke-width="1.5" stroke-opacity="0.72"/>
        <circle cx="24" cy="24" r="3.6" fill="${core}"/>
      </svg>`;
    case 'triangle':
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <polygon points="24,6 42,38 6,38" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <polygon points="24,16 33,33 15,33" stroke="${stroke}" stroke-width="1.5" stroke-opacity="0.75" stroke-linejoin="round"/>
        <polygon points="24,24 27.5,30 20.5,30" fill="${core}"/>
      </svg>`;
    case 'square':
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <rect x="8" y="8" width="32" height="32" rx="5.5" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/>
        <rect x="15" y="15" width="18" height="18" rx="2.5" stroke="${stroke}" stroke-width="1.5" stroke-opacity="0.75"/>
        <polygon points="24,19 29,24 24,29 19,24" fill="${core}"/>
      </svg>`;
    case 'diamond':
      return `<svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <polygon points="24,5 43,24 24,43 5,24" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <polygon points="24,13 35,24 24,35 13,24" stroke="${stroke}" stroke-width="1.5" stroke-opacity="0.75" stroke-linejoin="round"/>
        <polygon points="24,20 28,24 24,28 20,24" fill="${core}"/>
      </svg>`;
  }
}

interface LayoutMetrics {
  cardW: number;
  cardH: number;
  rowStep: number;
  cardGap: number;
  pyramidW: number;
  pyramidH: number;
}

function computeLayout(stageW: number, stageH: number): LayoutMetrics {
  const sideways = isSidewaysPhone();
  const safeH = Math.max(420, stageH);
  const safeW = Math.max(360, stageW);

  // Sideways, the panels stand beside the pyramid, so it can use the full height (4 cards tall)
  let cardH = sideways ? clamp((stageH - 20) / 4, 50, 98) : clamp(safeH * 0.145, 68, 98);
  let rowStep = cardH * 0.5;
  let cardW = cardH * 0.74;
  let cardGap = Math.max(8, Math.round(cardW * 0.15));

  const maxPyramidW = safeW - (sideways ? 320 : 36);
  const rawPyramidW = 7 * cardW + 6 * cardGap;
  if (rawPyramidW > maxPyramidW && maxPyramidW > 240) {
    const scale = maxPyramidW / rawPyramidW;
    cardH = Math.max(54, cardH * scale);
    rowStep = cardH * 0.5;
    cardW = cardH * 0.74;
    cardGap = Math.max(5, Math.round(cardW * 0.14));
  }

  const pyramidW = Math.round(7 * cardW + 6 * cardGap);
  const pyramidH = Math.round((PYRAMID_ROWS - 1) * rowStep + cardH);

  return {
    cardW: Math.round(cardW),
    cardH: Math.round(cardH),
    rowStep: Math.round(rowStep),
    cardGap,
    pyramidW,
    pyramidH,
  };
}

export function createGame(ctx: GameContext): GameInstance {
  let state: PyramidState = createDeal({ deal: 1, carryScore: 0 });
  let selectedRef: CardRef | null = null;
  let hintRefs: CardRef[] = [];
  let hintStock = false;
  let hintIndex = 0;
  let shakeRefs: CardRef[] = [];
  let shellPaused = false;
  let hasInteracted = false;
  let isNewBestOnClear = false;

  let shakeTimer: number | null = null;
  let hintTimer: number | null = null;

  // Build root DOM structure
  ctx.container.innerHTML = '';
  const root = document.createElement('div');
  root.className = 'pp-root';

  root.innerHTML = `
    <div class="pp-top">
      <div class="pp-top-group">
        <span class="pp-deal-badge" data-el="deal">${t('Deal {n}', { n: 1 })}</span>
        <span class="pp-stat">${t('Left')} <strong data-el="remaining">28</strong>/${PYRAMID_CARD_COUNT}</span>
        <span class="pp-stat">${t('Playable')} <strong data-el="pairs">0</strong></span>
        <span class="pp-streak-badge" data-el="streak" hidden>${t('×{n} Streak!', { n: 2 })}</span>
      </div>
      <div class="pp-onboard-hint" data-el="onboard">
        ${t(
          isTouch()
            ? 'Pair exposed cards summing to 10 · Tap any 10 to auto-clear'
            : 'Pair exposed cards summing to 10 · Click any 10 to auto-clear'
        )}
      </div>
    </div>

    <div class="pp-board-wrap">
      <div class="pp-pyramid" data-el="pyramid"></div>
      <div class="pp-fx-layer" data-el="fx"></div>
      <div class="pp-deadlock-banner" data-el="deadlock" role="status" hidden>
        <span class="pp-deadlock-dot"></span>
        <span>${t('No moves left — Undo or New Deal')}</span>
        <button type="button" class="arcade-btn arcade-btn-sm" data-action="deadlock-undo">${t('Undo')}</button>
        <button type="button" class="arcade-btn arcade-btn-sm arcade-btn-primary" data-action="deadlock-new">${t('New Deal')}</button>
      </div>
    </div>

    <div class="pp-dock">
      <div class="pp-piles">
        <div class="pp-pile-slot">
          <button type="button" class="pp-stock-btn" data-el="stock" aria-label="${t('Draw from Stock')}">
            <span class="pp-stock-count" data-el="stock-count">24</span>
            <span class="pp-stock-caption" data-el="stock-caption">${t('Stock')}</span>
          </button>
          <div class="pp-pile-meta">
            <span class="pp-pile-label">${t('Stock')}</span>
            <span class="pp-pile-sub" data-el="recycles">${t('2 recycles')}</span>
          </div>
        </div>

        <div class="pp-pile-slot">
          <div class="pp-waste-wrap" data-el="waste"></div>
          <div class="pp-pile-meta">
            <span class="pp-pile-label">${t('Waste')}</span>
            <span class="pp-pile-sub" data-el="waste-count">${t('Empty')}</span>
          </div>
        </div>
      </div>

      <div class="pp-controls">
        <button type="button" class="arcade-btn arcade-btn-sm" data-action="hint" title="${t('Highlight a valid move (H)')}">
          ${t('Hint')} <span class="arcade-kbd">H</span>
        </button>
        <button type="button" class="arcade-btn arcade-btn-sm" data-action="undo" title="${t('Undo last move (Z)')}">
          ${t('Undo')} <span class="arcade-kbd">Z</span>
        </button>
        <button type="button" class="arcade-btn arcade-btn-sm arcade-btn-primary" data-action="new-deal" title="${t('Start a fresh Deal 1')}">
          ${t('New Deal')}
        </button>
      </div>
    </div>

    <div class="arcade-overlay" data-el="clear-modal" hidden>
      <div class="arcade-modal">
        <div class="arcade-badge-best" data-el="best-badge" hidden>${t('New Personal Best')}</div>
        <h2 data-el="clear-title">${t('Deal {n} Cleared!', { n: 1 })}</h2>
        <p data-el="clear-sub">${t('Every pyramid card cleared cleanly.')}</p>
        <div class="pp-breakdown" data-el="clear-breakdown"></div>
        <div class="arcade-modal-actions">
          <button type="button" class="arcade-btn arcade-btn-primary" data-action="next-deal">${t('Next Deal')}</button>
          <button type="button" class="arcade-btn" data-action="new-run">${t('New Run')}</button>
        </div>
      </div>
    </div>
  `;

  ctx.container.appendChild(root);

  const dealEl = root.querySelector('[data-el="deal"]') as HTMLElement;
  const remainingEl = root.querySelector('[data-el="remaining"]') as HTMLElement;
  const pairsEl = root.querySelector('[data-el="pairs"]') as HTMLElement;
  const streakEl = root.querySelector('[data-el="streak"]') as HTMLElement;
  const onboardEl = root.querySelector('[data-el="onboard"]') as HTMLElement;
  const pyramidEl = root.querySelector('[data-el="pyramid"]') as HTMLElement;
  const fxEl = root.querySelector('[data-el="fx"]') as HTMLElement;
  const deadlockEl = root.querySelector('[data-el="deadlock"]') as HTMLElement;
  const deadlockUndoBtn = root.querySelector('[data-action="deadlock-undo"]') as HTMLButtonElement;
  const deadlockNewBtn = root.querySelector('[data-action="deadlock-new"]') as HTMLButtonElement;
  const stockBtn = root.querySelector('[data-el="stock"]') as HTMLButtonElement;
  const stockCountEl = root.querySelector('[data-el="stock-count"]') as HTMLElement;
  const stockCaptionEl = root.querySelector('[data-el="stock-caption"]') as HTMLElement;
  const recyclesEl = root.querySelector('[data-el="recycles"]') as HTMLElement;
  const wasteWrapEl = root.querySelector('[data-el="waste"]') as HTMLElement;
  const wasteCountEl = root.querySelector('[data-el="waste-count"]') as HTMLElement;
  const hintBtn = root.querySelector('[data-action="hint"]') as HTMLButtonElement;
  const undoBtn = root.querySelector('[data-action="undo"]') as HTMLButtonElement;
  const newDealBtn = root.querySelector('[data-action="new-deal"]') as HTMLButtonElement;
  const clearModalEl = root.querySelector('[data-el="clear-modal"]') as HTMLElement;
  const bestBadgeEl = root.querySelector('[data-el="best-badge"]') as HTMLElement;
  const clearTitleEl = root.querySelector('[data-el="clear-title"]') as HTMLElement;
  const clearSubEl = root.querySelector('[data-el="clear-sub"]') as HTMLElement;
  const clearBreakdownEl = root.querySelector('[data-el="clear-breakdown"]') as HTMLElement;
  const nextDealBtn = root.querySelector('[data-action="next-deal"]') as HTMLButtonElement;
  const newRunBtn = root.querySelector('[data-action="new-run"]') as HTMLButtonElement;

  let metrics: LayoutMetrics = computeLayout(
    ctx.container.clientWidth || 1200,
    ctx.container.clientHeight || 660,
  );

  function applyTheme(palette: ThemePalette): void {
    const softAlpha = palette.mode === 'light' ? 0.14 : 0.18;
    for (let i = 0; i < 4; i++) {
      const hex = palette.shapes[i];
      root.style.setProperty(`--pp-suit-${i}`, hex);
      root.style.setProperty(`--pp-suit-${i}-soft`, hexToRgba(hex, softAlpha));
    }
  }

  function applyLayout(w: number, h: number): void {
    metrics = computeLayout(w, h);
    root.style.setProperty('--pp-card-w', `${metrics.cardW}px`);
    root.style.setProperty('--pp-card-h', `${metrics.cardH}px`);
    root.style.setProperty('--pp-row-step', `${metrics.rowStep}px`);
    root.style.setProperty('--pp-card-gap', `${metrics.cardGap}px`);
    root.style.setProperty('--pp-pyramid-w', `${metrics.pyramidW}px`);
    root.style.setProperty('--pp-pyramid-h', `${metrics.pyramidH}px`);
  }

  function clearHint(): void {
    hintRefs = [];
    hintStock = false;
    if (hintTimer !== null) {
      window.clearTimeout(hintTimer);
      hintTimer = null;
    }
  }

  function clearShake(): void {
    shakeRefs = [];
    if (shakeTimer !== null) {
      window.clearTimeout(shakeTimer);
      shakeTimer = null;
    }
  }

  function markInteracted(): void {
    if (!hasInteracted) {
      hasInteracted = true;
      onboardEl.classList.add('is-faded');
    }
  }

  function notifyHudScore(): void {
    const sub =
      state.streak > 1 ? `${t('Deal {n}', { n: state.deal })} · ×${state.streak}` : t('Deal {n}', { n: state.deal });
    ctx.onScoreUpdate(state.score, sub);
  }

  function cardCenterInFx(ref: CardRef): { x: number; y: number } {
    const fxRect = fxEl.getBoundingClientRect();
    if (ref.zone === 'pyramid') {
      const pyrRect = pyramidEl.getBoundingClientRect();
      const rowWidth = (ref.row + 1) * metrics.cardW + ref.row * metrics.cardGap;
      const startX = (metrics.pyramidW - rowWidth) / 2;
      const localX = startX + ref.col * (metrics.cardW + metrics.cardGap) + metrics.cardW / 2;
      const localY = ref.row * metrics.rowStep + metrics.cardH / 2;
      return {
        x: pyrRect.left - fxRect.left + localX,
        y: pyrRect.top - fxRect.top + localY,
      };
    }
    const wasteRect = wasteWrapEl.getBoundingClientRect();
    return {
      x: wasteRect.left - fxRect.left + wasteRect.width / 2,
      y: Math.max(24, wasteRect.top - fxRect.top - 12),
    };
  }

  function spawnScorePopup(ref: CardRef, points: number, streak: number): void {
    const pos = cardCenterInFx(ref);
    const el = document.createElement('div');
    el.className = 'pp-float-score';
    el.style.left = `${pos.x}px`;
    el.style.top = `${pos.y}px`;
    el.textContent = streak > 1 ? `+${formatNum(points)} ×${streak}` : `+${formatNum(points)}`;
    fxEl.appendChild(el);
    window.setTimeout(() => el.remove(), 700);
  }

  function createCardButton(card: Card, ref: CardRef, exposed: boolean): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pp-card';
    btn.dataset.suit = card.suit;
    btn.classList.add(exposed ? 'is-exposed' : 'is-covered');
    if (card.value === 10) btn.classList.add('is-ten');
    if (cardRefsEqual(selectedRef, ref)) btn.classList.add('is-selected');
    if (hintRefs.some((h) => cardRefsEqual(h, ref))) btn.classList.add('is-hinted');
    if (shakeRefs.some((s) => cardRefsEqual(s, ref))) btn.classList.add('is-shake');

    if (!exposed) {
      btn.disabled = true;
      btn.setAttribute('aria-disabled', 'true');
    }

    const labelZone = ref.zone === 'waste' ? t('Waste') : t('Row {row} Col {col}', { row: ref.row + 1, col: ref.col + 1 });
    btn.setAttribute(
      'aria-label',
      t(exposed ? '{value} of {suit}, {place}, exposed' : '{value} of {suit}, {place}, covered', {
        value: card.value,
        suit: t(card.suit),
        place: labelZone,
      }),
    );

    const footHtml =
      card.value === 10
        ? `<span class="pp-card-solo-tag">${t('SOLO')}</span>`
        : `<span class="pp-card-val-sm">${card.value}</span>`;

    btn.innerHTML = `
      <span class="pp-card-head">
        <span class="pp-card-val">${card.value}</span>
        <span class="pp-card-mini-suit">${suitSvg(card.suit, exposed, true)}</span>
      </span>
      <span class="pp-card-center">
        <span class="pp-card-emblem">${suitSvg(card.suit, exposed, false)}</span>
      </span>
      <span class="pp-card-foot">${footHtml}</span>
    `;

    if (exposed) {
      btn.addEventListener('click', () => {
        btn.blur();
        handleCardClick(ref);
      });
    }

    return btn;
  }

  function render(): void {
    const remaining = countPyramidRemaining(state.pyramid);
    const validMoves = findValidMoves(state);

    dealEl.textContent = t('Deal {n}', { n: state.deal });
    remainingEl.textContent = String(remaining);
    pairsEl.textContent = String(validMoves.length);

    if (state.streak >= 2) {
      streakEl.hidden = false;
      streakEl.textContent = t('×{n} Streak!', { n: state.streak });
    } else {
      streakEl.hidden = true;
    }

    // Render Pyramid
    pyramidEl.innerHTML = '';
    for (let r = 0; r < PYRAMID_ROWS; r++) {
      const rowWidth = (r + 1) * metrics.cardW + r * metrics.cardGap;
      const startX = (metrics.pyramidW - rowWidth) / 2;
      const y = r * metrics.rowStep;

      for (let c = 0; c <= r; c++) {
        const card = state.pyramid[r][c];
        if (!card) continue;
        const exposed = isCardExposed(state.pyramid, r, c);
        const ref: CardRef = { zone: 'pyramid', row: r, col: c };
        const btn = createCardButton(card, ref, exposed);
        btn.style.left = `${Math.round(startX + c * (metrics.cardW + metrics.cardGap))}px`;
        btn.style.top = `${Math.round(y)}px`;
        btn.style.zIndex = String(r + 1);
        pyramidEl.appendChild(btn);
      }
    }

    // Render Stock
    const canRecycle = state.stock.length === 0 && state.waste.length > 0 && state.recyclesLeft > 0;
    const stockDisabled = state.status !== 'playing' || (!canRecycle && state.stock.length === 0);
    stockBtn.disabled = stockDisabled;
    stockBtn.classList.toggle('is-recycle', canRecycle);
    stockBtn.classList.toggle('is-hinted', hintStock && !stockDisabled);

    if (state.stock.length > 0) {
      stockCountEl.textContent = String(state.stock.length);
      stockCaptionEl.textContent = t('Draw');
    } else if (canRecycle) {
      stockCountEl.textContent = '↻';
      stockCaptionEl.textContent = t('Recycle');
    } else {
      stockCountEl.textContent = '0';
      stockCaptionEl.textContent = t('Empty');
    }

    recyclesEl.textContent =
      state.recyclesLeft === 1 ? t('1 recycle') : t('{n} recycles', { n: state.recyclesLeft });

    // Render Waste
    wasteWrapEl.innerHTML = '';
    if (state.waste.length > 0) {
      const topCard = state.waste[state.waste.length - 1];
      const wasteBtn = createCardButton(topCard, { zone: 'waste' }, state.status === 'playing');
      wasteWrapEl.appendChild(wasteBtn);
      wasteCountEl.textContent =
        state.waste.length === 1 ? t('1 card') : t('{n} cards', { n: state.waste.length });
    } else {
      const emptyEl = document.createElement('div');
      emptyEl.className = 'pp-waste-empty';
      emptyEl.textContent = t('Waste');
      wasteWrapEl.appendChild(emptyEl);
      wasteCountEl.textContent = t('Empty');
    }

    // Controls state
    const canUndo = state.undoStack.length > 0 && state.status !== 'cleared';
    undoBtn.disabled = !canUndo;
    hintBtn.disabled = state.status !== 'playing';

    // Deadlock banner
    const showDeadlock = state.status === 'deadlock';
    deadlockEl.hidden = !showDeadlock;
    deadlockUndoBtn.disabled = state.undoStack.length === 0;

    // Deal Clear Modal
    if (state.status === 'cleared' && state.lastClearBreakdown) {
      const b = state.lastClearBreakdown;
      clearModalEl.hidden = false;
      bestBadgeEl.hidden = !isNewBestOnClear;
      clearTitleEl.textContent = t('Deal {n} Cleared!', { n: state.deal });
      clearSubEl.textContent = t('Max streak ×{n} · Score {score}', {
        n: Math.max(1, state.maxStreak),
        score: formatNum(state.score),
      });
      clearBreakdownEl.innerHTML = `
        <div class="pp-breakdown-row"><span>${t('Pyramid Clear')}</span><strong>+${formatNum(b.pyramidBonus)}</strong></div>
        <div class="pp-breakdown-row"><span>${t('Stock Remaining ({n})', { n: state.stock.length })}</span><strong>+${formatNum(b.stockBonus)}</strong></div>
        <div class="pp-breakdown-row"><span>${t('Recycles Saved ({n})', { n: state.recyclesLeft })}</span><strong>+${formatNum(b.recycleBonus)}</strong></div>
        <div class="pp-breakdown-row"><span>${t('Deal {n} Bonus', { n: state.deal })}</span><strong>+${formatNum(b.dealBonus)}</strong></div>
        <div class="pp-breakdown-row is-total"><span>${t('Total Clear Bonus')}</span><strong>+${formatNum(b.totalBonus)}</strong></div>
      `;
    } else {
      clearModalEl.hidden = true;
    }
  }

  function handlePostClear(ref: CardRef, points: number, dealCleared: boolean, deadlocked: boolean): void {
    spawnScorePopup(ref, points, state.streak);
    notifyHudScore();

    if (dealCleared) {
      isNewBestOnClear = ctx.submitScore(state.score);
      ctx.audio.playWin();
    } else {
      ctx.audio.playScore(state.streak);
      if (deadlocked) {
        if (state.score > 0) ctx.submitScore(state.score);
        ctx.audio.playFail();
      }
    }
  }

  function handleCardClick(ref: CardRef): void {
    if (shellPaused || state.status !== 'playing') return;
    markInteracted();
    clearHint();
    clearShake();

    const clicked = getCardAt(state, ref);
    if (!clicked) return;

    // Solo 10 auto-clears on single click (pyramid or Waste top)
    if (clicked.value === 10) {
      selectedRef = null;
      const res = clearSoloTen(state, ref);
      if (res.ok) {
        hintIndex = 0;
        handlePostClear(ref, res.pointsAwarded, res.dealCleared, res.deadlocked);
      }
      render();
      return;
    }

    // No card selected yet -> select clicked card
    if (!selectedRef) {
      selectedRef = ref;
      ctx.audio.playClick();
      render();
      return;
    }

    // Clicking the already-selected card deselects it
    if (cardRefsEqual(selectedRef, ref)) {
      selectedRef = null;
      ctx.audio.playClick();
      render();
      return;
    }

    // Attempt pair clear
    const prevRef = selectedRef;
    const res = clearPair(state, prevRef, ref);
    if (res.ok) {
      hintIndex = 0;
      selectedRef = null;
      handlePostClear(ref, res.pointsAwarded, res.dealCleared, res.deadlocked);
      render();
      return;
    }

    // Invalid sum -> shake feedback & clear selection
    selectedRef = null;
    shakeRefs = [prevRef, ref];
    ctx.audio.playFail();
    render();
    shakeTimer = window.setTimeout(() => {
      shakeRefs = [];
      shakeTimer = null;
      render();
    }, 240);
  }

  function handleStockClick(): void {
    if (shellPaused || state.status !== 'playing') return;
    markInteracted();
    selectedRef = null;
    clearHint();
    clearShake();

    const res = drawFromStock(state);
    if (!res.ok) {
      ctx.audio.playFail();
      return;
    }

    hintIndex = 0;
    if (res.recycled) {
      ctx.audio.playPulse(1.0);
    } else {
      ctx.audio.playClick();
    }

    notifyHudScore();
    if (res.deadlocked) {
      if (state.score > 0) ctx.submitScore(state.score);
      ctx.audio.playFail();
    }
    render();
  }

  function handleHint(): void {
    if (shellPaused || state.status !== 'playing') return;
    markInteracted();
    selectedRef = null;
    clearHint();
    clearShake();

    const moves: ValidMove[] = findValidMoves(state);
    if (moves.length > 0) {
      const move = moves[hintIndex % moves.length];
      hintIndex = (hintIndex + 1) % moves.length;
      hintRefs = move.kind === 'solo10' ? [move.a] : [move.a, move.b];
      ctx.audio.playPulse(1.15);
    } else if (canDrawOrRecycle(state)) {
      hintStock = true;
      ctx.audio.playPulse(0.85);
    } else {
      ctx.audio.playFail();
      return;
    }

    render();
    hintTimer = window.setTimeout(() => {
      hintRefs = [];
      hintStock = false;
      hintTimer = null;
      render();
    }, 2400);
  }

  function handleUndo(): void {
    if (shellPaused || state.status === 'cleared') return;
    if (state.undoStack.length === 0) return;
    markInteracted();
    selectedRef = null;
    clearHint();
    clearShake();

    if (undoMove(state)) {
      hintIndex = 0;
      ctx.audio.playClick();
      notifyHudScore();
      render();
    }
  }

  function startNewRun(): void {
    if (state.score > 0) {
      ctx.submitScore(state.score);
    }
    selectedRef = null;
    hintIndex = 0;
    isNewBestOnClear = false;
    clearHint();
    clearShake();
    state = createDeal({ deal: 1, carryScore: 0 });
    ctx.audio.playClick();
    notifyHudScore();
    render();
  }

  function startNextDeal(): void {
    selectedRef = null;
    hintIndex = 0;
    isNewBestOnClear = false;
    clearHint();
    clearShake();
    state = createDeal({ deal: state.deal + 1, carryScore: state.score });
    ctx.audio.playLevelUp();
    notifyHudScore();
    render();
  }

  // Event wiring
  stockBtn.addEventListener('click', () => {
    stockBtn.blur();
    handleStockClick();
  });

  hintBtn.addEventListener('click', () => {
    hintBtn.blur();
    handleHint();
  });

  undoBtn.addEventListener('click', () => {
    undoBtn.blur();
    handleUndo();
  });

  newDealBtn.addEventListener('click', () => {
    newDealBtn.blur();
    ctx.requestRestart();
  });

  deadlockUndoBtn.addEventListener('click', () => {
    deadlockUndoBtn.blur();
    handleUndo();
  });

  deadlockNewBtn.addEventListener('click', () => {
    deadlockNewBtn.blur();
    startNewRun();
  });

  nextDealBtn.addEventListener('click', () => {
    nextDealBtn.blur();
    startNextDeal();
  });

  newRunBtn.addEventListener('click', () => {
    newRunBtn.blur();
    startNewRun();
  });

  const onKeyDown = (e: KeyboardEvent): void => {
    if (shellPaused) return;
    if (isEditableElement(e.target)) return;
    if (e.altKey) return;

    if (e.code === 'KeyH' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      handleHint();
    } else if (e.code === 'KeyZ') {
      e.preventDefault();
      handleUndo();
    } else if ((e.code === 'Space' || e.code === 'KeyD') && !e.ctrlKey && !e.metaKey) {
      if (state.status === 'playing') {
        e.preventDefault();
        if (!e.repeat) handleStockClick();
      }
    }
  };

  window.addEventListener('keydown', onKeyDown);

  // Initial theme, layout, HUD & render
  applyTheme(ctx.getTheme());
  applyLayout(ctx.container.clientWidth || 1200, ctx.container.clientHeight || 660);
  notifyHudScore();
  render();

  return {
    pause() {
      shellPaused = true;
    },
    resume() {
      shellPaused = false;
    },
    restart() {
      startNewRun();
    },
    losesRun: () =>
      state.status !== 'deadlock' && (state.score > 0 || state.undoStack.length > 0),
    onEscape() {
      if (!selectedRef) return false;
      selectedRef = null;
      render();
      return true;
    },
    resize(width, height) {
      applyLayout(width, height);
      render();
    },
    onThemeChange(palette) {
      applyTheme(palette);
      render();
    },
    destroy() {
      if (state.score > 0) {
        ctx.submitScore(state.score);
      }
      window.removeEventListener('keydown', onKeyDown);
      clearHint();
      clearShake();
      ctx.container.innerHTML = '';
    },
  };
}
