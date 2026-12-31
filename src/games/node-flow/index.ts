import './style.css';
import { createHiDPICanvas, drawLabel, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import { isSidewaysPhone, isTouch } from '../../core/viewport';
import { formatFixed } from '../../core/i18n';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import {
  CONTRACT_RETRY_SECONDS,
  CONTRACT_WAIT_AFTER_CLAIM,
  CONTRACT_WAIT_AFTER_SKIP,
  checkContract,
  createContractState,
  describeContract,
  nextTurn,
  offerContract,
} from './contracts';
import {
  GRID_COLS,
  GRID_ROWS,
  MAX_UPGRADE_LEVEL,
  NODE_META,
  STARTING_CURRENCY,
  computeBoardRefund,
  computeOfflineGain,
  computeThroughput,
  createEmptyUpgrades,
  createInitialSaveState,
  createStarterGraph,
  formatCompactNumber,
  formatRate,
  getAmplifierMultiplier,
  getGeneratorBaseOutput,
  getNodeCost,
  getNodeCount,
  getNodeRefund,
  getPrestigePreview,
  getPulseSpeedMultiplier,
  getUpgradeCost,
  insertIntoWire,
  sanitizeSaveState,
  validateAddEdge,
  wouldExceedHopLimit,
  MAX_HOP_DEPTH,
  wouldCreateCycle,
  type GraphEdge,
  type GraphNode,
  type NodeFlowSaveState,
  type NodeType,
  type ThroughputResult,
  type UpgradeKey,
} from './graph';
import { t, type Text } from './tr';

type ToolMode = 'select' | NodeType | 'eraser';

interface Point {
  x: number;
  y: number;
}

interface GridMetrics {
  cellSize: number;
  originX: number;
  originY: number;
  nodeRadius: number;
}

interface RejectedEdgeAnim {
  fromId: string;
  toId: string;
  timer: number;
  maxTimer: number;
}

interface UpgradeDef {
  key: UpgradeKey;
  label: Text;
  formatEffect: (lv: number) => string;
}

/** Reserved floating dock safe-area bands (in CSS px) */
const SAFE_TOP = 76;
const SAFE_BOTTOM = 72;

/** Contracts wait for a network with something to rearrange */
const CONTRACT_MIN_NODES = 4;

const UPGRADE_DEFS: readonly UpgradeDef[] = [
  {
    key: 'pulseSpeed',
    label: 'Pulse Speed',
    formatEffect: (lv) =>
      `×${formatFixed(getPulseSpeedMultiplier({ pulseSpeed: lv, ampBoost: 0, genOverclock: 0 }), 2)}`,
  },
  {
    key: 'ampBoost',
    label: 'Amp Boost',
    formatEffect: (lv) =>
      `×${formatFixed(getAmplifierMultiplier({ pulseSpeed: 0, ampBoost: lv, genOverclock: 0 }), 1)}`,
  },
  {
    key: 'genOverclock',
    label: 'Gen Overclock',
    formatEffect: (lv) =>
      t('{n}/s', {
        n: formatFixed(getGeneratorBaseOutput({ pulseSpeed: 0, ampBoost: 0, genOverclock: lv }), 1),
      }),
  },
];

const TOOL_ICONS: Record<ToolMode, string> = {
  select: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2.5L12.5 8L8 9.2L6.2 13.5L3 2.5Z"/></svg>`,
  generator: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>`,
  amplifier: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="2.5" width="11" height="11" rx="2.5"/><path d="M5.5 5.5L8 8L5.5 10.5M8.8 5.5L11.3 8L8.8 10.5"/></svg>`,
  splitter: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="8,2 13.5,5 13.5,11 8,14 2.5,11 2.5,5"/><path d="M5 8H8.2L10.8 6M8.2 8L10.8 10"/></svg>`,
  sink: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><polygon points="8,1.8 14.2,8 8,14.2 1.8,8"/><polygon points="8,5.2 10.8,8 8,10.8 5.2,8"/></svg>`,
  eraser: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 4.2L11.8 11.8M11.8 4.2L4.2 11.8"/></svg>`,
};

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

function evalCubicBezier(p0: Point, c1: Point, c2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * c1.x + 3 * u * tt * c2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * c1.y + 3 * u * tt * c2.y + ttt * p3.y,
  };
}

function evalCubicTangent(p0: Point, c1: Point, c2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const x =
    3 * u * u * (c1.x - p0.x) +
    6 * u * t * (c2.x - c1.x) +
    3 * t * t * (p3.x - c2.x);
  const y =
    3 * u * u * (c1.y - p0.y) +
    6 * u * t * (c2.y - c1.y) +
    3 * t * t * (p3.y - c2.y);
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
}

function computeEdgeCurve(
  fromPos: Point,
  toPos: Point,
  nodeRadius: number
): { p0: Point; c1: Point; c2: Point; p3: Point } {
  const dx = toPos.x - fromPos.x;
  const dy = toPos.y - fromPos.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;

  const rim = Math.min(nodeRadius + 2, dist * 0.35);
  const p0 = { x: fromPos.x + ux * rim, y: fromPos.y + uy * rim };
  const p3 = { x: toPos.x - ux * rim, y: toPos.y - uy * rim };

  const span = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  const bend = Math.max(24, Math.min(96, span * 0.38));

  if (Math.abs(dx) >= Math.abs(dy) * 0.45) {
    const dir = dx >= 0 ? 1 : -1;
    const c1 = { x: p0.x + dir * bend, y: p0.y };
    const c2 = { x: p3.x - dir * bend, y: p3.y };
    return { p0, c1, c2, p3 };
  }

  const dirY = dy >= 0 ? 1 : -1;
  const c1 = { x: p0.x, y: p0.y + dirY * bend };
  const c2 = { x: p3.x, y: p3.y - dirY * bend };
  return { p0, c1, c2, p3 };
}

function distToCurve(
  pt: Point,
  curve: { p0: Point; c1: Point; c2: Point; p3: Point },
  samples = 22
): number {
  let minSq = Infinity;
  for (let i = 0; i <= samples; i++) {
    const p = evalCubicBezier(curve.p0, curve.c1, curve.c2, curve.p3, i / samples);
    const dSq = (pt.x - p.x) * (pt.x - p.x) + (pt.y - p.y) * (pt.y - p.y);
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}

function hashPhase(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return (Math.abs(h) % 1000) / 1000;
}

function getNodeColor(type: NodeType, theme: ThemePalette): string {
  switch (type) {
    case 'generator':
      return theme.shapes[2]; // Emerald
    case 'amplifier':
      return theme.shapes[0]; // Sky
    case 'splitter':
      return theme.shapes[3]; // Amber
    case 'sink':
      return theme.shapes[1]; // Violet
  }
}

function drawRoundedRectPath(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.lineTo(x + w - rad, y);
  c.quadraticCurveTo(x + w, y, x + w, y + rad);
  c.lineTo(x + w, y + h - rad);
  c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  c.lineTo(x + rad, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rad);
  c.lineTo(x, y + rad);
  c.quadraticCurveTo(x, y, x + rad, y);
  c.closePath();
}

export function createGame(ctx: GameContext): GameInstance {
  let theme: ThemePalette = ctx.getTheme();
  let destroyed = false;
  let shellPaused = false;
  /** Set while locked behind the cover; that time is credited on resume or next open */
  let awaySinceMs: number | null = null;
  let activeModal: 'restart' | 'prestige' | null = null;

  // Load & sanitize persisted state
  const nowStartup = Date.now();
  const loaded = sanitizeSaveState(ctx.loadState<NodeFlowSaveState | null>(null), nowStartup);
  let state: NodeFlowSaveState = loaded.state;
  let nextIdCounter = 1;
  for (const n of state.graph.nodes) {
    const m = /(\d+)$/.exec(n.id);
    if (m) nextIdCounter = Math.max(nextIdCounter, Number(m[1]) + 1);
  }
  for (const e of state.graph.edges) {
    const m = /(\d+)$/.exec(e.id);
    if (m) nextIdCounter = Math.max(nextIdCounter, Number(m[1]) + 1);
  }
  const genId = (prefix: string): string => `${prefix}_${nextIdCounter++}`;

  let throughput: ThroughputResult = computeThroughput(
    state.graph,
    state.upgrades,
    state.prestigeMult
  );

  // Interaction state
  let activeTool: ToolMode = 'select';
  let selectedNodeId: string | null = null;
  let hoveredNodeId: string | null = null;
  let hoveredEdgeId: string | null = null;
  let pointerPos: Point | null = null;
  let pointerInside = false;

  // Drag-to-wire state
  let dragPointerId: number | null = null;
  let dragStartNodeId: string | null = null;
  let dragStartPos: Point | null = null;
  let isDraggingWire = false;

  // Visual animation state
  const fx = new FxSystem();
  let pulsePhase = 0;
  let simClock = 0;
  let saveAccum = 0;
  let hudAccum = 0;
  let lastHudSub = '';
  let lastHudRate = -1;
  let rejectedEdge: RejectedEdgeAnim | null = null;
  const nodePopAnim = new Map<string, number>();
  const sinkPulseAnim = new Map<string, number>();
  let sinkFloatCooldown = 0;

  let toastTimeout: ReturnType<typeof setTimeout> | null = null;

  // ============================================================================
  // DOM Scaffolding (Full-Bleed Canvas + Sleek Floating --hud-surface Docks)
  // ============================================================================
  const root = document.createElement('div');
  root.className = 'nf-root';

  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'nf-canvas-wrap';

  // Top Floating Dock Wrapper (pointer-events: none; gaps pass through)
  const dockTop = document.createElement('div');
  dockTop.className = 'nf-dock-top';

  // Top-Left Island: Tool Palette with Icons + Hotkey Badges
  const toolsIsland = document.createElement('div');
  toolsIsland.className = 'nf-island nf-island-tools';
  guardDockElement(toolsIsland);

  const toolButtons = new Map<ToolMode, HTMLButtonElement>();
  const toolCostEls = new Map<NodeType, HTMLSpanElement>();
  let ampLabelEl: HTMLSpanElement | null = null;

  const createToolBtn = (
    mode: ToolMode,
    label: Text,
    keyHint: string,
    iconClass: string,
    nodeType?: NodeType
  ): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `nf-tool-btn${mode === 'eraser' ? ' nf-tool-eraser' : ''}`;
    btn.dataset.tool = mode;
    btn.title = nodeType
      ? `${t(NODE_META[nodeType].label)}: ${t(NODE_META[nodeType].description)} (${keyHint})`
      : `${t(label)} (${keyHint})`;

    const iconEl = document.createElement('span');
    iconEl.className = `nf-tool-icon ${iconClass}`;
    iconEl.innerHTML = TOOL_ICONS[mode];
    btn.appendChild(iconEl);

    const textSpan = document.createElement('span');
    textSpan.textContent = t(label);
    if (nodeType === 'amplifier') {
      ampLabelEl = textSpan;
    }
    btn.appendChild(textSpan);

    if (nodeType) {
      const costSpan = document.createElement('span');
      costSpan.className = 'nf-tool-cost';
      toolCostEls.set(nodeType, costSpan);
      btn.appendChild(costSpan);
    }

    const kbdSpan = document.createElement('kbd');
    kbdSpan.className = 'arcade-kbd nf-tool-kbd';
    kbdSpan.textContent = keyHint;
    btn.appendChild(kbdSpan);

    btn.addEventListener('click', () => {
      btn.blur();
      ctx.audio.playClick();
      setTool(mode);
    });

    toolButtons.set(mode, btn);
    return btn;
  };

  toolsIsland.append(
    createToolBtn('select', 'Wire', '1', 'nf-icon-select'),
    createToolBtn('generator', 'Gen', '2', 'nf-icon-gen', 'generator'),
    createToolBtn('amplifier', 'Amp ×2', '3', 'nf-icon-amp', 'amplifier'),
    createToolBtn('splitter', 'Split', '4', 'nf-icon-split', 'splitter'),
    createToolBtn('sink', 'Sink', '5', 'nf-icon-sink', 'sink'),
    createToolBtn('eraser', 'Erase', '6', 'nf-icon-eraser')
  );

  // Top-Right Island: Pulses + Prestige Pill
  const statusIsland = document.createElement('div');
  statusIsland.className = 'nf-island nf-island-status';
  guardDockElement(statusIsland);

  const currencyReadout = document.createElement('div');
  currencyReadout.className = 'nf-currency-readout';
  const currencyLabel = document.createElement('span');
  currencyLabel.className = 'nf-currency-label';
  currencyLabel.textContent = t('Pulses');
  const currencyValEl = document.createElement('span');
  currencyValEl.className = 'nf-currency-val';
  const multBadgeEl = document.createElement('span');
  multBadgeEl.className = 'nf-mult-badge';
  currencyReadout.append(currencyLabel, currencyValEl, multBadgeEl);

  const statusDivider = document.createElement('span');
  statusDivider.className = 'nf-divider';

  const prestigeBtn = document.createElement('button');
  prestigeBtn.type = 'button';
  prestigeBtn.className = 'nf-prestige-btn';
  prestigeBtn.addEventListener('click', () => {
    prestigeBtn.blur();
    const preview = getPrestigePreview(state.runEarned, state.prestigeMult);
    if (!preview.canPrestige) return;
    ctx.audio.playClick();
    openPrestigeModal();
  });

  statusIsland.append(currencyReadout, statusDivider, prestigeBtn);
  dockTop.append(toolsIsland, statusIsland);

  // Dismissible First-Goal Objective Hint (offset neatly below top docks)
  const hintBar = document.createElement('div');
  hintBar.className = 'nf-hint';
  guardDockElement(hintBar);
  const hintDot = document.createElement('span');
  hintDot.className = 'nf-hint-dot';
  const hintText = document.createElement('span');
  hintText.textContent = t('Place an Amplifier and wire Generator → Amplifier → Sink');
  const hintCloseBtn = document.createElement('button');
  hintCloseBtn.type = 'button';
  hintCloseBtn.className = 'nf-hint-dismiss';
  hintCloseBtn.setAttribute('aria-label', t('Dismiss hint'));
  hintCloseBtn.textContent = '×';
  hintCloseBtn.addEventListener('click', () => {
    hintCloseBtn.blur();
    ctx.audio.playClick();
    state.hintDismissed = true;
    hintBar.hidden = true;
    persistState();
    syncContract();
    measureSafeArea();
  });
  hintBar.append(hintDot, hintText, hintCloseBtn);

  // Contract card: takes the place of the hint once that is gone
  const contractEl = document.createElement('div');
  contractEl.className = 'nf-contract';
  const contractToggle = document.createElement('button');
  contractToggle.type = 'button';
  contractToggle.className = 'nf-contract-toggle';
  const contractBody = document.createElement('div');
  contractBody.className = 'nf-contract-body';
  const contractGoal = document.createElement('span');
  contractGoal.className = 'nf-contract-goal';
  const contractFlow = document.createElement('span');
  contractFlow.className = 'nf-contract-check';
  const contractShape = document.createElement('span');
  contractShape.className = 'nf-contract-check';
  const contractReward = document.createElement('span');
  contractReward.className = 'nf-contract-reward';
  contractReward.title = t('Contract pulses can be spent, but do not count towards Prestige');
  const contractClaim = document.createElement('button');
  contractClaim.type = 'button';
  contractClaim.className = 'nf-contract-btn nf-contract-claim';
  const contractSkip = document.createElement('button');
  contractSkip.type = 'button';
  contractSkip.className = 'nf-contract-btn';
  contractSkip.textContent = t('Skip');
  contractBody.append(contractGoal, contractFlow, contractShape, contractReward, contractSkip, contractClaim);
  contractEl.append(contractToggle, contractBody);
  guardDockElement(contractToggle);
  guardDockElement(contractBody);

  contractToggle.addEventListener('click', () => {
    contractToggle.blur();
    if (!isContractOpen() && state.contracts.active?.done) {
      claimContract();
      return;
    }
    ctx.audio.playClick();
    state.contracts.open = !isContractOpen();
    persistState();
    syncContract();
    measureSafeArea();
  });
  contractClaim.addEventListener('click', () => {
    contractClaim.blur();
    claimContract();
  });
  contractSkip.addEventListener('click', () => {
    contractSkip.blur();
    const { active } = state.contracts;
    if (!active || active.done) return;
    ctx.audio.playClick();
    endContract(CONTRACT_WAIT_AFTER_SKIP);
  });

  // Bottom Floating Dock Wrapper: Upgrades + Contextual Whisper
  const dockBottom = document.createElement('div');
  dockBottom.className = 'nf-dock-bottom';

  const upgradesIsland = document.createElement('div');
  upgradesIsland.className = 'nf-island nf-island-upgrades';
  guardDockElement(upgradesIsland);

  const upgradesList = document.createElement('div');
  upgradesList.className = 'nf-upgrades-list';

  const upgradeButtons = new Map<
    UpgradeKey,
    { btn: HTMLButtonElement; lvEl: HTMLSpanElement; effectEl: HTMLSpanElement; costEl: HTMLSpanElement }
  >();

  for (const def of UPGRADE_DEFS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nf-upgrade-btn';

    const nameEl = document.createElement('span');
    nameEl.textContent = t(def.label);

    const metaWrap = document.createElement('span');
    metaWrap.className = 'nf-upgrade-meta';
    const lvEl = document.createElement('span');
    lvEl.className = 'nf-upgrade-lv';
    const effectEl = document.createElement('span');
    effectEl.className = 'nf-upgrade-effect';
    metaWrap.append(lvEl, effectEl);

    const costEl = document.createElement('span');
    costEl.className = 'nf-upgrade-cost';

    btn.append(nameEl, metaWrap, costEl);
    btn.addEventListener('click', () => {
      btn.blur();
      buyUpgrade(def.key);
    });

    upgradesList.appendChild(btn);
    upgradeButtons.set(def.key, { btn, lvEl, effectEl, costEl });
  }

  const bottomDivider = document.createElement('span');
  bottomDivider.className = 'nf-divider nf-divider-bottom';

  const whisperEl = document.createElement('div');
  whisperEl.className = 'nf-whisper';

  upgradesIsland.append(upgradesList, bottomDivider, whisperEl);
  dockBottom.appendChild(upgradesIsland);

  // Toast element (.arcade-toast)
  const toastEl = document.createElement('div');
  toastEl.className = 'arcade-toast nf-toast';
  toastEl.hidden = true;

  // Confirmation Modal Overlay (.arcade-overlay + .arcade-modal)
  const modalOverlay = document.createElement('div');
  modalOverlay.className = 'arcade-overlay';
  modalOverlay.hidden = true;
  guardDockElement(modalOverlay);

  const modalBox = document.createElement('div');
  modalBox.className = 'arcade-modal';
  modalOverlay.appendChild(modalBox);

  root.append(canvasWrap, dockTop, hintBar, contractEl, dockBottom, toastEl, modalOverlay);
  ctx.container.replaceChildren(root);

  // Create HiDPI canvas inside full-bleed canvasWrap
  const surface = createHiDPICanvas(canvasWrap);

  // ============================================================================
  // Helpers: Toast, Persistence, Throughput, Safe-Area Grid Metrics
  // ============================================================================
  const showToast = (
    message: string,
    tone: 'neutral' | 'danger' | 'success' = 'neutral',
    durationMs = 2400
  ): void => {
    toastEl.textContent = message;
    toastEl.className = `arcade-toast nf-toast${
      tone === 'danger' ? ' nf-toast-danger' : tone === 'success' ? ' nf-toast-success' : ''
    }`;
    toastEl.hidden = false;
    if (toastTimeout !== null) {
      clearTimeout(toastTimeout);
    }
    toastTimeout = setTimeout(() => {
      toastEl.hidden = true;
      toastTimeout = null;
    }, durationMs);
  };

  const persistState = (): void => {
    state.savedAtMs = awaySinceMs ?? Date.now();
    ctx.saveState(state);
  };

  const recomputeThroughput = (reportPeak = true): void => {
    throughput = computeThroughput(state.graph, state.upgrades, state.prestigeMult);
    if (reportPeak && throughput.pulsesPerSec > state.peakFlow + 1e-6) {
      state.peakFlow = throughput.pulsesPerSec;
      ctx.submitScore(throughput.pulsesPerSec);
    }

    if (!state.hintDismissed && throughput.pulsesPerSec >= 2 * state.prestigeMult) {
      const hasAmp = state.graph.nodes.some((n) => n.type === 'amplifier');
      if (hasAmp) {
        state.hintDismissed = true;
        hintBar.hidden = true;
        showToast(t('Nice! Add a Splitter for parallel Amplifier chains'), 'success', 3200);
        persistState();
        syncContract();
        measureSafeArea();
      }
    }
    checkActiveContract();
  };

  // ============================================================================
  // Contracts
  // ============================================================================
  /** Folded at first on a phone held sideways, where the open card stands over the upgrades */
  const isContractOpen = (): boolean => state.contracts.open ?? !isSidewaysPhone();

  const checkActiveContract = (): void => {
    const { active } = state.contracts;
    if (!active || active.done) return;
    if (!checkContract(active, state.graph, state.upgrades, throughput).done) return;
    active.done = true;
    ctx.audio.playLevelUp();
    showToast(t('Contract done: claim {n} pulses', { n: formatCompactNumber(active.reward) }), 'success', 3200);
  };

  const endContract = (wait: number): void => {
    const { active } = state.contracts;
    if (!active) return;
    state.contracts.turn = nextTurn(active.kind);
    state.contracts.active = null;
    state.contracts.wait = wait;
    persistState();
    syncUI();
  };

  const claimContract = (): void => {
    const { active } = state.contracts;
    if (!active?.done) return;
    // Not added to runEarned: see __tests__/pacing.test.ts
    state.currency += active.reward;
    ctx.audio.playWin();
    showToast(t('Contract paid {n} pulses', { n: formatCompactNumber(active.reward) }), 'success', 2200);
    endContract(CONTRACT_WAIT_AFTER_CLAIM);
  };

  const tickContract = (dt: number): void => {
    const { contracts } = state;
    if (contracts.active || !state.hintDismissed || state.graph.nodes.length < CONTRACT_MIN_NODES) return;
    contracts.wait -= dt;
    if (contracts.wait > 0) return;
    contracts.active = offerContract(state, contracts.turn);
    contracts.wait = contracts.active ? 0 : CONTRACT_RETRY_SECONDS;
    persistState();
    syncUI();
  };

  const syncContract = (): void => {
    const { active, wait } = state.contracts;
    const open = isContractOpen();
    contractEl.hidden = !state.hintDismissed;
    root.classList.toggle('is-contract-open', open && state.hintDismissed);
    contractEl.classList.toggle('is-open', open);
    contractEl.classList.toggle('is-done', Boolean(active?.done));
    contractBody.hidden = !open;
    contractToggle.setAttribute('aria-expanded', String(open));

    const seconds = Math.ceil(wait);
    const waiting =
      state.graph.nodes.length < CONTRACT_MIN_NODES
        ? t('Contracts start at {n} nodes', { n: CONTRACT_MIN_NODES })
        : t('Next contract in {time}', {
            time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
          });
    const pay = active ? `+${formatCompactNumber(active.reward)}` : '';
    contractToggle.textContent = open || !active ? t('Contract') : active.done ? t('Claim {pay}', { pay }) : t('Contract');
    contractToggle.setAttribute(
      'aria-label',
      open ? t('Hide contract') : active?.done ? t('Claim {pay} pulses', { pay }) : t('Show contract')
    );

    for (const el of [contractFlow, contractShape, contractReward]) el.hidden = !active;
    contractSkip.hidden = !active || active.done;
    contractClaim.hidden = !active?.done;
    if (!active) {
      contractGoal.textContent = waiting;
      return;
    }
    const check = checkContract(active, state.graph, state.upgrades, throughput);
    contractGoal.textContent = describeContract(active);
    contractFlow.textContent = formatRate(throughput.pulsesPerSec);
    contractFlow.classList.toggle('is-met', check.flowOk || active.done);
    contractShape.textContent = check.shapeText;
    contractShape.classList.toggle('is-met', check.shapeOk || active.done);
    contractReward.textContent = pay;
    contractClaim.textContent = t('Claim {pay}', { pay });
  };

  /**
   * Computes grid projection strictly inside [SAFE_TOP, height - SAFE_BOTTOM]
   * so no placed node or flow badge is ever hidden behind the floating studio docks.
   */
  let safeTop = SAFE_TOP;
  let safeBottom = SAFE_BOTTOM;
  let safeLeft = 0;
  let safeRight = 0;
  /** Height of the contract card, which has a fixed size so that the grid stays put */
  let contractReserve = 0;
  /** Docks wrap onto extra rows on phones, so reserve their real height (never less than desktop) */
  const measureSafeArea = (): void => {
    if (isSidewaysPhone()) {
      // The panels stand left and right of the grid
      safeTop = 4;
      safeBottom = 4;
      safeLeft = toolsIsland.offsetLeft + toolsIsland.offsetWidth;
      safeRight = root.clientWidth - Math.min(statusIsland.offsetLeft, upgradesIsland.offsetLeft);
      hintBar.style.top = '';
      contractEl.style.top = '';
      contractReserve = 0;
      return;
    }
    safeLeft = 0;
    safeRight = 0;
    safeTop = Math.max(SAFE_TOP, dockTop.offsetTop + dockTop.offsetHeight + 8);
    safeBottom = Math.max(SAFE_BOTTOM, root.clientHeight - dockBottom.offsetTop + 8);
    hintBar.style.top = safeTop > SAFE_TOP ? `${safeTop}px` : '';
    contractEl.style.top = hintBar.style.top;
    contractReserve = contractEl.offsetHeight + 4;
  };

  const getGridMetrics = (): GridMetrics => {
    const w = surface.width - safeLeft - safeRight;
    const h = surface.height;
    const sidePad = Math.max(32, Math.min(58, w * 0.055));
    const hintReserve = !state.hintDismissed ? 34 : Math.max(8, contractReserve);
    const topBound = safeTop + hintReserve + 14;
    const bottomBound = Math.max(topBound + 110, h - safeBottom - 26);
    const availW = Math.max(120, w - sidePad * 2);
    const availH = Math.max(110, bottomBound - topBound);
    const cellW = availW / (GRID_COLS - 1);
    const cellH = availH / (GRID_ROWS - 1);
    const cellSize = Math.max(22, Math.min(72, Math.min(cellW, cellH)));
    const totalW = cellSize * (GRID_COLS - 1);
    const totalH = cellSize * (GRID_ROWS - 1);
    const originX = Math.round(safeLeft + (w - totalW) / 2);
    const originY = Math.round(topBound + (availH - totalH) / 2);
    // Small grids: keep a gap between neighbouring nodes
    const nodeRadius = Math.min(24, Math.max(Math.min(15, cellSize * 0.42), cellSize * 0.36));
    return { cellSize, originX, originY, nodeRadius };
  };

  const isInsideSafeArea = (y: number, margin = 0): boolean =>
    y - margin >= safeTop && y + margin <= surface.height - safeBottom;

  const gridToScreen = (gx: number, gy: number, m: GridMetrics): Point => ({
    x: m.originX + gx * m.cellSize,
    y: m.originY + gy * m.cellSize,
  });

  const screenToGrid = (x: number, y: number, m: GridMetrics): { gx: number; gy: number; dist: number } => {
    const gx = Math.max(0, Math.min(GRID_COLS - 1, Math.round((x - m.originX) / m.cellSize)));
    const gy = Math.max(0, Math.min(GRID_ROWS - 1, Math.round((y - m.originY) / m.cellSize)));
    const p = gridToScreen(gx, gy, m);
    return { gx, gy, dist: Math.hypot(x - p.x, y - p.y) };
  };

  const findNodeById = (id: string | null): GraphNode | undefined =>
    id ? state.graph.nodes.find((n) => n.id === id) : undefined;

  const findNodeAtCell = (gx: number, gy: number): GraphNode | undefined =>
    state.graph.nodes.find((n) => n.gx === gx && n.gy === gy);

  const hitTestNode = (pt: Point, m: GridMetrics): GraphNode | null => {
    const hitR = m.nodeRadius + 7;
    let best: GraphNode | null = null;
    let bestDist = hitR;
    for (const node of state.graph.nodes) {
      const p = gridToScreen(node.gx, node.gy, m);
      const d = Math.hypot(pt.x - p.x, pt.y - p.y);
      if (d <= bestDist) {
        bestDist = d;
        best = node;
      }
    }
    return best;
  };

  const hitTestEdge = (pt: Point, m: GridMetrics): GraphEdge | null => {
    let best: GraphEdge | null = null;
    let bestDist = 12;
    for (const edge of state.graph.edges) {
      const fromNode = findNodeById(edge.from);
      const toNode = findNodeById(edge.to);
      if (!fromNode || !toNode) continue;
      const curve = computeEdgeCurve(
        gridToScreen(fromNode.gx, fromNode.gy, m),
        gridToScreen(toNode.gx, toNode.gy, m),
        m.nodeRadius
      );
      const d = distToCurve(pt, curve);
      if (d <= bestDist) {
        bestDist = d;
        best = edge;
      }
    }
    return best;
  };

  // ============================================================================
  // UI Sync (Clean Stage sublabel without duplicating Pulses/Currency)
  // ============================================================================
  const syncHudScore = (force = false): void => {
    const nCount = state.graph.nodes.length;
    const eCount = state.graph.edges.length;
    const sub = `${t(nCount === 1 ? '{n} node' : '{n} nodes', { n: nCount })} · ${t(
      eCount === 1 ? '{n} wire' : '{n} wires',
      { n: eCount }
    )}`;
    const rate = throughput.pulsesPerSec;
    if (force || sub !== lastHudSub || Math.abs(rate - lastHudRate) > 1e-6) {
      lastHudSub = sub;
      lastHudRate = rate;
      ctx.onScoreUpdate(rate, sub);
    }
  };

  const syncWhisper = (): void => {
    if (selectedNodeId) {
      const sel = findNodeById(selectedNodeId);
      if (sel) {
        const meta = NODE_META[sel.type];
        whisperEl.textContent =
          meta.maxOutputs > 0
            ? t('{name} selected · Click target to wire · Del to refund', { name: t(meta.label) })
            : t('{name} selected · Del or right-click to refund', { name: t(meta.label) });
        return;
      }
    }
    if (activeTool === 'eraser') {
      whisperEl.textContent = t('Click node (100% refund) or wire to remove');
    } else if (activeTool === 'select') {
      whisperEl.textContent = isTouch()
        ? t('Drag from node to node to wire · Eraser refunds 100%')
        : t('Drag or click nodes to wire · Right-click refunds 100%');
    } else {
      const meta = NODE_META[activeTool];
      whisperEl.textContent = t('Click dot to place {name} · Drag nodes to wire', { name: t(meta.label) });
    }
  };

  const syncUI = (): void => {
    hintBar.hidden = state.hintDismissed;

    for (const [mode, btn] of toolButtons) {
      btn.classList.toggle('is-active', activeTool === mode);
    }

    const ampMult = getAmplifierMultiplier(state.upgrades);
    if (ampLabelEl) {
      ampLabelEl.textContent = t('Amp ×{n}', { n: formatFixed(ampMult, ampMult % 1 === 0 ? 0 : 1) });
    }

    const nodeTypes: NodeType[] = ['generator', 'amplifier', 'splitter', 'sink'];
    for (const type of nodeTypes) {
      const count = getNodeCount(state.graph, type);
      const cost = getNodeCost(type, count);
      const costEl = toolCostEls.get(type);
      if (costEl) {
        costEl.textContent = cost === 0 ? t('Free') : formatCompactNumber(cost);
      }
      const btn = toolButtons.get(type);
      if (btn) {
        btn.classList.toggle('is-unaffordable', state.currency + 1e-6 < cost);
      }
    }

    currencyValEl.textContent = formatCompactNumber(state.currency);
    multBadgeEl.textContent = `×${formatFixed(state.prestigeMult, 1)}`;

    const preview = getPrestigePreview(state.runEarned, state.prestigeMult);
    const nextMult = formatFixed(preview.nextMult, 1);
    prestigeBtn.disabled = !preview.canPrestige;
    prestigeBtn.classList.toggle('is-ready', preview.canPrestige);
    if (preview.canPrestige) {
      prestigeBtn.textContent = t(preview.atMaxGain ? 'Reset for ×{n} mult (max)' : 'Reset for ×{n} mult', { n: nextMult });
      prestigeBtn.title = preview.atMaxGain
        ? t(
            'Prestige now to lock in ×{n} permanent multiplier. This is the most one prestige can add.',
            { n: nextMult }
          )
        : t('Prestige now to lock in ×{n} permanent multiplier', { n: nextMult });
    } else {
      prestigeBtn.textContent = t('Prestige ×{n} ({now}/{goal})', {
        n: nextMult,
        now: formatCompactNumber(state.runEarned),
        goal: formatCompactNumber(preview.threshold),
      });
      prestigeBtn.title = t('Earn {goal} pulses this run to unlock ×{n} permanent multiplier', {
        goal: formatCompactNumber(preview.threshold),
        n: nextMult,
      });
    }

    for (const def of UPGRADE_DEFS) {
      const refs = upgradeButtons.get(def.key);
      if (!refs) continue;
      const lv = state.upgrades[def.key];
      const maxed = lv >= MAX_UPGRADE_LEVEL;
      const cost = getUpgradeCost(def.key, lv);
      const affordable = !maxed && state.currency + 1e-6 >= cost;
      refs.lvEl.textContent = maxed ? t('MAX') : t('Lv.{n}', { n: lv });
      refs.effectEl.textContent = def.formatEffect(lv);
      refs.costEl.textContent = maxed ? '—' : formatCompactNumber(cost);
      refs.btn.disabled = !affordable;
      refs.btn.classList.toggle('is-affordable', affordable);
    }

    syncContract();
    syncWhisper();
    syncHudScore();
  };

  const setTool = (mode: ToolMode): void => {
    activeTool = mode;
    if (mode !== 'select') {
      selectedNodeId = null;
    }
    syncUI();
  };

  // ============================================================================
  // Graph Mutations (Place, Wire, Remove with 100% Refund, Upgrades, Prestige)
  // ============================================================================
  const placeNode = (type: NodeType, gx: number, gy: number): void => {
    const m = getGridMetrics();
    const pos = gridToScreen(gx, gy, m);
    if (!isInsideSafeArea(pos.y, m.nodeRadius * 0.5)) {
      ctx.audio.playFail();
      showToast(t('Place nodes inside the open grid area'), 'danger', 1600);
      return;
    }
    if (findNodeAtCell(gx, gy)) return;
    const count = getNodeCount(state.graph, type);
    const cost = getNodeCost(type, count);
    if (state.currency + 1e-6 < cost) {
      ctx.audio.playFail();
      showToast(t('Need {n} pulses for {name}', { n: formatCompactNumber(cost), name: t(NODE_META[type].label) }), 'danger', 1800);
      return;
    }

    state.currency = Math.max(0, state.currency - cost);
    const node: GraphNode = { id: genId('n'), type, gx, gy };
    const wire = hitTestEdge(pos, m);
    state.graph.nodes.push(node);
    if (wire) insertIntoWire(state.graph, node.id, wire.id, genId('e'));
    nodePopAnim.set(node.id, 0);

    const color = getNodeColor(type, theme);
    fx.shockwave(pos.x, pos.y, color, { startRadius: 8, maxRadius: m.nodeRadius * 2.2, life: 0.34 });
    fx.burst(pos.x, pos.y, color, 10, { speedMin: 40, speedMax: 135, size: 3.5, life: 0.38 });
    if (cost > 0) {
      fx.floatText(pos.x, pos.y - m.nodeRadius - 6, `-${formatCompactNumber(cost)}`, theme.inkMuted, {
        size: 12,
        life: 0.65,
      });
    }
    ctx.audio.playMerge(type === 'sink' ? 3 : type === 'splitter' ? 2 : 1);

    recomputeThroughput();
    persistState();
    syncUI();
  };

  const tryAddWire = (fromId: string, toId: string): void => {
    const fromNode = findNodeById(fromId);
    const toNode = findNodeById(toId);
    if (!fromNode || !toNode) return;

    const m = getGridMetrics();
    const fromPos = gridToScreen(fromNode.gx, fromNode.gy, m);
    const toPos = gridToScreen(toNode.gx, toNode.gy, m);

    if (fromId === toId || wouldCreateCycle(state.graph, fromId, toId)) {
      rejectedEdge = { fromId, toId, timer: 0.48, maxTimer: 0.48 };
      fx.shakeScreen(4.5, 0.22);
      ctx.audio.playFail();
      showToast(t('No loops allowed'), 'danger', 2100);
      return;
    }

    if (wouldExceedHopLimit(state.graph, fromId, toId)) {
      rejectedEdge = { fromId, toId, timer: 0.48, maxTimer: 0.48 };
      ctx.audio.playFail();
      showToast(t('Pulses fade after {n} wires — shorten this chain', { n: MAX_HOP_DEPTH }), 'danger', 3000);
      return;
    }

    const check = validateAddEdge(state.graph, fromId, toId);
    if (!check.ok) {
      if (check.reason === 'output-full' && NODE_META[fromNode.type].maxOutputs === 1) {
        state.graph.edges = state.graph.edges.filter((e) => e.from !== fromId);
      } else {
        ctx.audio.playFail();
        if (check.reason === 'sink-output') {
          showToast(t('Core Sinks only receive pulses'), 'danger', 1800);
        } else if (check.reason === 'generator-input') {
          showToast(t('Generators cannot receive incoming wires'), 'danger', 1800);
        } else if (check.reason === 'duplicate') {
          showToast(t('Nodes are already connected'), 'neutral', 1600);
        } else if (check.reason === 'output-full') {
          showToast(t(
              isTouch()
                ? 'Splitter max 2 outputs — erase a wire to remove'
                : 'Splitter max 2 outputs — right-click a wire to remove'
            ), 'danger', 2100);
        }
        return;
      }
    }

    const edge: GraphEdge = { id: genId('e'), from: fromId, to: toId };
    state.graph.edges.push(edge);

    const mid = { x: (fromPos.x + toPos.x) / 2, y: (fromPos.y + toPos.y) / 2 };
    const color = getNodeColor(fromNode.type, theme);
    fx.burst(mid.x, mid.y, color, 8, { speedMin: 30, speedMax: 100, size: 3, life: 0.3 });
    fx.shockwave(toPos.x, toPos.y, color, {
      startRadius: m.nodeRadius * 0.6,
      maxRadius: m.nodeRadius * 1.75,
      life: 0.28,
    });
    ctx.audio.playScore(2);

    recomputeThroughput();
    persistState();
    syncUI();
  };

  const removeNode = (nodeId: string): void => {
    const idx = state.graph.nodes.findIndex((n) => n.id === nodeId);
    if (idx === -1) return;
    const node = state.graph.nodes[idx];
    const countBefore = getNodeCount(state.graph, node.type);
    const refund = getNodeRefund(node.type, countBefore);

    state.graph.nodes.splice(idx, 1);
    state.graph.edges = state.graph.edges.filter((e) => e.from !== nodeId && e.to !== nodeId);
    state.currency += refund;

    if (selectedNodeId === nodeId) selectedNodeId = null;
    if (hoveredNodeId === nodeId) hoveredNodeId = null;

    const m = getGridMetrics();
    const pos = gridToScreen(node.gx, node.gy, m);
    fx.burst(pos.x, pos.y, theme.danger, 10, { speedMin: 40, speedMax: 130, size: 3.2, life: 0.35 });
    if (refund > 0) {
      fx.floatText(pos.x, pos.y - 8, t('+{n} refund', { n: formatCompactNumber(refund) }), theme.success, {
        size: 13,
        life: 0.85,
      });
    }
    ctx.audio.playHit();

    recomputeThroughput();
    persistState();
    syncUI();
  };

  const removeEdge = (edgeId: string): void => {
    const idx = state.graph.edges.findIndex((e) => e.id === edgeId);
    if (idx === -1) return;
    const edge = state.graph.edges[idx];
    const fromNode = findNodeById(edge.from);
    const toNode = findNodeById(edge.to);
    state.graph.edges.splice(idx, 1);

    if (hoveredEdgeId === edgeId) hoveredEdgeId = null;

    if (fromNode && toNode) {
      const m = getGridMetrics();
      const curve = computeEdgeCurve(
        gridToScreen(fromNode.gx, fromNode.gy, m),
        gridToScreen(toNode.gx, toNode.gy, m),
        m.nodeRadius
      );
      const mid = evalCubicBezier(curve.p0, curve.c1, curve.c2, curve.p3, 0.5);
      fx.burst(mid.x, mid.y, theme.danger, 7, { speedMin: 30, speedMax: 90, size: 2.8, life: 0.28 });
    }
    ctx.audio.playClick();

    recomputeThroughput();
    persistState();
    syncUI();
  };

  const buyUpgrade = (key: UpgradeKey): void => {
    const lv = state.upgrades[key];
    if (lv >= MAX_UPGRADE_LEVEL) return;
    const cost = getUpgradeCost(key, lv);
    if (state.currency + 1e-6 < cost) {
      ctx.audio.playFail();
      return;
    }
    state.currency = Math.max(0, state.currency - cost);
    state.upgrades[key] = lv + 1;

    ctx.audio.playLevelUp();
    fx.shockwave(surface.width / 2, surface.height / 2, theme.accent, {
      startRadius: 20,
      maxRadius: Math.min(surface.width, surface.height) * 0.36,
      life: 0.45,
      lineWidth: 2,
    });
    const def = UPGRADE_DEFS.find((d) => d.key === key)!;
    showToast(t('{name} upgraded to Lv.{n} ({effect})', {
        name: t(def.label),
        n: lv + 1,
        effect: def.formatEffect(lv + 1),
      }), 'success', 2200);

    recomputeThroughput();
    persistState();
    syncUI();
  };

  // ============================================================================
  // Modals: Safe Restart Confirmation & Prestige Confirmation
  // ============================================================================
  const closeModal = (): void => {
    activeModal = null;
    modalOverlay.hidden = true;
    modalBox.replaceChildren();
  };

  const openRestartModal = (): void => {
    activeModal = 'restart';
    modalBox.replaceChildren();

    const refundAmount = computeBoardRefund(state.graph);

    const h2 = document.createElement('h2');
    h2.textContent = t('Reset Node Flow?');

    const p = document.createElement('p');
    p.textContent =
      t(
        'Choose how you want to reset. Clearing the board refunds 100% of placed nodes (+{n} pulses) while keeping your Upgrades and ×{mult} Prestige multiplier.',
        { n: formatCompactNumber(refundAmount), mult: formatFixed(state.prestigeMult, 1) }
      );

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'arcade-btn arcade-btn-primary';
    clearBtn.textContent = t('Clear Board & Refund Nodes');
    clearBtn.addEventListener('click', () => {
      clearBtn.blur();
      ctx.audio.playClick();
      const refund = computeBoardRefund(state.graph);
      state.graph = createStarterGraph();
      state.currency += refund;
      selectedNodeId = null;
      rejectedEdge = null;
      recomputeThroughput();
      persistState();
      closeModal();
      syncUI();
      showToast(t('Board cleared · +{n} pulses refunded', { n: formatCompactNumber(refund) }), 'success', 2600);
    });

    const fullBtn = document.createElement('button');
    fullBtn.type = 'button';
    fullBtn.className = 'arcade-btn arcade-btn-danger';
    fullBtn.textContent = t('Full Reset');
    fullBtn.addEventListener('click', () => {
      fullBtn.blur();
      ctx.audio.playHit();
      ctx.clearState();
      state = createInitialSaveState(Date.now());
      selectedNodeId = null;
      rejectedEdge = null;
      activeTool = 'select';
      fx.clear();
      recomputeThroughput(false);
      persistState();
      closeModal();
      syncUI();
      syncHudScore(true);
      showToast(t('Full reset complete'), 'neutral', 2000);
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'arcade-btn';
    cancelBtn.textContent = t('Cancel');
    cancelBtn.addEventListener('click', () => {
      cancelBtn.blur();
      ctx.audio.playClick();
      closeModal();
    });

    actions.append(clearBtn, fullBtn, cancelBtn);
    modalBox.append(h2, p, actions);
    modalOverlay.hidden = false;
  };

  const openPrestigeModal = (): void => {
    const preview = getPrestigePreview(state.runEarned, state.prestigeMult);
    if (!preview.canPrestige) return;

    activeModal = 'prestige';
    modalBox.replaceChildren();

    const badge = document.createElement('div');
    badge.className = 'nf-modal-highlight';
    badge.textContent = t('×{a} → ×{b} Permanent Mult', {
      a: formatFixed(preview.currentMult, 1),
      b: formatFixed(preview.nextMult, 1),
    });

    const h2 = document.createElement('h2');
    h2.textContent = t('Prestige Core Overload');

    const p = document.createElement('p');
    p.textContent = `${t('Reset your factory layout, currency, and upgrades to gain a permanent ×{n} throughput multiplier across all Generators.', { n: formatFixed(preview.nextMult, 1) })}${
      state.contracts.active?.done
        ? ` ${t('Claim your finished contract first, or its reward is lost.')}`
        : state.contracts.active
          ? ` ${t('Your open contract ends too.')}`
          : ''
    }`;

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'arcade-btn arcade-btn-primary';
    confirmBtn.textContent = t('Reset for ×{n} permanent mult', { n: formatFixed(preview.nextMult, 1) });
    confirmBtn.addEventListener('click', () => {
      confirmBtn.blur();
      ctx.audio.playWin();
      state.prestigeCount += 1;
      state.prestigeMult = preview.nextMult;
      state.graph = createStarterGraph();
      state.currency = STARTING_CURRENCY;
      state.runEarned = 0;
      state.upgrades = createEmptyUpgrades();
      state.hintDismissed = true;
      // Its goal and reward fit the old factory only
      state.contracts = { ...createContractState(), turn: state.contracts.turn, open: state.contracts.open };
      selectedNodeId = null;
      rejectedEdge = null;
      activeTool = 'select';

      fx.shockwave(surface.width / 2, surface.height / 2, theme.success, {
        startRadius: 16,
        maxRadius: Math.max(surface.width, surface.height) * 0.45,
        life: 0.6,
        lineWidth: 3,
      });
      fx.burst(surface.width / 2, surface.height / 2, theme.success, 24, {
        speedMin: 80,
        speedMax: 260,
        size: 4.5,
        life: 0.65,
      });

      recomputeThroughput();
      persistState();
      closeModal();
      syncUI();
      showToast(t('Prestige complete! Permanent ×{n} active', { n: formatFixed(state.prestigeMult, 1) }), 'success', 3200);
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'arcade-btn';
    cancelBtn.textContent = t('Cancel');
    cancelBtn.addEventListener('click', () => {
      cancelBtn.blur();
      ctx.audio.playClick();
      closeModal();
    });

    actions.append(confirmBtn, cancelBtn);
    modalBox.append(badge, h2, p, actions);
    modalOverlay.hidden = false;
  };

  // ============================================================================
  // Pointer & Keyboard Input (Trackpad-friendly Drag + Click-to-Wire + Right-Click)
  // ============================================================================
  const onPointerDown = (e: PointerEvent): void => {
    if (destroyed || activeModal) return;
    if (e.button === 2) return;
    if (e.button !== 0) return;

    const pos = getPointerPos(surface.canvas, e);
    pointerPos = pos;
    pointerInside = true;
    const m = getGridMetrics();

    const hitNode = hitTestNode(pos, m);

    if (activeTool === 'eraser') {
      if (hitNode) {
        removeNode(hitNode.id);
      } else {
        const hitEdge = hitTestEdge(pos, m);
        if (hitEdge) removeEdge(hitEdge.id);
      }
      return;
    }

    if (hitNode) {
      dragPointerId = e.pointerId;
      dragStartNodeId = hitNode.id;
      dragStartPos = pos;
      isDraggingWire = false;
      try {
        surface.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture unavailable in synthetic test events
      }
      return;
    }

    // Clicked empty grid space
    if (activeTool !== 'select') {
      if (!isInsideSafeArea(pos.y)) {
        ctx.audio.playFail();
        showToast(t('Keep nodes clear of top & bottom docks'), 'danger', 1600);
        return;
      }
      const snapped = screenToGrid(pos.x, pos.y, m);
      if (snapped.dist <= m.cellSize * 0.58) {
        placeNode(activeTool, snapped.gx, snapped.gy);
      }
      return;
    }

    if (selectedNodeId !== null) {
      selectedNodeId = null;
      syncWhisper();
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (destroyed) return;
    const pos = getPointerPos(surface.canvas, e);
    pointerPos = pos;
    pointerInside = true;
    const m = getGridMetrics();

    const hitNode = hitTestNode(pos, m);
    hoveredNodeId = hitNode ? hitNode.id : null;
    hoveredEdgeId = !hitNode ? (hitTestEdge(pos, m)?.id ?? null) : null;

    if (dragStartNodeId && dragStartPos && dragPointerId === e.pointerId) {
      const moveDist = Math.hypot(pos.x - dragStartPos.x, pos.y - dragStartPos.y);
      if (moveDist > 8) {
        isDraggingWire = true;
      }
    }

    if (activeTool === 'eraser') {
      surface.canvas.style.cursor = hoveredNodeId || hoveredEdgeId ? 'pointer' : 'crosshair';
    } else if (isDraggingWire || hoveredNodeId) {
      surface.canvas.style.cursor = 'pointer';
    } else if (activeTool !== 'select') {
      surface.canvas.style.cursor = isInsideSafeArea(pos.y) ? 'crosshair' : 'not-allowed';
    } else {
      surface.canvas.style.cursor = 'default';
    }
  };

  const onPointerUp = (e: PointerEvent): void => {
    if (destroyed) return;
    if (dragPointerId !== e.pointerId || !dragStartNodeId) return;

    const pos = getPointerPos(surface.canvas, e);
    pointerPos = pos;
    const m = getGridMetrics();

    try {
      if (surface.canvas.hasPointerCapture(e.pointerId)) {
        surface.canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    const sourceId = dragStartNodeId;
    const wasDragging = isDraggingWire;
    dragPointerId = null;
    dragStartNodeId = null;
    dragStartPos = null;
    isDraggingWire = false;

    const targetNode = hitTestNode(pos, m);

    if (wasDragging) {
      if (targetNode && targetNode.id !== sourceId) {
        tryAddWire(sourceId, targetNode.id);
      }
      selectedNodeId = null;
      syncWhisper();
      return;
    }

    if (selectedNodeId && selectedNodeId !== sourceId) {
      const prevSource = findNodeById(selectedNodeId);
      if (prevSource && NODE_META[prevSource.type].maxOutputs > 0) {
        tryAddWire(selectedNodeId, sourceId);
        selectedNodeId = null;
        syncWhisper();
        return;
      }
    }

    if (selectedNodeId === sourceId) {
      selectedNodeId = null;
    } else {
      selectedNodeId = sourceId;
      ctx.audio.playClick();
    }
    syncWhisper();
  };

  const onPointerLeave = (): void => {
    pointerInside = false;
    hoveredNodeId = null;
    hoveredEdgeId = null;
  };

  const onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
    if (destroyed || activeModal) return;
    const pos = getPointerPos(surface.canvas, e);
    const m = getGridMetrics();

    const hitNode = hitTestNode(pos, m);
    if (hitNode) {
      removeNode(hitNode.id);
      return;
    }
    const hitEdge = hitTestEdge(pos, m);
    if (hitEdge) {
      removeEdge(hitEdge.id);
    }
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed || shellPaused) return;
    if (activeModal) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.code === 'Delete' || e.code === 'Backspace') {
      if (selectedNodeId) {
        e.preventDefault();
        removeNode(selectedNodeId);
      } else if (hoveredNodeId) {
        e.preventDefault();
        removeNode(hoveredNodeId);
      } else if (hoveredEdgeId) {
        e.preventDefault();
        removeEdge(hoveredEdgeId);
      }
      return;
    }

    if (e.repeat) return;
    switch (e.code) {
      case 'Digit1':
      case 'KeyV':
        setTool('select');
        break;
      case 'Digit2':
        setTool('generator');
        break;
      case 'Digit3':
        setTool('amplifier');
        break;
      case 'Digit4':
        setTool('splitter');
        break;
      case 'Digit5':
        setTool('sink');
        break;
      case 'Digit6':
      case 'KeyX':
        setTool('eraser');
        break;
    }
  };

  surface.canvas.addEventListener('pointerdown', onPointerDown);
  surface.canvas.addEventListener('pointermove', onPointerMove);
  surface.canvas.addEventListener('pointerup', onPointerUp);
  surface.canvas.addEventListener('pointercancel', onPointerUp);
  surface.canvas.addEventListener('pointerleave', onPointerLeave);
  surface.canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);

  // ============================================================================
  // Visibilitychange & Offline Progress
  // ============================================================================
  const applyOfflineReturn = (fromMs: number, showEvenShort = false): void => {
    const offline = computeOfflineGain(fromMs, Date.now(), throughput.pulsesPerSec);
    if (offline.gain > 0) {
      state.currency += offline.gain;
      state.runEarned += offline.gain;
      if (offline.elapsedSec >= 10 || showEvenShort) {
        showToast(
          t('+{n} pulses while away', { n: formatCompactNumber(offline.gain) }),
          'success',
          3600
        );
      }
      persistState();
      syncUI();
    }
  };

  // Hiding the tab always locks the shell first, which calls pause('away'); only flush here.
  const onVisibilityChange = (): void => {
    if (!destroyed && document.hidden) persistState();
  };

  document.addEventListener('visibilitychange', onVisibilityChange);

  // ============================================================================
  // Canvas Rendering (Theme Tokens Only — Layered Geometric Studio Aesthetic)
  // ============================================================================
  const traceNodePath = (c: CanvasRenderingContext2D, type: NodeType, radius: number): void => {
    c.beginPath();
    if (type === 'generator') {
      c.arc(0, 0, radius, 0, Math.PI * 2);
    } else if (type === 'amplifier') {
      const s = radius * 0.92;
      const corner = Math.max(4, radius * 0.28);
      c.moveTo(-s + corner, -s);
      c.lineTo(s - corner, -s);
      c.quadraticCurveTo(s, -s, s, -s + corner);
      c.lineTo(s, s - corner);
      c.quadraticCurveTo(s, s, s - corner, s);
      c.lineTo(-s + corner, s);
      c.quadraticCurveTo(-s, s, -s, s - corner);
      c.lineTo(-s, -s + corner);
      c.quadraticCurveTo(-s, -s, -s + corner, -s);
      c.closePath();
    } else if (type === 'splitter') {
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i;
        const px = Math.cos(angle) * radius * 1.06;
        const py = Math.sin(angle) * radius * 1.06;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
    } else {
      const d = radius * 1.14;
      c.moveTo(0, -d);
      c.lineTo(d, 0);
      c.lineTo(0, d);
      c.lineTo(-d, 0);
      c.closePath();
    }
  };

  const drawNodeShape = (
    c: CanvasRenderingContext2D,
    type: NodeType,
    x: number,
    y: number,
    r: number,
    color: string,
    fillAlpha: number,
    strokeWidth: number,
    energized: boolean,
    sinkShimmer = 0
  ): void => {
    c.save();
    c.translate(x, y);

    // Opaque canvas-matched backing so wires cleanly terminate behind the node
    traceNodePath(c, type, r);
    c.fillStyle = theme.canvasBg;
    c.fill();

    // Outer translucent body tint
    traceNodePath(c, type, r);
    c.globalAlpha = fillAlpha;
    c.fillStyle = color;
    c.fill();

    // Subtle inner faceted bevel layer for tactile geometric depth
    traceNodePath(c, type, r * 0.78);
    c.globalAlpha = theme.mode === 'dark' ? 0.12 : 0.1;
    c.fillStyle = color;
    c.fill();

    // Crisp outer stroke
    traceNodePath(c, type, r);
    c.globalAlpha = 1;
    c.strokeStyle = color;
    c.lineWidth = strokeWidth;
    c.stroke();

    // Node-specific layered geometric animations
    if (type === 'generator') {
      // Rotating geometric tri-arc turbine core
      const rot = simClock * (1.25 + state.upgrades.genOverclock * 0.2);
      c.save();
      c.rotate(rot);
      c.strokeStyle = color;
      c.lineWidth = 1.65;
      c.globalAlpha = 0.72;
      for (let i = 0; i < 3; i++) {
        const a0 = (i * Math.PI * 2) / 3;
        c.beginPath();
        c.arc(0, 0, r * 0.56, a0, a0 + 0.85);
        c.stroke();
      }
      c.restore();

      // Expanding concentric emission pulse ring
      const ringPhase = (simClock * 1.35) % 1;
      c.beginPath();
      c.arc(0, 0, r * (0.24 + ringPhase * 0.62), 0, Math.PI * 2);
      c.globalAlpha = (1 - ringPhase) * 0.55;
      c.lineWidth = 1.4;
      c.strokeStyle = color;
      c.stroke();

      // Solid bright center core
      c.globalAlpha = 1;
      c.beginPath();
      c.arc(0, 0, r * 0.24, 0, Math.PI * 2);
      c.fillStyle = color;
      c.fill();
    } else if (type === 'amplifier') {
      // Subtle pulsing directional energy chevrons behind multiplier
      const pulse = energized ? (simClock * 2.1) % 1 : 0.5;
      c.strokeStyle = color;
      c.lineWidth = 1.5;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      for (let i = 0; i < 2; i++) {
        const shift = energized ? ((pulse + i * 0.5) % 1) : i * 0.45;
        const cx = -r * 0.48 + shift * r * 0.96;
        const alpha = energized ? Math.sin(shift * Math.PI) * 0.42 : 0.16;
        c.globalAlpha = alpha;
        c.beginPath();
        c.moveTo(cx - r * 0.18, -r * 0.36);
        c.lineTo(cx + r * 0.08, 0);
        c.lineTo(cx - r * 0.18, r * 0.36);
        c.stroke();
      }
    } else if (type === 'splitter') {
      // Inner hex ring bevel
      traceNodePath(c, 'splitter', r * 0.72);
      c.globalAlpha = 0.28;
      c.lineWidth = 1.1;
      c.strokeStyle = color;
      c.stroke();

      // Crisp geometric 1 -> 2 fork conduit
      c.globalAlpha = 1;
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(-r * 0.46, 0);
      c.lineTo(0, 0);
      c.lineTo(r * 0.42, -r * 0.36);
      c.moveTo(0, 0);
      c.lineTo(r * 0.42, r * 0.36);
      c.stroke();

      // Traveling split sparks when energized
      if (energized) {
        const st = (simClock * 2.4) % 1;
        c.fillStyle = color;
        c.globalAlpha = 0.9;
        if (st < 0.45) {
          const k = st / 0.45;
          c.beginPath();
          c.arc(-r * 0.46 + r * 0.46 * k, 0, 2.2, 0, Math.PI * 2);
          c.fill();
        } else {
          const k = (st - 0.45) / 0.55;
          c.beginPath();
          c.arc(r * 0.42 * k, -r * 0.36 * k, 2.1, 0, Math.PI * 2);
          c.arc(r * 0.42 * k, r * 0.36 * k, 2.1, 0, Math.PI * 2);
          c.fill();
        }
      }
    } else {
      // Core Sink: shimmering nested harmonic diamond + breathing center
      const breathe = energized ? 0.52 + Math.sin(simClock * 3.4) * 0.07 + sinkShimmer * 0.14 : 0.52;
      traceNodePath(c, 'sink', r * breathe);
      c.globalAlpha = energized ? 0.65 + sinkShimmer * 0.35 : 0.45;
      c.lineWidth = 1.65;
      c.strokeStyle = color;
      c.stroke();

      // Shimmering center diamond core
      traceNodePath(c, 'sink', r * (0.24 + sinkShimmer * 0.12));
      c.globalAlpha = energized ? 0.85 : 0.35;
      c.fillStyle = color;
      c.fill();
    }

    c.restore();
  };

  const drawFlowBadge = (
    c: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    textColor: string,
    borderColor: string
  ): void => {
    c.save();
    c.font = `700 10.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
    const tw = c.measureText(text).width;
    const padX = 6;
    const bw = tw + padX * 2;
    const bh = 17;
    drawRoundedRectPath(c, x - bw / 2, y - bh / 2, bw, bh, 6);
    c.fillStyle = theme.surface;
    c.globalAlpha = theme.mode === 'dark' ? 0.9 : 0.94;
    c.fill();
    c.strokeStyle = borderColor;
    c.lineWidth = 1;
    c.globalAlpha = 0.72;
    c.stroke();
    c.restore();

    drawLabel(c, text, x, y + 0.5, {
      color: textColor,
      fontSize: 10.5,
      fontWeight: 700,
      align: 'center',
      baseline: 'middle',
      mono: true,
    });
  };

  const render = (): void => {
    const { ctx: c, width, height } = surface;
    const m = getGridMetrics();

    c.save();
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    fx.shake.apply(c);

    // 1. Mode-Aware Architectural Studio Dot Grid (dark: 0.18, light: 0.55)
    const dotColor = theme.mode === 'dark' ? theme.inkMuted : theme.border;
    const baseAlpha = theme.mode === 'dark' ? 0.18 : 0.55;
    const majorAlpha = theme.mode === 'dark' ? 0.3 : 0.75;
    c.fillStyle = dotColor;
    c.strokeStyle = dotColor;
    c.lineWidth = 1;

    for (let gy = 0; gy < GRID_ROWS; gy++) {
      for (let gx = 0; gx < GRID_COLS; gx++) {
        const p = gridToScreen(gx, gy, m);
        const isMajor = gx % 3 === 0 && gy % 3 === 0;
        if (isMajor) {
          c.globalAlpha = majorAlpha;
          c.beginPath();
          c.moveTo(p.x - 3.5, p.y);
          c.lineTo(p.x + 3.5, p.y);
          c.moveTo(p.x, p.y - 3.5);
          c.lineTo(p.x, p.y + 3.5);
          c.stroke();
        } else {
          c.globalAlpha = baseAlpha;
          c.beginPath();
          c.arc(p.x, p.y, 1.7, 0, Math.PI * 2);
          c.fill();
        }
      }
    }
    c.globalAlpha = 1;

    // 2. Grid-Snapping Placement Ghost Preview (Green Valid / Red Invalid or Dock-Band)
    if (
      pointerInside &&
      pointerPos &&
      !isDraggingWire &&
      activeTool !== 'select' &&
      activeTool !== 'eraser'
    ) {
      const inSafeBand = isInsideSafeArea(pointerPos.y);
      const cost = getNodeCost(activeTool, getNodeCount(state.graph, activeTool));
      const canAfford = state.currency + 1e-6 >= cost;

      if (!inSafeBand) {
        // Red invalid ghost inside the top/bottom dock safe bands
        c.save();
        c.globalAlpha = 0.5;
        drawNodeShape(c, activeTool, pointerPos.x, pointerPos.y, m.nodeRadius * 0.9, theme.danger, 0.18, 1.8, false);
        c.strokeStyle = theme.danger;
        c.lineWidth = 2;
        c.globalAlpha = 0.9;
        const s = 6;
        c.beginPath();
        c.moveTo(pointerPos.x - s, pointerPos.y - s);
        c.lineTo(pointerPos.x + s, pointerPos.y + s);
        c.moveTo(pointerPos.x + s, pointerPos.y - s);
        c.lineTo(pointerPos.x - s, pointerPos.y + s);
        c.stroke();
        c.restore();
      } else {
        const snapped = screenToGrid(pointerPos.x, pointerPos.y, m);
        if (snapped.dist <= m.cellSize * 0.58) {
          const gp = gridToScreen(snapped.gx, snapped.gy, m);
          const occupied = Boolean(findNodeAtCell(snapped.gx, snapped.gy));
          const dotSafe = isInsideSafeArea(gp.y, m.nodeRadius * 0.5);
          const valid = !occupied && canAfford && dotSafe;
          const ghostColor = valid ? theme.success : theme.danger;

          // Crisp corner snap reticle brackets
          const br = m.nodeRadius + 6;
          const bl = 6;
          c.save();
          c.strokeStyle = ghostColor;
          c.lineWidth = 1.8;
          c.globalAlpha = valid ? 0.85 : 0.78;
          c.beginPath();
          c.moveTo(gp.x - br, gp.y - br + bl);
          c.lineTo(gp.x - br, gp.y - br);
          c.lineTo(gp.x - br + bl, gp.y - br);

          c.moveTo(gp.x + br - bl, gp.y - br);
          c.lineTo(gp.x + br, gp.y - br);
          c.lineTo(gp.x + br, gp.y - br + bl);

          c.moveTo(gp.x + br, gp.y + br - bl);
          c.lineTo(gp.x + br, gp.y + br);
          c.lineTo(gp.x + br - bl, gp.y + br);

          c.moveTo(gp.x - br + bl, gp.y + br);
          c.lineTo(gp.x - br, gp.y + br);
          c.lineTo(gp.x - br, gp.y + br - bl);
          c.stroke();
          c.restore();

          if (!occupied) {
            c.save();
            c.globalAlpha = valid ? 0.5 : 0.45;
            drawNodeShape(c, activeTool, gp.x, gp.y, m.nodeRadius, ghostColor, 0.18, 1.8, false);
            c.restore();
          } else {
            // Subtle red X over occupied cell
            c.save();
            c.strokeStyle = theme.danger;
            c.lineWidth = 2;
            c.globalAlpha = 0.85;
            c.beginPath();
            c.moveTo(gp.x - 6, gp.y - 6);
            c.lineTo(gp.x + 6, gp.y + 6);
            c.moveTo(gp.x + 6, gp.y - 6);
            c.lineTo(gp.x - 6, gp.y + 6);
            c.stroke();
            c.restore();
          }

          const tagText = occupied
            ? t('Occupied')
            : !dotSafe
              ? t('Blocked')
              : !canAfford
                ? t('Need {n}', { n: formatCompactNumber(cost) })
                : cost === 0
                  ? t('Free')
                  : `${formatCompactNumber(cost)}`;
          drawFlowBadge(c, tagText, gp.x, gp.y + m.nodeRadius + 15, ghostColor, ghostColor);
        }
      }
    }

    // 3. Throughput-Scaled Curved Bezier Wires & Dynamic Geometric Pulses
    for (const edge of state.graph.edges) {
      const fromNode = findNodeById(edge.from);
      const toNode = findNodeById(edge.to);
      if (!fromNode || !toNode) continue;

      const fromPos = gridToScreen(fromNode.gx, fromNode.gy, m);
      const toPos = gridToScreen(toNode.gx, toNode.gy, m);
      const curve = computeEdgeCurve(fromPos, toPos, m.nodeRadius);

      const flow = throughput.edgeFlow.get(edge.id) ?? 0;
      const reachesSink = throughput.edgeReachesSink.get(edge.id) ?? false;
      const isHovered = hoveredEdgeId === edge.id;
      const isEraseHover = isHovered && activeTool === 'eraser';

      // Logarithmic throughput factor [0..1] driving wire thickness & pulse velocity
      const flowFactor = flow > 0 ? Math.min(1, Math.log2(1 + flow) / 7) : 0;

      const baseColor = isEraseHover
        ? theme.danger
        : reachesSink
          ? getNodeColor(fromNode.type, theme)
          : flow > 0
            ? theme.warning
            : theme.inkMuted;

      // Layered translucent halo scaled with throughput
      if (reachesSink || isHovered) {
        c.save();
        c.beginPath();
        c.moveTo(curve.p0.x, curve.p0.y);
        c.bezierCurveTo(curve.c1.x, curve.c1.y, curve.c2.x, curve.c2.y, curve.p3.x, curve.p3.y);
        c.strokeStyle = baseColor;
        c.lineWidth = isHovered ? 9.5 : 5.5 + flowFactor * 5;
        c.lineCap = 'round';
        c.globalAlpha = isEraseHover ? 0.28 : theme.mode === 'dark' ? 0.16 : 0.18;
        c.stroke();
        c.restore();
      }

      // Main crisp wire stroke scaled with throughput
      c.save();
      c.beginPath();
      c.moveTo(curve.p0.x, curve.p0.y);
      c.bezierCurveTo(curve.c1.x, curve.c1.y, curve.c2.x, curve.c2.y, curve.p3.x, curve.p3.y);
      c.strokeStyle = baseColor;
      c.lineWidth = isHovered ? 3.2 : reachesSink ? 1.9 + flowFactor * 1.7 : 1.7;
      c.lineCap = 'round';
      if (!reachesSink && !isEraseHover) {
        c.setLineDash([5, 5]);
        c.globalAlpha = flow > 0 ? 0.72 : 0.45;
      }
      c.stroke();
      c.restore();

      // Directional chevron at midpoint
      const mid = evalCubicBezier(curve.p0, curve.c1, curve.c2, curve.p3, 0.5);
      const tan = evalCubicTangent(curve.p0, curve.c1, curve.c2, curve.p3, 0.5);
      const angle = Math.atan2(tan.y, tan.x);
      c.save();
      c.translate(mid.x, mid.y);
      c.rotate(angle);
      c.strokeStyle = baseColor;
      c.lineWidth = 2;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.globalAlpha = reachesSink || isHovered ? 0.95 : 0.55;
      c.beginPath();
      c.moveTo(-4.5, -4);
      c.lineTo(3, 0);
      c.lineTo(-4.5, 4);
      c.stroke();
      c.restore();

      // Animated geometric pulses traveling at throughput-scaled speed & density
      if (flow > 0) {
        const pulseCount = Math.min(5, Math.max(1, Math.round(1 + Math.log2(1 + flow))));
        const phaseOffset = hashPhase(edge.id);
        const speedBoost = 1 + flowFactor * 0.65;
        const edgePhase = (simClock * (0.58 + Math.min(state.upgrades.pulseSpeed, 12) * 0.1) * speedBoost + phaseOffset) % 1;
        const pulseColor = reachesSink ? getNodeColor(fromNode.type, theme) : theme.warning;
        const pulseSize = (reachesSink ? 4.2 : 3.4) + flowFactor * 1.6;

        for (let k = 0; k < pulseCount; k++) {
          const t = (edgePhase + k / pulseCount) % 1;
          const pt = evalCubicBezier(curve.p0, curve.c1, curve.c2, curve.p3, t);
          const ptan = evalCubicTangent(curve.p0, curve.c1, curve.c2, curve.p3, t);
          const pang = Math.atan2(ptan.y, ptan.x);

          c.save();
          c.translate(pt.x, pt.y);
          c.rotate(pang);

          // Soft outer diamond aura
          c.globalAlpha = theme.mode === 'dark' ? 0.28 : 0.24;
          c.fillStyle = pulseColor;
          c.beginPath();
          c.moveTo(pulseSize * 2.0, 0);
          c.lineTo(0, pulseSize * 1.2);
          c.lineTo(-pulseSize * 1.8, 0);
          c.lineTo(0, -pulseSize * 1.2);
          c.closePath();
          c.fill();

          // Crisp inner geometric packet diamond
          c.globalAlpha = 1;
          c.fillStyle = pulseColor;
          c.beginPath();
          c.moveTo(pulseSize * 1.3, 0);
          c.lineTo(0, pulseSize * 0.7);
          c.lineTo(-pulseSize * 1.15, 0);
          c.lineTo(0, -pulseSize * 0.7);
          c.closePath();
          c.fill();
          c.restore();
        }
      }

      // Edge flow rate pill on hover
      if (isHovered && flow > 0) {
        drawFlowBadge(c, formatRate(flow), mid.x, mid.y - 16, baseColor, baseColor);
      }
    }

    // 4. Rejected Cycle Edge Shake Animation
    if (rejectedEdge) {
      const fromNode = findNodeById(rejectedEdge.fromId);
      const toNode = findNodeById(rejectedEdge.toId);
      if (fromNode && toNode) {
        const progress = rejectedEdge.timer / rejectedEdge.maxTimer;
        const jitter = Math.sin(rejectedEdge.timer * 65) * 6 * progress;
        const fromPos = gridToScreen(fromNode.gx, fromNode.gy, m);
        const toPos = gridToScreen(toNode.gx, toNode.gy, m);
        const curve = computeEdgeCurve(fromPos, toPos, m.nodeRadius);
        c.save();
        c.globalAlpha = Math.min(1, progress * 1.4);
        c.strokeStyle = theme.danger;
        c.lineWidth = 3;
        c.setLineDash([7, 4]);
        c.beginPath();
        c.moveTo(curve.p0.x, curve.p0.y);
        c.bezierCurveTo(
          curve.c1.x + jitter,
          curve.c1.y - jitter,
          curve.c2.x - jitter,
          curve.c2.y + jitter,
          curve.p3.x,
          curve.p3.y
        );
        c.stroke();
        c.restore();
      }
    }

    // 5. Interactive Wire Preview (Drag-to-Wire OR Click-Source-to-Target hover)
    const previewSourceId = isDraggingWire ? dragStartNodeId : selectedNodeId;
    if (previewSourceId && pointerInside && pointerPos) {
      const srcNode = findNodeById(previewSourceId);
      if (srcNode && NODE_META[srcNode.type].maxOutputs > 0) {
        const hoveredTarget =
          hoveredNodeId && hoveredNodeId !== previewSourceId ? findNodeById(hoveredNodeId) : null;

        if (isDraggingWire || hoveredTarget) {
          const fromPos = gridToScreen(srcNode.gx, srcNode.gy, m);
          const endPos = hoveredTarget
            ? gridToScreen(hoveredTarget.gx, hoveredTarget.gy, m)
            : pointerPos;
          const curve = computeEdgeCurve(
            fromPos,
            endPos,
            hoveredTarget ? m.nodeRadius : 4
          );

          let previewColor = getNodeColor(srcNode.type, theme);
          let invalidReason: string | null = null;
          if (hoveredTarget) {
            if (wouldCreateCycle(state.graph, srcNode.id, hoveredTarget.id)) {
              previewColor = theme.danger;
              invalidReason = t('Loop!');
            } else if (!NODE_META[hoveredTarget.type].acceptsInput) {
              previewColor = theme.danger;
              invalidReason = t('No Input');
            }
          }

          c.save();
          c.strokeStyle = previewColor;
          c.lineWidth = hoveredTarget ? 2.6 : 2;
          c.setLineDash([6, 5]);
          c.globalAlpha = hoveredTarget ? 0.92 : 0.72;
          c.beginPath();
          c.moveTo(curve.p0.x, curve.p0.y);
          c.bezierCurveTo(curve.c1.x, curve.c1.y, curve.c2.x, curve.c2.y, curve.p3.x, curve.p3.y);
          c.stroke();
          c.restore();

          if (invalidReason && hoveredTarget) {
            const mid = evalCubicBezier(curve.p0, curve.c1, curve.c2, curve.p3, 0.5);
            drawFlowBadge(c, invalidReason, mid.x, mid.y - 14, theme.danger, theme.danger);
          }
        }
      }
    }

    // 6. Layered Animated Geometric Nodes & Crisp Flow Badges
    const ampMult = getAmplifierMultiplier(state.upgrades);
    const ampMultText = `×${formatFixed(ampMult, ampMult % 1 === 0 ? 0 : 1)}`;

    for (const node of state.graph.nodes) {
      const pos = gridToScreen(node.gx, node.gy, m);
      const isSelected = selectedNodeId === node.id || dragStartNodeId === node.id;
      const isHovered = hoveredNodeId === node.id;
      const isEraseHover = isHovered && activeTool === 'eraser';

      const popT = nodePopAnim.get(node.id);
      let scale = 1;
      if (popT !== undefined) {
        const eased = 1 - Math.pow(1 - popT, 3);
        scale = 0.55 + 0.45 * eased + Math.sin(popT * Math.PI) * 0.12;
      }
      const sinkBump = node.type === 'sink' ? (sinkPulseAnim.get(node.id) ?? 0) : 0;
      if (sinkBump > 0) {
        scale += sinkBump * 0.1;
      }

      const r = m.nodeRadius * scale;
      const color = isEraseHover ? theme.danger : getNodeColor(node.type, theme);
      const nodeFlow =
        node.type === 'sink'
          ? (throughput.sinkInputFlow.get(node.id) ?? 0)
          : (throughput.nodeOutputFlow.get(node.id) ?? 0);
      const energized = nodeFlow > 0;

      // Selection / hover halo ring
      if (isSelected || isHovered) {
        c.save();
        c.strokeStyle = isEraseHover ? theme.danger : isSelected ? theme.accent : color;
        c.lineWidth = isSelected ? 2 : 1.5;
        c.setLineDash(isSelected ? [4, 3] : []);
        c.globalAlpha = isSelected ? 0.95 : 0.58;
        c.beginPath();
        c.arc(pos.x, pos.y, r + 6.5, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }

      drawNodeShape(
        c,
        node.type,
        pos.x,
        pos.y,
        r,
        color,
        theme.mode === 'dark' ? 0.22 : 0.15,
        isSelected || isHovered ? 2.5 : 2,
        energized,
        sinkBump
      );

      // Inside crisp multiplier label for Amplifier
      if (node.type === 'amplifier') {
        drawLabel(c, ampMultText, pos.x, pos.y + 0.5, {
          color: theme.ink,
          // Never wider than the node, so a tight chain stays readable
          fontSize: Math.min(Math.max(10, Math.round(r * 0.56)), (r * 2 - 3) / (ampMultText.length * 0.6)),
          fontWeight: 750,
          align: 'center',
          baseline: 'middle',
          mono: true,
        });
      }

      // Crisp pill flow badge underneath active or inspected nodes
      if (node.type === 'generator') {
        drawFlowBadge(c, formatRate(nodeFlow), pos.x, pos.y + m.nodeRadius + 15, color, theme.border);
      } else if (node.type === 'sink') {
        const badgeText = nodeFlow > 0 ? `+${formatRate(nodeFlow)}` : t('SINK');
        drawFlowBadge(
          c,
          badgeText,
          pos.x,
          pos.y + m.nodeRadius + 15,
          nodeFlow > 0 ? theme.success : theme.inkMuted,
          nodeFlow > 0 ? theme.success : theme.border
        );
      } else if (isHovered || isSelected) {
        const badgeText = nodeFlow > 0 ? formatRate(nodeFlow) : t(NODE_META[node.type].shortLabel);
        drawFlowBadge(c, badgeText, pos.x, pos.y + m.nodeRadius + 15, color, color);
      }
    }

    // 7. FX Layer (Shockwaves, Particles, Floating Text)
    fx.render(c);

    c.restore();
  };

  // ============================================================================
  // Main Simulation Tick (createGameLoop with dt <= 0.05s)
  // ============================================================================
  const onTick = (rawDt: number): void => {
    const dt = fx.update(rawDt);
    simClock += dt;

    const speedFactor = 0.58 + Math.min(state.upgrades.pulseSpeed, 12) * 0.1;
    const prevPhase = pulsePhase;
    pulsePhase = (pulsePhase + dt * speedFactor) % 1;

    if (rejectedEdge) {
      rejectedEdge.timer -= dt;
      if (rejectedEdge.timer <= 0) {
        rejectedEdge = null;
      }
    }

    for (const [id, t] of nodePopAnim) {
      const nextT = t + dt * 4.5;
      if (nextT >= 1) nodePopAnim.delete(id);
      else nodePopAnim.set(id, nextT);
    }

    for (const [id, v] of sinkPulseAnim) {
      const nextV = v - dt * 4.2;
      if (nextV <= 0) sinkPulseAnim.delete(id);
      else sinkPulseAnim.set(id, nextV);
    }

    if (sinkFloatCooldown > 0) sinkFloatCooldown -= dt;
    if (throughput.pulsesPerSec > 0 && pulsePhase < prevPhase) {
      const m = getGridMetrics();
      for (const [sinkId, flow] of throughput.sinkInputFlow) {
        if (flow <= 0) continue;
        sinkPulseAnim.set(sinkId, 1);
        if (sinkFloatCooldown <= 0) {
          const sinkNode = findNodeById(sinkId);
          if (sinkNode) {
            const p = gridToScreen(sinkNode.gx, sinkNode.gy, m);
            const packetVal = flow / speedFactor;
            fx.floatText(
              p.x,
              p.y - m.nodeRadius - 6,
              `+${formatCompactNumber(packetVal)}`,
              theme.success,
              {
                size: 12,
                life: 0.72,
                vy: -36,
              }
            );
          }
        }
      }
      if (sinkFloatCooldown <= 0) {
        sinkFloatCooldown = 0.85;
      }
    }

    if (throughput.pulsesPerSec > 0 && !activeModal) {
      const earned = throughput.pulsesPerSec * dt;
      state.currency += earned;
      state.runEarned += earned;
    }
    if (!activeModal) tickContract(dt);

    hudAccum += dt;
    if (hudAccum >= 0.16) {
      hudAccum = 0;
      syncUI();
    }

    saveAccum += dt;
    if (saveAccum >= 8) {
      saveAccum = 0;
      persistState();
    }

    render();
  };

  const loop = createGameLoop(onTick, 0.05);

  const syncLoop = (): void => {
    const shouldRun = !destroyed && !shellPaused;
    if (shouldRun) {
      loop.start();
    } else {
      loop.stop();
    }
  };

  if (!loaded.wasFresh && state.savedAtMs > 0 && throughput.pulsesPerSec > 0) {
    applyOfflineReturn(state.savedAtMs);
  }

  if (throughput.pulsesPerSec > state.peakFlow) {
    state.peakFlow = throughput.pulsesPerSec;
    ctx.submitScore(throughput.pulsesPerSec);
  }
  syncUI();
  syncHudScore(true);

  // The panels change size with their labels (a longer Prestige button wraps onto a new row)
  const dockObserver = new ResizeObserver(() => {
    measureSafeArea();
    render();
  });
  for (const el of [toolsIsland, statusIsland, upgradesIsland]) dockObserver.observe(el);

  const initialResizeRaf = requestAnimationFrame(() => {
    if (!destroyed) {
      surface.resize();
      measureSafeArea();
      render();
    }
  });

  syncLoop();

  return {
    pause(reason) {
      if (reason === 'away' && awaySinceMs === null) awaySinceMs = Date.now();
      if (shellPaused) return;
      shellPaused = true;
      persistState();
      syncLoop();
    },
    resume() {
      if (!shellPaused) return;
      shellPaused = false;
      if (awaySinceMs !== null) {
        const since = awaySinceMs;
        awaySinceMs = null;
        applyOfflineReturn(since);
      }
      syncLoop();
    },
    restart() {
      if (destroyed) return;
      openRestartModal();
    },
    onEscape() {
      if (!activeModal) return false;
      closeModal();
      return true;
    },
    resize() {
      if (destroyed) return;
      surface.resize();
      measureSafeArea();
      render();
    },
    onThemeChange(next) {
      theme = next;
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelAnimationFrame(initialResizeRaf);
      dockObserver.disconnect();
      if (toastTimeout !== null) {
        clearTimeout(toastTimeout);
        toastTimeout = null;
      }
      persistState();
      loop.stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('keydown', onKeyDown);
      surface.canvas.removeEventListener('pointerdown', onPointerDown);
      surface.canvas.removeEventListener('pointermove', onPointerMove);
      surface.canvas.removeEventListener('pointerup', onPointerUp);
      surface.canvas.removeEventListener('pointercancel', onPointerUp);
      surface.canvas.removeEventListener('pointerleave', onPointerLeave);
      surface.canvas.removeEventListener('contextmenu', onContextMenu);
      surface.destroy();
      root.remove();
    },
  };
}
