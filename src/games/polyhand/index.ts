import './style.css';
import { createGameLoop } from '../../core/loop';
import { isTouch } from '../../core/viewport';
import { formatInteger } from '../../core/i18n';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import {
  getBossById,
  getNextBossRound,
  isBossRound,
  rollBoss,
  type BossDef,
} from './bosses';
import {
  COLOR_LABELS,
  DECK_VALUES,
  SHAPES,
  SHAPE_LABELS,
  createDeck,
  drawCards,
  getCardById,
  getCardPlaces,
  shuffleCards,
  sortCards,
  type Card,
  type CardPlace,
  type ShapeType,
  type SortMode,
} from './deck';
import {
  MAX_MODIFIER_SLOTS,
  getBonusClearCredits,
  getBonusDiscards,
  getBonusHands,
  getModifierById,
  getModifierCategory,
  getModifierSellValue,
  rollShopOffers,
  type HandRankId,
  type ModifierDef,
} from './modifiers';
import {
  HAND_RANKS,
  VICTORY_ROUND,
  getRoundClearReward,
  getRoundTarget,
  scoreHand,
  type ScoreBreakdown,
  type ScoreOptions,
} from './scoring';
import { formatMult } from './format';
import { t } from './tr';

const BASE_HANDS = 4;
const BASE_DISCARDS = 3;
const HAND_SIZE = 8;
const MAX_PLAY_CARDS = 5;
const BASE_REROLL_COST = 2;
const STATE_VERSION = 1;

type GamePhase = 'play' | 'shop' | 'victory' | 'gameover';

interface PersistedRunState {
  v: number;
  phase: GamePhase;
  round: number;
  endless: boolean;
  roundScore: number;
  totalRunScore: number;
  handsLeft: number;
  discardsLeft: number;
  credits: number;
  handsPlayed: number;
  sortMode: SortMode;
  handIds: string[];
  drawPileIds: string[];
  discardPileIds: string[];
  modifierIds: string[];
  shopOfferIds: string[];
  shopSoldIds: string[];
  rerollCost: number;
  lastRewardSummary: string;
  /** Boss of the current or next boss round. Empty for a boss round begun before bosses existed. */
  bossId?: string;
  /** Hand ranks played this round */
  ranksPlayed?: string[];
}

interface RunState {
  phase: GamePhase;
  round: number;
  endless: boolean;
  roundScore: number;
  totalRunScore: number;
  handsLeft: number;
  discardsLeft: number;
  credits: number;
  handsPlayed: number;
  sortMode: SortMode;
  hand: Card[];
  drawPile: Card[];
  discardPile: Card[];
  modifiers: ModifierDef[];
  shopOffers: ModifierDef[];
  shopSoldIds: Set<string>;
  rerollCost: number;
  lastRewardSummary: string;
  boss: BossDef | null;
  ranksPlayed: HandRankId[];
  selectedIds: Set<string>;
  isNewBest: boolean;
}

interface ScoringAnimState {
  playedCards: Card[];
  breakdown: ScoreBreakdown;
  stepIndex: number;
  stepElapsed: number;
  stepDuration: number;
  rollupElapsed: number;
  rollupDuration: number;
  phase: 'steps' | 'rollup';
  prevRoundScore: number;
  nextRoundScore: number;
  displayedChips: number;
  displayedMult: number;
  activeCardId: string | null;
  activeModId: string | null;
  activeBadgeText: string | null;
  activeBadgeKind: 'chips' | 'mult' | 'echo';
  popTarget: 'chips' | 'mult' | 'both' | 'total' | null;
  comboCount: number;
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

/**
 * Multi-layered geometric emblem SVG for tactile playing cards:
 * outer crisp stroke, tinted body fill, inner geometric frame, facet ticks, and jewel core.
 */
function shapeSvg(shape: ShapeType, colorVar: string, softVar: string, mini = false): string {
  if (mini) {
    switch (shape) {
      case 'circle':
        return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8" fill="${softVar}" stroke="${colorVar}" stroke-width="2.4"/>
          <circle cx="12" cy="12" r="2.8" fill="${colorVar}"/>
        </svg>`;
      case 'triangle':
        return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <polygon points="12,3.5 21,19.5 3,19.5" fill="${softVar}" stroke="${colorVar}" stroke-width="2.4" stroke-linejoin="round"/>
        </svg>`;
      case 'square':
        return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4.5" y="4.5" width="15" height="15" rx="2.5" fill="${softVar}" stroke="${colorVar}" stroke-width="2.4"/>
        </svg>`;
      case 'diamond':
        return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <polygon points="12,3 21,12 12,21 3,12" fill="${softVar}" stroke="${colorVar}" stroke-width="2.4" stroke-linejoin="round"/>
        </svg>`;
    }
  }

  switch (shape) {
    case 'circle':
      return `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <circle cx="32" cy="32" r="24" stroke="${colorVar}" stroke-opacity="0.28" stroke-width="1.4" stroke-dasharray="3 3"/>
        <circle cx="32" cy="32" r="19" fill="${softVar}" stroke="${colorVar}" stroke-width="2.5"/>
        <circle cx="32" cy="32" r="11.5" stroke="${colorVar}" stroke-width="1.5" stroke-opacity="0.78"/>
        <line x1="32" y1="13" x2="32" y2="18" stroke="${colorVar}" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="32" y1="46" x2="32" y2="51" stroke="${colorVar}" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="13" y1="32" x2="18" y2="32" stroke="${colorVar}" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="46" y1="32" x2="51" y2="32" stroke="${colorVar}" stroke-width="1.5" stroke-linecap="round"/>
        <circle cx="32" cy="32" r="4.2" fill="${colorVar}"/>
      </svg>`;
    case 'triangle':
      return `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <polygon points="32,6 57,51 7,51" stroke="${colorVar}" stroke-opacity="0.26" stroke-width="1.3" stroke-linejoin="round"/>
        <polygon points="32,11 52,48 12,48" fill="${softVar}" stroke="${colorVar}" stroke-width="2.5" stroke-linejoin="round"/>
        <polygon points="32,22 43,43 21,43" stroke="${colorVar}" stroke-width="1.5" stroke-opacity="0.8" stroke-linejoin="round"/>
        <line x1="32" y1="11" x2="32" y2="22" stroke="${colorVar}" stroke-width="1.4" stroke-opacity="0.6"/>
        <polygon points="32,31 36,39 28,39" fill="${colorVar}"/>
      </svg>`;
    case 'square':
      return `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <rect x="8" y="8" width="48" height="48" rx="8" stroke="${colorVar}" stroke-opacity="0.26" stroke-width="1.3"/>
        <rect x="13" y="13" width="38" height="38" rx="6" fill="${softVar}" stroke="${colorVar}" stroke-width="2.5"/>
        <rect x="21" y="21" width="22" height="22" rx="3" stroke="${colorVar}" stroke-width="1.5" stroke-opacity="0.8"/>
        <polygon points="32,26 38,32 32,38 26,32" fill="${colorVar}"/>
      </svg>`;
    case 'diamond':
      return `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <polygon points="32,5 59,32 32,59 5,32" stroke="${colorVar}" stroke-opacity="0.26" stroke-width="1.3" stroke-linejoin="round"/>
        <polygon points="32,10 54,32 32,54 10,32" fill="${softVar}" stroke="${colorVar}" stroke-width="2.5" stroke-linejoin="round"/>
        <polygon points="32,19 45,32 32,45 19,32" stroke="${colorVar}" stroke-width="1.5" stroke-opacity="0.82" stroke-linejoin="round"/>
        <line x1="32" y1="10" x2="32" y2="19" stroke="${colorVar}" stroke-width="1.4" stroke-opacity="0.6"/>
        <line x1="32" y1="45" x2="32" y2="54" stroke="${colorVar}" stroke-width="1.4" stroke-opacity="0.6"/>
        <polygon points="32,27 37,32 32,37 27,32" fill="${colorVar}"/>
      </svg>`;
  }
}

function ranksIconSvg(): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
    <polygon points="12,3 21,8 12,13 3,8"/>
    <polyline points="3,13 12,18 21,13"/>
    <polyline points="3,17.5 12,22 21,17.5"/>
  </svg>`;
}

function modifierIconSvg(kind: ModifierDef['iconKind']): string {
  switch (kind) {
    case 'triangle':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polygon points="12,4 21,19 3,19"/></svg>`;
    case 'circle':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/></svg>`;
    case 'square':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="3"/></svg>`;
    case 'diamond':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polygon points="12,3 21,12 12,21 3,12"/></svg>`;
    case 'even':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="12" r="3.5"/><circle cx="16" cy="12" r="3.5"/></svg>`;
    case 'odd':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="6" r="2.5"/><circle cx="7" cy="17" r="2.5"/><circle cx="17" cy="17" r="2.5"/></svg>`;
    case 'apex':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polyline points="4,17 9,7 12,13 15,7 20,17"/><line x1="4" y1="20" x2="20" y2="20"/></svg>`;
    case 'seed':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 19V9"/><path d="M12 12C12 8 15.5 6 19 6C19 9.5 16.5 12 12 12Z"/><path d="M12 14C12 10.5 8.5 9 5 9C5 12 7.5 14 12 14Z"/></svg>`;
    case 'mono-color':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.5" fill="currentColor" fill-opacity="0.35"/></svg>`;
    case 'mono-shape':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polygon points="12,3 21,19 3,19"/><polygon points="12,10 16,17 8,17"/></svg>`;
    case 'rail':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="16" x2="20" y2="8"/><polyline points="14,7 20,8 18,14"/></svg>`;
    case 'twin':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="6" width="10" height="12" rx="2"/><rect x="11" y="6" width="10" height="12" rx="2"/></svg>`;
    case 'surge':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polygon points="13,2 5,13 12,13 11,22 19,11 12,11"/></svg>`;
    case 'spectrum':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/></svg>`;
    case 'echo':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12a7 7 0 0 1 12-4.9"/><polyline points="17,3 17,8 12,8"/><path d="M19 12a7 7 0 0 1-12 4.9"/><polyline points="7,21 7,16 12,16"/></svg>`;
    case 'spark':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="3" x2="12" y2="21"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>`;
    case 'cycle':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 12a8 8 0 0 1 14-5"/><polyline points="18,3 18,8 13,8"/><path d="M20 12a8 8 0 0 1-14 5"/></svg>`;
    case 'reserve':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="7" width="16" height="11" rx="2.5"/><path d="M8 7V5a4 4 0 0 1 8 0v2"/></svg>`;
    case 'dividend':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8"/><path d="M12 7v10"/><path d="M14.5 9.5c0-1-1.1-1.5-2.5-1.5s-2.5.6-2.5 1.6 1 1.5 2.5 1.9 2.5.9 2.5 2-1.1 1.7-2.5 1.7-2.5-.6-2.5-1.6"/></svg>`;
    case 'spread':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="8" width="4" height="10" rx="1"/><rect x="10" y="5" width="4" height="13" rx="1"/><rect x="17" y="8" width="4" height="10" rx="1"/></svg>`;
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function createGame(ctx: GameContext): GameInstance {
  let theme: ThemePalette = ctx.getTheme();
  let disposed = false;
  let shellPaused = false;
  let ranksOpen = false;
  let bossRolledOnLoad = false;
  let toastTimer: number | null = null;
  let anim: ScoringAnimState | null = null;

  // Root DOM scaffold
  const root = document.createElement('div');
  root.className = 'ph-root';

  const topEl = document.createElement('div');
  topEl.className = 'ph-top';

  const roundPanelEl = document.createElement('section');
  roundPanelEl.className = 'ph-panel';

  const modsPanelEl = document.createElement('section');
  modsPanelEl.className = 'ph-panel';

  topEl.append(roundPanelEl, modsPanelEl);

  const arenaEl = document.createElement('main');
  arenaEl.className = 'ph-arena';

  const dockEl = document.createElement('section');
  dockEl.className = 'ph-dock';

  const ranksOverlay = document.createElement('div');
  ranksOverlay.className = 'arcade-overlay';
  ranksOverlay.hidden = true;

  const deckOverlay = document.createElement('div');
  deckOverlay.className = 'arcade-overlay';
  deckOverlay.hidden = true;

  const endOverlay = document.createElement('div');
  endOverlay.className = 'arcade-overlay';
  endOverlay.hidden = true;

  const toastEl = document.createElement('div');
  toastEl.className = 'arcade-toast';
  toastEl.hidden = true;

  const confirmOverlay = document.createElement('div');
  confirmOverlay.className = 'arcade-overlay';
  confirmOverlay.hidden = true;

  root.append(topEl, arenaEl, dockEl, ranksOverlay, deckOverlay, endOverlay, confirmOverlay, toastEl);
  ctx.container.replaceChildren(root);

  const applyThemeVars = (palette: ThemePalette): void => {
    theme = palette;
    const isLight = palette.mode === 'light';
    for (let i = 0; i < 4; i++) {
      const c = palette.shapes[i];
      root.style.setProperty(`--ph-c${i}`, c);
      root.style.setProperty(`--ph-c${i}-soft`, hexToRgba(c, isLight ? 0.13 : 0.18));
      root.style.setProperty(`--ph-c${i}-frame`, hexToRgba(c, isLight ? 0.28 : 0.34));
      root.style.setProperty(`--ph-c${i}-sheen`, hexToRgba(c, isLight ? 0.08 : 0.09));
      root.style.setProperty(`--ph-c${i}-sheen-strong`, hexToRgba(c, isLight ? 0.17 : 0.2));
    }
    root.style.setProperty('--ph-card-bg', isLight ? palette.canvasBg : palette.surface);
  };

  applyThemeVars(theme);

  const showToast = (msg: string): void => {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
      toastTimer = null;
    }, 1800);
  };

  /** A card lies over the table: play keys and buttons under it must not act */
  const isCovered = (): boolean => ranksOpen || !deckOverlay.hidden || !confirmOverlay.hidden;

  const makeFreshRoundDeck = (
    sortMode: SortMode,
    handSize = HAND_SIZE
  ): { hand: Card[]; drawPile: Card[] } => {
    const shuffled = shuffleCards(createDeck());
    const { drawn, drawPile } = drawCards(shuffled, [], handSize);
    return {
      hand: sortCards(drawn, sortMode),
      drawPile,
    };
  };

  const createFreshRun = (): RunState => {
    const sortMode: SortMode = 'value';
    const { hand, drawPile } = makeFreshRoundDeck(sortMode);
    return {
      phase: 'play',
      round: 1,
      endless: false,
      roundScore: 0,
      totalRunScore: 0,
      handsLeft: BASE_HANDS,
      discardsLeft: BASE_DISCARDS,
      credits: 0,
      handsPlayed: 0,
      sortMode,
      hand,
      drawPile,
      discardPile: [],
      modifiers: [],
      shopOffers: [],
      shopSoldIds: new Set(),
      rerollCost: BASE_REROLL_COST,
      lastRewardSummary: '',
      boss: rollBoss(null),
      ranksPlayed: [],
      selectedIds: new Set(),
      isNewBest: false,
    };
  };

  const hydrateCards = (ids: unknown): Card[] | null => {
    if (!Array.isArray(ids)) return null;
    const out: Card[] = [];
    for (const id of ids) {
      if (typeof id !== 'string') return null;
      const card = getCardById(id);
      if (!card) return null;
      out.push(card);
    }
    return out;
  };

  const hydrateModifiers = (ids: unknown): ModifierDef[] => {
    if (!Array.isArray(ids)) return [];
    const out: ModifierDef[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      if (typeof id !== 'string' || seen.has(id)) continue;
      const mod = getModifierById(id);
      if (mod) {
        out.push(mod);
        seen.add(id);
      }
    }
    return out.slice(0, MAX_MODIFIER_SLOTS);
  };

  const loadRun = (): RunState => {
    const saved = ctx.loadState<PersistedRunState | null>(null);
    if (!saved || saved.v !== STATE_VERSION) {
      return createFreshRun();
    }
    if (
      saved.phase !== 'play' &&
      saved.phase !== 'shop' &&
      saved.phase !== 'victory' &&
      saved.phase !== 'gameover'
    ) {
      return createFreshRun();
    }
    const hand = hydrateCards(saved.handIds);
    const drawPile = hydrateCards(saved.drawPileIds);
    const discardPile = hydrateCards(saved.discardPileIds);
    if (!hand || !drawPile || !discardPile) {
      return createFreshRun();
    }
    const ids = [...hand, ...drawPile, ...discardPile].map((c) => c.id);
    if (new Set(ids).size !== ids.length) {
      return createFreshRun();
    }
    const counts = [
      saved.round,
      saved.roundScore,
      saved.totalRunScore,
      saved.handsLeft,
      saved.discardsLeft,
      saved.credits,
      saved.handsPlayed,
      saved.rerollCost,
    ];
    if (!counts.every((n) => Number.isFinite(n))) {
      return createFreshRun();
    }
    if (saved.phase === 'play' && (hand.length === 0 || saved.handsLeft < 1)) {
      return createFreshRun();
    }
    const modifiers = hydrateModifiers(saved.modifierIds);
    const shopOffers = Array.isArray(saved.shopOfferIds)
      ? saved.shopOfferIds
          .map((id) => (typeof id === 'string' ? getModifierById(id) : undefined))
          .filter((m): m is ModifierDef => Boolean(m))
      : [];
    const shopSoldIds = new Set<string>(
      Array.isArray(saved.shopSoldIds)
        ? saved.shopSoldIds.filter((s): s is string => typeof s === 'string')
        : []
    );
    const sortMode: SortMode =
      saved.sortMode === 'shape' || saved.sortMode === 'color' ? saved.sortMode : 'value';

    const round = Math.max(1, Math.floor(saved.round || 1));
    let boss = (typeof saved.bossId === 'string' && getBossById(saved.bossId)) || null;
    // A boss round already under way keeps the rules it began with
    if (!boss && !(saved.phase === 'play' && isBossRound(round))) {
      boss = rollBoss(null);
      bossRolledOnLoad = true;
    }
    const ranksPlayed = Array.isArray(saved.ranksPlayed)
      ? HAND_RANKS.map((r) => r.id).filter((id) => saved.ranksPlayed?.includes(id))
      : [];

    return {
      phase: saved.phase,
      round,
      endless: Boolean(saved.endless),
      roundScore: Math.max(0, Math.floor(saved.roundScore || 0)),
      totalRunScore: Math.max(0, Math.floor(saved.totalRunScore || 0)),
      handsLeft: Math.max(0, Math.floor(saved.handsLeft ?? BASE_HANDS)),
      discardsLeft: Math.max(0, Math.floor(saved.discardsLeft ?? BASE_DISCARDS)),
      credits: Math.max(0, Math.floor(saved.credits || 0)),
      handsPlayed: Math.max(0, Math.floor(saved.handsPlayed || 0)),
      sortMode,
      hand: sortCards(hand, sortMode),
      drawPile,
      discardPile,
      modifiers,
      shopOffers,
      shopSoldIds,
      rerollCost: Math.max(BASE_REROLL_COST, Math.floor(saved.rerollCost || BASE_REROLL_COST)),
      lastRewardSummary: typeof saved.lastRewardSummary === 'string' ? saved.lastRewardSummary : '',
      boss,
      ranksPlayed,
      selectedIds: new Set(),
      isNewBest: false,
    };
  };

  let state: RunState = loadRun();

  const saveRun = (): void => {
    const payload: PersistedRunState = {
      v: STATE_VERSION,
      phase: state.phase,
      round: state.round,
      endless: state.endless,
      roundScore: state.roundScore,
      totalRunScore: state.totalRunScore,
      handsLeft: state.handsLeft,
      discardsLeft: state.discardsLeft,
      credits: state.credits,
      handsPlayed: state.handsPlayed,
      sortMode: state.sortMode,
      handIds: state.hand.map((c) => c.id),
      drawPileIds: state.drawPile.map((c) => c.id),
      discardPileIds: state.discardPile.map((c) => c.id),
      modifierIds: state.modifiers.map((m) => m.id),
      shopOfferIds: state.shopOffers.map((m) => m.id),
      shopSoldIds: Array.from(state.shopSoldIds),
      rerollCost: state.rerollCost,
      lastRewardSummary: state.lastRewardSummary,
      bossId: state.boss?.id ?? '',
      ranksPlayed: state.ranksPlayed,
    };
    ctx.saveState(payload);
  };

  // An older run has just been given its boss: keep it, so reopening does not roll again
  if (bossRolledOnLoad) saveRun();

  /** The boss whose rule applies right now */
  const activeBoss = (): BossDef | null =>
    isBossRound(state.round) && (state.phase === 'play' || state.phase === 'gameover')
      ? state.boss
      : null;

  const getHandSize = (): number => HAND_SIZE + (activeBoss()?.handSizeDelta ?? 0);

  const getScoreOptions = (): ScoreOptions => ({
    handsRemaining: state.handsLeft,
    discardsRemaining: state.discardsLeft,
    credits: state.credits,
    round: state.round,
    boss: activeBoss(),
    ranksPlayed: state.ranksPlayed,
  });

  const syncStageHud = (displayedTotal = state.totalRunScore): void => {
    const label = state.endless
      ? t('Endless R{n}', { n: state.round })
      : t('Round {n}', { n: `${state.round}/${VICTORY_ROUND}` });
    ctx.onScoreUpdate(displayedTotal, label);
  };

  const getSelectedCards = (): Card[] => {
    return state.hand.filter((c) => state.selectedIds.has(c.id));
  };

  const getPreviewBreakdown = (): ScoreBreakdown | null => {
    const selected = getSelectedCards();
    if (selected.length === 0) return null;
    return scoreHand(selected, state.modifiers, getScoreOptions());
  };

  // ============================================================================
  // Animation Loop (driven via src/core/loop.ts — stops when idle or paused)
  // ============================================================================

  const finishScoringAnimation = (): void => {
    if (!anim) return;
    const { playedCards, breakdown, nextRoundScore } = anim;
    anim = null;
    loop.stop();

    state.roundScore = nextRoundScore;
    state.totalRunScore += breakdown.total;
    state.handsLeft = Math.max(0, state.handsLeft - 1);
    state.handsPlayed += 1;
    state.ranksPlayed.push(breakdown.evaluation.rank.id);

    const playedSet = new Set(playedCards.map((c) => c.id));
    const remainingHand = state.hand.filter((c) => !playedSet.has(c.id));
    const nextDiscard = state.discardPile.concat(playedCards);
    state.selectedIds.clear();

    const target = getRoundTarget(state.round);

    if (state.roundScore >= target) {
      const reward = getRoundClearReward(
        state.round,
        state.handsLeft,
        getBonusClearCredits(state.modifiers)
      );
      state.credits += reward.total;
      const parts = [t('+${n} Clear', { n: reward.base })];
      if (reward.handsBonus > 0) parts.push(t('+${n} Hands', { n: reward.handsBonus }));
      if (reward.modifierBonus > 0) parts.push(t('+${n} Dividend', { n: reward.modifierBonus }));
      state.lastRewardSummary = parts.join(' · ');

      if (!state.endless && state.round === VICTORY_ROUND) {
        state.phase = 'victory';
        state.isNewBest = ctx.submitScore(state.totalRunScore);
        ctx.audio.playWin();
      } else {
        const beatBest = ctx.submitScore(state.totalRunScore);
        if (beatBest) state.isNewBest = true;
        state.phase = 'shop';
        state.shopOffers = rollShopOffers(
          state.modifiers.map((m) => m.id),
          3
        );
        state.shopSoldIds.clear();
        state.rerollCost = BASE_REROLL_COST;
        ctx.audio.playLevelUp();
      }
      if (isBossRound(state.round)) state.boss = rollBoss(state.boss);
      state.hand = remainingHand;
      state.discardPile = nextDiscard;
    } else if (state.handsLeft <= 0) {
      state.hand = remainingHand;
      state.discardPile = nextDiscard;
      state.phase = 'gameover';
      state.isNewBest = ctx.submitScore(state.totalRunScore);
      ctx.audio.playFail();
    } else {
      const need = Math.max(0, getHandSize() - remainingHand.length);
      const drawRes = drawCards(state.drawPile, nextDiscard, need);
      state.hand = sortCards(remainingHand.concat(drawRes.drawn), state.sortMode);
      state.drawPile = drawRes.drawPile;
      state.discardPile = drawRes.discardPile;
      if (drawRes.reshuffled) {
        showToast(t('Discard pile reshuffled into deck'));
      }
    }

    syncStageHud();
    saveRun();
    renderAll();
  };

  const applyAnimStep = (a: ScoringAnimState, idx: number): void => {
    const step = a.breakdown.steps[idx];
    if (!step) return;
    a.displayedChips = step.chipsAfter;
    a.displayedMult = step.multAfter;
    a.activeCardId = step.cardId ?? null;
    a.activeModId = step.modifierId ?? null;
    a.activeBadgeText = step.kind === 'base' ? null : step.label;

    const hitChips = step.chipsDelta > 0;
    const hitMult = step.multDelta > 0 || step.multFactor !== 1;
    if (hitChips && hitMult) {
      a.popTarget = 'both';
    } else if (hitMult) {
      a.popTarget = 'mult';
    } else if (hitChips) {
      a.popTarget = 'chips';
    } else {
      a.popTarget = null;
    }

    if (step.isRetrigger) {
      a.activeBadgeKind = 'echo';
    } else if (hitMult) {
      a.activeBadgeKind = 'mult';
    } else {
      a.activeBadgeKind = 'chips';
    }
    if (step.kind === 'boss') {
      ctx.audio.playBounce(0.4);
    } else if (step.kind !== 'base') {
      a.comboCount += 1;
      ctx.audio.playScore(a.comboCount);
    }
  };

  const loop = createGameLoop((dt) => {
    if (!anim || shellPaused || disposed) return;

    if (anim.phase === 'steps') {
      anim.stepElapsed += dt;
      if (anim.stepElapsed >= anim.stepDuration) {
        anim.stepElapsed -= anim.stepDuration;
        anim.stepIndex += 1;
        if (anim.stepIndex < anim.breakdown.steps.length) {
          applyAnimStep(anim, anim.stepIndex);
          renderAll();
        } else {
          anim.phase = 'rollup';
          anim.rollupElapsed = 0;
          anim.activeCardId = null;
          anim.activeModId = null;
          anim.activeBadgeText = null;
          anim.popTarget = 'total';
          ctx.audio.playMerge(Math.min(5, anim.comboCount));
          renderAll();
        }
      }
    } else {
      anim.rollupElapsed += dt;
      const t = Math.min(1, anim.rollupElapsed / anim.rollupDuration);
      const eased = 1 - Math.pow(1 - t, 3);
      const rolledRound = Math.round(
        anim.prevRoundScore + (anim.nextRoundScore - anim.prevRoundScore) * eased
      );
      const rolledTotal = Math.round(state.totalRunScore + anim.breakdown.total * eased);
      updateRoundBarLive(rolledRound);
      syncStageHud(rolledTotal);

      if (t >= 1) {
        finishScoringAnimation();
      }
    }
  });

  // ============================================================================
  // Player Actions
  // ============================================================================

  const toggleCardSelection = (cardId: string): void => {
    if (state.phase !== 'play' || anim || isCovered() || shellPaused) return;
    if (state.selectedIds.has(cardId)) {
      state.selectedIds.delete(cardId);
      ctx.audio.playClick();
      renderAll();
      return;
    }
    if (state.selectedIds.size >= MAX_PLAY_CARDS) {
      showToast(t('Max 5 cards per hand'));
      return;
    }
    state.selectedIds.add(cardId);
    ctx.audio.playClick();
    renderAll();
  };

  const clearSelection = (): void => {
    if (state.selectedIds.size === 0 || anim) return;
    state.selectedIds.clear();
    ctx.audio.playClick();
    renderAll();
  };

  const setSortMode = (mode: SortMode): void => {
    if (anim) return;
    state.sortMode = mode;
    state.hand = sortCards(state.hand, mode);
    ctx.audio.playClick();
    saveRun();
    renderAll();
  };

  const playSelectedHand = (): void => {
    if (state.phase !== 'play' || anim || isCovered() || shellPaused) return;
    const playedCards = getSelectedCards();
    if (playedCards.length === 0 || state.handsLeft <= 0) return;

    const breakdown = scoreHand(playedCards, state.modifiers, getScoreOptions());

    const actionSteps = Math.max(1, breakdown.steps.length - 1);
    const stepDuration = Math.max(0.055, Math.min(0.12, 0.52 / actionSteps));

    anim = {
      playedCards,
      breakdown,
      stepIndex: 0,
      stepElapsed: 0,
      stepDuration,
      rollupElapsed: 0,
      rollupDuration: 0.24,
      phase: 'steps',
      prevRoundScore: state.roundScore,
      nextRoundScore: state.roundScore + breakdown.total,
      displayedChips: breakdown.baseChips,
      displayedMult: breakdown.baseMult,
      activeCardId: null,
      activeModId: null,
      activeBadgeText: null,
      activeBadgeKind: 'chips',
      popTarget: null,
      comboCount: 0,
    };

    if (breakdown.steps.length > 1) {
      anim.stepIndex = 1;
      applyAnimStep(anim, 1);
    } else {
      anim.phase = 'rollup';
      anim.popTarget = 'total';
    }

    renderAll();
    loop.start();
  };

  const discardSelectedCards = (): void => {
    if (state.phase !== 'play' || anim || isCovered() || shellPaused) return;
    const toDiscard = getSelectedCards();
    if (toDiscard.length === 0 || state.discardsLeft <= 0) return;

    const discardSet = new Set(toDiscard.map((c) => c.id));
    const remainingHand = state.hand.filter((c) => !discardSet.has(c.id));
    const nextDiscardPile = state.discardPile.concat(toDiscard);
    const drawRes = drawCards(state.drawPile, nextDiscardPile, toDiscard.length);

    state.hand = sortCards(remainingHand.concat(drawRes.drawn), state.sortMode);
    state.drawPile = drawRes.drawPile;
    state.discardPile = drawRes.discardPile;
    state.discardsLeft -= 1;
    state.selectedIds.clear();

    ctx.audio.playBounce(0.6);
    if (drawRes.reshuffled) {
      showToast(t('Discard pile reshuffled into deck'));
    }
    saveRun();
    renderAll();
  };

  const buyModifier = (modId: string): void => {
    if (state.phase !== 'shop' || anim) return;
    if (state.shopSoldIds.has(modId)) return;
    const mod = state.shopOffers.find((m) => m.id === modId);
    if (!mod) return;
    if (state.modifiers.length >= MAX_MODIFIER_SLOTS) {
      showToast(t('Modifier slots full — sell one first'));
      return;
    }
    if (state.credits < mod.cost) {
      showToast(t('Not enough credits'));
      return;
    }

    state.credits -= mod.cost;
    state.modifiers.push(mod);
    state.shopSoldIds.add(mod.id);
    ctx.audio.playMerge(2);
    saveRun();
    renderAll();
  };

  const sellModifier = (modId: string): void => {
    if (anim || state.phase === 'victory' || state.phase === 'gameover') return;
    const idx = state.modifiers.findIndex((m) => m.id === modId);
    if (idx === -1) return;
    const [removed] = state.modifiers.splice(idx, 1);
    const refund = getModifierSellValue(removed);
    state.credits += refund;
    ctx.audio.playClick();
    showToast(t('Sold {name} (+${n})', { name: t(removed.name), n: refund }));
    saveRun();
    renderAll();
  };

  /** What a modifier does, and a sale that takes two presses: the slot itself is too small for both */
  const openModifier = (mod: ModifierDef): void => {
    if (anim || !confirmOverlay.hidden || state.phase === 'victory' || state.phase === 'gameover') return;
    const modal = document.createElement('div');
    modal.className = 'arcade-modal';
    const heading = document.createElement('h3');
    heading.textContent = t(mod.name);
    const text = document.createElement('p');
    text.textContent = t(mod.description);
    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';
    const addButton = (label: string, variant: string, action?: () => void): void => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `arcade-btn ${variant}`;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        btn.blur();
        confirmOverlay.hidden = true;
        if (action) action();
        else ctx.audio.playClick();
      });
      actions.append(btn);
    };
    addButton(t('Close'), 'arcade-btn-primary');
    addButton(t('Sell for ${n}', { n: getModifierSellValue(mod) }), '', () => sellModifier(mod.id));
    modal.append(heading, text, actions);
    confirmOverlay.replaceChildren(modal);
    confirmOverlay.hidden = false;
    ctx.audio.playClick();
  };

  const rerollShop = (): void => {
    if (state.phase !== 'shop' || anim) return;
    if (state.credits < state.rerollCost) {
      showToast(t('Not enough credits to reroll'));
      return;
    }
    state.credits -= state.rerollCost;
    state.rerollCost += 1;
    const prevIds = state.shopOffers.map((m) => m.id);
    state.shopOffers = rollShopOffers(
      state.modifiers.map((m) => m.id),
      3,
      prevIds
    );
    state.shopSoldIds.clear();
    ctx.audio.playClick();
    saveRun();
    renderAll();
  };

  const startNextRound = (): void => {
    if (anim) return;
    state.round += 1;
    state.phase = 'play';
    state.roundScore = 0;
    state.ranksPlayed = [];
    const boss = activeBoss();
    state.handsLeft = BASE_HANDS + getBonusHands(state.modifiers) + (boss?.extraHands ?? 0);
    state.discardsLeft = boss?.noDiscards
      ? 0
      : BASE_DISCARDS + getBonusDiscards(state.modifiers) + (boss?.extraDiscards ?? 0);
    const { hand, drawPile } = makeFreshRoundDeck(state.sortMode, getHandSize());
    state.hand = hand;
    state.drawPile = drawPile;
    state.discardPile = [];
    state.selectedIds.clear();
    state.shopOffers = [];
    state.shopSoldIds.clear();
    state.rerollCost = BASE_REROLL_COST;

    if (boss) showToast(t('Boss round: {name}', { name: t(boss.name) }));
    ctx.audio.playClick();
    syncStageHud();
    saveRun();
    renderAll();
  };

  const continueEndless = (): void => {
    state.endless = true;
    state.phase = 'shop';
    state.shopOffers = rollShopOffers(
      state.modifiers.map((m) => m.id),
      3
    );
    state.shopSoldIds.clear();
    state.rerollCost = BASE_REROLL_COST;
    ctx.audio.playLevelUp();
    syncStageHud();
    saveRun();
    renderAll();
  };

  const resetRun = (): void => {
    anim = null;
    loop.stop();
    ranksOpen = false;
    closeDeck();
    confirmOverlay.hidden = true;
    ctx.clearState();
    state = createFreshRun();
    syncStageHud();
    saveRun();
    renderAll();
  };

  const hasRunToLose = (): boolean =>
    state.phase !== 'gameover' &&
    (anim !== null ||
      state.phase !== 'play' ||
      state.round > 1 ||
      state.handsPlayed > 0 ||
      state.discardsLeft < BASE_DISCARDS);

  const requestRestart = (): void => {
    if (!confirmOverlay.hidden) return;
    if (!hasRunToLose()) {
      resetRun();
      return;
    }

    const modal = document.createElement('div');
    modal.className = 'arcade-modal';
    const h2 = document.createElement('h2');
    h2.textContent = t('Start a new run?');
    const p = document.createElement('p');
    p.textContent = t('Your current run (round {n}) will be lost. Its score so far still counts toward your best.', {
      n: state.round,
    });

    const keepBtn = document.createElement('button');
    keepBtn.type = 'button';
    keepBtn.className = 'arcade-btn arcade-btn-primary';
    keepBtn.textContent = t('Keep Playing');
    keepBtn.addEventListener('click', () => {
      ctx.audio.playClick();
      confirmOverlay.hidden = true;
    });

    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'arcade-btn arcade-btn-danger';
    newBtn.textContent = t('New Run');
    newBtn.addEventListener('click', () => {
      ctx.audio.playClick();
      const score = state.totalRunScore + (anim?.breakdown.total ?? 0);
      if (score > 0) ctx.submitScore(score);
      resetRun();
    });

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';
    actions.append(keepBtn, newBtn);
    modal.append(h2, p, actions);
    confirmOverlay.replaceChildren(modal);
    confirmOverlay.hidden = false;
  };

  // ============================================================================
  // Rendering
  // ============================================================================

  let liveBarFillEl: HTMLElement | null = null;
  let liveBarNumsEl: HTMLElement | null = null;

  const updateRoundBarLive = (scoreVal: number): void => {
    const target = getRoundTarget(state.round);
    const pct = Math.min(100, (scoreVal / target) * 100);
    if (liveBarFillEl) {
      liveBarFillEl.style.width = `${pct.toFixed(1)}%`;
      liveBarFillEl.classList.toggle('ph-is-cleared', scoreVal >= target);
    }
    if (liveBarNumsEl) {
      liveBarNumsEl.innerHTML = `${formatNum(scoreVal)} <span>/ ${formatNum(target)}</span>`;
    }
  };

  const buildBossStrip = (boss: BossDef, tagText: string, hit = false): HTMLElement => {
    const strip = document.createElement('div');
    strip.className = `ph-boss${hit ? ' ph-is-hit' : ''}`;
    const tag = document.createElement('span');
    tag.className = 'ph-boss-tag';
    tag.textContent = tagText;
    const text = document.createElement('span');
    text.className = 'ph-boss-text';
    const name = document.createElement('strong');
    name.textContent = `${t(boss.name)}:`;
    text.append(name, ` ${t(boss.rule)}`);
    strip.append(tag, text);
    return strip;
  };

  const renderRoundPanel = (preview: ScoreBreakdown | null): void => {
    const target = getRoundTarget(state.round);
    const displayedRoundScore = anim ? anim.prevRoundScore : state.roundScore;
    const pct = Math.min(100, (displayedRoundScore / target) * 100);

    roundPanelEl.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'ph-round-head';

    const left = document.createElement('div');
    left.className = 'ph-round-left';

    const badge = document.createElement('span');
    badge.className = `ph-round-badge${state.endless ? ' ph-is-endless' : ''}`;
    badge.textContent = state.endless
      ? t('Endless R{n}', { n: state.round })
      : t('Round {n}', { n: `${state.round} / ${VICTORY_ROUND}` });

    const cred = document.createElement('span');
    cred.className = 'ph-credits-pill';
    cred.textContent = `$${state.credits}`;
    cred.title = t('Credits for the between-round shop');

    left.append(badge, cred);

    const ranksBtn = document.createElement('button');
    ranksBtn.type = 'button';
    ranksBtn.className = 'ph-ranks-btn';
    ranksBtn.innerHTML = `${ranksIconSvg()}<span data-short="${t('Ranks')}">${t('Hand Ranks')}</span>`;
    ranksBtn.title = t('View all 10 hand ranks & deck rules');
    ranksBtn.addEventListener('click', () => {
      ranksBtn.blur();
      ranksOpen = !ranksOpen;
      ctx.audio.playClick();
      renderRanksModal();
    });

    head.append(left, ranksBtn);

    const targetRow = document.createElement('div');
    targetRow.className = 'ph-target-row';
    const targetLabel = document.createElement('span');
    targetLabel.className = 'ph-target-label';
    targetLabel.textContent = t('Round Target');
    const targetNums = document.createElement('span');
    targetNums.className = 'ph-target-nums';
    targetNums.innerHTML = `${formatNum(displayedRoundScore)} <span>/ ${formatNum(target)}</span>`;
    liveBarNumsEl = targetNums;
    targetRow.append(targetLabel, targetNums);

    const barTrack = document.createElement('div');
    barTrack.className = 'ph-bar-track';
    const barFill = document.createElement('div');
    barFill.className = `ph-bar-fill${displayedRoundScore >= target ? ' ph-is-cleared' : ''}`;
    barFill.style.width = `${pct.toFixed(1)}%`;
    liveBarFillEl = barFill;
    barTrack.append(barFill);

    const statsRow = document.createElement('div');
    statsRow.className = 'ph-stats-row';

    const handsChip = document.createElement('span');
    handsChip.className = `ph-stat-chip${state.handsLeft <= 1 ? ' ph-is-low' : ''}`;
    handsChip.innerHTML = `<span class="ph-stat-dot"></span>${t('Hands')} <strong>${state.handsLeft}</strong>`;

    const discardsChip = document.createElement('span');
    discardsChip.className = `ph-stat-chip${state.discardsLeft === 0 ? ' ph-is-low' : ''}`;
    discardsChip.innerHTML = `<span class="ph-stat-dot ph-dot-discard"></span>${t('Discards')} <strong>${state.discardsLeft}</strong>`;

    const deckBtn = document.createElement('button');
    deckBtn.type = 'button';
    deckBtn.className = 'ph-stat-chip ph-deck-btn';
    const deckCount = state.phase === 'shop' ? 36 : state.drawPile.length;
    deckBtn.innerHTML = `<span class="ph-stat-dot ph-dot-deck"></span>${t('Deck')} <strong>${deckCount}/36</strong>`;
    deckBtn.title = t('See which cards are left');
    deckBtn.disabled = Boolean(anim);
    deckBtn.addEventListener('click', () => {
      deckBtn.blur();
      openDeck();
    });

    statsRow.append(handsChip, discardsChip, deckBtn);
    roundPanelEl.append(head, targetRow, barTrack, statsRow);

    const boss = activeBoss();
    if (boss) {
      const hit = anim ? anim.breakdown.bossHit : Boolean(preview?.bossHit);
      roundPanelEl.append(buildBossStrip(boss, t('Boss'), hit));
    }
  };

  const renderModifiersPanel = (preview: ScoreBreakdown | null): void => {
    modsPanelEl.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'ph-mods-head';
    const title = document.createElement('span');
    title.className = 'ph-mods-title';
    title.textContent = t('Rule Modifiers ({n})', { n: `${state.modifiers.length} / ${MAX_MODIFIER_SLOTS}` });
    const hint = document.createElement('span');
    hint.className = 'ph-mods-hint';
    hint.textContent =
      state.modifiers.length > 0
        ? t('Triggers left-to-right · Sell refunds half, rounded down')
        : t('Buy synergies in the Shop after Round 1');
    head.append(title, hint);

    const grid = document.createElement('div');
    grid.className = 'ph-mods-grid';

    const previewHits = new Set(preview?.triggeredModifierIds ?? []);

    for (let i = 0; i < MAX_MODIFIER_SLOTS; i++) {
      const mod = state.modifiers[i];
      const slot = document.createElement('div');

      if (!mod) {
        slot.className = 'ph-mod-slot ph-is-empty';
        slot.textContent = t('Slot {n}', { n: i + 1 });
        grid.append(slot);
        continue;
      }

      const isPulsing = anim !== null && anim.activeModId === mod.id;
      const isPreviewHit = !anim && previewHits.has(mod.id);

      slot.className = `ph-mod-slot ph-is-filled${isPulsing ? ' ph-is-pulsing' : ''}${
        isPreviewHit ? ' ph-is-preview-hit' : ''
      }`;
      slot.style.setProperty('--ph-mod-color', `var(--ph-c${mod.accentIndex})`);
      slot.style.setProperty('--ph-mod-soft', `var(--ph-c${mod.accentIndex}-soft)`);
      slot.title = `${t(mod.name)} (${t(mod.rarity)}): ${t(mod.description)}`;
      slot.addEventListener('click', () => openModifier(mod));

      const top = document.createElement('div');
      top.className = 'ph-mod-top';

      const icon = document.createElement('span');
      icon.className = 'ph-mod-icon';
      icon.innerHTML = modifierIconSvg(mod.iconKind);

      const name = document.createElement('span');
      name.className = 'ph-mod-name';
      name.textContent = t(mod.name);

      top.append(icon, name);

      const bottom = document.createElement('div');
      bottom.className = 'ph-mod-bottom';

      const tag = document.createElement('span');
      tag.className = 'ph-mod-tag';
      tag.textContent = t(mod.shortTag);

      const sellBtn = document.createElement('button');
      sellBtn.type = 'button';
      sellBtn.className = 'ph-mod-sell';
      const refund = getModifierSellValue(mod);
      sellBtn.textContent = `+$${refund}`;
      sellBtn.title = t('Sell {name} for ${n}', { name: t(mod.name), n: refund });
      sellBtn.disabled = Boolean(anim) || state.phase === 'victory' || state.phase === 'gameover';
      sellBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        sellBtn.blur();
        sellModifier(mod.id);
      });

      bottom.append(tag, sellBtn);
      slot.append(top, bottom);

      if (isPulsing && anim?.activeBadgeText) {
        const pop = document.createElement('span');
        pop.className = 'ph-mod-pop';
        pop.textContent = anim.activeBadgeText;
        slot.append(pop);
      }

      grid.append(slot);
    }

    modsPanelEl.append(head, grid);
  };

  const buildCardElement = (
    card: Card,
    opts: {
      index?: number;
      selected?: boolean;
      dimmed?: boolean;
      stage?: boolean;
      unscored?: boolean;
      muted?: boolean;
      popping?: boolean;
      tiltDeg?: number;
    }
  ): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ph-card';
    if (opts.selected) btn.classList.add('ph-is-selected');
    if (opts.dimmed) btn.classList.add('ph-is-dimmed');
    if (opts.stage) btn.classList.add('ph-is-stage');
    if (opts.unscored) btn.classList.add('ph-is-unscored');
    if (opts.muted) btn.classList.add('ph-is-muted');
    if (opts.popping) btn.classList.add('ph-is-popping');

    const cIdx = card.colorIndex;
    const cVar = `var(--ph-c${cIdx})`;
    const sVar = `var(--ph-c${cIdx}-soft)`;
    btn.style.setProperty('--ph-card-color', cVar);
    btn.style.setProperty('--ph-card-soft', sVar);
    btn.style.setProperty('--ph-card-frame', `var(--ph-c${cIdx}-frame)`);
    btn.style.setProperty('--ph-card-sheen', `var(--ph-c${cIdx}-sheen)`);
    btn.style.setProperty('--ph-card-sheen-strong', `var(--ph-c${cIdx}-sheen-strong)`);
    if (opts.tiltDeg !== undefined) {
      btn.style.setProperty('--ph-tilt', `${opts.tiltDeg.toFixed(1)}deg`);
    }

    const label = t('{color} {shape} {n}', {
      color: t(COLOR_LABELS[cIdx]),
      shape: t(SHAPE_LABELS[card.shape]),
      n: card.value,
    });
    btn.setAttribute('aria-label', label);
    btn.title = label;

    // Top corner: stacked value + mini shape pip on left, hotkey pill on right
    const corner = document.createElement('div');
    corner.className = 'ph-card-corner';

    const topPip = document.createElement('div');
    topPip.className = 'ph-pip-stack';
    const valEl = document.createElement('span');
    valEl.className = 'ph-card-val';
    valEl.textContent = String(card.value);
    const miniTop = document.createElement('span');
    miniTop.className = 'ph-card-mini';
    miniTop.innerHTML = shapeSvg(card.shape, cVar, sVar, true);
    topPip.append(valEl, miniTop);

    corner.append(topPip);
    if (opts.index !== undefined) {
      const keyBadge = document.createElement('span');
      keyBadge.className = 'ph-card-key';
      keyBadge.textContent = String(opts.index + 1);
      corner.append(keyBadge);
    }

    // Center: double-framed intricate geometric emblem
    const center = document.createElement('div');
    center.className = 'ph-card-center';
    center.innerHTML = shapeSvg(card.shape, cVar, sVar, false);

    // Bottom corner: mirrored value + mini shape pip on right, subtle suit dot on left
    const foot = document.createElement('div');
    foot.className = 'ph-card-foot';

    const suitDot = document.createElement('span');
    suitDot.className = 'ph-card-suit-dot';

    const botPip = document.createElement('div');
    botPip.className = 'ph-pip-stack ph-pip-bottom';
    const valSm = document.createElement('span');
    valSm.className = 'ph-card-val-sm';
    valSm.textContent = String(card.value);
    const miniBot = document.createElement('span');
    miniBot.className = 'ph-card-mini';
    miniBot.innerHTML = shapeSvg(card.shape, cVar, sVar, true);
    botPip.append(valSm, miniBot);

    foot.append(suitDot, botPip);

    btn.append(corner, center, foot);
    return btn;
  };

  const renderPlayArena = (preview: ScoreBreakdown | null): void => {
    arenaEl.innerHTML = '';

    const target = getRoundTarget(state.round);
    const mutedShape = activeBoss()?.mutedShape;
    const engine = document.createElement('section');

    if (anim) {
      const totalDisplay =
        anim.phase === 'rollup'
          ? anim.breakdown.total
          : Math.round(anim.displayedChips * anim.displayedMult);
      const willClear = anim.prevRoundScore + totalDisplay >= target;
      const popChips = anim.popTarget === 'chips' || anim.popTarget === 'both';
      const popMult = anim.popTarget === 'mult' || anim.popTarget === 'both';
      const popTotal = anim.popTarget === 'total';

      engine.className = 'ph-engine ph-is-scoring';
      engine.innerHTML = `
        <div class="ph-engine-head">
          <div class="ph-rank-pill">
            <span class="ph-rank-badge">${t(anim.breakdown.evaluation.rank.name)}</span>
            <span class="ph-rank-meta">${t('Base {n}', { n: `${anim.breakdown.baseChips} × ${anim.breakdown.baseMult}` })}</span>
          </div>
          ${
            anim.breakdown.steps[anim.stepIndex]?.multFactor === 0.5
              ? `<span class="ph-half-tag">${t('Half score')}</span>`
              : willClear
              ? `<span class="ph-clear-tag">${t('Target Met')}</span>`
              : ''
          }
        </div>
        <div class="ph-eq-row">
          <div class="ph-counter-box ph-box-chips${popChips ? ' ph-is-popping' : ''}">
            <span class="ph-counter-label">${t('Chips')}</span>
            <span class="ph-counter-val">${formatNum(anim.displayedChips)}</span>
          </div>
          <span class="ph-eq-sym">×</span>
          <div class="ph-counter-box ph-box-mult${popMult ? ' ph-is-popping' : ''}">
            <span class="ph-counter-label">${t('Mult')}</span>
            <span class="ph-counter-val">${formatMult(anim.displayedMult)}</span>
          </div>
          <span class="ph-eq-sym">=</span>
          <div class="ph-counter-box ph-box-total${
            anim.phase === 'rollup' ? ' ph-is-burst' : ''
          }${popTotal ? ' ph-is-popping' : ''}">
            <span class="ph-counter-label">${t('Hand Score')}</span>
            <span class="ph-counter-val">${formatNum(totalDisplay)}</span>
          </div>
        </div>
      `;
      arenaEl.append(engine);

      const stageRow = document.createElement('div');
      stageRow.className = 'ph-score-stage';
      const scoredSet = new Set(anim.breakdown.evaluation.scoredCards.map((c) => c.id));

      for (const card of anim.playedCards) {
        const wrap = document.createElement('div');
        wrap.className = 'ph-stage-card-wrap';

        const isPopping = anim.activeCardId === card.id;
        const cardEl = buildCardElement(card, {
          stage: true,
          unscored: !scoredSet.has(card.id),
          muted: card.shape === mutedShape,
          popping: isPopping,
        });
        cardEl.disabled = true;
        wrap.append(cardEl);

        if (isPopping && anim.activeBadgeText) {
          const badge = document.createElement('span');
          badge.className = `ph-float-badge${
            anim.activeBadgeKind === 'mult'
              ? ' ph-badge-mult'
              : anim.activeBadgeKind === 'echo'
              ? ' ph-badge-echo'
              : ''
          }`;
          badge.textContent = anim.activeBadgeText;
          wrap.append(badge);
        }

        stageRow.append(wrap);
      }
      arenaEl.append(stageRow);
      return;
    }

    if (preview) {
      const willClear = state.roundScore + preview.total >= target;
      const scoredCount = preview.evaluation.scoredCards.length;
      const playedCount = state.selectedIds.size;

      engine.className = 'ph-engine ph-is-active';
      engine.innerHTML = `
        <div class="ph-engine-head">
          <div class="ph-rank-pill">
            <span class="ph-rank-badge">${t(preview.evaluation.rank.name)}</span>
            <span class="ph-rank-meta">${t('Base {n}', { n: `${preview.baseChips} × ${preview.baseMult}` })} · ${t('{n} scoring', { n: `${scoredCount}/${playedCount}` })}</span>
          </div>
          ${willClear ? `<span class="ph-clear-tag">${t('Clears Round')}</span>` : ''}
        </div>
        <div class="ph-eq-row">
          <div class="ph-counter-box ph-box-chips">
            <span class="ph-counter-label">${t('Chips')}</span>
            <span class="ph-counter-val">${formatNum(preview.finalChips)}</span>
          </div>
          <span class="ph-eq-sym">×</span>
          <div class="ph-counter-box ph-box-mult">
            <span class="ph-counter-label">${t('Mult')}</span>
            <span class="ph-counter-val">${formatMult(preview.finalMult)}</span>
          </div>
          <span class="ph-eq-sym">=</span>
          <div class="ph-counter-box ph-box-total${willClear ? ' ph-is-burst' : ''}">
            <span class="ph-counter-label">${t('Projected')}</span>
            <span class="ph-counter-val">${formatNum(preview.total)}</span>
          </div>
        </div>
      `;

      const synergyStrip = document.createElement('div');
      synergyStrip.className = 'ph-synergy-strip';

      const boss = activeBoss();
      if (boss && preview.bossHit) {
        const tag = document.createElement('span');
        tag.className = 'ph-half-tag';
        tag.textContent = `${t(boss.name)} · ${t(mutedShape ? 'no chips' : 'half score')}`;
        synergyStrip.append(tag);
      }

      if (preview.triggeredModifierIds.length > 0) {
        for (const modId of preview.triggeredModifierIds) {
          const mod = getModifierById(modId);
          if (!mod) continue;
          const tag = document.createElement('span');
          tag.className = 'ph-synergy-pill ph-is-lit';
          tag.style.setProperty('--ph-mod-color', `var(--ph-c${mod.accentIndex})`);
          tag.style.setProperty('--ph-mod-soft', `var(--ph-c${mod.accentIndex}-soft)`);
          tag.textContent = `${t(mod.name)} · ${t(mod.shortTag)}`;
          synergyStrip.append(tag);
        }
      } else if (!preview.bossHit) {
        const note = document.createElement('span');
        note.className = 'ph-synergy-pill';
        note.textContent =
          state.modifiers.length > 0
            ? t('No modifier triggers on this selection')
            : isTouch()
            ? t('Play Hand to score')
            : t('Press Enter or Play Hand to score');
        synergyStrip.append(note);
      }

      engine.append(synergyStrip);
      arenaEl.append(engine);
      return;
    }

    // Idle Score Engine centerpiece (cohesive, zero middle void)
    const needed = Math.max(0, target - state.roundScore);
    engine.className = 'ph-engine ph-is-idle';
    engine.innerHTML = `
      <div class="ph-engine-head">
        <div class="ph-rank-pill">
          <span class="ph-rank-badge">${t('Score Engine')}</span>
          <span class="ph-rank-meta">${t('{n} chips needed to clear', { n: formatNum(needed) })}</span>
        </div>
        <span class="ph-rank-meta">${t('Select 1–5 cards')}</span>
      </div>
      <div class="ph-eq-row">
        <div class="ph-counter-box ph-box-chips">
          <span class="ph-counter-label">${t('Chips')}</span>
          <span class="ph-counter-val">0</span>
        </div>
        <span class="ph-eq-sym">×</span>
        <div class="ph-counter-box ph-box-mult">
          <span class="ph-counter-label">${t('Mult')}</span>
          <span class="ph-counter-val">0</span>
        </div>
        <span class="ph-eq-sym">=</span>
        <div class="ph-counter-box ph-box-total">
          <span class="ph-counter-label">${t('Projected')}</span>
          <span class="ph-counter-val">0</span>
        </div>
      </div>
      <div class="ph-idle-rail">
        <span class="ph-idle-suits">
          ${shapeSvg('circle', 'var(--ph-c0)', 'var(--ph-c0-soft)', true)}
          ${shapeSvg('triangle', 'var(--ph-c1)', 'var(--ph-c1-soft)', true)}
          ${shapeSvg('square', 'var(--ph-c2)', 'var(--ph-c2-soft)', true)}
          ${shapeSvg('diamond', 'var(--ph-c3)', 'var(--ph-c3-soft)', true)}
          <span>${t('Match Shapes, Colors, Pairs, or Straights')}</span>
        </span>
        <span class="ph-idle-keys">
          <span class="ph-idle-key-pair"><kbd class="arcade-kbd">1–8</kbd> ${t('Toggle')}</span>
          <span class="ph-idle-key-pair"><kbd class="arcade-kbd">Enter</kbd> ${t('Play')}</span>
          <span class="ph-idle-key-pair"><kbd class="arcade-kbd">D</kbd> ${t('Discard')}</span>
          <span class="ph-idle-key-pair"><kbd class="arcade-kbd">V</kbd> ${t('Deck')}</span>
        </span>
      </div>
    `;
    arenaEl.append(engine);
  };

  const renderShopArena = (): void => {
    arenaEl.innerHTML = '';

    const shop = document.createElement('div');
    shop.className = 'ph-shop';

    const header = document.createElement('div');
    header.className = 'ph-shop-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'ph-shop-title-wrap';
    const title = document.createElement('h2');
    title.className = 'ph-shop-title';
    title.textContent = t('Modifier Shop — Round {n} Cleared', { n: state.round });
    const sub = document.createElement('div');
    sub.className = 'ph-shop-sub';
    const nextTarget = t('Next Target: {n}', { n: formatNum(getRoundTarget(state.round + 1)) });
    if (state.lastRewardSummary) {
      const earned = document.createElement('strong');
      earned.textContent = state.lastRewardSummary;
      sub.append(`${t('Earned')} `, earned, ` · ${nextTarget}`);
    } else {
      sub.textContent = nextTarget;
    }
    titleWrap.append(title, sub);

    const controls = document.createElement('div');
    controls.className = 'ph-shop-controls';

    const rerollBtn = document.createElement('button');
    rerollBtn.type = 'button';
    rerollBtn.className = 'arcade-btn';
    rerollBtn.textContent = t('Reroll · ${n}', { n: state.rerollCost });
    rerollBtn.disabled = state.credits < state.rerollCost;
    rerollBtn.addEventListener('click', () => {
      rerollBtn.blur();
      rerollShop();
    });

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'arcade-btn arcade-btn-primary';
    nextBtn.textContent = t('Start Round {n} →', { n: state.round + 1 });
    nextBtn.addEventListener('click', () => {
      nextBtn.blur();
      startNextRound();
    });

    controls.append(rerollBtn, nextBtn);
    header.append(titleWrap, controls);

    const bossRound = getNextBossRound(state.round + 1);
    const bossStrip = state.boss
      ? [
          buildBossStrip(
            state.boss,
            bossRound === state.round + 1 ? t('Next round: boss') : t('Boss in round {n}', { n: bossRound })
          ),
        ]
      : [];

    const grid = document.createElement('div');
    grid.className = 'ph-shop-grid';

    const slotsFull = state.modifiers.length >= MAX_MODIFIER_SLOTS;

    for (const mod of state.shopOffers) {
      const sold = state.shopSoldIds.has(mod.id);
      const card = document.createElement('div');
      card.className = `ph-shop-card${sold ? ' ph-is-sold' : ''}`;
      card.style.setProperty('--ph-mod-color', `var(--ph-c${mod.accentIndex})`);
      card.style.setProperty('--ph-mod-soft', `var(--ph-c${mod.accentIndex}-soft)`);

      const top = document.createElement('div');
      top.className = 'ph-shop-card-top';

      const icon = document.createElement('span');
      icon.className = 'ph-shop-icon';
      icon.innerHTML = modifierIconSvg(mod.iconKind);

      const badges = document.createElement('div');
      badges.className = 'ph-shop-badges';

      const cat = document.createElement('span');
      cat.className = 'ph-cat-pill';
      cat.textContent = t(getModifierCategory(mod));

      const rarity = document.createElement('span');
      rarity.className = `ph-rarity-pill ph-rarity-${mod.rarity}`;
      rarity.textContent = t(mod.rarity);

      badges.append(cat, rarity);
      top.append(icon, badges);

      const name = document.createElement('h3');
      name.className = 'ph-shop-card-name';
      name.textContent = t(mod.name);

      const desc = document.createElement('p');
      desc.className = 'ph-shop-card-desc';
      desc.textContent = t(mod.description);

      const buyBtn = document.createElement('button');
      buyBtn.type = 'button';
      buyBtn.className = 'arcade-btn arcade-btn-primary';
      if (sold) {
        buyBtn.textContent = t('Purchased');
        buyBtn.disabled = true;
      } else if (slotsFull) {
        buyBtn.textContent = t('Slots Full (Sell Above)');
        buyBtn.disabled = true;
      } else {
        buyBtn.textContent = t('Buy · ${n}', { n: mod.cost });
        buyBtn.disabled = state.credits < mod.cost;
      }
      buyBtn.addEventListener('click', () => {
        buyBtn.blur();
        buyModifier(mod.id);
      });

      card.append(top, name, desc, buyBtn);
      grid.append(card);
    }

    const footer = document.createElement('div');
    footer.className = 'ph-shop-footer';
    footer.innerHTML = `<span>${t('36-Card Latin Deck resets & shuffles each round')}</span><span>${t('Credits available:')} <strong>$${state.credits}</strong></span>`;

    shop.append(header, ...bossStrip, grid, footer);
    arenaEl.append(shop);
  };

  const renderDock = (preview: ScoreBreakdown | null): void => {
    const showDock = state.phase === 'play';
    dockEl.hidden = !showDock;
    if (!showDock) return;

    dockEl.innerHTML = '';

    const toolbar = document.createElement('div');
    toolbar.className = 'ph-toolbar';

    const sortGroup = document.createElement('div');
    sortGroup.className = 'ph-sort-group';
    const sortLabel = document.createElement('span');
    sortLabel.className = 'ph-sort-label';
    sortLabel.textContent = t('Sort');
    sortGroup.append(sortLabel);

    const modes: { id: SortMode; label: string }[] = [
      { id: 'value', label: t('Value') },
      { id: 'shape', label: t('Shape') },
      { id: 'color', label: t('Color') },
    ];
    for (const m of modes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ph-sort-btn${state.sortMode === m.id ? ' ph-is-active' : ''}`;
      btn.textContent = m.label;
      btn.disabled = Boolean(anim);
      btn.addEventListener('click', () => {
        btn.blur();
        setSortMode(m.id);
      });
      sortGroup.append(btn);
    }

    const selInfo = document.createElement('div');
    selInfo.className = 'ph-sel-info';
    const selCount = state.selectedIds.size;
    const selText = document.createElement('span');
    selText.textContent = t('{n} selected', { n: `${selCount} / ${MAX_PLAY_CARDS}` });
    selInfo.append(selText);
    if (selCount > 0 && !anim) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'ph-clear-btn';
      clearBtn.textContent = t('Clear');
      clearBtn.addEventListener('click', () => {
        clearBtn.blur();
        clearSelection();
      });
      selInfo.append(clearBtn);
    }

    const actions = document.createElement('div');
    actions.className = 'ph-actions';

    const discardBtn = document.createElement('button');
    discardBtn.type = 'button';
    discardBtn.className = 'arcade-btn';
    discardBtn.innerHTML = `${t('Discard ({n})', { n: state.discardsLeft })} <kbd class="arcade-kbd">D</kbd>`;
    discardBtn.disabled = Boolean(anim) || selCount === 0 || state.discardsLeft <= 0;
    discardBtn.addEventListener('click', () => {
      discardBtn.blur();
      discardSelectedCards();
    });

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'arcade-btn arcade-btn-primary';
    playBtn.innerHTML = `${t('Play Hand')} <kbd class="arcade-kbd">Enter</kbd>`;
    playBtn.disabled = Boolean(anim) || selCount === 0 || state.handsLeft <= 0;
    playBtn.addEventListener('click', () => {
      playBtn.blur();
      playSelectedHand();
    });

    actions.append(discardBtn, playBtn);
    toolbar.append(sortGroup, selInfo, actions);

    // 8-card hand row with "SCORING" indicator pills beneath contributing cards
    const handRow = document.createElement('div');
    handRow.className = 'ph-hand';

    const playedAnimSet = anim ? new Set(anim.playedCards.map((c) => c.id)) : null;
    const previewScoredSet = preview
      ? new Set(preview.evaluation.scoredCards.map((c) => c.id))
      : null;
    const mutedShape = activeBoss()?.mutedShape;
    const atMax = selCount >= MAX_PLAY_CARDS;
    const mid = (state.hand.length - 1) / 2;

    state.hand.forEach((card, idx) => {
      if (playedAnimSet?.has(card.id)) {
        return;
      }
      const isSelected = state.selectedIds.has(card.id);
      const isScoring = !anim && Boolean(previewScoredSet?.has(card.id));
      const tiltDeg = (idx - mid) * 1.15;

      const slot = document.createElement('div');
      slot.className = 'ph-card-slot';

      const cardEl = buildCardElement(card, {
        index: idx,
        selected: isSelected,
        dimmed: !anim && atMax && !isSelected,
        muted: card.shape === mutedShape,
        tiltDeg,
      });
      cardEl.disabled = Boolean(anim);
      cardEl.addEventListener('click', () => {
        cardEl.blur();
        toggleCardSelection(card.id);
      });
      slot.append(cardEl);

      if (isScoring) {
        const pill = document.createElement('span');
        pill.className = 'ph-scoring-pill';
        pill.style.setProperty('--ph-card-color', `var(--ph-c${card.colorIndex})`);
        pill.textContent = card.shape === mutedShape ? t('NO CHIPS') : t('SCORING');
        slot.append(pill);
      }

      handRow.append(slot);
    });

    dockEl.append(toolbar, handRow);
  };

  const renderRanksModal = (): void => {
    ranksOverlay.hidden = !ranksOpen;
    if (!ranksOpen) return;

    ranksOverlay.innerHTML = '';
    const modal = document.createElement('div');
    modal.className = 'arcade-modal ph-ranks-modal';

    const head = document.createElement('div');
    head.className = 'ph-ranks-modal-head';
    const h3 = document.createElement('h3');
    h3.textContent = t('Hand Ranks Guide');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'arcade-btn arcade-btn-sm';
    closeBtn.textContent = t('Close');
    closeBtn.addEventListener('click', () => {
      closeBtn.blur();
      ranksOpen = false;
      ctx.audio.playClick();
      renderRanksModal();
    });
    head.append(h3, closeBtn);

    const list = document.createElement('div');
    list.className = 'ph-ranks-list';

    const boss = activeBoss();
    for (const rank of HAND_RANKS) {
      const isHalved = boss?.id === 'no-repeats' && state.ranksPlayed.includes(rank.id);
      const row = document.createElement('div');
      row.className = 'ph-rank-row';
      row.innerHTML = `
        <span class="ph-rank-row-name">${t(rank.name)}</span>
        <span class="ph-rank-row-desc">${t(rank.description)}</span>
        <span class="ph-rank-row-val">${rank.baseChips} × ${rank.baseMult}${
          isHalved ? ` · ${t('half')}` : ''
        }</span>
      `;
      list.append(row);
    }

    const note = document.createElement('p');
    note.className = 'ph-deck-note';
    note.textContent =
      t('36-Card Latin Deck: 4 Shapes × Values 1–9 · Exactly 9 per Shape, 9 per Color, 4 per Value. Each scoring card adds its face value to Chips before Modifiers trigger.');

    modal.append(head, list, note);
    ranksOverlay.append(modal);
  };

  ranksOverlay.addEventListener('click', (e) => {
    if (e.target === ranksOverlay) {
      ranksOpen = false;
      ctx.audio.playClick();
      renderRanksModal();
    }
  });

  const closeDeck = (): void => {
    deckOverlay.hidden = true;
    for (const el of [topEl, arenaEl, dockEl]) el.inert = false;
  };

  const openDeck = (): void => {
    if (anim || isCovered() || shellPaused || (state.phase !== 'play' && state.phase !== 'shop')) return;
    const inShop = state.phase === 'shop';
    const places = inShop
      ? getCardPlaces(createDeck(), [])
      : getCardPlaces(state.drawPile, state.hand);
    const placeLabels: Record<CardPlace, string> = {
      deck: t('In deck'),
      hand: t('In hand'),
      gone: t('Used'),
    };
    const cards = createDeck();
    const inDeck = cards.filter((c) => places.get(c.id) === 'deck');

    const modal = document.createElement('div');
    modal.className = 'arcade-modal ph-deck-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', t('Your deck'));

    const head = document.createElement('div');
    head.className = 'ph-ranks-modal-head';
    const h3 = document.createElement('h3');
    h3.textContent = t('Your deck');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'arcade-btn arcade-btn-sm';
    closeBtn.textContent = t('Close');
    closeBtn.addEventListener('click', () => {
      ctx.audio.playClick();
      closeDeck();
    });
    head.append(h3, closeBtn);

    const grid = document.createElement('div');
    grid.className = 'ph-deck-grid';
    for (const shape of SHAPES) {
      const icon = document.createElement('span');
      icon.className = 'ph-deck-shape';
      icon.title = t(SHAPE_LABELS[shape]);
      icon.innerHTML = shapeSvg(shape, 'var(--ink-muted)', 'transparent', true);
      grid.append(icon);
      for (const value of DECK_VALUES) {
        const card = getCardById(`${shape}-${value}`)!;
        const place = places.get(card.id)!;
        const cell = document.createElement('span');
        cell.className = `ph-deck-cell ph-in-${place}`;
        cell.style.setProperty('--ph-card-color', `var(--ph-c${card.colorIndex})`);
        cell.style.setProperty('--ph-card-soft', `var(--ph-c${card.colorIndex}-soft)`);
        cell.textContent = String(value);
        cell.setAttribute('role', 'img');
        cell.setAttribute(
          'aria-label',
          `${t('{color} {shape} {n}', {
            color: t(COLOR_LABELS[card.colorIndex]),
            shape: t(SHAPE_LABELS[shape]),
            n: value,
          })}: ${placeLabels[place]}`
        );
        grid.append(cell);
      }
      const left = document.createElement('strong');
      left.className = 'ph-deck-left';
      left.textContent = String(inDeck.filter((c) => c.shape === shape).length);
      left.title = t('{shape}: left in the deck', { shape: t(SHAPE_LABELS[shape]) });
      grid.append(left);
    }

    const colors = document.createElement('div');
    colors.className = 'ph-deck-colors';
    colors.innerHTML = COLOR_LABELS.map((label, i) => {
      const count = inDeck.filter((c) => c.colorIndex === i).length;
      return `<span style="color: var(--ph-c${i})">${t(label)} <strong>${count}</strong></span>`;
    }).join('');

    modal.append(head, grid, colors);
    if (inShop) {
      const note = document.createElement('p');
      note.className = 'ph-deck-note';
      note.textContent = t('Every round starts with all 36 cards, freshly shuffled.');
      modal.append(note);
    } else {
      const legend = document.createElement('div');
      legend.className = 'ph-deck-legend';
      for (const place of ['deck', 'hand', 'gone'] as const) {
        const count = cards.filter((c) => places.get(c.id) === place).length;
        const item = document.createElement('span');
        item.innerHTML = `<i class="ph-deck-cell ph-in-${place}"></i>${placeLabels[place]} <strong>${count}</strong>`;
        legend.append(item);
      }
      modal.append(legend);
    }

    deckOverlay.replaceChildren(modal);
    deckOverlay.hidden = false;
    // Tab must not reach the table underneath
    for (const el of [topEl, arenaEl, dockEl]) el.inert = true;
    ctx.audio.playClick();
  };

  deckOverlay.addEventListener('click', (e) => {
    if (e.target === deckOverlay) {
      ctx.audio.playClick();
      closeDeck();
    }
  });

  const renderEndModal = (): void => {
    const show = state.phase === 'victory' || state.phase === 'gameover';
    endOverlay.hidden = !show;
    if (!show) return;

    endOverlay.innerHTML = '';
    const modal = document.createElement('div');
    modal.className = 'arcade-modal';

    if (state.isNewBest) {
      const badge = document.createElement('div');
      badge.className = 'arcade-badge-best';
      badge.textContent = t('★ New Personal Best');
      modal.append(badge);
    }

    const h2 = document.createElement('h2');
    const p = document.createElement('p');

    if (state.phase === 'victory') {
      h2.textContent = t('Run Cleared!');
      p.textContent =
        t('You conquered all 8 rounds of the geometric circuit. Push your build further in Endless mode or start a fresh deck.');
    } else {
      h2.textContent = t('Out of Hands');
      const target = getRoundTarget(state.round);
      const reached = state.endless
        ? 'Reached {score} / {target} chips on Endless Round {n}.'
        : 'Reached {score} / {target} chips on Round {n}/8.';
      p.textContent = t(reached, {
        score: formatNum(state.roundScore),
        target: formatNum(target),
        n: state.round,
      });
    }

    const summary = document.createElement('div');
    summary.className = 'ph-summary-grid';
    summary.innerHTML = `
      <div class="ph-summary-stat">
        <span class="ph-summary-label">${t('Total Score')}</span>
        <span class="ph-summary-val">${formatNum(state.totalRunScore)}</span>
      </div>
      <div class="ph-summary-stat">
        <span class="ph-summary-label">${t('Round Reached')}</span>
        <span class="ph-summary-val">${
          state.endless ? t('Endless R{n}', { n: state.round }) : `${state.round} / ${VICTORY_ROUND}`
        }</span>
      </div>
      <div class="ph-summary-stat">
        <span class="ph-summary-label">${t('Hands Played')}</span>
        <span class="ph-summary-val">${state.handsPlayed}</span>
      </div>
      <div class="ph-summary-stat">
        <span class="ph-summary-label">${t('Modifiers')}</span>
        <span class="ph-summary-val">${state.modifiers.length} / ${MAX_MODIFIER_SLOTS}</span>
      </div>
    `;

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';

    if (state.phase === 'victory') {
      const endlessBtn = document.createElement('button');
      endlessBtn.type = 'button';
      endlessBtn.className = 'arcade-btn arcade-btn-primary';
      endlessBtn.textContent = t('Continue Endless →');
      endlessBtn.addEventListener('click', () => {
        endlessBtn.blur();
        continueEndless();
      });

      const newRunBtn = document.createElement('button');
      newRunBtn.type = 'button';
      newRunBtn.className = 'arcade-btn';
      newRunBtn.textContent = t('New Run');
      newRunBtn.addEventListener('click', () => {
        newRunBtn.blur();
        ctx.audio.playClick();
        resetRun();
      });

      actions.append(endlessBtn, newRunBtn);
    } else {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'arcade-btn arcade-btn-primary';
      retryBtn.textContent = t('New Run');
      retryBtn.addEventListener('click', () => {
        retryBtn.blur();
        ctx.audio.playClick();
        resetRun();
      });
      actions.append(retryBtn);
    }

    modal.append(h2, p, summary, actions);
    endOverlay.append(modal);
  };

  const renderAll = (): void => {
    const preview = state.phase === 'play' && !anim ? getPreviewBreakdown() : null;
    renderRoundPanel(preview);
    renderModifiersPanel(preview);
    if (state.phase === 'shop') {
      renderShopArena();
    } else {
      renderPlayArena(preview);
    }
    renderDock(preview);
    renderRanksModal();
    renderEndModal();
  };

  // Keyboard shortcuts: 1-8 toggle cards, Enter Play Hand, D Discard, V deck
  const onKeyDown = (e: KeyboardEvent): void => {
    if (disposed || shellPaused || anim) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isEditableElement(e.target)) return;
    if (e.code === 'KeyV' && !e.repeat) {
      if (deckOverlay.hidden) openDeck();
      else if (confirmOverlay.hidden) closeDeck();
      return;
    }
    if (isCovered() || state.phase !== 'play') return;

    if (e.key >= '1' && e.key <= '8' && !e.repeat) {
      const idx = Number(e.key) - 1;
      const card = state.hand[idx];
      if (card) {
        e.preventDefault();
        toggleCardSelection(card.id);
      }
      return;
    }

    if (e.code === 'Enter' && !e.repeat) {
      // A button reached with Tab gets its own press
      if (e.target instanceof HTMLButtonElement) return;
      if (state.selectedIds.size > 0 && state.handsLeft > 0) {
        e.preventDefault();
        playSelectedHand();
      }
      return;
    }

    if (e.code === 'KeyD' && !e.repeat) {
      if (state.selectedIds.size > 0 && state.discardsLeft > 0) {
        e.preventDefault();
        discardSelectedCards();
      }
    }
  };

  window.addEventListener('keydown', onKeyDown);

  syncStageHud();
  renderAll();

  return {
    pause() {
      shellPaused = true;
      loop.stop();
    },
    resume() {
      shellPaused = false;
      if (anim && !disposed) {
        loop.start();
      }
    },
    restart() {
      requestRestart();
    },
    onEscape() {
      if (!confirmOverlay.hidden) {
        confirmOverlay.hidden = true;
      } else if (!deckOverlay.hidden) {
        closeDeck();
      } else if (ranksOpen) {
        ranksOpen = false;
        renderRanksModal();
      } else {
        return false;
      }
      return true;
    },
    onThemeChange(palette: ThemePalette) {
      applyThemeVars(palette);
    },
    destroy() {
      disposed = true;
      loop.stop();
      window.removeEventListener('keydown', onKeyDown);
      if (toastTimer !== null) {
        window.clearTimeout(toastTimer);
        toastTimer = null;
      }
      ctx.container.replaceChildren();
    },
  };
}
