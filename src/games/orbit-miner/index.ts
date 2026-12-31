import './style.css';
import { createHiDPICanvas, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import { isSidewaysPhone, isTouch } from '../../core/viewport';
import { formatFixed } from '../../core/i18n';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import {
  MIN_OFFLINE_TOAST_SECONDS,
  computeCometReward,
  computeFleetMetrics,
  computeOfflineGain,
  computeSteadyStateRate,
  createInitialSaveState,
  executeSectorJump,
  formatCompactNumber,
  formatCompactRateLocal,
  formatElapsedDuration,
  formatMultiplier,
  getCometSpawnInterval,
  getCometValueMultiplier,
  getSectorJumpPreview,
  getSectorMultiplier,
  getSectorTwist,
  getUpgradeCost,
  purchaseUpgrade,
  resetCurrentSector,
  sanitizeSaveState,
  type FleetMetrics,
  type OrbitMinerSaveState,
  type UpgradeKey,
} from './miner-engine';
import { t, type Text } from './tr';

/** Safe-area bands reserved for top status pill and bottom 6-button upgrade dock */
const SAFE_TOP = 72;
const SAFE_BOTTOM = 76;
const ASTEROID_SAFE_PAD = 40;
const COMET_HIT_PAD = 14;
const AUTOSAVE_INTERVAL_SEC = 8;
const ASTEROID_COUNT = 10;

interface PlayfieldBounds {
  cx: number;
  cy: number;
  playTop: number;
  playBottom: number;
  minRx: number;
  maxRx: number;
  minRy: number;
  maxRy: number;
}

interface Asteroid {
  id: number;
  orbitAngle: number;
  orbitSpeed: number;
  rxFrac: number;
  ryFrac: number;
  x: number;
  y: number;
  radius: number;
  rotation: number;
  rotSpeed: number;
  vertices: readonly number[];
  colorIdx: number;
  hp: number;
  maxHp: number;
  spawnScale: number;
  hitFlash: number;
}

interface ShardMote {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  colorIdx: number;
}

interface VisualDrone {
  id: number;
  x: number;
  y: number;
  angle: number;
  state: 'outbound' | 'mining' | 'returning' | 'unloading';
  targetAsteroidId: number;
  mineProgress: number;
  unloadTimer: number;
  colorIdx: number;
  beamPhase: number;
  trailAccum: number;
  sparkAccum: number;
}

interface GoldenComet {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  pulsePhase: number;
  trail: Array<{ x: number; y: number }>;
}

interface UpgradeDef {
  key: UpgradeKey;
  label: Text;
  hotkey: string;
  iconSvg: string;
  formatEffect: (state: OrbitMinerSaveState, metrics: FleetMetrics) => string;
}

const UPGRADE_DEFS: readonly UpgradeDef[] = [
  {
    key: 'drones',
    label: 'Add Drone',
    hotkey: '1',
    iconSvg: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><polygon points="8,2 13,8 8,14 3,8"/><circle cx="8" cy="8" r="1.8" fill="currentColor"/></svg>`,
    formatEffect: (s) => t('{n} active', { n: s.upgrades.drones }),
  },
  {
    key: 'beamPower',
    label: 'Beam Power',
    hotkey: '2',
    iconSvg: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><line x1="2.5" y1="13.5" x2="12.5" y2="3.5"/><path d="M9.5 2.5L13.5 2.5L13.5 6.5"/></svg>`,
    formatEffect: (_s, m) => t('{n}/s', { n: formatCompactNumber(m.beamPower) }),
  },
  {
    key: 'thrusterSpeed',
    label: 'Thrusters',
    hotkey: '3',
    iconSvg: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11L7.5 8L3 5"/><path d="M8.5 11L13 8L8.5 5"/></svg>`,
    formatEffect: (_s, m) => t('{n} u/s', { n: Math.round(m.flightSpeed) }),
  },
  {
    key: 'cargoBay',
    label: 'Cargo Bay',
    hotkey: '4',
    iconSvg: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><polygon points="8,2 13.5,5 13.5,11 8,14 2.5,11 2.5,5"/><line x1="2.5" y1="5" x2="13.5" y2="5"/></svg>`,
    formatEffect: (_s, m) => t('{n} cap', { n: formatCompactNumber(m.cargoCapacity) }),
  },
  {
    key: 'cometScanner',
    label: 'Comet Scan',
    hotkey: '5',
    iconSvg: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10.5" cy="5.5" r="3"/><path d="M2.5 13.5L7.5 8.5M2.5 9.5L5.5 6.5M6.5 13.5L9.5 10.5"/></svg>`,
    formatEffect: (s) => `×${formatFixed(getCometValueMultiplier(s.upgrades.cometScanner, s.sector), 2)}`,
  },
];

const JUMP_ICON_SVG = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="5.5" stroke-dasharray="3 2.2"/><path d="M6 8H10.5M8.5 5.8L10.8 8L8.5 10.2"/></svg>`;

function guardDockElement(el: HTMLElement): void {
  const stop = (e: Event): void => {
    e.stopPropagation();
  };
  el.addEventListener('pointerdown', stop);
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  el.addEventListener('wheel', stop, { passive: true });
}

function computePlayfieldBounds(
  width: number,
  height: number,
  safeTop = SAFE_TOP,
  safeBottom = SAFE_BOTTOM,
  /** Width taken by a panel standing on the left or right */
  safeLeft = 0,
  safeRight = 0
): PlayfieldBounds {
  const playTop = safeTop + ASTEROID_SAFE_PAD;
  const playBottom = Math.max(playTop + 88, height - safeBottom - ASTEROID_SAFE_PAD);
  const freeW = width - safeLeft - safeRight;
  const cx = safeLeft + freeW / 2;
  const cy = (playTop + playBottom) / 2;
  const maxAsteroidRad = 22;
  const maxRy = Math.max(38, (playBottom - playTop) / 2 - maxAsteroidRad);
  const maxRx = Math.max(72, Math.min(freeW / 2 - 48, maxRy * 1.65));
  const minRy = Math.max(30, maxRy * 0.56);
  const minRx = Math.max(58, maxRx * 0.56);
  return { cx, cy, playTop, playBottom, minRx, maxRx, minRy, maxRy };
}

function makeAsteroidVertices(seed: number, sides: number): number[] {
  const verts: number[] = [];
  let s = seed * 9301 + 49297;
  for (let i = 0; i < sides; i++) {
    s = (s * 9301 + 49297) % 233280;
    const n = s / 233280;
    verts.push(0.76 + n * 0.34);
  }
  return verts;
}

export function createGame(ctx: GameContext): GameInstance {
  let theme: ThemePalette = ctx.getTheme();
  let destroyed = false;
  let shellPaused = false;
  /** Set while locked behind the cover; that time is credited on resume or next open */
  let awaySinceMs: number | null = null;
  let activeModal: 'restart' | 'jump' | null = null;

  // Load & sanitize persisted state
  const startupNow = Date.now();
  const rawSaved = ctx.loadState<OrbitMinerSaveState | null>(null);
  let state: OrbitMinerSaveState = sanitizeSaveState(rawSaved, startupNow);
  let metrics: FleetMetrics = computeFleetMetrics(state);
  if (metrics.totalRate > state.peakRate) {
    state.peakRate = metrics.totalRate;
  }

  // Compute offline gain if returning to an existing save
  let startupOfflineBanner: { gained: number; elapsedSec: number; clamped: boolean } | null = null;
  if (rawSaved && typeof rawSaved.savedAtMs === 'number') {
    const offline = computeOfflineGain(rawSaved.savedAtMs, startupNow, metrics.totalRate);
    if (offline.gained > 0) {
      state.crystals += offline.gained;
      state.sectorCrystalsEarned += offline.gained;
      state.totalCrystalsEarned += offline.gained;
      state.savedAtMs = startupNow;
      if (offline.elapsedSec >= MIN_OFFLINE_TOAST_SECONDS) {
        startupOfflineBanner = offline;
      }
    }
  }

  // Root DOM structure
  ctx.container.innerHTML = '';
  const root = document.createElement('div');
  root.className = 'om-root';

  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'om-canvas-wrap';
  root.appendChild(canvasWrap);

  const surface = createHiDPICanvas(canvasWrap);
  const fx = new FxSystem();

  // Top floating HUD dock
  const dockTop = document.createElement('div');
  dockTop.className = 'om-dock-top';

  const topLeft = document.createElement('div');
  topLeft.className = 'om-top-left';

  const sectorPill = document.createElement('div');
  sectorPill.className = 'om-island om-sector-pill';
  guardDockElement(sectorPill);

  const sectorTagEl = document.createElement('span');
  sectorTagEl.className = 'om-sector-tag';
  const multBadgeEl = document.createElement('span');
  multBadgeEl.className = 'om-mult-badge';
  const tierBadgeEl = document.createElement('span');
  tierBadgeEl.className = 'om-tier-badge';
  sectorPill.append(sectorTagEl, multBadgeEl, tierBadgeEl);

  const hintEl = document.createElement('div');
  hintEl.className = 'om-hint';
  hintEl.textContent = isTouch()
    ? t('Drones harvest automatically · Tap golden comets for bonus bursts')
    : t('Drones harvest automatically · Click golden comets for bonus bursts');

  const twistEl = document.createElement('div');
  twistEl.className = 'om-twist';

  topLeft.append(sectorPill, twistEl, hintEl);

  // Top-right Crystals & Rate pill
  const statusPill = document.createElement('div');
  statusPill.className = 'om-island om-status-pill';
  guardDockElement(statusPill);

  const crystalBlock = document.createElement('div');
  crystalBlock.className = 'om-stat-block';
  const crystalLabel = document.createElement('span');
  crystalLabel.className = 'om-stat-label';
  crystalLabel.textContent = t('Crystals');
  const crystalValEl = document.createElement('span');
  crystalValEl.className = 'om-stat-val';
  crystalBlock.append(crystalLabel, crystalValEl);

  const dividerEl = document.createElement('div');
  dividerEl.className = 'om-divider';

  const rateBlock = document.createElement('div');
  rateBlock.className = 'om-stat-block';
  const rateLabel = document.createElement('span');
  rateLabel.className = 'om-stat-label';
  rateLabel.textContent = t('Rate');
  const rateValEl = document.createElement('span');
  rateValEl.className = 'om-stat-rate';
  rateBlock.append(rateLabel, rateValEl);

  statusPill.append(crystalBlock, dividerEl, rateBlock);
  dockTop.append(topLeft, statusPill);
  root.appendChild(dockTop);

  // Bottom floating 6-button Upgrade + Sector Jump dock
  const dockBottom = document.createElement('div');
  dockBottom.className = 'om-dock-bottom';

  const upgradeIsland = document.createElement('div');
  upgradeIsland.className = 'om-island om-upgrade-dock';
  guardDockElement(upgradeIsland);

  interface UpgradeBtnRefs {
    btn: HTMLButtonElement;
    lvEl: HTMLSpanElement;
    costEl: HTMLSpanElement;
    effEl: HTMLSpanElement;
  }

  const upgradeBtns = new Map<UpgradeKey, UpgradeBtnRefs>();

  for (const def of UPGRADE_DEFS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'om-upg-btn';

    const icon = document.createElement('span');
    icon.className = 'om-upg-icon';
    icon.innerHTML = def.iconSvg;

    const meta = document.createElement('span');
    meta.className = 'om-upg-meta';

    const topRow = document.createElement('span');
    topRow.className = 'om-upg-top';
    const nameEl = document.createElement('span');
    nameEl.className = 'om-upg-name';
    nameEl.textContent = t(def.label);
    const lvEl = document.createElement('span');
    lvEl.className = 'om-upg-lv';
    topRow.append(nameEl, lvEl);

    const botRow = document.createElement('span');
    botRow.className = 'om-upg-bottom';
    const costEl = document.createElement('span');
    costEl.className = 'om-upg-cost';
    const effEl = document.createElement('span');
    effEl.className = 'om-upg-eff';
    botRow.append(costEl, effEl);

    meta.append(topRow, botRow);

    const kbd = document.createElement('kbd');
    kbd.className = 'arcade-kbd om-kbd';
    kbd.textContent = def.hotkey;

    btn.append(icon, meta, kbd);
    btn.addEventListener('click', () => {
      btn.blur();
      handleBuyUpgrade(def.key);
    });

    upgradeIsland.appendChild(btn);
    upgradeBtns.set(def.key, { btn, lvEl, costEl, effEl });
  }

  // 6th button: Sector Jump Prestige
  const jumpBtn = document.createElement('button');
  jumpBtn.type = 'button';
  jumpBtn.className = 'om-upg-btn om-jump-btn';

  const jumpProgressEl = document.createElement('span');
  jumpProgressEl.className = 'om-upg-progress';

  const jumpIcon = document.createElement('span');
  jumpIcon.className = 'om-upg-icon';
  jumpIcon.innerHTML = JUMP_ICON_SVG;

  const jumpMeta = document.createElement('span');
  jumpMeta.className = 'om-upg-meta';

  const jumpTopRow = document.createElement('span');
  jumpTopRow.className = 'om-upg-top';
  const jumpNameEl = document.createElement('span');
  jumpNameEl.className = 'om-upg-name';
  jumpNameEl.textContent = t('Sector Jump');
  const jumpLvEl = document.createElement('span');
  jumpLvEl.className = 'om-upg-lv';
  jumpTopRow.append(jumpNameEl, jumpLvEl);

  const jumpBotRow = document.createElement('span');
  jumpBotRow.className = 'om-upg-bottom';
  const jumpCostEl = document.createElement('span');
  jumpCostEl.className = 'om-upg-cost';
  const jumpEffEl = document.createElement('span');
  jumpEffEl.className = 'om-upg-eff';
  jumpBotRow.append(jumpCostEl, jumpEffEl);

  jumpMeta.append(jumpTopRow, jumpBotRow);

  const jumpKbd = document.createElement('kbd');
  jumpKbd.className = 'arcade-kbd om-kbd';
  jumpKbd.textContent = '6';

  jumpBtn.append(jumpProgressEl, jumpIcon, jumpMeta, jumpKbd);
  jumpBtn.addEventListener('click', () => {
    jumpBtn.blur();
    openJumpModal();
  });

  upgradeIsland.appendChild(jumpBtn);
  dockBottom.appendChild(upgradeIsland);
  root.appendChild(dockBottom);

  // Modal container & toast container
  let modalOverlayEl: HTMLElement | null = null;
  let toastEl: HTMLElement | null = null;
  let toastTimer = 0;
  /** Waits until the current toast has gone */
  let twistToastDue = false;

  /** The sector's twist takes the place of the first-sector hint */
  function refreshTwist(): void {
    const twist = getSectorTwist(state.sector);
    twistEl.hidden = !twist;
    hintEl.hidden = !!twist;
    if (!twist) return;
    const name = document.createElement('strong');
    name.textContent = t(twist.name);
    twistEl.replaceChildren(name, ` ${t(twist.text)}`);
  }
  refreshTwist();

  ctx.container.appendChild(root);

  // Visual simulation state
  /** Docks wrap onto extra rows on phones, so reserve their real height (never less than desktop) */
  const measureBounds = (): PlayfieldBounds => {
    if (isSidewaysPhone()) {
      return computePlayfieldBounds(
        surface.width,
        surface.height,
        -16,
        -16,
        dockTop.offsetLeft + dockTop.offsetWidth,
        root.clientWidth - dockBottom.offsetLeft
      );
    }
    return computePlayfieldBounds(
      surface.width,
      surface.height,
      Math.max(SAFE_TOP, dockTop.offsetTop + dockTop.offsetHeight + 8),
      Math.max(SAFE_BOTTOM, root.clientHeight - dockBottom.offsetTop + 8)
    );
  };
  let bounds: PlayfieldBounds = measureBounds();
  let stationAngle = 0;
  let stationPulse = 0;
  let hintTimer = 0;
  let hintDismissed = false;
  let autosaveTimer = 0;
  let hudRefreshTimer = 0;
  let unloadFloatCooldown = 0;
  let cometSpawnTimer = 6.5; // First comet arrives promptly so players discover it quickly
  let nextCometId = 1;
  let nextDroneId = 1;
  let hoveringComet = false;
  let lastSubmittedPeak = -1;
  let lastScoreSent = -1;
  let lastSublabelSent = '';

  const asteroids: Asteroid[] = [];
  const drones: VisualDrone[] = [];
  const comets: GoldenComet[] = [];
  const shardMotes: ShardMote[] = [];

  function dismissHint(): void {
    if (hintDismissed) return;
    hintDismissed = true;
    hintEl.classList.add('is-faded');
  }

  function showToast(message: string, durationSec = 4.2): void {
    if (toastEl) {
      toastEl.remove();
      toastEl = null;
    }
    const el = document.createElement('div');
    el.className = 'arcade-toast';
    el.textContent = message;
    root.appendChild(el);
    toastEl = el;
    toastTimer = durationSec;
  }

  function showTwistToast(): void {
    twistToastDue = false;
    const twist = getSectorTwist(state.sector);
    if (!twist) return;
    state.twistSeen = state.sector;
    showToast(t('New: sector twists. Here: {name}', { name: t(twist.name) }), 7);
  }

  function persistState(): void {
    state.savedAtMs = awaySinceMs ?? Date.now();
    ctx.saveState(state);
  }

  function syncScoreHud(force = false): void {
    metrics = computeFleetMetrics(state);
    const rate = metrics.totalRate;
    if (rate > state.peakRate) {
      state.peakRate = rate;
    }
    const { drones } = state.upgrades;
    const sublabel = t(drones === 1 ? 'Sector {n} · {drones} drone' : 'Sector {n} · {drones} drones', {
      n: state.sector,
      drones,
    });

    if (force || Math.abs(rate - lastScoreSent) > 0.01 || sublabel !== lastSublabelSent) {
      lastScoreSent = rate;
      lastSublabelSent = sublabel;
      ctx.onScoreUpdate(rate, sublabel);
    }

    if (state.peakRate > 0 && state.peakRate > lastSubmittedPeak + 0.05) {
      lastSubmittedPeak = state.peakRate;
      ctx.submitScore(state.peakRate);
    }
  }

  function refreshHudDom(): void {
    sectorTagEl.textContent = t('Sector {n}', { n: state.sector });
    multBadgeEl.textContent = `×${formatMultiplier(getSectorMultiplier(state.sector), 1)}`;
    if (metrics.fleetTier > 1) {
      tierBadgeEl.textContent = t('Fleet T{n} (×{mult})', {
        n: metrics.fleetTier,
        mult: formatFixed(metrics.fleetTierMultiplier, 2),
      });
      tierBadgeEl.style.display = '';
    } else {
      tierBadgeEl.textContent = t('{n} / 16 Drones', { n: state.upgrades.drones });
      tierBadgeEl.style.display = '';
    }

    crystalValEl.textContent = formatCompactNumber(state.crystals);
    rateValEl.textContent = formatCompactRateLocal(metrics.totalRate);

    for (const def of UPGRADE_DEFS) {
      const refs = upgradeBtns.get(def.key);
      if (!refs) continue;
      const lv = state.upgrades[def.key];
      const cost = getUpgradeCost(def.key, lv, state.sector);
      const canAfford = state.crystals >= cost;

      refs.lvEl.textContent = def.key === 'drones' ? `×${lv}` : t('Lv.{n}', { n: lv });
      refs.costEl.textContent = `${formatCompactNumber(cost)} ◈`;
      refs.effEl.textContent = def.formatEffect(state, metrics);

      refs.btn.classList.toggle('is-affordable', canAfford);
      refs.btn.classList.toggle('is-unaffordable', !canAfford);
      refs.btn.disabled = !canAfford;
    }

    const preview = getSectorJumpPreview(state);
    jumpLvEl.textContent = t('S{n}', { n: preview.nextSector });
    jumpProgressEl.style.width = `${Math.round(preview.progress * 100)}%`;
    jumpEffEl.textContent = `×${formatMultiplier(preview.nextMultiplier, 1)}`;
    if (preview.canJump) {
      jumpCostEl.textContent = t('WARP READY');
    } else {
      jumpCostEl.textContent = `${formatCompactNumber(preview.earnedInSector)}/${formatCompactNumber(preview.threshold)}`;
    }
    jumpBtn.classList.toggle('is-ready', preview.canJump);
    jumpBtn.classList.toggle('is-unaffordable', !preview.canJump);
    jumpBtn.disabled = !preview.canJump;
  }

  function initAsteroids(): void {
    asteroids.length = 0;
    for (let i = 0; i < ASTEROID_COUNT; i++) {
      const band = i % 3; // 3 concentric elliptical lanes strictly inside safe bounds
      const frac = band === 0 ? 0.14 : band === 1 ? 0.56 : 0.94;
      const angle = (i / ASTEROID_COUNT) * Math.PI * 2 + band * 0.45;
      const radius = 14 + (i % 3) * 3.5;
      const rx = bounds.minRx + (bounds.maxRx - bounds.minRx) * frac;
      const ry = bounds.minRy + (bounds.maxRy - bounds.minRy) * frac;
      asteroids.push({
        id: i + 1,
        orbitAngle: angle,
        orbitSpeed: (band % 2 === 0 ? 1 : -1) * (0.045 + (2 - band) * 0.015),
        rxFrac: frac,
        ryFrac: frac,
        x: bounds.cx + Math.cos(angle) * rx,
        y: bounds.cy + Math.sin(angle) * ry,
        radius,
        rotation: angle,
        rotSpeed: (i % 2 === 0 ? 1 : -1) * (0.18 + (i % 4) * 0.06),
        vertices: makeAsteroidVertices(state.sector * 31 + i * 7 + 3, 6 + (i % 3)),
        colorIdx: (state.sector + i) % 8,
        hp: 100,
        maxHp: 100,
        spawnScale: 1,
        hitFlash: 0,
      });
    }
  }

  function pickAsteroidForDrone(droneIdx: number): number {
    if (asteroids.length === 0) return 1;
    // Spread drones evenly across asteroids
    const target = asteroids[droneIdx % asteroids.length];
    return target.id;
  }

  function syncVisualDrones(): void {
    const desired = metrics.visibleDrones;
    while (drones.length < desired) {
      const idx = drones.length;
      const launchAngle = (idx / Math.max(1, desired)) * Math.PI * 2;
      drones.push({
        id: nextDroneId++,
        x: bounds.cx + Math.cos(launchAngle) * 26,
        y: bounds.cy + Math.sin(launchAngle) * 26,
        angle: launchAngle,
        state: 'outbound',
        targetAsteroidId: pickAsteroidForDrone(idx),
        mineProgress: 0,
        unloadTimer: 0,
        colorIdx: idx % 8,
        beamPhase: (idx * 0.27) % 1,
        trailAccum: 0,
        sparkAccum: 0,
      });
    }
    if (drones.length > desired) {
      drones.length = desired;
    }
  }

  function spawnComet(): void {
    const fromLeft = Math.random() < 0.5;
    const margin = 24;
    const minY = Math.min(bounds.playBottom - 16, Math.max(bounds.playTop + 12, SAFE_TOP + 48));
    const maxY = Math.max(minY + 12, Math.min(bounds.playBottom - 12, surface.height - SAFE_BOTTOM - 48));
    const startY = minY + Math.random() * (maxY - minY);
    const endY = minY + Math.random() * (maxY - minY);
    const startX = fromLeft ? -margin : surface.width + margin;
    const endX = fromLeft ? surface.width + margin : -margin;
    const dx = endX - startX;
    const dy = endY - startY;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = 105 + Math.random() * 45;

    comets.push({
      id: nextCometId++,
      x: startX,
      y: startY,
      vx: (dx / dist) * speed,
      vy: (dy / dist) * speed,
      radius: 12,
      pulsePhase: 0,
      trail: [{ x: startX, y: startY }],
    });
  }

  function handleBuyUpgrade(key: UpgradeKey): void {
    if (shellPaused || activeModal) return;
    const ok = purchaseUpgrade(state, key);
    if (!ok) return;
    dismissHint();
    ctx.audio.playClick();
    syncScoreHud(true);
    syncVisualDrones();
    refreshHudDom();
    persistState();

    // Crisp visual burst at station on upgrade
    fx.shockwave(bounds.cx, bounds.cy, theme.accent, {
      startRadius: 18,
      maxRadius: 72,
      life: 0.36,
      lineWidth: 2.2,
    });
    if (key === 'drones') {
      ctx.audio.playMerge(Math.min(6, metrics.fleetTier));
    }
  }

  function closeModal(): void {
    if (modalOverlayEl) {
      modalOverlayEl.remove();
      modalOverlayEl = null;
    }
    activeModal = null;
  }

  function openJumpModal(): void {
    const preview = getSectorJumpPreview(state);
    if (!preview.canJump) return;
    closeModal();
    activeModal = 'jump';

    const overlay = document.createElement('div');
    overlay.className = 'arcade-overlay';
    guardDockElement(overlay);

    const modal = document.createElement('div');
    modal.className = 'arcade-modal';

    const h2 = document.createElement('h2');
    h2.textContent = t('Warp to Sector {n}?', { n: preview.nextSector });

    const p = document.createElement('p');
    p.textContent =
      t('Your crystals and upgrades start over. The higher multiplier is permanent.');

    const stats = document.createElement('div');
    stats.className = 'om-modal-stats';
    stats.innerHTML = `
      <div class="om-modal-stat">
        <span class="om-modal-stat-k">${t('Current Multiplier')}</span>
        <span class="om-modal-stat-v">×${formatMultiplier(preview.currentMultiplier, 2)}</span>
      </div>
      <div class="om-modal-stat">
        <span class="om-modal-stat-k">${t('Next Sector')}</span>
        <span class="om-modal-stat-v is-accent">×${formatMultiplier(preview.nextMultiplier, 2)}</span>
      </div>
    `;

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'arcade-btn arcade-btn-primary';
    confirmBtn.textContent = t('Jump to Sector {n}', { n: preview.nextSector });
    confirmBtn.addEventListener('click', () => {
      if (executeSectorJump(state, Date.now())) {
        dismissHint();
        ctx.audio.playLevelUp();
        closeModal();
        twistToastDue = false;
        state.twistSeen = state.sector;
        refreshTwist();
        bounds = measureBounds();
        initAsteroids();
        drones.length = 0;
        comets.length = 0;
        shardMotes.length = 0;
        syncScoreHud(true);
        syncVisualDrones();
        refreshHudDom();
        persistState();
        fx.shockwave(bounds.cx, bounds.cy, theme.success, {
          startRadius: 16,
          maxRadius: 180,
          life: 0.6,
          lineWidth: 3,
        });
        fx.burst(bounds.cx, bounds.cy, theme.success, 24, {
          speedMin: 60,
          speedMax: 220,
          size: 4,
          life: 0.7,
          shape: 'triangle',
        });
        const twist = getSectorTwist(state.sector);
        showToast(
          t('Warped to Sector {n} (×{mult} yield)', {
            n: state.sector,
            mult: formatMultiplier(getSectorMultiplier(state.sector), 1),
          }) +
            (twist ? `: ${t(twist.name)}` : '')
        );
      }
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'arcade-btn';
    cancelBtn.textContent = t('Cancel');
    cancelBtn.addEventListener('click', () => {
      closeModal();
    });

    actions.append(confirmBtn, cancelBtn);
    const twist = getSectorTwist(preview.nextSector);
    if (twist) {
      const box = document.createElement('div');
      box.className = 'om-modal-stat om-modal-twist';
      const label = document.createElement('span');
      label.className = 'om-modal-stat-k';
      label.textContent = t('Twist there');
      const name = document.createElement('span');
      name.className = 'om-modal-stat-v';
      name.textContent = t(twist.name);
      box.append(label, name, t(twist.text));
      stats.append(box);
    }
    modal.append(h2, p, stats, actions);
    overlay.appendChild(modal);
    root.appendChild(overlay);
    modalOverlayEl = overlay;
  }

  function openRestartModal(): void {
    closeModal();
    activeModal = 'restart';

    const overlay = document.createElement('div');
    overlay.className = 'arcade-overlay';
    guardDockElement(overlay);

    const modal = document.createElement('div');
    modal.className = 'arcade-modal';

    const h2 = document.createElement('h2');
    h2.textContent = t('Reset Orbit Miner?');

    const p = document.createElement('p');
    p.textContent =
      t('Choose Reset Sector to restart your current fleet while keeping your Sector Multiplier, or Full Wipe to start fresh from Sector 1.');

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';

    const resetSectorBtn = document.createElement('button');
    resetSectorBtn.type = 'button';
    resetSectorBtn.className = 'arcade-btn arcade-btn-primary';
    resetSectorBtn.textContent = t('Reset Sector');
    resetSectorBtn.addEventListener('click', () => {
      resetCurrentSector(state, Date.now());
      closeModal();
      drones.length = 0;
      comets.length = 0;
      shardMotes.length = 0;
      initAsteroids();
      syncScoreHud(true);
      syncVisualDrones();
      refreshHudDom();
      persistState();
      ctx.audio.playClick();
      showToast(t('Sector {n} fleet reset', { n: state.sector }));
    });

    const wipeBtn = document.createElement('button');
    wipeBtn.type = 'button';
    wipeBtn.className = 'arcade-btn arcade-btn-danger';
    wipeBtn.textContent = t('Full Wipe');
    wipeBtn.addEventListener('click', () => {
      ctx.clearState();
      state = createInitialSaveState(Date.now());
      lastSubmittedPeak = -1;
      twistToastDue = false;
      closeModal();
      refreshTwist();
      bounds = measureBounds();
      drones.length = 0;
      comets.length = 0;
      shardMotes.length = 0;
      initAsteroids();
      syncScoreHud(true);
      syncVisualDrones();
      refreshHudDom();
      persistState();
      ctx.audio.playClick();
      showToast(t('Full save wiped · Sector 1 initialized'));
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'arcade-btn';
    cancelBtn.textContent = t('Cancel');
    cancelBtn.addEventListener('click', () => {
      closeModal();
    });

    actions.append(resetSectorBtn, wipeBtn, cancelBtn);
    modal.append(h2, p, actions);
    overlay.appendChild(modal);
    root.appendChild(overlay);
    modalOverlayEl = overlay;
  }

  // Pointer interactions on canvas (golden comets + subtle asteroid ping)
  function onCanvasPointerMove(e: PointerEvent): void {
    if (shellPaused || activeModal) {
      if (hoveringComet) {
        hoveringComet = false;
        surface.canvas.style.cursor = 'default';
      }
      return;
    }
    const pt = getPointerPos(surface.canvas, e);
    let over = false;
    for (const comet of comets) {
      if (Math.hypot(pt.x - comet.x, pt.y - comet.y) <= comet.radius + COMET_HIT_PAD) {
        over = true;
        break;
      }
    }
    if (over !== hoveringComet) {
      hoveringComet = over;
      surface.canvas.style.cursor = over ? 'pointer' : 'default';
    }
  }

  function onCanvasPointerDown(e: PointerEvent): void {
    if (shellPaused || activeModal || e.button !== 0) return;
    const pt = getPointerPos(surface.canvas, e);

    // Check golden comets first with generous +14px hit-radius pad
    for (let i = comets.length - 1; i >= 0; i--) {
      const comet = comets[i];
      const dist = Math.hypot(pt.x - comet.x, pt.y - comet.y);
      if (dist <= comet.radius + COMET_HIT_PAD) {
        const reward = computeCometReward(state);
        state.crystals += reward;
        state.sectorCrystalsEarned += reward;
        state.totalCrystalsEarned += reward;
        state.cometsCaught += 1;
        persistState();
        dismissHint();

        fx.shockwave(comet.x, comet.y, theme.warning, {
          startRadius: 10,
          maxRadius: 64,
          life: 0.42,
          lineWidth: 2.6,
        });
        fx.burst(comet.x, comet.y, theme.warning, 18, {
          speedMin: 45,
          speedMax: 185,
          size: 4,
          life: 0.55,
          shape: 'triangle',
        });
        fx.floatText(comet.x, comet.y - 12, t('+{n} COMET!', { n: formatCompactNumber(reward) }), theme.warning, {
          size: 15,
          life: 1.05,
          vy: -42,
        });
        ctx.audio.playScore(2);
        comets.splice(i, 1);
        hoveringComet = false;
        surface.canvas.style.cursor = 'default';
        refreshHudDom();
        return;
      }
    }
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (destroyed || shellPaused) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (activeModal) return;

    const hotkeyMap: Record<string, UpgradeKey> = {
      '1': 'drones',
      '2': 'beamPower',
      '3': 'thrusterSpeed',
      '4': 'cargoBay',
      '5': 'cometScanner',
    };
    const key = hotkeyMap[e.key];
    if (key) {
      e.preventDefault();
      handleBuyUpgrade(key);
      return;
    }
    if (e.key === '6') {
      const preview = getSectorJumpPreview(state);
      if (preview.canJump) {
        e.preventDefault();
        openJumpModal();
      }
    }
  }

  // Hiding the tab always locks the shell first, which calls pause('away'); only flush here.
  function onVisibilityChange(): void {
    if (!destroyed && document.hidden) persistState();
  }

  function creditAwayTime(sinceMs: number): void {
    const offline = computeOfflineGain(sinceMs, Date.now(), computeSteadyStateRate(state));
    if (offline.gained <= 0) return;
    state.crystals += offline.gained;
    state.sectorCrystalsEarned += offline.gained;
    state.totalCrystalsEarned += offline.gained;
    refreshHudDom();
    persistState();
    if (offline.elapsedSec >= MIN_OFFLINE_TOAST_SECONDS) {
      const capNote = offline.clamped ? ` ${t('(8h max)')}` : '';
      showToast(
        t('+{n} crystals while away ({time})', {
          n: formatCompactNumber(offline.gained),
          time: formatElapsedDuration(offline.elapsedSec) + capNote,
        })
      );
    }
  }

  surface.canvas.addEventListener('pointermove', onCanvasPointerMove);
  surface.canvas.addEventListener('pointerdown', onCanvasPointerDown);
  window.addEventListener('keydown', onKeyDown);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  // Update simulation tick
  function update(dt: number): void {
    // Update toast fade timer even if modal is open
    if (toastEl) {
      toastTimer -= dt;
      if (toastTimer <= 0) {
        toastEl.remove();
        toastEl = null;
      }
    } else if (twistToastDue) {
      showTwistToast();
    }

    if (shellPaused) return;

    const simDt = fx.update(dt);
    if (!hintDismissed) {
      hintTimer += simDt;
      if (hintTimer >= 7.5) {
        dismissHint();
      }
    }

    // Analytical continuous crystal accrual matches computeSteadyStateRate(state)
    const rate = metrics.totalRate;
    const gained = rate * simDt;
    if (Number.isFinite(gained) && gained > 0) {
      state.crystals += gained;
      state.sectorCrystalsEarned += gained;
      state.totalCrystalsEarned += gained;
    }

    stationAngle += simDt * 0.32;
    stationPulse = Math.max(0, stationPulse - simDt * 2.8);
    unloadFloatCooldown = Math.max(0, unloadFloatCooldown - simDt);

    // Update drifting asteroids strictly within safe-area orbit rings
    for (const ast of asteroids) {
      ast.orbitAngle += ast.orbitSpeed * simDt;
      ast.rotation += ast.rotSpeed * simDt;
      const rx = bounds.minRx + (bounds.maxRx - bounds.minRx) * ast.rxFrac;
      const ry = bounds.minRy + (bounds.maxRy - bounds.minRy) * ast.ryFrac;
      ast.x = bounds.cx + Math.cos(ast.orbitAngle) * rx;
      ast.y = bounds.cy + Math.sin(ast.orbitAngle) * ry;
      if (ast.spawnScale < 1) {
        ast.spawnScale = Math.min(1, ast.spawnScale + simDt * 2.6);
      }
      if (ast.hitFlash > 0) {
        ast.hitFlash = Math.max(0, ast.hitFlash - simDt * 4);
      }
    }

    // Update autonomous drones
    const visualSpeed = Math.min(340, metrics.flightSpeed * 0.92);
    const maxMineSec = 2.6 / (getSectorTwist(state.sector)?.beam ?? 1);
    const mineDuration = Math.max(0.55, Math.min(maxMineSec, metrics.mineTimeSec));
    const dockRadius = 24;

    for (let i = 0; i < drones.length; i++) {
      const d = drones[i];
      let target = asteroids.find((a) => a.id === d.targetAsteroidId);
      if (!target && asteroids.length > 0) {
        target = asteroids[i % asteroids.length];
        d.targetAsteroidId = target.id;
      }
      if (!target) continue;

      if (d.state === 'outbound') {
        // Stand-off point just outside asteroid rim toward station
        const dxCenter = d.x - target.x;
        const dyCenter = d.y - target.y;
        const distCenter = Math.hypot(dxCenter, dyCenter) || 1;
        const standOff = target.radius + 26;
        const goalX = target.x + (dxCenter / distCenter) * standOff;
        const goalY = target.y + (dyCenter / distCenter) * standOff;
        const dx = goalX - d.x;
        const dy = goalY - d.y;
        const dist = Math.hypot(dx, dy);

        if (dist <= visualSpeed * simDt + 4) {
          d.x = goalX;
          d.y = goalY;
          d.angle = Math.atan2(target.y - d.y, target.x - d.x);
          d.state = 'mining';
          d.mineProgress = 0;
        } else {
          d.angle = Math.atan2(dy, dx);
          d.x += (dx / dist) * visualSpeed * simDt;
          d.y += (dy / dist) * visualSpeed * simDt;
        }
      } else if (d.state === 'mining') {
        // Track asteroid smoothly while beaming
        const angleFromAst = Math.atan2(d.y - target.y, d.x - target.x);
        const standOff = target.radius + 26;
        const desiredX = target.x + Math.cos(angleFromAst) * standOff;
        const desiredY = target.y + Math.sin(angleFromAst) * standOff;
        d.x += (desiredX - d.x) * Math.min(1, simDt * 10);
        d.y += (desiredY - d.y) * Math.min(1, simDt * 10);
        d.angle = Math.atan2(target.y - d.y, target.x - d.x);

        d.beamPhase = (d.beamPhase + simDt * 2.2) % 1;
        d.mineProgress += simDt / mineDuration;
        target.hp -= (simDt / mineDuration) * 34;
        target.hitFlash = 0.45;

        // Periodic impact sparks at asteroid rim
        d.sparkAccum += simDt;
        if (d.sparkAccum >= 0.22) {
          d.sparkAccum = 0;
          const hitX = target.x - Math.cos(d.angle) * target.radius * 0.85;
          const hitY = target.y - Math.sin(d.angle) * target.radius * 0.85;
          fx.burst(hitX, hitY, theme.shapes[target.colorIdx], 2, {
            speedMin: 18,
            speedMax: 55,
            size: 2.2,
            life: 0.28,
            shape: 'square',
          });
        }

        if (target.hp <= 0) {
          // Asteroid depleted — shatter & warp in fresh
          fx.burst(target.x, target.y, theme.shapes[target.colorIdx], 10, {
            speedMin: 30,
            speedMax: 110,
            size: 3,
            life: 0.42,
            shape: 'triangle',
          });
          target.hp = target.maxHp;
          target.orbitAngle += 0.55;
          target.spawnScale = 0.1;
          target.colorIdx = (target.colorIdx + 2) % 8;
        }

        if (d.mineProgress >= 1) {
          d.state = 'returning';
          d.mineProgress = 1;
        }
      } else if (d.state === 'returning') {
        const dx = bounds.cx - d.x;
        const dy = bounds.cy - d.y;
        const dist = Math.hypot(dx, dy);

        // Emit crystal shard return trail motes
        d.trailAccum += simDt;
        if (d.trailAccum >= 0.055 && shardMotes.length < 180) {
          d.trailAccum = 0;
          shardMotes.push({
            x: d.x + (Math.random() - 0.5) * 4,
            y: d.y + (Math.random() - 0.5) * 4,
            life: 0.45,
            maxLife: 0.45,
            colorIdx: d.colorIdx,
          });
        }

        if (dist <= dockRadius + visualSpeed * simDt) {
          d.state = 'unloading';
          d.unloadTimer = metrics.unloadSec * 0.88;
          stationPulse = 1;
          if (unloadFloatCooldown <= 0) {
            unloadFloatCooldown = 0.65;
            const haul =
              metrics.cargoCapacity *
              metrics.sectorMultiplier *
              metrics.fleetTierMultiplier *
              metrics.oreMultiplier;
            fx.floatText(
              bounds.cx + (Math.random() - 0.5) * 24,
              bounds.cy - 28,
              `+${formatCompactNumber(haul)}`,
              theme.shapes[d.colorIdx],
              { size: 12, life: 0.78, vy: -30 }
            );
          }
        } else {
          d.angle = Math.atan2(dy, dx);
          d.x += (dx / dist) * visualSpeed * simDt;
          d.y += (dy / dist) * visualSpeed * simDt;
        }
      } else {
        d.unloadTimer -= simDt;
        if (d.unloadTimer <= 0) {
          d.state = 'outbound';
          d.targetAsteroidId = pickAsteroidForDrone(i + Math.floor(stationAngle * 3));
        }
      }
    }

    // Update crystal shard return trails
    for (let i = shardMotes.length - 1; i >= 0; i--) {
      shardMotes[i].life -= simDt;
      if (shardMotes[i].life <= 0) {
        shardMotes.splice(i, 1);
      }
    }

    // Spawn & update golden comets
    cometSpawnTimer -= simDt;
    const maxComets = 2 * (getSectorTwist(state.sector)?.cometRate ?? 1);
    if (cometSpawnTimer <= 0 && comets.length < maxComets) {
      spawnComet();
      const interval = getCometSpawnInterval(state.upgrades.cometScanner, state.sector);
      cometSpawnTimer = interval * (0.85 + Math.random() * 0.3);
    }

    for (let i = comets.length - 1; i >= 0; i--) {
      const comet = comets[i];
      comet.x += comet.vx * simDt;
      comet.y += comet.vy * simDt;
      comet.pulsePhase += simDt * 5;
      comet.trail.push({ x: comet.x, y: comet.y });
      if (comet.trail.length > 20) {
        comet.trail.shift();
      }
      if (
        comet.x < -80 ||
        comet.x > surface.width + 80 ||
        comet.y < -80 ||
        comet.y > surface.height + 80
      ) {
        comets.splice(i, 1);
      }
    }

    // Throttled HUD DOM refresh (~10 Hz)
    hudRefreshTimer += simDt;
    if (hudRefreshTimer >= 0.1) {
      hudRefreshTimer = 0;
      refreshHudDom();
    }

    // Throttled autosave every 8s
    autosaveTimer += simDt;
    if (autosaveTimer >= AUTOSAVE_INTERVAL_SEC) {
      autosaveTimer = 0;
      persistState();
    }
  }

  function render(): void {
    const { ctx: c, width, height } = surface;
    const isLight = theme.mode === 'light';
    const twistId = getSectorTwist(state.sector)?.id;

    // 1. Background fill
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    c.save();
    fx.shake.apply(c);

    // 2. Orbital dot-grid (dark: 0.18 / light: 0.55 for Daylight Office crispness), blown into streaks by solar wind
    const dotStep = 28;
    const dotW = twistId === 'solar-wind' ? 11 : 2;
    c.fillStyle = isLight ? theme.border : theme.inkMuted;
    c.globalAlpha = isLight ? 0.55 : 0.18;
    const startX = (bounds.cx % dotStep) - dotStep;
    const startY = (bounds.cy % dotStep) - dotStep;
    for (let x = startX; x < width + dotStep; x += dotStep) {
      for (let y = startY; y < height + dotStep; y += dotStep) {
        c.fillRect(x - 1, y - 1, dotW, 2);
      }
    }
    c.globalAlpha = 1;

    // 3. Concentric elliptical orbital guide tracks (strictly inside safe-area bounds)
    const ringFracs = [0.14, 0.56, 0.94];
    c.save();
    c.strokeStyle = theme.border;
    c.lineWidth = 1.2;
    c.setLineDash([4, 6]);
    c.globalAlpha = isLight ? 0.72 : 0.42;
    for (const frac of ringFracs) {
      const rx = bounds.minRx + (bounds.maxRx - bounds.minRx) * frac;
      const ry = bounds.minRy + (bounds.maxRy - bounds.minRy) * frac;
      c.beginPath();
      c.ellipse(bounds.cx, bounds.cy, rx, ry, 0, 0, Math.PI * 2);
      c.stroke();
    }
    c.setLineDash([]);
    c.restore();

    // 4. Crystal shard return trails
    for (const mote of shardMotes) {
      const t = Math.max(0, mote.life / mote.maxLife);
      const sz = 2.2 + t * 2.4;
      c.save();
      c.translate(mote.x, mote.y);
      c.rotate(Math.PI / 4);
      c.globalAlpha = t * (isLight ? 0.85 : 0.75);
      c.fillStyle = theme.shapes[mote.colorIdx];
      c.fillRect(-sz / 2, -sz / 2, sz, sz);
      c.restore();
    }

    // 5. Dual-stroke mining beams (0.22 outer ribbon + solid 2px theme.shapes core)
    for (const d of drones) {
      if (d.state !== 'mining') continue;
      const target = asteroids.find((a) => a.id === d.targetAsteroidId);
      if (!target) continue;

      const beamColor = theme.shapes[d.colorIdx];
      const noseX = d.x + Math.cos(d.angle) * 9;
      const noseY = d.y + Math.sin(d.angle) * 9;
      const hitX = target.x - Math.cos(d.angle) * target.radius * 0.78;
      const hitY = target.y - Math.sin(d.angle) * target.radius * 0.78;

      c.save();
      c.lineCap = 'round';
      // Outer ribbon (0.22 alpha)
      c.strokeStyle = beamColor;
      c.globalAlpha = 0.22;
      c.lineWidth = 7.5;
      c.beginPath();
      c.moveTo(noseX, noseY);
      c.lineTo(hitX, hitY);
      c.stroke();

      // Solid 2px core (1.0 alpha — crisp on Daylight Office)
      c.globalAlpha = 1;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(noseX, noseY);
      c.lineTo(hitX, hitY);
      c.stroke();

      // Traveling energy bead along beam
      const bx = noseX + (hitX - noseX) * d.beamPhase;
      const by = noseY + (hitY - noseY) * d.beamPhase;
      c.fillStyle = beamColor;
      c.beginPath();
      c.arc(bx, by, 2.8, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // 6. Faceted drifting asteroids
    for (const ast of asteroids) {
      const accentColor = theme.shapes[ast.colorIdx];
      const r = ast.radius * ast.spawnScale;
      if (r <= 1) continue;

      c.save();
      c.translate(ast.x, ast.y);
      c.rotate(ast.rotation);

      // Outer faceted rock polygon
      c.beginPath();
      const n = ast.vertices.length;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const vr = r * ast.vertices[i];
        const px = Math.cos(a) * vr;
        const py = Math.sin(a) * vr;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();

      c.fillStyle = theme.surface;
      c.fill();
      c.strokeStyle = ast.hitFlash > 0.1 ? accentColor : theme.border;
      c.lineWidth = twistId === 'hard-rock' ? 4 : ast.hitFlash > 0.1 ? 2.2 : 1.6;
      c.stroke();

      // Inner crystal mineral vein facet
      const vein = twistId === 'rich-ore' ? 1.45 : 1;
      c.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.35;
        const vr = r * vein * (i % 2 === 0 ? 0.52 : 0.28);
        const px = Math.cos(a) * vr;
        const py = Math.sin(a) * vr;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
      c.fillStyle = accentColor;
      c.globalAlpha = isLight ? 0.34 : 0.38;
      c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = accentColor;
      c.lineWidth = 1.4;
      c.stroke();

      c.restore();

      // Subtle harvest depletion arc around asteroid
      if (ast.hp < ast.maxHp) {
        const frac = Math.max(0.05, ast.hp / ast.maxHp);
        c.save();
        c.strokeStyle = accentColor;
        c.globalAlpha = 0.72;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(ast.x, ast.y, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
        c.stroke();
        c.restore();
      }
    }

    // 7. Central rotating geometric Orbital Station
    const stationScale = 1 + stationPulse * 0.09;
    c.save();
    c.translate(bounds.cx, bounds.cy);
    c.scale(stationScale, stationScale);

    // Outer counter-rotating telemetry ring
    c.save();
    c.rotate(-stationAngle * 0.65);
    c.strokeStyle = theme.accent;
    c.globalAlpha = isLight ? 0.42 : 0.34;
    c.lineWidth = 1.5;
    c.setLineDash([8, 6]);
    c.beginPath();
    c.arc(0, 0, 32, 0, Math.PI * 2);
    c.stroke();
    c.setLineDash([]);
    c.restore();

    // Main rotating hexagonal station chassis
    c.save();
    c.rotate(stationAngle);
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const px = Math.cos(a) * 22;
      const py = Math.sin(a) * 22;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
    c.fillStyle = theme.surface;
    c.fill();
    c.strokeStyle = theme.accent;
    c.lineWidth = 2.2;
    c.stroke();

    // Docking pylons on alternating vertices
    c.strokeStyle = theme.inkMuted;
    c.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      c.beginPath();
      c.moveTo(Math.cos(a) * 22, Math.sin(a) * 22);
      c.lineTo(Math.cos(a) * 28, Math.sin(a) * 28);
      c.stroke();
    }

    // Inner crystal reactor core
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const px = Math.cos(a) * 9.5;
      const py = Math.sin(a) * 9.5;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
    c.fillStyle = theme.accent;
    c.globalAlpha = 0.28 + stationPulse * 0.35;
    c.fill();
    c.globalAlpha = 1;
    c.strokeStyle = theme.accent;
    c.lineWidth = 1.6;
    c.stroke();
    c.restore();
    c.restore();

    // 8. Autonomous Mining Drones
    const tier = metrics.fleetTier;
    for (const d of drones) {
      const droneColor = theme.shapes[d.colorIdx];
      c.save();
      c.translate(d.x, d.y);
      c.rotate(d.angle);

      // Fleet Tier 2+ wing chevron halo
      if (tier >= 2) {
        c.strokeStyle = droneColor;
        c.globalAlpha = 0.65;
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(-4, -10);
        c.lineTo(4, -7);
        c.moveTo(-4, 10);
        c.lineTo(4, 7);
        c.stroke();
        c.globalAlpha = 1;
      }

      // Drone diamond-chevron hull
      c.beginPath();
      c.moveTo(9, 0);
      c.lineTo(-5, -6);
      c.lineTo(-2.5, 0);
      c.lineTo(-5, 6);
      c.closePath();
      c.fillStyle = theme.surface;
      c.fill();
      c.strokeStyle = droneColor;
      c.lineWidth = 1.9;
      c.stroke();

      // Cargo indicator dot when carrying ore
      if (
        d.state === 'returning' ||
        d.state === 'unloading' ||
        (d.state === 'mining' && d.mineProgress > 0.35)
      ) {
        c.fillStyle = droneColor;
        c.beginPath();
        c.arc(1.5, 0, 2.5, 0, Math.PI * 2);
        c.fill();
      }

      c.restore();
    }

    // 9. Clickable Golden Comets (deep amber outline + bright fill + clear trajectory trail)
    const cometOutline = theme.shapes[6]; // Burnt orange / deep amber in Light, warm orange in Dark
    const cometFill = theme.warning;
    for (const comet of comets) {
      // Tapered trajectory trail
      if (comet.trail.length > 1) {
        c.save();
        c.lineCap = 'round';
        for (let i = 1; i < comet.trail.length; i++) {
          const frac = i / comet.trail.length;
          c.strokeStyle = cometFill;
          c.globalAlpha = frac * (isLight ? 0.55 : 0.45);
          c.lineWidth = 1.5 + frac * 6;
          c.beginPath();
          c.moveTo(comet.trail[i - 1].x, comet.trail[i - 1].y);
          c.lineTo(comet.trail[i].x, comet.trail[i].y);
          c.stroke();
        }
        c.restore();
      }

      // Pulsing clickable target reticle ring
      const pulse = 0.5 + 0.5 * Math.sin(comet.pulsePhase);
      c.save();
      c.strokeStyle = cometOutline;
      c.globalAlpha = 0.45 + pulse * 0.35;
      c.lineWidth = 1.5;
      c.setLineDash([4, 4]);
      c.beginPath();
      c.arc(comet.x, comet.y, comet.radius + 7 + pulse * 3, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
      c.restore();

      // Comet core body (deep amber outline + bright golden fill)
      c.save();
      c.translate(comet.x, comet.y);
      c.rotate(comet.pulsePhase * 0.35);
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const r = i % 2 === 0 ? comet.radius : comet.radius * 0.62;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
      c.fillStyle = cometFill;
      c.fill();
      c.strokeStyle = cometOutline;
      c.lineWidth = 2.4;
      c.stroke();

      // Inner facet highlight (uses theme.canvasBg at soft alpha — zero hardcoded hex)
      c.beginPath();
      c.arc(0, 0, comet.radius * 0.32, 0, Math.PI * 2);
      c.fillStyle = theme.canvasBg;
      c.globalAlpha = 0.55;
      c.fill();
      c.restore();
    }

    // 10. FX layer (particles, shockwaves, floating text)
    fx.render(c);
    c.restore();
  }

  // Initialize entities & HUD
  twistToastDue = getSectorTwist(state.sector) !== null && state.twistSeen !== state.sector;
  initAsteroids();
  syncScoreHud(true);
  syncVisualDrones();
  refreshHudDom();
  persistState();

  if (startupOfflineBanner) {
    const capNote = startupOfflineBanner.clamped ? ` ${t('(8h max)')}` : '';
    showToast(
      t('+{n} crystals while away ({time})', {
        n: formatCompactNumber(startupOfflineBanner.gained),
        time: formatElapsedDuration(startupOfflineBanner.elapsedSec) + capNote,
      })
    );
  }

  const loop = createGameLoop((dt) => {
    if (destroyed) return;
    update(dt);
    render();
  });
  loop.start();

  return {
    pause(reason) {
      if (reason === 'away' && awaySinceMs === null) awaySinceMs = Date.now();
      if (shellPaused) return;
      shellPaused = true;
      loop.stop();
      persistState();
    },
    resume() {
      if (!shellPaused) return;
      shellPaused = false;
      if (awaySinceMs !== null) {
        const since = awaySinceMs;
        awaySinceMs = null;
        creditAwayTime(since);
      }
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
    resize(w, h) {
      surface.resize(w, h);
      bounds = measureBounds();
      render();
    },
    onThemeChange(next) {
      theme = next;
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      loop.stop();
      persistState();
      surface.canvas.removeEventListener('pointermove', onCanvasPointerMove);
      surface.canvas.removeEventListener('pointerdown', onCanvasPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      closeModal();
      surface.destroy();
      ctx.container.innerHTML = '';
    },
  };
}
