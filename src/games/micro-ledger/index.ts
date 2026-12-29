import './style.css';
import { createHiDPICanvas, drawLabel, type HiDPICanvas } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import { formatCompactRate } from '../../core/registry';
import { isTouch } from '../../core/viewport';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import {
  GENERATORS,
  OFFLINE_TOAST_MIN_SECONDS,
  TECH_NODES,
  applyCoreClick,
  applyOfflineProgress,
  buyGenerator,
  buyTech,
  canBuyTech,
  computeClickPower,
  computeTotalRate,
  createInitialState,
  formatCompact,
  formatDuration,
  getGeneratorTotalRate,
  getMilestoneProgress,
  getPrestigePreview,
  hasTech,
  isTechUnlocked,
  performPrestige,
  quoteGeneratorBuy,
  resetCurrentRun,
  sanitizeState,
  tickEconomy,
  type BulkBuyMode,
  type GeneratorId,
  type LedgerState,
  type TechId,
} from './ledger-engine';

type ActiveModal = null | 'restart' | 'prestige';

const SPARKLINE_POINTS = 60;
const SPARKLINE_SAMPLE_SEC = 0.5;
const AUTOSAVE_INTERVAL_SEC = 8;
const UI_SYNC_INTERVAL_SEC = 0.1;

const GENERATOR_ICONS: Record<GeneratorId, string> = {
  spark: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="10,2.5 12.6,7.4 17.5,10 12.6,12.6 10,17.5 7.4,12.6 2.5,10 7.4,7.4"/></svg>`,
  prism: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><polygon points="10,2.8 17.2,15.8 2.8,15.8"/><line x1="10" y1="2.8" x2="10" y2="15.8" stroke-opacity="0.55"/></svg>`,
  conduit: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><polygon points="10,2.4 16.6,6.2 16.6,13.8 10,17.6 3.4,13.8 3.4,6.2"/><circle cx="10" cy="10" r="2.4" fill="currentColor"/></svg>`,
  reactor: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10" cy="10" r="6.8"/><circle cx="10" cy="10" r="2.6" fill="currentColor"/><line x1="10" y1="1.8" x2="10" y2="4.4"/><line x1="10" y1="15.6" x2="10" y2="18.2"/><line x1="1.8" y1="10" x2="4.4" y2="10"/><line x1="15.6" y1="10" x2="18.2" y2="10"/></svg>`,
  singularity: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10" cy="10" r="7.2" stroke-dasharray="3.5 2.5"/><circle cx="10" cy="10" r="4.1"/><circle cx="10" cy="10" r="1.8" fill="currentColor"/></svg>`,
};

interface GenRowRefs {
  row: HTMLDivElement;
  iconWrap: HTMLDivElement;
  ownedEl: HTMLSpanElement;
  rateEl: HTMLSpanElement;
  barFill: HTMLDivElement;
  milestoneEl: HTMLSpanElement;
  buyBtn: HTMLButtonElement;
  buyQtyEl: HTMLSpanElement;
  buyCostEl: HTMLSpanElement;
}

interface TechBtnRefs {
  btn: HTMLButtonElement;
  footerEl: HTMLSpanElement;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function createGame(ctx: GameContext): GameInstance {
  let theme: ThemePalette = ctx.getTheme();
  let shellPaused = false;
  /** Set while locked behind the cover; that time is credited on resume or next open */
  let awaySinceMs: number | null = null;
  let activeModal: ActiveModal = null;
  let destroyed = false;

  // Load & sanitize persisted state
  const now = Date.now();
  const loadedRaw = ctx.loadState<unknown>(null);
  const hasSavedState = loadedRaw !== null && typeof loadedRaw === 'object';
  const state: LedgerState = hasSavedState ? sanitizeState(loadedRaw, now) : createInitialState(now);

  // Compute offline gain if returning to an existing saved session
  let initialOfflineToast: string | null = null;
  if (hasSavedState) {
    const offline = applyOfflineProgress(state, now);
    if (offline.elapsedSec >= OFFLINE_TOAST_MIN_SECONDS && offline.energyGained > 0) {
      initialOfflineToast = `+${formatCompact(offline.energyGained)} energy while away (${formatDuration(offline.elapsedSec)})`;
    }
  } else {
    state.savedAtMs = now;
  }

  // Sparkline history ring buffer
  const initialRate = computeTotalRate(state);
  const sparkHistory: number[] = Array.from({ length: SPARKLINE_POINTS }, () => initialRate);
  let sparkAccum = 0;
  let autosaveAccum = 0;
  let uiSyncAccum = 0;
  let toastTimer: number | null = null;
  let pulseResetTimer: number | null = null;
  let lastSubmittedPeak = 0;

  // =========================================================================
  // DOM Construction
  // =========================================================================
  ctx.container.innerHTML = '';

  const root = document.createElement('div');
  root.className = 'ml-root';

  const dashboard = document.createElement('div');
  dashboard.className = 'ml-dashboard';

  // --- LEFT COLUMN ---
  const leftCol = document.createElement('div');
  leftCol.className = 'ml-col';

  // 1. Core Pulse Card
  const coreCard = document.createElement('section');
  coreCard.className = 'ml-card ml-core-card';

  const metricsBar = document.createElement('div');
  metricsBar.className = 'ml-metrics-bar';

  const energyWrap = document.createElement('div');
  energyWrap.className = 'ml-energy-wrap';
  const energyLabel = document.createElement('span');
  energyLabel.className = 'ml-energy-label';
  energyLabel.textContent = 'Ledger Energy';
  const energyValEl = document.createElement('div');
  energyValEl.className = 'ml-energy-val';
  energyValEl.textContent = '0';
  energyWrap.append(energyLabel, energyValEl);

  const rateStack = document.createElement('div');
  rateStack.className = 'ml-rate-stack';
  const ratePillEl = document.createElement('span');
  ratePillEl.className = 'ml-rate-pill';
  ratePillEl.textContent = '0/s';
  const clickMetaEl = document.createElement('span');
  clickMetaEl.className = 'ml-click-meta';
  clickMetaEl.textContent = '+1 / pulse';
  rateStack.append(ratePillEl, clickMetaEl);

  metricsBar.append(energyWrap, rateStack);

  const coreStage = document.createElement('div');
  coreStage.className = 'ml-core-stage';

  const coreFxLayer = document.createElement('div');
  coreFxLayer.className = 'ml-core-fx-layer';

  const coreBtn = document.createElement('button');
  coreBtn.type = 'button';
  coreBtn.className = 'ml-core-btn';
  coreBtn.setAttribute('aria-label', 'Core Pulse — generate energy');
  coreBtn.innerHTML = `
    <svg class="ml-core-glyph" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
      <polygon points="16,3 27.5,9.5 27.5,22.5 16,29 4.5,22.5 4.5,9.5"/>
      <polygon points="16,9.5 22,16 16,22.5 10,16" fill="currentColor" fill-opacity="0.22"/>
    </svg>
    <span class="ml-core-btn-label">Core Pulse</span>
    <span class="ml-core-btn-gain">+1</span>
  `;
  const coreBtnGainEl = coreBtn.querySelector('.ml-core-btn-gain') as HTMLSpanElement;

  coreStage.append(coreFxLayer, coreBtn);

  const hintEl = document.createElement('p');
  hintEl.className = 'ml-onboarding-hint';
  hintEl.textContent = isTouch()
    ? 'Tap Core Pulse to generate energy'
    : 'Click Core Pulse or press Space to generate energy';
  if (state.totalClicks > 0 || initialRate > 0) {
    hintEl.classList.add('is-faded');
  }

  coreCard.append(metricsBar, coreStage, hintEl);

  // 2. Live Sparkline Card
  const sparkCard = document.createElement('section');
  sparkCard.className = 'ml-card ml-spark-card';

  const sparkHeader = document.createElement('div');
  sparkHeader.className = 'ml-card-header';
  const sparkTitle = document.createElement('h3');
  sparkTitle.className = 'ml-card-title';
  sparkTitle.textContent = 'Output Sparkline';
  const sparkStats = document.createElement('div');
  sparkStats.className = 'ml-spark-stats';
  const sparkPeakEl = document.createElement('span');
  sparkPeakEl.className = 'ml-spark-peak';
  sparkPeakEl.innerHTML = 'Peak <strong>0/s</strong>';
  const sparkPeakStrong = sparkPeakEl.querySelector('strong') as HTMLElement;
  sparkStats.append(sparkPeakEl);
  sparkHeader.append(sparkTitle, sparkStats);

  const sparkCanvasWrap = document.createElement('div');
  sparkCanvasWrap.className = 'ml-spark-canvas-wrap';

  sparkCard.append(sparkHeader, sparkCanvasWrap);

  // 3. Prestige Artifacts Card
  const prestigeCard = document.createElement('section');
  prestigeCard.className = 'ml-card ml-prestige-card';

  const prestigeTop = document.createElement('div');
  prestigeTop.className = 'ml-prestige-top';
  const prestigeTitleWrap = document.createElement('div');
  prestigeTitleWrap.className = 'ml-prestige-title-wrap';
  prestigeTitleWrap.innerHTML = `
    <svg class="ml-prestige-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
      <polygon points="8,1.5 14.5,8 8,14.5 1.5,8"/>
      <polygon points="8,4.6 11.4,8 8,11.4 4.6,8" fill="currentColor" fill-opacity="0.3"/>
    </svg>
    <h3 class="ml-card-title">Prestige Artifacts</h3>
  `;
  const prestigeMultEl = document.createElement('span');
  prestigeMultEl.className = 'ml-prestige-mult';
  prestigeMultEl.textContent = '×1.00';
  prestigeTop.append(prestigeTitleWrap, prestigeMultEl);

  const prestigeBody = document.createElement('div');
  prestigeBody.className = 'ml-prestige-body';

  const prestigeInfo = document.createElement('div');
  prestigeInfo.className = 'ml-prestige-info';
  const prestigePreviewEl = document.createElement('div');
  prestigePreviewEl.className = 'ml-prestige-preview';
  prestigePreviewEl.textContent = 'Next Artifact at 25.0K run energy';
  const prestigeTrack = document.createElement('div');
  prestigeTrack.className = 'ml-progress-track';
  const prestigeFill = document.createElement('div');
  prestigeFill.className = 'ml-progress-fill ml-progress-fill--prestige';
  prestigeTrack.append(prestigeFill);
  const prestigeSubEl = document.createElement('div');
  prestigeSubEl.className = 'ml-prestige-sub';
  prestigeSubEl.textContent = '0 Artifacts · 0 Prestiges';
  prestigeInfo.append(prestigePreviewEl, prestigeTrack, prestigeSubEl);

  const prestigeBtn = document.createElement('button');
  prestigeBtn.type = 'button';
  prestigeBtn.className = 'ml-prestige-btn';
  prestigeBtn.textContent = 'Prestige (+0)';
  prestigeBtn.disabled = true;

  prestigeBody.append(prestigeInfo, prestigeBtn);
  prestigeCard.append(prestigeTop, prestigeBody);

  leftCol.append(coreCard, sparkCard, prestigeCard);

  // --- RIGHT COLUMN ---
  const rightCol = document.createElement('div');
  rightCol.className = 'ml-col';

  // 1. Generators Panel
  const genPanel = document.createElement('section');
  genPanel.className = 'ml-card ml-gen-panel';

  const genHeader = document.createElement('div');
  genHeader.className = 'ml-card-header';
  const genTitle = document.createElement('h3');
  genTitle.className = 'ml-card-title';
  genTitle.textContent = 'Generators';

  const bulkGroup = document.createElement('div');
  bulkGroup.className = 'ml-bulk-group';
  bulkGroup.setAttribute('role', 'group');
  bulkGroup.setAttribute('aria-label', 'Bulk buy multiplier');

  const bulkModes: readonly { mode: BulkBuyMode; label: string }[] = [
    { mode: '1', label: '×1' },
    { mode: '10', label: '×10' },
    { mode: 'max', label: 'Max' },
  ];
  const bulkBtns = new Map<BulkBuyMode, HTMLButtonElement>();
  for (const item of bulkModes) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ml-bulk-btn';
    btn.textContent = item.label;
    btn.addEventListener('click', () => {
      if (state.bulkMode === item.mode) return;
      state.bulkMode = item.mode;
      ctx.audio.playClick();
      syncUI();
      saveNow();
    });
    bulkBtns.set(item.mode, btn);
    bulkGroup.append(btn);
  }

  genHeader.append(genTitle, bulkGroup);

  const genList = document.createElement('div');
  genList.className = 'ml-gen-list';

  const genRefs = new Map<GeneratorId, GenRowRefs>();
  for (const def of GENERATORS) {
    const row = document.createElement('div');
    row.className = 'ml-gen-row';

    const iconWrap = document.createElement('div');
    iconWrap.className = 'ml-gen-icon';
    iconWrap.innerHTML = GENERATOR_ICONS[def.id];

    const main = document.createElement('div');
    main.className = 'ml-gen-main';

    const top = document.createElement('div');
    top.className = 'ml-gen-top';
    const nameGroup = document.createElement('div');
    nameGroup.className = 'ml-gen-name-group';
    const nameEl = document.createElement('span');
    nameEl.className = 'ml-gen-name';
    nameEl.textContent = def.name;
    const ownedEl = document.createElement('span');
    ownedEl.className = 'ml-gen-owned';
    ownedEl.textContent = '0';
    nameGroup.append(nameEl, ownedEl);

    const rateEl = document.createElement('span');
    rateEl.className = 'ml-gen-rate';
    rateEl.textContent = '+0/s';
    top.append(nameGroup, rateEl);

    const milestone = document.createElement('div');
    milestone.className = 'ml-gen-milestone';
    const track = document.createElement('div');
    track.className = 'ml-progress-track';
    const barFill = document.createElement('div');
    barFill.className = 'ml-progress-fill';
    track.append(barFill);
    const milestoneEl = document.createElement('span');
    milestoneEl.className = 'ml-gen-milestone-label';
    milestoneEl.textContent = '0/10 → ×2';
    milestone.append(track, milestoneEl);

    main.append(top, milestone);

    const buyBtn = document.createElement('button');
    buyBtn.type = 'button';
    buyBtn.className = 'ml-buy-btn';
    const buyQtyEl = document.createElement('span');
    buyQtyEl.className = 'ml-buy-qty';
    buyQtyEl.textContent = 'Buy ×1';
    const buyCostEl = document.createElement('span');
    buyCostEl.className = 'ml-buy-cost';
    buyCostEl.textContent = formatCompact(def.baseCost);
    buyBtn.append(buyQtyEl, buyCostEl);

    buyBtn.addEventListener('click', () => {
      if (shellPaused || activeModal) return;
      const result = buyGenerator(state, def.id, state.bulkMode);
      if (result.bought > 0) {
        hintEl.classList.add('is-faded');
        if (result.hitMilestone) {
          ctx.audio.playLevelUp();
          showToast(`${def.name} milestone reached! ×2 output`);
        } else {
          ctx.audio.playScore(def.shapeIndex);
        }
        checkAndSubmitPeak();
        syncUI();
        saveNow();
      }
    });

    row.append(iconWrap, main, buyBtn);
    genList.append(row);
    genRefs.set(def.id, {
      row,
      iconWrap,
      ownedEl,
      rateEl,
      barFill,
      milestoneEl,
      buyBtn,
      buyQtyEl,
      buyCostEl,
    });
  }

  genPanel.append(genHeader, genList);

  // 2. Research Tech Tree Panel (2x4 Grid)
  const techPanel = document.createElement('section');
  techPanel.className = 'ml-card ml-tech-panel';

  const techHeader = document.createElement('div');
  techHeader.className = 'ml-card-header';
  const techTitle = document.createElement('h3');
  techTitle.className = 'ml-card-title';
  techTitle.textContent = 'Research Tech Tree';
  const techCountEl = document.createElement('span');
  techCountEl.className = 'ml-tech-count';
  techCountEl.textContent = `0 / ${TECH_NODES.length}`;
  techHeader.append(techTitle, techCountEl);

  const techGrid = document.createElement('div');
  techGrid.className = 'ml-tech-grid';

  const techRefs = new Map<TechId, TechBtnRefs>();
  for (const tech of TECH_NODES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ml-tech-node';

    const nameEl = document.createElement('span');
    nameEl.className = 'ml-tech-name';
    nameEl.textContent = tech.name;
    const effectEl = document.createElement('span');
    effectEl.className = 'ml-tech-effect';
    effectEl.textContent = tech.effectLabel;
    const footerEl = document.createElement('span');
    footerEl.className = 'ml-tech-footer';
    footerEl.textContent = formatCompact(tech.cost);

    btn.append(nameEl, effectEl, footerEl);
    btn.addEventListener('click', () => {
      if (shellPaused || activeModal) return;
      if (buyTech(state, tech.id)) {
        ctx.audio.playLevelUp();
        showToast(`Researched ${tech.name} (${tech.effectLabel})`);
        checkAndSubmitPeak();
        syncUI();
        saveNow();
      }
    });

    techGrid.append(btn);
    techRefs.set(tech.id, { btn, footerEl });
  }

  techPanel.append(techHeader, techGrid);
  rightCol.append(genPanel, techPanel);

  dashboard.append(leftCol, rightCol);

  // Toast element
  const toastEl = document.createElement('div');
  toastEl.className = 'arcade-toast';
  toastEl.hidden = true;

  // Confirmation Modal Overlay (shared for Restart & Prestige)
  const modalOverlay = document.createElement('div');
  modalOverlay.className = 'ml-modal-overlay';
  modalOverlay.hidden = true;
  const modalBox = document.createElement('div');
  modalBox.className = 'arcade-modal';
  modalOverlay.append(modalBox);

  root.append(dashboard, toastEl, modalOverlay);
  ctx.container.append(root);

  // =========================================================================
  // Canvases & FX Systems
  // =========================================================================
  const coreFxSurface: HiDPICanvas = createHiDPICanvas(coreFxLayer);
  const sparkSurface: HiDPICanvas = createHiDPICanvas(sparkCanvasWrap);
  const coreFx = new FxSystem();

  // =========================================================================
  // Helpers
  // =========================================================================
  function showToast(message: string): void {
    toastEl.textContent = message;
    toastEl.hidden = false;
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
      toastTimer = null;
    }, 3800);
  }

  function saveNow(): void {
    state.savedAtMs = awaySinceMs ?? Date.now();
    const safeSnapshot = sanitizeState(state, state.savedAtMs);
    ctx.saveState(safeSnapshot);
  }

  function checkAndSubmitPeak(): void {
    const rate = computeTotalRate(state);
    if (!Number.isFinite(rate) || rate <= 0) return;
    if (rate > state.peakRate) {
      state.peakRate = rate;
    }
    if (Number.isFinite(state.peakRate) && state.peakRate > lastSubmittedPeak) {
      lastSubmittedPeak = state.peakRate;
      ctx.submitScore(state.peakRate);
    }
  }

  function applyThemeColors(): void {
    for (const def of GENERATORS) {
      const refs = genRefs.get(def.id);
      if (refs) {
        refs.iconWrap.style.color = theme.shapes[def.shapeIndex];
      }
    }
  }

  function triggerCorePulse(clientX?: number, clientY?: number): void {
    if (shellPaused || activeModal) return;
    const gain = applyCoreClick(state);
    hintEl.classList.add('is-faded');

    const pitch = 1 + Math.min(0.45, (state.totalClicks % 8) * 0.05);
    ctx.audio.playPulse(pitch);

    // Visual button press feedback
    coreBtn.classList.add('is-pulsing');
    if (pulseResetTimer !== null) window.clearTimeout(pulseResetTimer);
    pulseResetTimer = window.setTimeout(() => {
      coreBtn.classList.remove('is-pulsing');
      pulseResetTimer = null;
    }, 95);

    // Concentric shockwaves + floating +N popup on Core FX canvas
    const cx = coreFxSurface.width * 0.5;
    const cy = coreFxSurface.height * 0.5;
    const btnRadius = Math.min(coreFxSurface.width, coreFxSurface.height) * 0.32;

    coreFx.shockwave(cx, cy, theme.accent, {
      startRadius: btnRadius * 0.85,
      maxRadius: Math.max(btnRadius * 1.85, 86),
      life: 0.48,
      lineWidth: 2.5,
    });
    coreFx.shockwave(cx, cy, theme.shapes[0], {
      startRadius: btnRadius * 0.55,
      maxRadius: Math.max(btnRadius * 1.45, 64),
      life: 0.36,
      lineWidth: 1.8,
    });

    let fxX = cx + (Math.random() - 0.5) * 34;
    let fxY = cy - btnRadius * 0.6;
    if (typeof clientX === 'number' && typeof clientY === 'number') {
      const rect = coreFxSurface.canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        fxX = Math.max(24, Math.min(coreFxSurface.width - 24, clientX - rect.left));
        fxY = Math.max(20, Math.min(coreFxSurface.height - 20, clientY - rect.top - 10));
      }
    }

    coreFx.floatText(fxX, fxY, `+${formatCompact(gain)}`, theme.accent, {
      size: 16,
      life: 0.72,
      vy: -44,
      weight: '800',
    });
    coreFx.burst(fxX, fxY, theme.accent, 6, {
      speedMin: 26,
      speedMax: 78,
      size: 3.2,
      life: 0.38,
      shape: 'circle',
      drag: 0.92,
    });

    syncUI();
  }

  // =========================================================================
  // Modals (Restart & Prestige)
  // =========================================================================
  function closeModal(): void {
    activeModal = null;
    modalOverlay.hidden = true;
    modalBox.innerHTML = '';
  }

  function openRestartModal(): void {
    activeModal = 'restart';
    modalBox.innerHTML = '';

    const title = document.createElement('h2');
    title.textContent = 'Reset Micro Ledger?';

    const desc = document.createElement('p');
    desc.textContent =
      state.artifacts > 0
        ? `You hold ${state.artifacts} Prestige Artifact${state.artifacts === 1 ? '' : 's'} (×${getPrestigePreview(state).currentMultiplier.toFixed(2)}). Choose whether to keep Prestige or wipe all progress.`
        : 'Reset your current run energy, generators, and researched tech nodes.';

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';

    const resetRunBtn = document.createElement('button');
    resetRunBtn.type = 'button';
    resetRunBtn.className = 'arcade-btn arcade-btn-primary';
    resetRunBtn.textContent = 'Reset Current Run';
    resetRunBtn.addEventListener('click', () => {
      resetCurrentRun(state, Date.now());
      sparkHistory.fill(0);
      coreFx.clear();
      ctx.audio.playClick();
      closeModal();
      syncUI();
      saveNow();
      showToast('Current run reset (Prestige preserved)');
    });

    const fullWipeBtn = document.createElement('button');
    fullWipeBtn.type = 'button';
    fullWipeBtn.className = 'arcade-btn arcade-btn-danger';
    fullWipeBtn.textContent = 'Full Wipe (incl. Prestige)';
    fullWipeBtn.addEventListener('click', () => {
      const fresh = createInitialState(Date.now());
      Object.assign(state, fresh);
      lastSubmittedPeak = 0;
      sparkHistory.fill(0);
      coreFx.clear();
      hintEl.classList.remove('is-faded');
      ctx.clearState();
      ctx.audio.playFail();
      closeModal();
      syncUI();
      showToast('All Micro Ledger progress wiped');
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'arcade-btn';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => {
      ctx.audio.playClick();
      closeModal();
    });

    actions.append(resetRunBtn, fullWipeBtn, cancelBtn);
    modalBox.append(title, desc, actions);
    modalOverlay.hidden = false;
  }

  function openPrestigeModal(): void {
    const preview = getPrestigePreview(state);
    if (preview.pendingArtifacts <= 0) return;

    activeModal = 'prestige';
    modalBox.innerHTML = '';

    const title = document.createElement('h2');
    title.textContent = 'Forge Prestige Artifacts';

    const stat = document.createElement('div');
    stat.className = 'ml-modal-stat';
    stat.textContent = `+${preview.pendingArtifacts} Artifact${preview.pendingArtifacts === 1 ? '' : 's'} · ×${preview.currentMultiplier.toFixed(2)} → ×${preview.nextMultiplier.toFixed(2)}`;

    const desc = document.createElement('p');
    desc.textContent =
      'Resets energy, generators, and research tech in exchange for a permanent multiplier to all clicks and generator output.';

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'arcade-btn arcade-btn-primary';
    confirmBtn.textContent = `Prestige (+${preview.pendingArtifacts})`;
    confirmBtn.addEventListener('click', () => {
      const gained = performPrestige(state, Date.now());
      if (gained > 0) {
        sparkHistory.fill(0);
        coreFx.clear();
        ctx.audio.playWin();
        closeModal();
        syncUI();
        saveNow();
        showToast(
          `+${gained} Artifact${gained === 1 ? '' : 's'} forged! Permanent ×${getPrestigePreview(state).currentMultiplier.toFixed(2)}`
        );
      } else {
        closeModal();
      }
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'arcade-btn';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => {
      ctx.audio.playClick();
      closeModal();
    });

    actions.append(confirmBtn, cancelBtn);
    modalBox.append(title, stat, desc, actions);
    modalOverlay.hidden = false;
  }

  // =========================================================================
  // UI Sync & Rendering
  // =========================================================================
  function syncUI(): void {
    const rate = computeTotalRate(state);
    const clickPower = computeClickPower(state);

    energyValEl.textContent = formatCompact(state.energy);
    ratePillEl.textContent = `+${formatCompactRate(rate)}`;
    clickMetaEl.textContent = `+${formatCompact(clickPower)} / pulse`;
    coreBtnGainEl.textContent = `+${formatCompact(clickPower)}`;
    sparkPeakStrong.textContent = formatCompactRate(Math.max(state.peakRate, rate));

    // Bulk mode buttons
    for (const [mode, btn] of bulkBtns.entries()) {
      btn.classList.toggle('is-active', state.bulkMode === mode);
      btn.setAttribute('aria-pressed', String(state.bulkMode === mode));
    }

    // Generator rows
    for (const def of GENERATORS) {
      const refs = genRefs.get(def.id);
      if (!refs) continue;
      const owned = state.owned[def.id];
      const genRate = getGeneratorTotalRate(state, def.id);
      const milestone = getMilestoneProgress(owned);
      const quote = quoteGeneratorBuy(state, def.id, state.bulkMode);

      refs.ownedEl.textContent = `${owned}`;
      refs.rateEl.textContent = `+${formatCompactRate(genRate)}`;
      refs.barFill.style.width = `${(milestone.progress * 100).toFixed(1)}%`;
      refs.barFill.classList.toggle('ml-progress-fill--max', milestone.next === null);
      refs.milestoneEl.textContent = milestone.label;

      refs.buyQtyEl.textContent =
        state.bulkMode === 'max' && quote.affordable
          ? `Buy ×${quote.count}`
          : `Buy ×${quote.count}`;
      refs.buyCostEl.textContent = formatCompact(quote.cost);
      refs.buyBtn.disabled = !quote.affordable;
      refs.row.classList.toggle('is-affordable', quote.affordable);
    }

    // Tech tree nodes
    techCountEl.textContent = `${state.researched.length} / ${TECH_NODES.length}`;
    for (const tech of TECH_NODES) {
      const refs = techRefs.get(tech.id);
      if (!refs) continue;
      const researched = hasTech(state, tech.id);
      const unlocked = isTechUnlocked(state, tech.id);
      const affordable = canBuyTech(state, tech.id);

      refs.btn.classList.toggle('is-researched', researched);
      refs.btn.classList.toggle('is-locked', !researched && !unlocked);
      refs.btn.classList.toggle('is-affordable', affordable);
      refs.btn.disabled = researched || !affordable;

      if (researched) {
        refs.footerEl.textContent = '✓ Active';
      } else if (!unlocked) {
        refs.footerEl.textContent = `Need ${tech.requiresLabel}`;
      } else {
        refs.footerEl.textContent = formatCompact(tech.cost);
      }
    }

    // Prestige card
    const prestige = getPrestigePreview(state);
    prestigeMultEl.textContent = `×${prestige.currentMultiplier.toFixed(2)}`;
    prestigeFill.style.width = `${(prestige.progressToNext * 100).toFixed(1)}%`;
    prestigeSubEl.textContent = `${state.artifacts} Artifact${state.artifacts === 1 ? '' : 's'} · ${state.prestiges} Prestige${state.prestiges === 1 ? '' : 's'}`;

    if (prestige.pendingArtifacts > 0) {
      prestigePreviewEl.textContent = `+${prestige.pendingArtifacts} on Reset → ×${prestige.nextMultiplier.toFixed(2)} (next at ${formatCompact(prestige.nextArtifactAt)})`;
      prestigeBtn.textContent = `Prestige (+${prestige.pendingArtifacts})`;
      prestigeBtn.disabled = false;
    } else {
      prestigePreviewEl.textContent = `Next Artifact at ${formatCompact(prestige.nextArtifactAt)} run energy`;
      prestigeBtn.textContent = 'Prestige (+0)';
      prestigeBtn.disabled = true;
    }

    // Live Stage HUD update
    ctx.onScoreUpdate(
      Number.isFinite(rate) ? rate : 0,
      `Energy: ${formatCompact(state.energy)}`
    );
  }

  function renderSparkline(): void {
    const { ctx: c, width, height } = sparkSurface;
    if (width <= 2 || height <= 2) return;

    c.clearRect(0, 0, width, height);
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    const padLeft = 10;
    const padRight = 56;
    const padTop = 14;
    const padBottom = 14;
    const plotW = Math.max(10, width - padLeft - padRight);
    const plotH = Math.max(10, height - padTop - padBottom);

    let maxVal = 0;
    for (let i = 0; i < sparkHistory.length; i++) {
      if (sparkHistory[i] > maxVal) maxVal = sparkHistory[i];
    }
    const yCeiling = maxVal > 0 ? maxVal * 1.15 : 10;

    // Crisp horizontal reference guides (3 lines: top, mid, base)
    c.save();
    c.strokeStyle = theme.border;
    c.lineWidth = 1;
    const guideFracs = [0, 0.5, 1];
    for (const frac of guideFracs) {
      const y = Math.round(padTop + plotH * frac) + 0.5;
      c.beginPath();
      c.moveTo(padLeft, y);
      c.lineTo(padLeft + plotW, y);
      c.stroke();

      const labelVal = yCeiling * (1 - frac);
      drawLabel(c, formatCompactRate(labelVal), width - 6, y, {
        color: theme.inkMuted,
        fontSize: 10,
        fontWeight: '600',
        align: 'right',
        baseline: 'middle',
        mono: true,
      });
    }
    c.restore();

    // Compute polyline points
    const count = sparkHistory.length;
    const stepX = count > 1 ? plotW / (count - 1) : plotW;
    const baseY = padTop + plotH;

    // Area fill under curve (0.14 alpha)
    c.save();
    c.beginPath();
    for (let i = 0; i < count; i++) {
      const x = padLeft + i * stepX;
      const norm = Math.max(0, Math.min(1, sparkHistory[i] / yCeiling));
      const y = baseY - norm * plotH;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.lineTo(padLeft + plotW, baseY);
    c.lineTo(padLeft, baseY);
    c.closePath();
    c.globalAlpha = 0.14;
    c.fillStyle = theme.accent;
    c.fill();
    c.restore();

    // Crisp 2.5px stroke
    c.save();
    c.beginPath();
    let lastX = padLeft;
    let lastY = baseY;
    for (let i = 0; i < count; i++) {
      const x = padLeft + i * stepX;
      const norm = Math.max(0, Math.min(1, sparkHistory[i] / yCeiling));
      const y = baseY - norm * plotH;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
      lastX = x;
      lastY = y;
    }
    c.strokeStyle = theme.accent;
    c.lineWidth = 2.5;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.stroke();
    c.restore();

    // Ringed end-cap dot (high contrast in Dark & Light modes)
    c.save();
    c.globalAlpha = 0.24;
    c.fillStyle = theme.accent;
    c.beginPath();
    c.arc(lastX, lastY, 7.5, 0, Math.PI * 2);
    c.fill();

    c.globalAlpha = 1;
    c.fillStyle = theme.canvasBg;
    c.beginPath();
    c.arc(lastX, lastY, 4.8, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = theme.accent;
    c.beginPath();
    c.arc(lastX, lastY, 3.2, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function renderCoreFx(): void {
    const { ctx: c, width, height } = coreFxSurface;
    if (width <= 2 || height <= 2) return;
    c.clearRect(0, 0, width, height);
    coreFx.render(c);
  }

  // =========================================================================
  // Event Listeners
  // =========================================================================
  // Holding Enter on the focused button would click on every key repeat
  coreBtn.addEventListener('keydown', (e) => {
    if (e.code === 'Enter' && e.repeat) e.preventDefault();
  });
  coreBtn.addEventListener('click', (e) => {
    if (e.detail > 0) coreBtn.blur();
    const hasCoords = e.clientX !== 0 || e.clientY !== 0;
    triggerCorePulse(hasCoords ? e.clientX : undefined, hasCoords ? e.clientY : undefined);
  });

  prestigeBtn.addEventListener('click', () => {
    if (shellPaused || activeModal) return;
    ctx.audio.playClick();
    openPrestigeModal();
  });

  modalOverlay.addEventListener('click', (e) => {
    if (e.target === modalOverlay) {
      closeModal();
    }
  });

  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed || shellPaused) return;
    if (activeModal) return;
    if (e.code === 'Space' && !e.repeat && !isEditableTarget(e.target)) {
      e.preventDefault();
      triggerCorePulse();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // Hiding the tab always locks the shell first, which calls pause('away'); only flush here.
  const onVisibilityChange = (): void => {
    if (!destroyed && document.hidden) saveNow();
  };

  const creditAwayTime = (sinceMs: number): void => {
    state.savedAtMs = sinceMs;
    const offline = applyOfflineProgress(state, Date.now());
    if (offline.elapsedSec >= OFFLINE_TOAST_MIN_SECONDS && offline.energyGained > 0) {
      showToast(
        `+${formatCompact(offline.energyGained)} energy while away (${formatDuration(offline.elapsedSec)})`
      );
    }
    saveNow();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  // =========================================================================
  // Main Loop
  // =========================================================================
  const loop = createGameLoop((dt) => {
    if (shellPaused) return;

    // Economy continues ticking even if a confirmation modal is open?
    // Pause economy during modal so numbers don't shift under the confirmation dialog.
    if (!activeModal) {
      tickEconomy(state, dt);

      sparkAccum += dt;
      if (sparkAccum >= SPARKLINE_SAMPLE_SEC) {
        sparkAccum -= SPARKLINE_SAMPLE_SEC;
        sparkHistory.push(computeTotalRate(state));
        if (sparkHistory.length > SPARKLINE_POINTS) {
          sparkHistory.shift();
        }
        renderSparkline();
      }

      autosaveAccum += dt;
      if (autosaveAccum >= AUTOSAVE_INTERVAL_SEC) {
        autosaveAccum = 0;
        saveNow();
      }

      uiSyncAccum += dt;
      if (uiSyncAccum >= UI_SYNC_INTERVAL_SEC) {
        uiSyncAccum = 0;
        syncUI();
      }
    }

    coreFx.update(dt);
    renderCoreFx();
  });

  // Initial paint & startup
  applyThemeColors();
  checkAndSubmitPeak();
  syncUI();
  renderSparkline();
  renderCoreFx();
  if (initialOfflineToast) {
    showToast(initialOfflineToast);
    saveNow();
  }
  loop.start();

  return {
    pause(reason) {
      if (reason === 'away' && awaySinceMs === null) awaySinceMs = Date.now();
      if (shellPaused) return;
      shellPaused = true;
      loop.stop();
      saveNow();
    },
    resume() {
      if (!shellPaused) return;
      shellPaused = false;
      if (awaySinceMs !== null) {
        const since = awaySinceMs;
        awaySinceMs = null;
        creditAwayTime(since);
      }
      syncUI();
      renderSparkline();
      loop.start();
    },
    restart() {
      openRestartModal();
    },
    onEscape() {
      if (!activeModal) return false;
      closeModal();
      return true;
    },
    resize() {
      coreFxSurface.resize();
      sparkSurface.resize();
      renderSparkline();
      renderCoreFx();
    },
    onThemeChange(next) {
      theme = next;
      applyThemeColors();
      renderSparkline();
      renderCoreFx();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      saveNow();
      loop.stop();
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (toastTimer !== null) window.clearTimeout(toastTimer);
      if (pulseResetTimer !== null) window.clearTimeout(pulseResetTimer);
      coreFxSurface.destroy();
      sparkSurface.destroy();
      ctx.container.innerHTML = '';
    },
  };
}
