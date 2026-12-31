import { audio } from '../core/audio';
import { openConfirm, openRules } from '../core/confirm';
import {
  CANONICAL_GENRES,
  formatGameScore,
  GAMES,
  localizeGame,
} from '../core/registry';
import { storage } from '../core/storage';
import { themeManager } from '../core/theme';
import { isTouch } from '../core/viewport';
import { getLang } from '../core/i18n';
import { t } from '../core/texts';
import { bestText } from './best';
import type { ControlHint, GameContext, GameInstance, GameMeta, PauseReason } from '../core/types';

export interface StageOptions {
  onBack: () => void;
  onSelectGame: (gameId: string) => void;
  onLock?: () => void;
  isLocked?: () => boolean;
}

export interface StageHandle {
  teardown: () => void;
  freezeForStealth: () => void;
  syncViewport: () => void;
}

type PopoverKind = 'none' | 'switcher' | 'controls' | 'more';

let activeMountToken = 0;

const ICON_BACK = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>`;
const ICON_CARET = `<svg class="stage-switcher-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`;
const ICON_HELP = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5 .8c0 1.8-2.5 2.2-2.5 3.6"/><circle cx="12" cy="17.2" r="0.8" fill="currentColor"/></svg>`;
const ICON_MORE = `<svg class="icon-svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>`;
const ICON_RESTART = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`;
const ICON_PAUSE = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>`;
const ICON_PLAY = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="7 5 19 12 7 19 7 5"/></svg>`;
const ICON_SOUND_OFF = `<svg class="icon-svg icon-sound" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>`;
const ICON_SOUND_ON = `<svg class="icon-svg icon-sound is-unmuted" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path class="sound-wave sound-wave-1" d="M15.5 8.5a5 5 0 0 1 0 7"/><path class="sound-wave sound-wave-2" d="M19 5a9.5 9.5 0 0 1 0 14"/></svg>`;
const ICON_MOON = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`;
const ICON_SUN = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`;
const ICON_CALC = `<svg class="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="11" x2="8.01" y2="11"/><line x1="12" y1="11" x2="12.01" y2="11"/><line x1="16" y1="11" x2="16.01" y2="11"/><line x1="8" y1="15" x2="8.01" y2="15"/><line x1="12" y1="15" x2="12.01" y2="15"/><line x1="16" y1="15" x2="16.01" y2="15"/><line x1="8" y1="19" x2="12" y2="19"/><line x1="16" y1="19" x2="16.01" y2="19"/></svg>`;

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function mountStage(
  root: HTMLElement,
  meta: GameMeta,
  opts: StageOptions
): StageHandle {
  const token = ++activeMountToken;
  let disposed = false;
  let paused = false;
  let activePopover: PopoverKind = 'none';
  let pausedBeforePopover: boolean | null = null;
  let instance: GameInstance | null = null;
  /** Cancels the open "lose this run?" prompt; the game is paused while it is set */
  let cancelAsk: (() => void) | null = null;
  let lastScoreText: string | null = null;
  let bestPulseTimer: number | null = null;
  /** Set by a game that shows the best of its current mode itself */
  let ownBest: number | null | undefined;

  // Track played status for Portal stats & Surprise Me
  storage.recordPlayed(meta.id);

  const shell = document.createElement('div');
  shell.className = 'stage-shell';

  // Top Bar (z-index: 50, overflow: visible)
  const header = document.createElement('header');
  header.className = 'stage-header';

  // Left: Back + Grouped 15-Game Switcher
  const left = document.createElement('div');
  left.className = 'stage-header-left';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'arcade-btn arcade-btn-sm';
  backBtn.innerHTML = `${ICON_BACK}<span class="stage-back-label">${t('Arcade')}</span>`;
  backBtn.setAttribute('aria-label', t('Back to Arcade catalog'));
  backBtn.title = t('Back to Arcade');

  const switcherWrap = document.createElement('div');
  switcherWrap.className = 'stage-switcher-wrap';

  const switcherBtn = document.createElement('button');
  switcherBtn.type = 'button';
  switcherBtn.className = 'stage-switcher-btn';
  switcherBtn.setAttribute('aria-haspopup', 'menu');
  switcherBtn.setAttribute('aria-expanded', 'false');
  switcherBtn.setAttribute('aria-label', t('Switch game (current: {game})', { game: meta.title }));
  switcherBtn.title = t('Switch game');

  const accentDot = document.createElement('span');
  accentDot.className = 'stage-accent-dot';
  accentDot.style.background = meta.accentColor;

  const titleSpan = document.createElement('span');
  titleSpan.className = 'stage-switcher-title';
  titleSpan.textContent = meta.title;

  switcherBtn.append(accentDot, titleSpan);
  switcherBtn.insertAdjacentHTML('beforeend', ICON_CARET);

  const switcherMenu = document.createElement('div');
  switcherMenu.className = 'stage-switcher-menu';
  switcherMenu.setAttribute('role', 'menu');
  switcherMenu.setAttribute('aria-label', t('Switch game'));
  switcherMenu.hidden = true;

  const renderSwitcherItems = (): void => {
    switcherMenu.replaceChildren();
    for (const genre of CANONICAL_GENRES) {
      const groupGames = GAMES.filter((g) => g.genre === genre).map(localizeGame);
      if (groupGames.length === 0) continue;

      const groupLabel = document.createElement('div');
      groupLabel.className = 'stage-switcher-group-label';
      groupLabel.setAttribute('role', 'presentation');
      groupLabel.textContent = t(genre).toLocaleUpperCase(getLang());
      switcherMenu.append(groupLabel);

      for (const g of groupGames) {
        const isCurrent = g.id === meta.id;
        const item = document.createElement('button');
        item.type = 'button';
        item.className = `stage-switcher-item${isCurrent ? ' is-active' : ''}`;
        item.setAttribute('role', 'menuitem');
        item.setAttribute('aria-current', isCurrent ? 'true' : 'false');

        const itemLeft = document.createElement('span');
        itemLeft.className = 'stage-switcher-item-left';
        const dot = document.createElement('span');
        dot.className = 'stage-accent-dot';
        dot.style.background = g.accentColor;
        const nameEl = document.createElement('span');
        nameEl.className = 'stage-switcher-item-name';
        nameEl.textContent = g.title;
        itemLeft.append(dot, nameEl);

        const itemRight = document.createElement('span');
        itemRight.className = 'stage-switcher-item-right';
        const bestEl = document.createElement('span');
        bestEl.className = 'stage-switcher-item-best';
        bestEl.textContent = bestText(g) ?? '—';
        const checkEl = document.createElement('span');
        checkEl.className = 'stage-switcher-check';
        checkEl.textContent = isCurrent ? '✓' : '';
        itemRight.append(bestEl, checkEl);

        item.append(itemLeft, itemRight);
        item.addEventListener('click', () => {
          item.blur();
          audio.playClick();
          if (isCurrent) {
            // Clicking already-active game is a clean no-op without remounting
            closePopover();
            return;
          }
          closePopover();
          leave(() => opts.onSelectGame(g.id));
        });

        switcherMenu.append(item);
      }
    }
  };

  switcherWrap.append(switcherBtn, switcherMenu);

  const genreEl = document.createElement('span');
  genreEl.className = 'stage-genre-tag';
  genreEl.textContent = t(meta.genre);

  left.append(backBtn, switcherWrap, genreEl);

  // Center: Live Score & Formatted Best HUD
  const center = document.createElement('div');
  center.className = 'stage-header-center';

  const scorePill = document.createElement('div');
  scorePill.className = 'stage-hud-pill stage-score-pill';
  const scoreLabelEl = document.createElement('span');
  scoreLabelEl.className = 'stage-hud-label';
  scoreLabelEl.textContent = meta.scoreLabel;
  const scoreValEl = document.createElement('span');
  scoreValEl.className = 'stage-hud-value';
  scoreValEl.textContent = formatGameScore(meta, 0);
  const scoreSubEl = document.createElement('span');
  scoreSubEl.className = 'stage-hud-sub';
  scoreSubEl.hidden = true;
  scorePill.append(scoreLabelEl, scoreValEl, scoreSubEl);

  const bestPill = document.createElement('div');
  bestPill.className = 'stage-hud-pill stage-best-pill';
  const bestLabelEl = document.createElement('span');
  bestLabelEl.className = 'stage-hud-label';
  bestLabelEl.textContent = t('Best');
  const bestValEl = document.createElement('span');
  bestValEl.className = 'stage-hud-value';
  bestValEl.textContent = formatGameScore(meta, storage.getBest(meta.id));
  bestPill.append(bestLabelEl, bestValEl);

  center.append(scorePill, bestPill);

  // Right: Icon-Driven Controls
  const right = document.createElement('div');
  right.className = 'stage-header-right';

  const helpBtn = document.createElement('button');
  helpBtn.type = 'button';
  helpBtn.className = 'arcade-btn arcade-btn-sm arcade-btn-icon';
  helpBtn.innerHTML = ICON_HELP;
  helpBtn.setAttribute('aria-label', t('Show controls'));
  helpBtn.setAttribute('aria-haspopup', 'dialog');
  helpBtn.setAttribute('aria-expanded', 'false');
  helpBtn.title = t('Controls');

  const controlsPopover = document.createElement('div');
  controlsPopover.className = 'arcade-controls-popover';
  controlsPopover.setAttribute('role', 'dialog');
  controlsPopover.setAttribute('aria-label', t('{game} controls', { game: meta.title }));
  controlsPopover.hidden = true;

  const controlsHeader = document.createElement('div');
  controlsHeader.className = 'arcade-controls-header';
  const controlsTitle = document.createElement('h3');
  controlsTitle.className = 'arcade-controls-title';
  controlsTitle.textContent = t('{game} Controls', { game: meta.title });
  const controlsCloseBtn = document.createElement('button');
  controlsCloseBtn.type = 'button';
  controlsCloseBtn.className = 'arcade-btn arcade-btn-sm';
  controlsCloseBtn.textContent = isTouch() ? t('Close') : 'Esc';
  controlsCloseBtn.setAttribute('aria-label', t('Close controls'));
  controlsHeader.append(controlsTitle, controlsCloseBtn);

  const controlsList = document.createElement('ul');
  controlsList.className = 'arcade-controls-list';
  const hints: readonly ControlHint[] = isTouch()
    ? meta.touchControls.split(' · ').map((action) => ({ keys: '', action }))
    : meta.controlHints && meta.controlHints.length > 0
      ? meta.controlHints
      : [{ keys: t('Play'), action: meta.controls }];

  for (const hint of hints) {
    const row = document.createElement('li');
    row.className = 'arcade-controls-row';
    const kbd = document.createElement('kbd');
    kbd.className = 'arcade-kbd';
    kbd.textContent = hint.keys;
    const action = document.createElement('span');
    action.className = 'arcade-controls-action';
    action.textContent = hint.action;
    if (hint.keys) row.append(kbd);
    row.append(action);
    controlsList.append(row);
  }
  controlsPopover.append(controlsHeader);
  if (meta.rules) {
    const rulesList = document.createElement('ul');
    rulesList.className = 'arcade-rules';
    for (const rule of meta.rules) {
      const item = document.createElement('li');
      item.textContent = rule;
      rulesList.append(item);
    }
    controlsPopover.append(rulesList);
  }
  controlsPopover.append(controlsList);

  const restartBtn = document.createElement('button');
  restartBtn.type = 'button';
  restartBtn.className = 'arcade-btn arcade-btn-sm arcade-btn-icon';
  restartBtn.innerHTML = ICON_RESTART;
  restartBtn.setAttribute('aria-label', t('Restart game'));
  restartBtn.title = t('Restart (R)');

  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'arcade-btn arcade-btn-sm arcade-btn-icon';

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'arcade-btn arcade-btn-sm arcade-btn-icon';

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'arcade-btn arcade-btn-sm arcade-btn-icon';

  // Phones: these four move into a menu behind the More button, to leave the game more height
  const moreMenu = document.createElement('div');
  moreMenu.className = 'stage-more-menu';
  moreMenu.append(helpBtn, restartBtn, muteBtn, themeBtn);

  const moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'arcade-btn arcade-btn-sm arcade-btn-icon stage-more-btn';
  moreBtn.innerHTML = ICON_MORE;
  moreBtn.setAttribute('aria-label', t('More options'));
  moreBtn.setAttribute('aria-expanded', 'false');
  moreBtn.title = t('More options');

  right.append(moreMenu, pauseBtn, moreBtn, controlsPopover);
  if (opts.onLock) {
    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'arcade-btn arcade-btn-sm arcade-btn-icon';
    lockBtn.innerHTML = ICON_CALC;
    lockBtn.setAttribute('aria-label', t('Switch to Calculator'));
    lockBtn.title = t('Calculator (Alt+C)');
    lockBtn.addEventListener('click', () => {
      lockBtn.blur();
      opts.onLock?.();
    });
    right.append(lockBtn);
  }
  header.append(left, center, right);

  // Transparent click-capture backdrop for popovers (z-index: 45)
  const popoverBackdrop = document.createElement('div');
  popoverBackdrop.className = 'stage-popover-backdrop';
  popoverBackdrop.hidden = true;

  // Viewport + Locked Game Container + Shell Overlays
  const viewport = document.createElement('div');
  viewport.className = 'stage-viewport';

  const container = document.createElement('div');
  container.className = 'stage-container';

  const loadingOverlay = document.createElement('div');
  loadingOverlay.className = 'arcade-overlay stage-loading-overlay';
  loadingOverlay.innerHTML = `<div class="arcade-modal"><h3>${t('Loading {game}…', { game: meta.title })}</h3><p>${meta.tagline}</p></div>`;

  const pauseOverlay = document.createElement('div');
  pauseOverlay.className = 'arcade-overlay stage-pause-overlay';
  pauseOverlay.hidden = true;

  const pauseModal = document.createElement('div');
  pauseModal.className = 'arcade-modal';
  const pauseHeading = document.createElement('h2');
  pauseHeading.textContent = t('Paused');
  const pauseDesc = document.createElement('p');
  pauseDesc.textContent = isTouch() ? meta.touchControls : meta.controls;
  const pauseActions = document.createElement('div');
  pauseActions.className = 'arcade-modal-actions';

  const resumeOverlayBtn = document.createElement('button');
  resumeOverlayBtn.type = 'button';
  resumeOverlayBtn.className = 'arcade-btn arcade-btn-primary';
  resumeOverlayBtn.textContent = t('Resume');

  const restartOverlayBtn = document.createElement('button');
  restartOverlayBtn.type = 'button';
  restartOverlayBtn.className = 'arcade-btn';
  restartOverlayBtn.textContent = t('Restart');

  const backOverlayBtn = document.createElement('button');
  backOverlayBtn.type = 'button';
  backOverlayBtn.className = 'arcade-btn';
  backOverlayBtn.textContent = t('Back to Arcade');

  pauseActions.append(resumeOverlayBtn, restartOverlayBtn, backOverlayBtn);
  pauseModal.append(pauseHeading, pauseDesc, pauseActions);
  pauseOverlay.append(pauseModal);

  viewport.append(container, loadingOverlay, pauseOverlay);
  shell.append(header, popoverBackdrop, viewport);
  root.replaceChildren(shell);

  // Sync UI Helpers
  const syncToggles = (): void => {
    const muted = audio.isMuted();
    muteBtn.innerHTML = muted ? ICON_SOUND_OFF : ICON_SOUND_ON;
    muteBtn.setAttribute('aria-pressed', String(!muted));
    muteBtn.setAttribute('aria-label', t(muted ? 'Unmute sound' : 'Mute sound'));
    muteBtn.title = t(muted ? 'Sound Off (click to unmute)' : 'Sound On (click to mute)');

    const mode = themeManager.getMode();
    themeBtn.innerHTML = mode === 'dark' ? ICON_MOON : ICON_SUN;
    themeBtn.setAttribute('aria-label', t('Toggle color theme'));
    themeBtn.title =
      mode === 'dark'
        ? t('Theme: Dark Slate (click for Daylight)')
        : t('Theme: Daylight (click for Dark Slate)');

    pauseBtn.innerHTML = paused ? ICON_PLAY : ICON_PAUSE;
    pauseBtn.classList.toggle('is-active', paused);
    pauseBtn.setAttribute('aria-pressed', String(paused));
    pauseBtn.setAttribute('aria-label', t(paused ? 'Resume game' : 'Pause game'));
    pauseBtn.title = t(paused ? 'Resume (P / Esc)' : 'Pause (P / Esc)');
  };

  const syncPopoverDom = (): void => {
    const switcherOpen = activePopover === 'switcher';
    const controlsOpen = activePopover === 'controls';

    switcherMenu.hidden = !switcherOpen;
    switcherBtn.classList.toggle('is-open', switcherOpen);
    switcherBtn.setAttribute('aria-expanded', String(switcherOpen));

    controlsPopover.hidden = !controlsOpen;
    helpBtn.classList.toggle('is-active', controlsOpen);
    helpBtn.setAttribute('aria-expanded', String(controlsOpen));

    const moreOpen = activePopover === 'more';
    moreMenu.classList.toggle('is-open', moreOpen);
    moreBtn.classList.toggle('is-active', moreOpen);
    moreBtn.setAttribute('aria-expanded', String(moreOpen));

    popoverBackdrop.hidden = activePopover === 'none';
  };

  const closePopover = (restoreGame = true): void => {
    if (activePopover === 'none') return;
    activePopover = 'none';
    syncPopoverDom();

    const wasPausedBefore = pausedBeforePopover;
    pausedBeforePopover = null;

    if (restoreGame && !disposed && instance && wasPausedBefore === false && !paused) {
      instance.resume();
    }
  };

  const togglePopover = (kind: Exclude<PopoverKind, 'none'>): void => {
    if (disposed) return;
    if (activePopover === kind) {
      closePopover(true);
      return;
    }

    if (kind === 'switcher') {
      renderSwitcherItems();
    }

    cancelAsk?.();

    // Auto-pause active game on opening first popover (without showing pause modal)
    if (activePopover === 'none') {
      pausedBeforePopover = paused;
      if (!paused && instance) {
        instance.pause();
      }
    }

    activePopover = kind;
    syncPopoverDom();

    if (kind === 'switcher') {
      const activeItem = switcherMenu.querySelector<HTMLButtonElement>(
        'button.stage-switcher-item.is-active'
      );
      activeItem?.scrollIntoView({ block: 'nearest' });
    }
  };

  const setPaused = (nextPaused: boolean, reason: PauseReason = 'user'): void => {
    if (!instance || disposed) return;
    if (activePopover !== 'none') {
      closePopover(false);
    }
    cancelAsk?.();
    if (paused === nextPaused) return;
    paused = nextPaused;
    pauseOverlay.hidden = !paused;
    syncToggles();
    if (paused) {
      instance.pause(reason);
    } else {
      instance.resume();
    }
  };

  /** Runs the action, first asking if it would discard a run the player can't get back. */
  const guardRun = (action: 'restart' | 'leave', run: () => void): void => {
    if (cancelAsk) {
      // Pressing R again must neither confirm nor flicker the prompt
      if (action === 'restart') return;
      cancelAsk();
    }
    if (!instance?.losesRun?.(action)) {
      run();
      return;
    }
    closePopover();
    if (!paused) instance.pause();
    const restoreGame = (): void => {
      cancelAsk = null;
      if (!paused && !disposed) instance?.resume();
    };
    const closePrompt = openConfirm(viewport, {
      className: 'stage-ask-overlay',
      title: t(action === 'restart' ? 'Start over?' : 'Leave this run?'),
      message: t('Your current run will be lost. Your best score is kept.'),
      cancelLabel: t('Keep Playing'),
      confirmLabel: t(action === 'restart' ? 'Start Over' : 'Leave'),
      onCancel: () => {
        audio.playClick();
        restoreGame();
      },
      onConfirm: () => {
        audio.playClick();
        restoreGame();
        run();
      },
    });
    cancelAsk = () => {
      closePrompt();
      restoreGame();
    };
  };

  /** Explains the game the first time it is opened. Uses the same slot as the prompts above. */
  const showRulesOnce = (): void => {
    if (!meta.rules || !instance || paused || storage.hasSeenRules(meta.id)) return;
    instance.pause();
    const close = openRules(viewport, meta.title, meta.rules, 'stage-ask-overlay', () => {
      audio.playClick();
      cancelAsk?.();
    });
    cancelAsk = () => {
      close();
      cancelAsk = null;
      storage.setRulesSeen(meta.id);
      if (!paused && !disposed) instance?.resume();
    };
  };

  const leave = (go: () => void): void => guardRun('leave', go);
  const triggerRestart = (): void => guardRun('restart', restartNow);

  const restartNow = (): void => {
    if (!instance || disposed) return;
    // Games track their own paused flag, so un-pause them before restarting or they stay frozen
    const wasSuspended = paused || activePopover !== 'none';
    if (activePopover !== 'none') {
      closePopover(false);
    }
    if (paused) {
      paused = false;
      pauseOverlay.hidden = true;
      syncToggles();
    }
    if (wasSuspended) {
      instance.resume();
    }
    instance.restart();
  };

  // Button wiring with mandatory .blur() hygiene
  const wireBtn = (btn: HTMLButtonElement, fn: () => void): void => {
    btn.addEventListener('click', () => {
      btn.blur();
      fn();
    });
  };

  wireBtn(backBtn, () => {
    audio.playClick();
    leave(opts.onBack);
  });

  wireBtn(switcherBtn, () => {
    audio.playClick();
    togglePopover('switcher');
  });

  wireBtn(helpBtn, () => {
    audio.playClick();
    togglePopover('controls');
  });

  wireBtn(moreBtn, () => {
    audio.playClick();
    togglePopover('more');
  });

  wireBtn(controlsCloseBtn, () => {
    audio.playClick();
    closePopover(true);
  });

  wireBtn(restartBtn, () => {
    audio.playClick();
    triggerRestart();
  });

  wireBtn(pauseBtn, () => {
    audio.playClick();
    setPaused(!paused);
  });

  wireBtn(muteBtn, () => {
    audio.toggleMute();
    if (!audio.isMuted()) {
      audio.playClick();
    }
    syncToggles();
  });

  wireBtn(themeBtn, () => {
    themeManager.toggle();
    audio.playClick();
    syncToggles();
  });

  wireBtn(resumeOverlayBtn, () => {
    audio.playClick();
    setPaused(false);
  });

  wireBtn(restartOverlayBtn, () => {
    audio.playClick();
    triggerRestart();
  });

  wireBtn(backOverlayBtn, () => {
    audio.playClick();
    leave(opts.onBack);
  });

  // Transparent backdrop swallows outside pointerdown/click so game canvas never receives it
  const onBackdropDismiss = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
    closePopover(true);
  };
  popoverBackdrop.addEventListener('pointerdown', onBackdropDismiss);
  popoverBackdrop.addEventListener('click', onBackdropDismiss);

  syncToggles();
  syncPopoverDom();

  // Keyboard hygiene, Switcher arrow cycling & Esc precedence
  const onKeyDown = (e: KeyboardEvent): void => {
    if (disposed || opts.isLocked?.()) return;
    if (isEditableElement(e.target)) return;

    // Intercept ArrowDown/ArrowUp/Home/End strictly across switcher menuitems (skipping genre headings)
    if (
      activePopover === 'switcher' &&
      (e.code === 'ArrowDown' ||
        e.code === 'ArrowUp' ||
        e.code === 'Home' ||
        e.code === 'End')
    ) {
      e.preventDefault();
      const items = Array.from(
        switcherMenu.querySelectorAll<HTMLButtonElement>(
          'button.stage-switcher-item[role="menuitem"]'
        )
      );
      if (items.length > 0) {
        const focusedIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        const activeIdx = items.findIndex((el) => el.classList.contains('is-active'));
        let nextIdx = 0;
        if (e.code === 'Home') {
          nextIdx = 0;
        } else if (e.code === 'End') {
          nextIdx = items.length - 1;
        } else if (e.code === 'ArrowDown') {
          nextIdx =
            focusedIdx >= 0
              ? (focusedIdx + 1) % items.length
              : activeIdx >= 0
                ? (activeIdx + 1) % items.length
                : 0;
        } else {
          nextIdx =
            focusedIdx >= 0
              ? (focusedIdx - 1 + items.length) % items.length
              : activeIdx >= 0
                ? (activeIdx - 1 + items.length) % items.length
                : items.length - 1;
        }
        items[nextIdx].focus();
        items[nextIdx].scrollIntoView({ block: 'nearest' });
      }
      return;
    }

    // A button reached with Tab gets its native Space/Enter press, hidden from the game. Mouse
    // clicks blur their button, so gameplay keys are never captured by a stale focus.
    if (
      (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') &&
      e.target instanceof HTMLButtonElement &&
      shell.contains(e.target) &&
      (!container.contains(e.target) || e.target.closest('.arcade-overlay'))
    ) {
      e.stopImmediatePropagation();
      return;
    }

    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    // Esc closes any open popover FIRST before toggling Pause
    if (e.code === 'Escape') {
      if (!e.repeat) {
        if (activePopover !== 'none') {
          e.preventDefault();
          closePopover(true);
          return;
        }
        if (cancelAsk) {
          e.preventDefault();
          e.stopImmediatePropagation();
          cancelAsk();
          return;
        }
        if (instance) {
          e.preventDefault();
          if (!paused && instance.onEscape?.()) {
            e.stopImmediatePropagation();
            return;
          }
          setPaused(!paused);
        }
      }
      return;
    }

    if (e.code === 'KeyP') {
      if (!e.repeat && instance) {
        e.preventDefault();
        setPaused(!paused);
      }
      return;
    }

    // Block KeyR while any header popover is open
    if (
      e.code === 'KeyR' &&
      !e.repeat &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      instance &&
      activePopover === 'none'
    ) {
      e.preventDefault();
      triggerRestart();
    }
  };

  window.addEventListener('keydown', onKeyDown);

  // Visibility Auto-Pause
  const onVisibilityChange = (): void => {
    if (disposed || !instance) return;
    if (document.hidden && !meta.allowBackgroundProgress) {
      if (activePopover !== 'none') {
        closePopover(false);
      }
      if (!paused) {
        setPaused(true);
      }
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);

  // ResizeObserver forwarding container size to game
  const resizeObserver = new ResizeObserver((entries) => {
    if (disposed || !instance?.resize || opts.isLocked?.()) return;
    const entry = entries[0];
    if (!entry) return;
    if (entry.contentRect.width < 1 || entry.contentRect.height < 1) return;
    const w = Math.floor(entry.contentRect.width);
    const h = Math.floor(entry.contentRect.height);
    instance.resize(w, h);
  });
  resizeObserver.observe(container);

  // Theme & Audio Listeners
  const unsubTheme = themeManager.onChange((palette) => {
    syncToggles();
    if (!disposed) {
      instance?.onThemeChange?.(palette);
    }
  });
  const unsubAudio = audio.onChange(syncToggles);

  // GameContext
  const ctx: GameContext = {
    container,
    audio,
    getTheme: () => themeManager.getPalette(),
    onScoreUpdate: (score: number, sublabel?: string) => {
      if (disposed) return;
      const formatted = formatGameScore(meta, score);
      if (lastScoreText !== null && formatted !== lastScoreText) {
        scoreValEl.classList.remove('is-pop');
        void scoreValEl.offsetWidth;
        scoreValEl.classList.add('is-pop');
      }
      lastScoreText = formatted;
      scoreValEl.textContent = formatted;
      if (sublabel) {
        scoreSubEl.textContent = sublabel;
        scoreSubEl.hidden = false;
      } else {
        scoreSubEl.textContent = '';
        scoreSubEl.hidden = true;
      }
    },
    submitScore: (finalScore: number) => {
      const isNewBest = storage.submitBest(
        meta.id,
        finalScore,
        Boolean(meta.lowerIsBetter)
      );
      if (!disposed) {
        if (ownBest === undefined) {
          bestValEl.textContent = formatGameScore(meta, storage.getBest(meta.id));
        }
        if (isNewBest) {
          bestPill.classList.remove('is-new-best');
          void bestPill.offsetWidth;
          bestPill.classList.add('is-new-best');
          if (bestPulseTimer !== null) {
            window.clearTimeout(bestPulseTimer);
          }
          bestPulseTimer = window.setTimeout(() => {
            bestPill.classList.remove('is-new-best');
            bestPulseTimer = null;
          }, 950);
        }
      }
      return isNewBest;
    },
    getBest: () => storage.getBest(meta.id),
    showBest: (best) => {
      if (disposed) return;
      ownBest = best;
      bestValEl.textContent = formatGameScore(meta, best);
    },
    loadState: <T>(fallback: T) => storage.loadState(meta.id, fallback),
    saveState: <T>(data: T) => storage.saveState(meta.id, data),
    clearState: () => storage.clearState(meta.id),
    requestRestart: () => triggerRestart(),
  };

  // Lazy Load Game with Mount-Token Guard
  void meta
    .load()
    .then((mod) => {
      if (disposed || token !== activeMountToken) return;
      loadingOverlay.hidden = true;
      instance = mod.createGame(ctx);
      if (opts.isLocked?.()) {
        setPaused(true, 'away');
        return;
      }
      const rect = container.getBoundingClientRect();
      if (rect.width >= 1 && rect.height >= 1) {
        instance.resize?.(Math.floor(rect.width), Math.floor(rect.height));
      }
      if (activePopover !== 'none') {
        instance.pause();
      } else if (document.hidden && !meta.allowBackgroundProgress) {
        setPaused(true);
      } else {
        showRulesOnce();
      }
    })
    .catch((err) => {
      if (disposed || token !== activeMountToken) return;
      const msg = err instanceof Error ? err.message : t('Unexpected error loading game.');
      loadingOverlay.hidden = false;
      loadingOverlay.innerHTML = `<div class="arcade-modal"><h3>${t('Failed to Load {game}', { game: meta.title })}</h3><p>${msg}</p></div>`;
    });

  // Teardown & Stealth Handle
  const teardown = (): void => {
    disposed = true;
    if (bestPulseTimer !== null) {
      window.clearTimeout(bestPulseTimer);
      bestPulseTimer = null;
    }
    window.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    popoverBackdrop.removeEventListener('pointerdown', onBackdropDismiss);
    popoverBackdrop.removeEventListener('click', onBackdropDismiss);
    resizeObserver.disconnect();
    unsubTheme();
    unsubAudio();
    if (instance) {
      try {
        instance.destroy();
      } catch {
        // Ensure navigation never breaks if a game throws on destroy
      }
      instance = null;
    }
  };

  return {
    teardown,
    freezeForStealth() {
      if (disposed) return;
      if (activePopover !== 'none') {
        closePopover(false);
      }
      if (instance) {
        setPaused(true, 'away');
      }
    },
    syncViewport() {
      if (disposed || !instance?.resize || opts.isLocked?.()) return;
      const rect = container.getBoundingClientRect();
      const w = Math.floor(rect.width);
      const h = Math.floor(rect.height);
      if (w >= 1 && h >= 1) {
        instance.resize(w, h);
      }
    },
  };
}
