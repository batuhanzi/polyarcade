import './styles/main.css';
import { audio } from './core/audio';
import { getLang } from './core/i18n';
import { markNewsSeen } from './core/news';
import { getGameById, localizeGame } from './core/registry';
import { storage } from './core/storage';
import './core/theme';
import { mountCalculator } from './ui/calculator';
import { renderPortal } from './ui/portal';
import { mountStage, type StageHandle } from './ui/stage';

type Route = { view: 'portal' } | { view: 'play'; id: string };

const appRoot = document.getElementById('app');
if (!appRoot) {
  throw new Error('Missing #app root element');
}

const COVER_TITLE = 'CalcDesk — Online Calculator & Unit Tools';

// Keep tab title and address bar strictly neutral
document.title = COVER_TITLE;
try {
  if (window.location.hash) {
    window.history.replaceState(
      null,
      '',
      window.location.pathname + window.location.search
    );
  }
} catch {
  // Ignore history restrictions in sandboxed environments
}

// Two sibling layers: Arcade stays lazy-mounted & visibility:hidden while locked
const arcadeLayer = document.createElement('div');
arcadeLayer.id = 'arcade-layer';
arcadeLayer.className = 'arcade-layer is-stealth-locked';
arcadeLayer.inert = true;
arcadeLayer.setAttribute('aria-hidden', 'true');

const calcLayer = document.createElement('div');
calcLayer.id = 'calc-layer';
calcLayer.className = 'calc-overlay';
calcLayer.setAttribute('aria-hidden', 'false');

appRoot.replaceChildren(arcadeLayer, calcLayer);

let locked = true;
let arcadeMounted = false;
let currentRoute: Route = { view: 'portal' };
let teardownPortal: (() => void) | null = null;
let activeStageHandle: StageHandle | null = null;

function teardownCurrentView(): void {
  if (teardownPortal) {
    teardownPortal();
    teardownPortal = null;
  }
  if (activeStageHandle) {
    activeStageHandle.teardown();
    activeStageHandle = null;
  }
}

function navigate(next: Route): void {
  currentRoute = next;
  if (arcadeMounted) {
    renderRoute();
  }
}

function renderRoute(): void {
  teardownCurrentView();
  document.title = COVER_TITLE;
  // For capital letters (i becomes İ) and screen readers; the cover stays English
  arcadeLayer.lang = getLang();

  if (currentRoute.view === 'play') {
    const meta = getGameById(currentRoute.id);
    if (meta) {
      markNewsSeen(meta.id);
      activeStageHandle = mountStage(arcadeLayer, localizeGame(meta), {
        onBack: () => navigate({ view: 'portal' }),
        onSelectGame: (gameId) => navigate({ view: 'play', id: gameId }),
        onLock: lock,
        isLocked: () => locked,
      });
      return;
    }
    currentRoute = { view: 'portal' };
  }

  teardownPortal = renderPortal(arcadeLayer, {
    onLanguage: renderRoute,
    onPlay: (gameId) => navigate({ view: 'play', id: gameId }),
    onLock: lock,
    isLocked: () => locked,
  });
}

/**
 * While locked, the arcade behind the cover must not scroll the page or show a second scrollbar.
 * Hiding the overflow keeps the scroll position for the next unlock.
 */
function setPageScroll(allowed: boolean): void {
  document.documentElement.style.overflow = allowed ? '' : 'hidden';
}

function lock(): void {
  if (locked) return;
  locked = true;
  setPageScroll(false);

  const activeEl = document.activeElement;
  if (activeEl instanceof HTMLElement) {
    activeEl.blur();
  }

  calcHandle.reset();
  calcLayer.hidden = false;
  calcLayer.inert = false;
  calcLayer.setAttribute('aria-hidden', 'false');

  arcadeLayer.classList.add('is-stealth-locked');
  arcadeLayer.inert = true;
  arcadeLayer.setAttribute('aria-hidden', 'true');

  audio.setStealthSuppressed(true);
  activeStageHandle?.freezeForStealth();
  document.title = COVER_TITLE;
}

function unlock(): void {
  if (!locked) return;
  locked = false;
  setPageScroll(true);

  const activeEl = document.activeElement;
  if (activeEl instanceof HTMLElement) {
    activeEl.blur();
  }

  calcHandle.reset();
  calcLayer.hidden = true;
  calcLayer.inert = true;
  calcLayer.setAttribute('aria-hidden', 'true');

  arcadeLayer.classList.remove('is-stealth-locked');
  arcadeLayer.inert = false;
  arcadeLayer.setAttribute('aria-hidden', 'false');

  audio.setStealthSuppressed(false);
  document.title = COVER_TITLE;

  if (!arcadeMounted) {
    arcadeMounted = true;
    // The idle games were rebalanced in December 2026; older progress and bests do not fit
    storage.resetGamesOnce('idle-balance-2', ['node-flow', 'micro-ledger', 'orbit-miner']);
    // Every screen now shows the same arena; scores from before cannot be compared
    storage.resetGamesOnce('same-arena', ['ricochet-dash', 'orbit-swarm']);
    // Geo Merge pays small merges less and planned chains more; old scores are out of reach
    storage.resetGamesOnce('geo-merge-points', ['geo-merge']);
    renderRoute();
  } else {
    activeStageHandle?.syncViewport();
  }
}

setPageScroll(false);

const calcHandle = mountCalculator(calcLayer, {
  isLocked: () => locked,
  onUnlock: unlock,
});

// Auto-lock triggers (0ms instant cut)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    lock();
  }
});

window.addEventListener('blur', () => {
  lock();
});

// Capture-phase Alt+C shortcut (guarded against AltGr / modifiers / key repeat)
window.addEventListener(
  'keydown',
  (e) => {
    if (
      !locked &&
      e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.shiftKey &&
      !e.repeat &&
      e.code === 'KeyC'
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      lock();
    }
  },
  true
);
