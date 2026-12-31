import './style.css';
import { createGameLoop } from '../../core/loop';
import { isTouch } from '../../core/viewport';
import { formatInteger } from '../../core/i18n';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import {
  BOARD_SIZE,
  GAUNTLET_MATCHES,
  HAND_SIZE,
  TOTAL_GAUNTLET_MATCHES,
  calculateMatchPoints,
  chooseAiMove,
  countOwnership,
  createEmptyBoard,
  dealMatchHands,
  isBoardFull,
  previewPlacement,
  resolvePlacement,
  type BoardCell,
  type Direction,
  type DuelCard,
  type EdgeComparison,
  type FlipEvent,
  type GauntletMatchConfig,
  type MatchScoreBreakdown,
  type Owner,
  type PlacementResult,
  type ShapeEmblem,
} from './duel-engine';
import { getTurn, parseGauntlet, serializeGauntlet, upgradeSave } from './save';
import { t } from './tr';

const AI_THINK_DURATION = 0.5; // 500ms AI thinking delay
const FLIP_WAVE_DURATION = 0.25; // 250ms per flip animation wave
const CALLOUT_DURATION = 1.15;

type DuelPhase = 'player-turn' | 'ai-thinking' | 'animating-flips' | 'match-over';

interface FlipAnimState {
  result: PlacementResult;
  actor: Owner;
  waves: FlipEvent[][];
  currentWaveIdx: number;
  elapsedInWave: number;
  appliedWaveIdx: number;
  nextTurn: Owner;
}

interface MatchState {
  matchNumber: number;
  config: GauntletMatchConfig;
  board: (BoardCell | null)[];
  playerHand: DuelCard[];
  aiHand: DuelCard[];
  phase: DuelPhase;
  selectedCardIdx: number | null;
  hoveredCellIdx: number | null;
  lastPlacedCell: number | null;
  flippingCells: Set<number>;
  aiThinkElapsed: number;
  aiActiveCardIdx: number | null;
  flipAnim: FlipAnimState | null;
  playerSpecialTriggers: number;
  playerComboFlips: number;
  calloutText: string | null;
  calloutOwner: Owner | 'combo';
  calloutRemaining: number;
  hasMadeFirstMove: boolean;
  matchBreakdown: MatchScoreBreakdown | null;
  gauntletScore: number;
  matchesWon: number;
  isNewBest: boolean;
}

function renderEmblemSvg(emblem: ShapeEmblem): string {
  switch (emblem) {
    case 'triangle':
      return `<svg class="gd-emblem" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <polygon points="32,10 54,50 10,50" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
      </svg>`;
    case 'square':
      return `<svg class="gd-emblem" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <rect x="14" y="14" width="36" height="36" rx="5" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="3"/>
      </svg>`;
    case 'diamond':
      return `<svg class="gd-emblem" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <polygon points="32,8 56,32 32,56 8,32" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
      </svg>`;
    case 'pentagon':
      return `<svg class="gd-emblem" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <polygon points="32,9 54,25 46,52 18,52 10,25" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
      </svg>`;
    case 'hexagon':
      return `<svg class="gd-emblem" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <polygon points="32,8 53,20 53,44 32,56 11,44 11,20" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
      </svg>`;
    case 'circle':
      return `<svg class="gd-emblem" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <circle cx="32" cy="32" r="21" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="3"/>
        <circle cx="32" cy="32" r="8" fill="currentColor" fill-opacity="0.32"/>
      </svg>`;
    case 'cross':
      return `<svg class="gd-emblem" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <path d="M25 11 H39 V25 H53 V39 H39 V53 H25 V39 H11 V25 H25 Z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/>
      </svg>`;
    case 'star':
      return `<svg class="gd-emblem" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <polygon points="32,8 39,24 56,26 43,37 47,54 32,45 17,54 21,37 8,26 25,24" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="2.8" stroke-linejoin="round"/>
      </svg>`;
  }
}

function renderTierPips(tier: 1 | 2 | 3): string {
  let html = `<div class="gd-tier-pips gd-tier-${tier}" aria-hidden="true">`;
  for (let i = 0; i < tier; i++) {
    html += '<span class="gd-tier-pip"></span>';
  }
  html += '</div>';
  return html;
}

function renderCardMarkup(
  card: DuelCard,
  owner: Owner,
  opts?: {
    isGhost?: boolean;
    isFlipping?: boolean;
    isPlaced?: boolean;
    keyHint?: string;
    comparisons?: readonly EdgeComparison[];
  }
): string {
  const classes = ['gd-card', owner === 'player' ? 'gd-owner-player' : 'gd-owner-ai'];
  if (opts?.isGhost) classes.push('gd-card-ghost');
  if (opts?.isFlipping) classes.push('gd-is-flipping');
  if (opts?.isPlaced) classes.push('gd-is-placed');

  const compMap = new Map<Direction, EdgeComparison>();
  if (opts?.comparisons) {
    for (const c of opts.comparisons) {
      compMap.set(c.dir, c);
    }
  }

  const dirs: readonly Direction[] = ['N', 'E', 'S', 'W'];
  const edgeHtml = dirs
    .map((dir) => {
      const comp = compMap.get(dir);
      let extra = '';
      if (comp) {
        if (comp.outcome === 'capture') extra = ' gd-edge-win';
        else if (comp.outcome === 'synergy') extra = ' gd-edge-synergy';
        else if (comp.outcome === 'lose') extra = ' gd-edge-lose';
      }
      return `<span class="gd-edge gd-edge-${dir}${extra}">${card.edges[dir]}</span>`;
    })
    .join('');

  const keyHtml = opts?.keyHint ? `<span class="gd-hand-key">${opts.keyHint}</span>` : '';

  return `<div class="${classes.join(' ')}" title="${t(card.name)} (↑${card.edges.N} →${card.edges.E} ↓${card.edges.S} ←${card.edges.W})">
    ${renderTierPips(card.tier)}
    ${renderEmblemSvg(card.emblem)}
    ${edgeHtml}
    ${keyHtml}
  </div>`;
}

const BASE_LABEL = {
  win: 'Match Base (WIN)',
  draw: 'Match Base (DRAW)',
  loss: 'Match Base (LOSS)',
} as const;

function getPreviewBadgeText(preview: PlacementResult): { text: string; isCombo: boolean } | null {
  const totalFlips = preview.flips.length;
  if (totalFlips === 0) return null;
  if (preview.comboCount > 0) {
    return { text: t('COMBO +{n}!', { n: totalFlips }), isCombo: true };
  }
  if (preview.triggeredEqual && preview.triggeredPlus) {
    return { text: t('EQ+PLUS +{n}!', { n: totalFlips }), isCombo: true };
  }
  if (preview.triggeredEqual) {
    return { text: t('EQUAL +{n}!', { n: totalFlips }), isCombo: true };
  }
  if (preview.triggeredPlus) {
    return { text: t('PLUS +{n}!', { n: totalFlips }), isCombo: true };
  }
  return { text: t('+{n} FLIP!', { n: totalFlips }), isCombo: false };
}

function groupFlipsByWave(flips: readonly FlipEvent[]): FlipEvent[][] {
  if (flips.length === 0) return [];
  const map = new Map<number, FlipEvent[]>();
  for (const f of flips) {
    const list = map.get(f.wave);
    if (list) list.push(f);
    else map.set(f.wave, [f]);
  }
  const sortedKeys = Array.from(map.keys()).sort((a, b) => a - b);
  return sortedKeys.map((k) => map.get(k)!);
}

export function createGame(ctx: GameContext): GameInstance {
  let shellPaused = false;
  let destroyed = false;

  const root = document.createElement('div');
  root.className = 'gd-root';
  ctx.container.innerHTML = '';
  ctx.container.appendChild(root);

  const createMatchState = (
    matchNumber: number,
    gauntletScore: number,
    matchesWon: number,
    isNewBest = false
  ): MatchState => {
    const { config, playerHand, aiHand } = dealMatchHands(matchNumber);
    return {
      matchNumber: config.matchNumber,
      config,
      board: createEmptyBoard(),
      playerHand,
      aiHand,
      phase: config.firstTurn === 'player' ? 'player-turn' : 'ai-thinking',
      selectedCardIdx: config.firstTurn === 'player' ? 0 : null,
      hoveredCellIdx: null,
      lastPlacedCell: null,
      flippingCells: new Set<number>(),
      aiThinkElapsed: 0,
      aiActiveCardIdx: null,
      flipAnim: null,
      playerSpecialTriggers: 0,
      playerComboFlips: 0,
      calloutText: null,
      calloutOwner: 'player',
      calloutRemaining: 0,
      hasMadeFirstMove: matchNumber > 1,
      matchBreakdown: null,
      gauntletScore,
      matchesWon,
      isNewBest,
    };
  };

  /** Stores the settled position: an in-flight flip animation is saved as already finished. */
  const saveGauntlet = (): void => {
    const matchDone = state.phase === 'match-over';
    if (matchDone && state.matchNumber >= TOTAL_GAUNTLET_MATCHES) {
      ctx.clearState();
      return;
    }
    const board = state.board.slice();
    if (state.flipAnim) {
      for (const flip of state.flipAnim.waves.flat()) {
        const cell = board[flip.cellIndex];
        if (cell) board[flip.cellIndex] = { card: cell.card, owner: state.flipAnim.actor };
      }
    }
    ctx.saveState(
      serializeGauntlet({
        matchNumber: state.matchNumber,
        gauntletScore: state.gauntletScore,
        matchesWon: state.matchesWon,
        beatBest: state.isNewBest,
        matchDone,
        board,
        playerHand: state.playerHand,
        aiHand: state.aiHand,
        playerSpecialTriggers: state.playerSpecialTriggers,
        playerComboFlips: state.playerComboFlips,
      })
    );
  };

  const loadGauntlet = (): MatchState => {
    const raw = ctx.loadState<unknown>(null);
    const saved = parseGauntlet(raw);
    if (!saved) {
      const old = upgradeSave(raw);
      return old
        ? createMatchState(old.matchNumber, old.gauntletScore, old.matchesWon)
        : createMatchState(1, 0, 0);
    }
    const { gauntletScore, matchesWon, beatBest } = saved;
    if (saved.matchDone) {
      return createMatchState(saved.matchNumber + 1, gauntletScore, matchesWon, beatBest);
    }
    const playerTurn = getTurn(saved.matchNumber, saved.board) === 'player';
    return {
      ...createMatchState(saved.matchNumber, gauntletScore, matchesWon, beatBest),
      board: saved.board,
      playerHand: saved.playerHand,
      aiHand: saved.aiHand,
      phase: playerTurn ? 'player-turn' : 'ai-thinking',
      selectedCardIdx: playerTurn ? 0 : null,
      playerSpecialTriggers: saved.playerSpecialTriggers,
      playerComboFlips: saved.playerComboFlips,
      hasMadeFirstMove: saved.matchNumber > 1 || saved.board.some((cell) => cell !== null),
    };
  };

  let state: MatchState = loadGauntlet();
  /** Touch: the cell whose preview is showing; a second tap on it places the card */
  let tappedCell: number | null = null;

  const pushHudScore = (): void => {
    ctx.onScoreUpdate(state.gauntletScore, t('Match {n}', { n: `${state.matchNumber}/${TOTAL_GAUNTLET_MATCHES}` }));
  };

  const triggerCallout = (text: string, owner: Owner | 'combo'): void => {
    state.calloutText = text;
    state.calloutOwner = owner;
    state.calloutRemaining = CALLOUT_DURATION;
  };

  const finishMatch = (): void => {
    const counts = countOwnership(state.board, state.playerHand.length, state.aiHand.length);
    const breakdown = calculateMatchPoints(
      state.matchNumber,
      counts,
      state.playerSpecialTriggers,
      state.playerComboFlips
    );
    state.matchBreakdown = breakdown;
    state.gauntletScore += breakdown.total;
    if (breakdown.outcome === 'win') {
      state.matchesWon += 1;
      ctx.audio.playWin();
    } else if (breakdown.outcome === 'draw') {
      ctx.audio.playLevelUp();
    } else {
      ctx.audio.playFail();
    }

    state.phase = 'match-over';
    state.selectedCardIdx = null;
    state.hoveredCellIdx = null;
    state.flippingCells.clear();

    // Submit after every match so leaving a gauntlet early still counts
    if (ctx.submitScore(state.gauntletScore)) state.isNewBest = true;
    saveGauntlet();

    pushHudScore();
    render();
  };

  const startPlacement = (cardIdx: number, cellIdx: number, actor: Owner): void => {
    const hand = actor === 'player' ? state.playerHand : state.aiHand;
    const card = hand[cardIdx];
    if (!card || state.board[cellIdx] !== null) return;

    const result = resolvePlacement(state.board, cellIdx, card, actor);
    hand.splice(cardIdx, 1);

    // Place card on board immediately; flips animate wave-by-wave over 250ms steps
    tappedCell = null;
    state.board[cellIdx] = { card, owner: actor };
    state.lastPlacedCell = cellIdx;
    state.selectedCardIdx = null;
    state.hoveredCellIdx = null;
    state.aiActiveCardIdx = null;
    state.flippingCells.clear();

    if (actor === 'player') {
      state.hasMadeFirstMove = true;
      // Equal or Plus only pays when it actually flips a card
      if (result.flips.some((flip) => flip.reason === 'equal' || flip.reason === 'plus')) {
        state.playerSpecialTriggers += 1;
      }
      state.playerComboFlips += result.comboCount;
    }

    ctx.audio.playClick();

    const waves = groupFlipsByWave(result.flips);
    const nextTurn: Owner = actor === 'player' ? 'ai' : 'player';

    if (waves.length === 0) {
      if (isBoardFull(state.board)) {
        finishMatch();
      } else {
        saveGauntlet();
        state.phase = nextTurn === 'player' ? 'player-turn' : 'ai-thinking';
        state.aiThinkElapsed = 0;
        if (nextTurn === 'player' && state.playerHand.length > 0) {
          state.selectedCardIdx = 0;
        }
        render();
      }
      return;
    }

    // Callout for Equal / Plus / Combo
    if (result.comboCount > 0) {
      triggerCallout(t('COMBO +{n}!', { n: result.flips.length }), 'combo');
    } else if (result.triggeredEqual && result.triggeredPlus) {
      triggerCallout(t('EQUAL + PLUS!'), 'combo');
    } else if (result.triggeredEqual) {
      triggerCallout(t('EQUAL +{n}!', { n: result.flips.length }), 'combo');
    } else if (result.triggeredPlus) {
      triggerCallout(t('PLUS +{n}!', { n: result.flips.length }), 'combo');
    } else if (result.flips.length >= 2) {
      triggerCallout(t('DOUBLE FLIP +{n}!', { n: result.flips.length }), actor);
    }

    state.phase = 'animating-flips';
    state.flipAnim = {
      result,
      actor,
      waves,
      currentWaveIdx: 0,
      elapsedInWave: 0,
      appliedWaveIdx: -1,
      nextTurn,
    };

    applyFlipWave(0);
    saveGauntlet();
    render();
  };

  const applyFlipWave = (waveIdx: number): void => {
    const anim = state.flipAnim;
    if (!anim || anim.appliedWaveIdx >= waveIdx) return;
    const waveFlips = anim.waves[waveIdx];
    if (!waveFlips) return;

    anim.appliedWaveIdx = waveIdx;
    state.flippingCells.clear();

    for (const f of waveFlips) {
      const existing = state.board[f.cellIndex];
      if (existing) {
        state.board[f.cellIndex] = { card: existing.card, owner: anim.actor };
        state.flippingCells.add(f.cellIndex);
      }
    }

    ctx.audio.playScore(waveIdx + 1);
  };

  const advanceNextMatch = (): void => {
    ctx.audio.playClick();
    if (state.matchNumber < TOTAL_GAUNTLET_MATCHES) {
      state = createMatchState(
        state.matchNumber + 1,
        state.gauntletScore,
        state.matchesWon,
        state.isNewBest
      );
    } else {
      state = createMatchState(1, 0, 0);
    }
    saveGauntlet();
    pushHudScore();
    render();
  };

  let confirmingRestart = false;

  const requestRestart = (): void => {
    if (confirmingRestart) return;
    const finished =
      state.phase === 'match-over' && state.matchNumber >= TOTAL_GAUNTLET_MATCHES;
    const started = state.matchNumber > 1 || state.playerHand.length < HAND_SIZE;
    if (started && !finished) {
      confirmingRestart = true;
      render();
    } else {
      restartGauntlet();
    }
  };

  const restartGauntlet = (): void => {
    confirmingRestart = false;
    state = createMatchState(1, 0, 0);
    saveGauntlet();
    pushHudScore();
    render();
  };

  // ============================================================================
  // Frame Loop (Drives 500ms AI Thinking & 250ms Flip Waves — Respects Pause)
  // ============================================================================

  const loop = createGameLoop((dt) => {
    if (destroyed || shellPaused || confirmingRestart) return;

    let needsRender = false;

    if (state.calloutRemaining > 0) {
      state.calloutRemaining = Math.max(0, state.calloutRemaining - dt);
      if (state.calloutRemaining === 0 && state.calloutText !== null) {
        state.calloutText = null;
        // A full render here could replace a cell between mouse down and up and lose the click
        root.querySelector('.gd-callout-bar')?.remove();
      }
    }

    if (state.phase === 'animating-flips' && state.flipAnim) {
      const anim = state.flipAnim;
      anim.elapsedInWave += dt;
      if (anim.elapsedInWave >= FLIP_WAVE_DURATION) {
        anim.elapsedInWave -= FLIP_WAVE_DURATION;
        anim.currentWaveIdx += 1;

        if (anim.currentWaveIdx < anim.waves.length) {
          applyFlipWave(anim.currentWaveIdx);
          needsRender = true;
        } else {
          // Animation complete
          state.flipAnim = null;
          state.flippingCells.clear();
          state.lastPlacedCell = null;

          if (isBoardFull(state.board)) {
            finishMatch();
            return;
          }

          state.phase = anim.nextTurn === 'player' ? 'player-turn' : 'ai-thinking';
          state.aiThinkElapsed = 0;
          if (anim.nextTurn === 'player' && state.playerHand.length > 0) {
            state.selectedCardIdx = 0;
          }
          needsRender = true;
        }
      }
    } else if (state.phase === 'ai-thinking') {
      state.aiThinkElapsed += dt;
      if (state.aiThinkElapsed >= AI_THINK_DURATION) {
        state.aiThinkElapsed = 0;
        if (state.aiHand.length > 0 && !isBoardFull(state.board)) {
          const move = chooseAiMove(
            state.board,
            state.aiHand,
            state.playerHand,
            state.config.difficulty
          );
          startPlacement(move.cardIndex, move.cellIndex, 'ai');
          return;
        }
      }
    }

    if (needsRender) {
      render();
    }
  });

  // ============================================================================
  // DOM Rendering & Event Delegation
  // ============================================================================

  const getActivePreview = (): PlacementResult | null => {
    if (
      state.phase !== 'player-turn' ||
      state.selectedCardIdx === null ||
      state.hoveredCellIdx === null
    ) {
      return null;
    }
    const card = state.playerHand[state.selectedCardIdx];
    if (!card) return null;
    return previewPlacement(state.board, state.hoveredCellIdx, card, 'player');
  };

  const render = (): void => {
    const counts = countOwnership(state.board, state.playerHand.length, state.aiHand.length);
    const preview = getActivePreview();
    const previewFlipMap = new Map<number, FlipEvent>();
    const synergyCells = new Set<number>();

    if (preview) {
      for (const f of preview.flips) {
        previewFlipMap.set(f.cellIndex, f);
      }
      for (const c of preview.comparisons) {
        if (c.outcome === 'synergy') {
          synergyCells.add(c.neighborIndex);
        }
      }
    }

    const turnClass =
      state.phase === 'player-turn'
        ? 'gd-turn-player'
        : state.phase === 'ai-thinking'
          ? 'gd-turn-ai'
          : '';
    const turnLabel =
      state.phase === 'player-turn'
        ? t('Your Turn')
        : state.phase === 'ai-thinking'
          ? t('AI Thinking…')
          : state.phase === 'animating-flips'
            ? t('Capturing…')
            : t('Match Complete');

    // Player Hand Slots (always 5 slots in a 2-2-1 layout)
    let playerHandHtml = '';
    for (let i = 0; i < 5; i++) {
      const card = state.playerHand[i];
      const slotClass = i === 4 ? 'gd-hand-slot gd-slot-last' : 'gd-hand-slot';
      if (!card) {
        playerHandHtml += `<div class="${slotClass}"><div class="gd-hand-empty"></div></div>`;
      } else {
        const isSelected = state.phase === 'player-turn' && state.selectedCardIdx === i;
        const disabled = state.phase !== 'player-turn' ? 'disabled' : '';
        playerHandHtml += `<div class="${slotClass}">
          <button type="button" class="gd-card-btn${isSelected ? ' gd-is-selected' : ''}" data-action="select-card" data-idx="${i}" ${disabled} aria-pressed="${isSelected}">
            ${renderCardMarkup(card, 'player', { keyHint: String(i + 1) })}
          </button>
        </div>`;
      }
    }

    // AI Hand Slots (open hand for strategic Equal/Plus planning)
    let aiHandHtml = '';
    for (let i = 0; i < 5; i++) {
      const card = state.aiHand[i];
      const slotClass = i === 4 ? 'gd-hand-slot gd-slot-last' : 'gd-hand-slot';
      if (!card) {
        aiHandHtml += `<div class="${slotClass}"><div class="gd-hand-empty"></div></div>`;
      } else {
        const activeClass = state.aiActiveCardIdx === i ? ' gd-ai-active' : '';
        aiHandHtml += `<div class="${slotClass}">
          <div class="gd-card-btn gd-ai-card${activeClass}">
            ${renderCardMarkup(card, 'ai')}
          </div>
        </div>`;
      }
    }

    // 3x3 Board Cells
    let boardHtml = '';
    const canPlace = state.phase === 'player-turn' && state.selectedCardIdx !== null;
    for (let i = 0; i < BOARD_SIZE; i++) {
      const cell = state.board[i];
      const isHovered = canPlace && state.hoveredCellIdx === i && cell === null;
      const cellClasses = ['gd-cell'];

      if (cell) {
        cellClasses.push('gd-cell-occupied');
        const previewFlip = previewFlipMap.get(i);
        if (previewFlip) {
          cellClasses.push(previewFlip.reason === 'combo' ? 'gd-cell-will-combo' : 'gd-cell-will-flip');
        } else if (synergyCells.has(i)) {
          cellClasses.push('gd-cell-synergy');
        }
      } else if (canPlace) {
        cellClasses.push('gd-cell-playable');
        if (isHovered) cellClasses.push('gd-cell-hovered');
      }

      let inner = '';
      if (cell) {
        const isFlipping = state.flippingCells.has(i);
        const isPlaced = state.lastPlacedCell === i;
        const previewFlip = previewFlipMap.get(i);
        const tagHtml = previewFlip
          ? `<span class="gd-preview-tag">${previewFlip.reason === 'combo' ? t('COMBO') : t('FLIP')}</span>`
          : '';
        inner = `${renderCardMarkup(cell.card, cell.owner, { isFlipping, isPlaced })}${tagHtml}`;
      } else if (isHovered && preview && state.selectedCardIdx !== null) {
        const selectedCard = state.playerHand[state.selectedCardIdx];
        const badge = getPreviewBadgeText(preview);
        const badgeHtml = badge
          ? `<span class="gd-preview-badge${badge.isCombo ? ' gd-badge-combo' : ''}">${badge.text}</span>`
          : '';
        inner = `${badgeHtml}${renderCardMarkup(selectedCard, 'player', {
          isGhost: true,
          comparisons: preview.comparisons,
        })}`;
      } else {
        const row = Math.floor(i / 3) + 1;
        const col = (i % 3) + 1;
        inner = `<span class="gd-cell-coords">${row},${col}</span>`;
      }

      boardHtml += `<button type="button" class="${cellClasses.join(' ')}" data-action="board-cell" data-cell="${i}" aria-label="${t('Board cell {n}', { n: i + 1 })}">
        ${inner}
      </button>`;
    }

    // Floating Callout Banner
    const calloutHtml = state.calloutText
      ? `<div class="gd-callout-bar"><span class="gd-callout-pill ${
          state.calloutOwner === 'player'
            ? 'gd-callout-player'
            : state.calloutOwner === 'ai'
              ? 'gd-callout-ai'
              : ''
        }">${state.calloutText}</span></div>`
      : '';

    // Contextual Footer Hint
    let hintHtml = '';
    if (!state.hasMadeFirstMove && state.phase === 'player-turn') {
      hintHtml = `<strong>${t('How to play:')}</strong> ${t(
        isTouch()
          ? 'Select a card, tap an open cell to see the result, tap again to place it.'
          : 'Select a card, hover any open cell to preview flips, then click to place.'
      )}`;
    } else if (state.phase === 'player-turn' && state.selectedCardIdx !== null) {
      const card = state.playerHand[state.selectedCardIdx];
      hintHtml = t(
        isTouch()
          ? 'Selected {card} — tap a cell to see the result, again to place it.'
          : 'Selected {card} — Hover a cell to preview edge ticks, Equal & Plus combos.',
        { card: `<strong>${t(card.name)}</strong>` }
      );
    } else if (state.phase === 'player-turn') {
      hintHtml = t('Select a card. A higher number captures the enemy card it touches.');
    } else if (state.phase === 'ai-thinking') {
      hintHtml = t('{name} is evaluating the board…', {
        name: `<strong>${t('{name} AI', { name: t(state.config.title) })}</strong>`,
      });
    } else {
      hintHtml = t(state.config.description);
    }

    // Match-Over Modal
    let modalHtml = '';
    if (confirmingRestart) {
      modalHtml = `<div class="arcade-overlay">
        <div class="arcade-modal">
          <h2>${t('Restart the Gauntlet?')}</h2>
          <p>${t('You will go back to Match 1. Points from finished matches still count toward your best.')}</p>
          <div class="arcade-modal-actions">
            <button type="button" class="arcade-btn arcade-btn-primary" data-action="cancel-restart">${t('Keep Playing')}</button>
            <button type="button" class="arcade-btn arcade-btn-danger" data-action="restart-gauntlet">${t('Restart Gauntlet')}</button>
          </div>
        </div>
      </div>`;
    } else if (state.phase === 'match-over' && state.matchBreakdown) {
      const bd = state.matchBreakdown;
      const isFinal = state.matchNumber >= TOTAL_GAUNTLET_MATCHES;
      const heading = isFinal
        ? state.matchesWon > TOTAL_GAUNTLET_MATCHES / 2
          ? t('Gauntlet Won!')
          : t('Gauntlet Lost')
        : bd.outcome === 'win'
          ? t('Match {n} Victory!', { n: state.matchNumber })
          : bd.outcome === 'draw'
            ? t('Match {n} Draw', { n: state.matchNumber })
            : t('Match {n} Defeat', { n: state.matchNumber });

      const subtext = isFinal
        ? t('You won {n} of {total} matches. Winning the gauntlet takes 3.', {
            n: state.matchesWon,
            total: TOTAL_GAUNTLET_MATCHES,
          })
        : t('Next opponent: Match {n} · {name}', {
            n: `${state.matchNumber + 1}/${TOTAL_GAUNTLET_MATCHES}`,
            name: t(GAUNTLET_MATCHES[state.matchNumber].title),
          });

      const bestBadge = isFinal && state.isNewBest
        ? `<div class="arcade-badge-best">${t('New High Score!')}</div>`
        : '';

      const primaryBtnLabel = isFinal ? t('Play Again') : t('Next Match');

      modalHtml = `<div class="arcade-overlay">
        <div class="arcade-modal">
          ${bestBadge}
          <h2>${heading}</h2>
          <p>${subtext}</p>
          <div class="gd-modal-tally">
            <div class="gd-tally-col gd-tally-player">
              <span class="gd-tally-label">${t('You')}</span>
              <span class="gd-tally-val">${counts.player}</span>
            </div>
            <span class="gd-tally-vs">—</span>
            <div class="gd-tally-col gd-tally-ai">
              <span class="gd-tally-label">${t(state.config.title)}</span>
              <span class="gd-tally-val">${counts.ai}</span>
            </div>
          </div>
          <div class="gd-breakdown">
            <div class="gd-breakdown-row"><span>${t(BASE_LABEL[bd.outcome])}</span><strong>+${bd.base}</strong></div>
            <div class="gd-breakdown-row"><span>${t('Margin Bonus')}</span><strong>+${bd.marginBonus}</strong></div>
            <div class="gd-breakdown-row"><span>${t('Equal / Plus / Combo Bonus')}</span><strong>+${bd.comboBonus}</strong></div>
            <div class="gd-breakdown-row gd-breakdown-total"><span>${t('Gauntlet Total')}</span><strong>${formatInteger(state.gauntletScore)}</strong></div>
          </div>
          <div class="arcade-modal-actions">
            <button type="button" class="arcade-btn arcade-btn-primary" data-action="next-match">${primaryBtnLabel}</button>
            ${
              !isFinal
                ? `<button type="button" class="arcade-btn" data-action="restart-gauntlet">${t('Restart Gauntlet')}</button>`
                : ''
            }
          </div>
        </div>
      </div>`;
    }

    root.innerHTML = `
      <header class="gd-topbar">
        <div class="gd-top-left">
          <span class="gd-match-pill">${t('Match {n}', { n: `${state.matchNumber}/${TOTAL_GAUNTLET_MATCHES}` })} · ${t(state.config.title)}</span>
          <span class="gd-turn-pill ${turnClass}"><span class="gd-turn-dot"></span>${turnLabel}</span>
        </div>
        <div class="gd-top-center">
          <div class="gd-scoreboard" aria-label="${t('Match Scoreboard')}">
            <span class="gd-score-side gd-side-player">${t('You')} <span class="gd-score-num">${counts.player}</span></span>
            <span class="gd-score-sep">—</span>
            <span class="gd-score-side gd-side-ai"><span class="gd-score-num">${counts.ai}</span> ${t('AI')}</span>
          </div>
        </div>
        <div class="gd-top-right">
          <span class="gd-rules-tag" title="${t('Equal: 2+ matching touching numbers. Plus: 2+ equal touching sums. Both trigger Combo cascades!')}"><strong>${t('Rules:')}</strong> ${t('Equal · Plus · Combo')}</span>
          <span class="gd-gauntlet-pts">${t('Gauntlet')} <strong>${formatInteger(state.gauntletScore)}</strong></span>
        </div>
      </header>

      <main class="gd-arena">
        <section class="gd-hand-panel gd-hand-player" aria-label="${t('Your Hand')}">
          <div class="gd-hand-head">
            <span class="gd-hand-title">${t('Your Hand')}</span>
            <span class="gd-hand-count">${t('{n} left', { n: state.playerHand.length })}</span>
          </div>
          <div class="gd-hand-grid">${playerHandHtml}</div>
        </section>

        <section class="gd-board-wrap" aria-label="${t('3 by 3 Duel Board')}">
          ${calloutHtml}
          <div class="gd-board">${boardHtml}</div>
        </section>

        <section class="gd-hand-panel gd-hand-ai" aria-label="${t('Opponent Hand')}">
          <div class="gd-hand-head">
            <span class="gd-hand-title">${t('{name} AI', { name: t(state.config.title) })}</span>
            <span class="gd-hand-count">${t('{n} left', { n: state.aiHand.length })}</span>
          </div>
          <div class="gd-hand-grid">${aiHandHtml}</div>
        </section>
      </main>

      <footer class="gd-footer">
        <span class="gd-hint-text">${hintHtml}</span>
        <span class="gd-key-hints">
          <span class="gd-key-pair"><kbd class="arcade-kbd">1–5</kbd> ${t('Card')}</span>
          <span class="gd-key-pair"><kbd class="arcade-kbd">${t('Click')}</kbd> ${t('Place')}</span>
        </span>
      </footer>
      ${modalHtml}
    `;
  };

  // ============================================================================
  // Event Handlers
  // ============================================================================

  const handleClick = (e: MouseEvent): void => {
    if (shellPaused) return;
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
    if (!target) return;

    const action = target.dataset.action;
    if (action === 'select-card') {
      if (state.phase !== 'player-turn') return;
      const idx = Number(target.dataset.idx);
      if (Number.isInteger(idx) && idx >= 0 && idx < state.playerHand.length) {
        state.selectedCardIdx = state.selectedCardIdx === idx ? null : idx;
        tappedCell = null;
        if (state.selectedCardIdx === null) state.hoveredCellIdx = null;
        ctx.audio.playClick();
        render();
      }
      return;
    }

    if (action === 'board-cell') {
      if (state.phase !== 'player-turn' || state.selectedCardIdx === null) return;
      const cellIdx = Number(target.dataset.cell);
      if (
        Number.isInteger(cellIdx) &&
        cellIdx >= 0 &&
        cellIdx < BOARD_SIZE &&
        state.board[cellIdx] === null
      ) {
        // A finger has no hover: the first tap shows the result, the second places the card
        const byTouch = (e as PointerEvent).pointerType === 'touch';
        if (byTouch && tappedCell !== cellIdx) {
          tappedCell = cellIdx;
          state.hoveredCellIdx = cellIdx;
          ctx.audio.playClick();
          render();
          return;
        }
        startPlacement(state.selectedCardIdx, cellIdx, 'player');
      }
      return;
    }

    if (action === 'cancel-restart') {
      confirmingRestart = false;
      ctx.audio.playClick();
      render();
      return;
    }

    if (action === 'next-match') {
      advanceNextMatch();
      return;
    }

    if (action === 'restart-gauntlet') {
      ctx.audio.playClick();
      restartGauntlet();
    }
  };

  const handlePointerOver = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    if (shellPaused || state.phase !== 'player-turn' || state.selectedCardIdx === null) return;
    const cellEl = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-action="board-cell"]');
    if (!cellEl) return;
    const cellIdx = Number(cellEl.dataset.cell);
    if (!Number.isInteger(cellIdx)) return;
    // Rendering replaces the cell under the pointer and fires pointerover again, so only
    // render on a real change or an occupied cell would rebuild the board every frame
    const nextHover = state.board[cellIdx] === null ? cellIdx : null;
    if (nextHover !== state.hoveredCellIdx) {
      state.hoveredCellIdx = nextHover;
      render();
    }
  };

  const handlePointerLeave = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' || state.hoveredCellIdx === null) return;
    const related = e.relatedTarget as HTMLElement | null;
    if (!related || !related.closest('.gd-board')) {
      state.hoveredCellIdx = null;
      render();
    }
  };

  const handleKeyDown = (e: KeyboardEvent): void => {
    if (shellPaused || confirmingRestart || state.phase !== 'player-turn') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.key >= '1' && e.key <= '5') {
      const idx = Number(e.key) - 1;
      if (idx < state.playerHand.length) {
        state.selectedCardIdx = idx;
        ctx.audio.playClick();
        render();
      }
    }
  };

  root.addEventListener('click', handleClick);
  root.addEventListener('pointerover', handlePointerOver);
  root.addEventListener('pointerout', handlePointerLeave);
  window.addEventListener('keydown', handleKeyDown);

  if (isBoardFull(state.board)) {
    // Left while the last card was still flipping: score that match now
    finishMatch();
  } else {
    saveGauntlet();
    pushHudScore();
    render();
  }
  loop.start();

  return {
    pause() {
      shellPaused = true;
    },
    resume() {
      shellPaused = false;
    },
    restart() {
      requestRestart();
    },
    onEscape() {
      if (!confirmingRestart) return false;
      confirmingRestart = false;
      render();
      return true;
    },
    onThemeChange(_palette: ThemePalette) {
      // Theme variables update automatically via CSS custom properties
    },
    destroy() {
      destroyed = true;
      loop.stop();
      root.removeEventListener('click', handleClick);
      root.removeEventListener('pointerover', handlePointerOver);
      root.removeEventListener('pointerout', handlePointerLeave);
      window.removeEventListener('keydown', handleKeyDown);
      ctx.container.innerHTML = '';
    },
  };
}
