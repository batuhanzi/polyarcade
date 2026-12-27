import { audio } from '../core/audio';
import { formatGameScore } from '../core/registry';
import { storage } from '../core/storage';
import { themeManager } from '../core/theme';
import type { GameContext, GameInstance, GameMeta } from '../core/types';

export interface StageOptions {
  onBack: () => void;
}

let activeMountToken = 0;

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
): () => void {
  const token = ++activeMountToken;
  let disposed = false;
  let paused = false;
  let instance: GameInstance | null = null;

  const shell = document.createElement('div');
  shell.className = 'stage-shell';

  // Top Bar
  const header = document.createElement('header');
  header.className = 'stage-header';

  const left = document.createElement('div');
  left.className = 'stage-header-left';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'arcade-btn arcade-btn-sm';
  backBtn.textContent = '← Arcade';

  const titleGroup = document.createElement('div');
  titleGroup.className = 'stage-title-group';
  const titleEl = document.createElement('h1');
  titleEl.className = 'stage-title';
  titleEl.textContent = meta.title;
  const genreEl = document.createElement('span');
  genreEl.className = 'stage-genre-tag';
  genreEl.textContent = meta.genre;
  titleGroup.append(titleEl, genreEl);
  left.append(backBtn, titleGroup);

  // Score & Best HUD
  const center = document.createElement('div');
  center.className = 'stage-header-center';

  const scorePill = document.createElement('div');
  scorePill.className = 'stage-hud-pill';
  const scoreLabelEl = document.createElement('span');
  scoreLabelEl.className = 'stage-hud-label';
  scoreLabelEl.textContent = meta.scoreLabel;
  const scoreValEl = document.createElement('span');
  scoreValEl.className = 'stage-hud-value';
  scoreValEl.textContent = '0';
  const scoreSubEl = document.createElement('span');
  scoreSubEl.className = 'stage-hud-sub';
  scoreSubEl.hidden = true;
  scorePill.append(scoreLabelEl, scoreValEl, scoreSubEl);

  const bestPill = document.createElement('div');
  bestPill.className = 'stage-hud-pill';
  const bestLabelEl = document.createElement('span');
  bestLabelEl.className = 'stage-hud-label';
  bestLabelEl.textContent = 'Best';
  const bestValEl = document.createElement('span');
  bestValEl.className = 'stage-hud-value';
  bestValEl.textContent = formatGameScore(meta, storage.getBest(meta.id));
  bestPill.append(bestLabelEl, bestValEl);

  center.append(scorePill, bestPill);

  // Right Controls
  const right = document.createElement('div');
  right.className = 'stage-header-right';

  const helpBtn = document.createElement('button');
  helpBtn.type = 'button';
  helpBtn.className = 'arcade-btn arcade-btn-sm';
  helpBtn.textContent = '?';
  helpBtn.title = 'Toggle controls hint';
  helpBtn.setAttribute('aria-label', 'Toggle controls hint');

  const restartBtn = document.createElement('button');
  restartBtn.type = 'button';
  restartBtn.className = 'arcade-btn arcade-btn-sm';
  restartBtn.textContent = 'Restart';
  restartBtn.title = 'Restart (R)';

  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'arcade-btn arcade-btn-sm';
  pauseBtn.textContent = 'Pause';
  pauseBtn.title = 'Pause / Resume (P or Esc)';

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'arcade-btn arcade-btn-sm';

  const themeBtn = document.createElement('button');
  themeBtn.type = 'button';
  themeBtn.className = 'arcade-btn arcade-btn-sm';

  right.append(helpBtn, restartBtn, pauseBtn, muteBtn, themeBtn);
  header.append(left, center, right);

  // Controls Hint Bar
  const controlsBar = document.createElement('div');
  controlsBar.className = 'stage-controls-bar';
  controlsBar.hidden = true;
  const controlsText = document.createElement('span');
  controlsText.textContent = `Controls: ${meta.controls}`;
  const closeControlsBtn = document.createElement('button');
  closeControlsBtn.type = 'button';
  closeControlsBtn.className = 'arcade-btn arcade-btn-sm';
  closeControlsBtn.textContent = 'Hide';
  controlsBar.append(controlsText, closeControlsBtn);

  // Viewport + Locked Game Container + Shell Overlays
  const viewport = document.createElement('div');
  viewport.className = 'stage-viewport';

  const container = document.createElement('div');
  container.className = 'stage-container';

  const loadingOverlay = document.createElement('div');
  loadingOverlay.className = 'arcade-overlay stage-loading-overlay';
  loadingOverlay.innerHTML = `<div class="arcade-modal"><h3>Loading ${meta.title}…</h3><p>${meta.tagline}</p></div>`;

  const pauseOverlay = document.createElement('div');
  pauseOverlay.className = 'arcade-overlay stage-pause-overlay';
  pauseOverlay.hidden = true;

  const pauseModal = document.createElement('div');
  pauseModal.className = 'arcade-modal';
  const pauseHeading = document.createElement('h2');
  pauseHeading.textContent = 'Paused';
  const pauseDesc = document.createElement('p');
  pauseDesc.textContent = meta.controls;
  const pauseActions = document.createElement('div');
  pauseActions.className = 'arcade-modal-actions';

  const resumeOverlayBtn = document.createElement('button');
  resumeOverlayBtn.type = 'button';
  resumeOverlayBtn.className = 'arcade-btn arcade-btn-primary';
  resumeOverlayBtn.textContent = 'Resume';

  const restartOverlayBtn = document.createElement('button');
  restartOverlayBtn.type = 'button';
  restartOverlayBtn.className = 'arcade-btn';
  restartOverlayBtn.textContent = 'Restart';

  const backOverlayBtn = document.createElement('button');
  backOverlayBtn.type = 'button';
  backOverlayBtn.className = 'arcade-btn';
  backOverlayBtn.textContent = 'Back to Arcade';

  pauseActions.append(resumeOverlayBtn, restartOverlayBtn, backOverlayBtn);
  pauseModal.append(pauseHeading, pauseDesc, pauseActions);
  pauseOverlay.append(pauseModal);

  viewport.append(container, loadingOverlay, pauseOverlay);
  shell.append(header, controlsBar, viewport);
  root.replaceChildren(shell);

  // Sync UI Helpers
  const syncToggles = (): void => {
    const muted = audio.isMuted();
    muteBtn.textContent = muted ? 'Muted' : 'Sound';
    muteBtn.setAttribute('aria-pressed', String(!muted));
    const mode = themeManager.getMode();
    themeBtn.textContent = mode === 'dark' ? 'Dark' : 'Light';
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
  };

  const setPaused = (nextPaused: boolean): void => {
    if (!instance || disposed) return;
    if (paused === nextPaused) return;
    paused = nextPaused;
    pauseOverlay.hidden = !paused;
    syncToggles();
    if (paused) {
      instance.pause();
    } else {
      instance.resume();
    }
  };

  const triggerRestart = (): void => {
    if (!instance || disposed) return;
    if (paused) {
      paused = false;
      pauseOverlay.hidden = true;
      syncToggles();
    }
    instance.restart();
  };

  // Button wiring with mandatory .blur() hygiene
  const wireHeaderBtn = (btn: HTMLButtonElement, fn: () => void): void => {
    btn.addEventListener('click', () => {
      btn.blur();
      fn();
    });
  };

  wireHeaderBtn(backBtn, () => {
    audio.playClick();
    opts.onBack();
  });

  wireHeaderBtn(helpBtn, () => {
    audio.playClick();
    controlsBar.hidden = !controlsBar.hidden;
  });

  wireHeaderBtn(closeControlsBtn, () => {
    audio.playClick();
    controlsBar.hidden = true;
  });

  wireHeaderBtn(restartBtn, () => {
    audio.playClick();
    triggerRestart();
  });

  wireHeaderBtn(pauseBtn, () => {
    audio.playClick();
    setPaused(!paused);
  });

  wireHeaderBtn(muteBtn, () => {
    audio.toggleMute();
    if (!audio.isMuted()) {
      audio.playClick();
    }
    syncToggles();
  });

  wireHeaderBtn(themeBtn, () => {
    themeManager.toggle();
    audio.playClick();
    syncToggles();
  });

  wireHeaderBtn(resumeOverlayBtn, () => {
    audio.playClick();
    setPaused(false);
  });

  wireHeaderBtn(restartOverlayBtn, () => {
    audio.playClick();
    triggerRestart();
  });

  wireHeaderBtn(backOverlayBtn, () => {
    audio.playClick();
    opts.onBack();
  });

  syncToggles();

  // Keyboard hygiene
  const onKeyDown = (e: KeyboardEvent): void => {
    if (disposed) return;
    if (isEditableElement(e.target)) return;

    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (!e.repeat && instance) {
        e.preventDefault();
        setPaused(!paused);
      }
      return;
    }

    if (
      e.code === 'KeyR' &&
      !e.repeat &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      instance
    ) {
      e.preventDefault();
      triggerRestart();
    }
  };

  window.addEventListener('keydown', onKeyDown);

  // Visibility Auto-Pause
  const onVisibilityChange = (): void => {
    if (disposed || !instance) return;
    if (document.hidden && !meta.allowBackgroundProgress && !paused) {
      setPaused(true);
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);

  // ResizeObserver forwarding container size to game
  const resizeObserver = new ResizeObserver((entries) => {
    if (disposed || !instance?.resize) return;
    const entry = entries[0];
    if (!entry) return;
    const w = Math.max(1, Math.floor(entry.contentRect.width));
    const h = Math.max(1, Math.floor(entry.contentRect.height));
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
      scoreValEl.textContent = formatGameScore(meta, score);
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
        bestValEl.textContent = formatGameScore(meta, storage.getBest(meta.id));
      }
      return isNewBest;
    },
    loadState: <T>(fallback: T) => storage.loadState(meta.id, fallback),
    saveState: <T>(data: T) => storage.saveState(meta.id, data),
    clearState: () => storage.clearState(meta.id),
  };

  // Lazy Load Game with Mount-Token Guard
  void meta
    .load()
    .then((mod) => {
      if (disposed || token !== activeMountToken) return;
      loadingOverlay.hidden = true;
      instance = mod.createGame(ctx);
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        instance.resize?.(Math.floor(rect.width), Math.floor(rect.height));
      }
      if (document.hidden && !meta.allowBackgroundProgress) {
        setPaused(true);
      }
    })
    .catch((err) => {
      if (disposed || token !== activeMountToken) return;
      const msg = err instanceof Error ? err.message : 'Unexpected error loading game.';
      loadingOverlay.hidden = false;
      loadingOverlay.innerHTML = `<div class="arcade-modal"><h3>Failed to Load ${meta.title}</h3><p>${msg}</p></div>`;
    });

  // Teardown
  return () => {
    disposed = true;
    window.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('visibilitychange', onVisibilityChange);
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
}
