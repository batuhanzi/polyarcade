import './style.css';
import { createHiDPICanvas, drawLabel, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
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
  sanitizeSaveState,
  validateAddEdge,
  wouldCreateCycle,
  type GraphEdge,
  type GraphNode,
  type NodeFlowSaveState,
  type NodeType,
  type ThroughputResult,
  type UpgradeKey,
} from './graph';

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
  label: string;
  formatEffect: (lv: number) => string;
}

const UPGRADE_DEFS: readonly UpgradeDef[] = [
  {
    key: 'pulseSpeed',
    label: 'Pulse Speed',
    formatEffect: (lv) => `×${getPulseSpeedMultiplier({ pulseSpeed: lv, ampBoost: 0, genOverclock: 0 }).toFixed(2)}`,
  },
  {
    key: 'ampBoost',
    label: 'Amp Boost',
    formatEffect: (lv) => `×${getAmplifierMultiplier({ pulseSpeed: 0, ampBoost: lv, genOverclock: 0 }).toFixed(1)}`,
  },
  {
    key: 'genOverclock',
    label: 'Gen Overclock',
    formatEffect: (lv) => `${getGeneratorBaseOutput({ pulseSpeed: 0, ampBoost: 0, genOverclock: lv }).toFixed(1)}/s`,
  },
];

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
  const bend = Math.max(24, Math.min(96, span * 0.36));

  if (Math.abs(dx) >= Math.abs(dy) * 0.45) {
    const dir = dx >= 0 ? 1 : -1;
    const c1 = { x: p0.x + dir * bend, y: p0.y };
    const c2 = { x: p3.x - dir * bend, y: p3.y };
    return { p0, c1, c2, p3 };
  }

  // Primarily vertical connection: gentle vertical S-curve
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

export function createGame(ctx: GameContext): GameInstance {
  let theme: ThemePalette = ctx.getTheme();
  let destroyed = false;
  let shellPaused = false;
  let isHidden = typeof document !== 'undefined' ? document.hidden : false;
  let hiddenAtMs: number | null = null;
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
  let lastHudCurrencyStr = '';
  let lastHudRate = -1;
  let rejectedEdge: RejectedEdgeAnim | null = null;
  const nodePopAnim = new Map<string, number>();
  const sinkPulseAnim = new Map<string, number>();
  let sinkFloatCooldown = 0;

  // Toast timer
  let toastTimeout: ReturnType<typeof setTimeout> | null = null;

  // ============================================================================
  // DOM Scaffolding (Scoped .nf-* + shared .arcade-* primitives)
  // ============================================================================
  const root = document.createElement('div');
  root.className = 'nf-root';

  // Top Toolbar
  const toolbar = document.createElement('div');
  toolbar.className = 'nf-toolbar';

  const toolGroup = document.createElement('div');
  toolGroup.className = 'nf-tool-group';

  const toolButtons = new Map<ToolMode, HTMLButtonElement>();
  const toolCostEls = new Map<NodeType, HTMLSpanElement>();
  let ampLabelEl: HTMLSpanElement | null = null;

  const createToolBtn = (
    mode: ToolMode,
    label: string,
    keyHint: string,
    swatchClass?: string,
    nodeType?: NodeType
  ): HTMLButtonElement => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `nf-tool-btn${mode === 'eraser' ? ' nf-tool-eraser' : ''}`;
    btn.dataset.tool = mode;

    if (swatchClass) {
      const sw = document.createElement('span');
      sw.className = `nf-tool-swatch ${swatchClass}`;
      btn.appendChild(sw);
    }

    const textSpan = document.createElement('span');
    textSpan.textContent = label;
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

    const keySpan = document.createElement('span');
    keySpan.className = 'nf-tool-key';
    keySpan.textContent = keyHint;
    btn.appendChild(keySpan);

    btn.addEventListener('click', () => {
      btn.blur();
      ctx.audio.playClick();
      setTool(mode);
    });

    toolButtons.set(mode, btn);
    return btn;
  };

  toolGroup.append(
    createToolBtn('select', 'Select / Wire', '1'),
    createToolBtn('generator', 'Generator', '2', 'nf-swatch-gen', 'generator'),
    createToolBtn('amplifier', 'Amplifier ×2', '3', 'nf-swatch-amp', 'amplifier'),
    createToolBtn('splitter', 'Splitter', '4', 'nf-swatch-split', 'splitter'),
    createToolBtn('sink', 'Core Sink', '5', 'nf-swatch-sink', 'sink'),
    createToolBtn('eraser', 'Eraser', '6')
  );

  // Right status: Currency + Prestige
  const statusGroup = document.createElement('div');
  statusGroup.className = 'nf-status-group';

  const currencyPill = document.createElement('div');
  currencyPill.className = 'nf-currency-pill';
  const currencyLabel = document.createElement('span');
  currencyLabel.className = 'nf-currency-label';
  currencyLabel.textContent = 'Pulses';
  const currencyValEl = document.createElement('span');
  currencyValEl.className = 'nf-currency-val';
  const multBadgeEl = document.createElement('span');
  multBadgeEl.className = 'nf-mult-badge';
  currencyPill.append(currencyLabel, currencyValEl, multBadgeEl);

  const prestigeBtn = document.createElement('button');
  prestigeBtn.type = 'button';
  prestigeBtn.className = 'nf-prestige-btn';
  prestigeBtn.addEventListener('click', () => {
    prestigeBtn.blur();
    const preview = getPrestigePreview(state.runEarned, state.prestigeCount, state.prestigeMult);
    if (!preview.canPrestige) return;
    ctx.audio.playClick();
    openPrestigeModal();
  });

  statusGroup.append(currencyPill, prestigeBtn);
  toolbar.append(toolGroup, statusGroup);

  // Canvas Wrapper
  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'nf-canvas-wrap';

  // Dismissible first-goal hint
  const hintBar = document.createElement('div');
  hintBar.className = 'nf-hint';
  const hintDot = document.createElement('span');
  hintDot.className = 'nf-hint-dot';
  const hintText = document.createElement('span');
  hintText.textContent = 'Place an Amplifier and wire Generator → Amplifier → Sink';
  const hintCloseBtn = document.createElement('button');
  hintCloseBtn.type = 'button';
  hintCloseBtn.className = 'nf-hint-dismiss';
  hintCloseBtn.setAttribute('aria-label', 'Dismiss hint');
  hintCloseBtn.textContent = '×';
  hintCloseBtn.addEventListener('click', () => {
    hintCloseBtn.blur();
    ctx.audio.playClick();
    state.hintDismissed = true;
    hintBar.hidden = true;
    persistState();
  });
  hintBar.append(hintDot, hintText, hintCloseBtn);

  // Subtle bottom-left whisper
  const whisperEl = document.createElement('div');
  whisperEl.className = 'nf-whisper';

  canvasWrap.append(hintBar, whisperEl);

  // Bottom Upgrades Bar
  const upgradesBar = document.createElement('div');
  upgradesBar.className = 'nf-upgrades-bar';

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
    nameEl.textContent = def.label;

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

  const networkStatsEl = document.createElement('div');
  networkStatsEl.className = 'nf-network-stats';

  upgradesBar.append(upgradesList, networkStatsEl);

  // Toast element (.arcade-toast)
  const toastEl = document.createElement('div');
  toastEl.className = 'arcade-toast nf-toast';
  toastEl.hidden = true;

  // Confirmation Modal Overlay (.arcade-overlay + .arcade-modal)
  const modalOverlay = document.createElement('div');
  modalOverlay.className = 'arcade-overlay';
  modalOverlay.hidden = true;

  const modalBox = document.createElement('div');
  modalBox.className = 'arcade-modal';
  modalOverlay.appendChild(modalBox);

  root.append(toolbar, canvasWrap, upgradesBar, toastEl, modalOverlay);
  ctx.container.replaceChildren(root);

  // Create HiDPI canvas inside canvasWrap
  const surface = createHiDPICanvas(canvasWrap);

  // ============================================================================
  // Helpers: Toast, Persistence, Throughput, Grid Metrics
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
    state.savedAtMs = Date.now();
    ctx.saveState(state);
  };

  const recomputeThroughput = (reportPeak = true): void => {
    throughput = computeThroughput(state.graph, state.upgrades, state.prestigeMult);
    if (reportPeak && throughput.pulsesPerSec > state.peakFlow + 1e-6) {
      state.peakFlow = throughput.pulsesPerSec;
      ctx.submitScore(throughput.pulsesPerSec);
    }

    // Auto-complete first objective once player wires an Amplifier into an active Sink flow >= 2/s
    if (!state.hintDismissed && throughput.pulsesPerSec >= 2 * state.prestigeMult) {
      const hasAmp = state.graph.nodes.some((n) => n.type === 'amplifier');
      if (hasAmp) {
        state.hintDismissed = true;
        hintBar.hidden = true;
        showToast('Nice! Add a Splitter for parallel Amplifier chains', 'success', 3200);
        persistState();
      }
    }
  };

  const getGridMetrics = (): GridMetrics => {
    const w = surface.width;
    const h = surface.height;
    const sidePad = Math.max(26, Math.min(48, w * 0.055));
    const topPad = state.hintDismissed ? 36 : 54;
    const bottomPad = 42;
    const availW = Math.max(120, w - sidePad * 2);
    const availH = Math.max(100, h - topPad - bottomPad);
    const cellW = availW / (GRID_COLS - 1);
    const cellH = availH / (GRID_ROWS - 1);
    const cellSize = Math.max(26, Math.min(68, Math.min(cellW, cellH)));
    const totalW = cellSize * (GRID_COLS - 1);
    const totalH = cellSize * (GRID_ROWS - 1);
    const originX = Math.round((w - totalW) / 2);
    const originY = Math.round(topPad + (availH - totalH) / 2);
    const nodeRadius = Math.max(15, Math.min(23, cellSize * 0.36));
    return { cellSize, originX, originY, nodeRadius };
  };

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
  // UI Sync
  // ============================================================================
  const syncHudScore = (force = false): void => {
    const currStr = formatCompactNumber(state.currency);
    const rate = throughput.pulsesPerSec;
    if (force || currStr !== lastHudCurrencyStr || Math.abs(rate - lastHudRate) > 1e-6) {
      lastHudCurrencyStr = currStr;
      lastHudRate = rate;
      ctx.onScoreUpdate(rate, `Currency: ${currStr}`);
    }
  };

  const syncWhisper = (): void => {
    if (selectedNodeId) {
      const sel = findNodeById(selectedNodeId);
      if (sel) {
        const meta = NODE_META[sel.type];
        if (meta.maxOutputs > 0) {
          whisperEl.textContent = `Selected ${meta.label} · Click target node to wire · Del / right-click to refund`;
        } else {
          whisperEl.textContent = `Selected ${meta.label} · Del / right-click to refund (100%)`;
        }
        return;
      }
    }
    if (activeTool === 'eraser') {
      whisperEl.textContent = 'Eraser active · Click any node (100% refund) or wire to remove';
    } else if (activeTool === 'select') {
      whisperEl.textContent = 'Drag or click two nodes to wire · Right-click to remove & refund 100%';
    } else {
      const meta = NODE_META[activeTool];
      whisperEl.textContent = `Click any empty dot to place ${meta.label} (${meta.description}) · Drag nodes to wire`;
    }
  };

  const syncUI = (): void => {
    hintBar.hidden = state.hintDismissed;

    // Active tool highlight & costs
    for (const [mode, btn] of toolButtons) {
      btn.classList.toggle('is-active', activeTool === mode);
    }

    const ampMult = getAmplifierMultiplier(state.upgrades);
    if (ampLabelEl) {
      ampLabelEl.textContent = `Amplifier ×${ampMult % 1 === 0 ? ampMult.toFixed(0) : ampMult.toFixed(1)}`;
    }

    const nodeTypes: NodeType[] = ['generator', 'amplifier', 'splitter', 'sink'];
    for (const type of nodeTypes) {
      const count = getNodeCount(state.graph, type);
      const cost = getNodeCost(type, count);
      const costEl = toolCostEls.get(type);
      if (costEl) {
        costEl.textContent = cost === 0 ? 'Free' : formatCompactNumber(cost);
      }
      const btn = toolButtons.get(type);
      if (btn) {
        btn.classList.toggle('is-unaffordable', state.currency + 1e-6 < cost);
      }
    }

    // Currency & Prestige multiplier
    currencyValEl.textContent = formatCompactNumber(state.currency);
    multBadgeEl.textContent = `×${state.prestigeMult.toFixed(1)}`;

    // Prestige button with exact preview
    const preview = getPrestigePreview(state.runEarned, state.prestigeCount, state.prestigeMult);
    prestigeBtn.disabled = !preview.canPrestige;
    prestigeBtn.classList.toggle('is-ready', preview.canPrestige);
    if (preview.canPrestige) {
      prestigeBtn.textContent = `Reset for ×${preview.nextMult.toFixed(1)} permanent mult`;
      prestigeBtn.title = `Prestige now to lock in ×${preview.nextMult.toFixed(1)} permanent throughput multiplier`;
    } else {
      prestigeBtn.textContent = `Prestige → ×${preview.nextMult.toFixed(1)} (${formatCompactNumber(state.runEarned)}/${formatCompactNumber(preview.threshold)})`;
      prestigeBtn.title = `Earn ${formatCompactNumber(preview.threshold)} pulses this run to unlock ×${preview.nextMult.toFixed(1)} permanent multiplier`;
    }

    // Upgrades strip
    for (const def of UPGRADE_DEFS) {
      const refs = upgradeButtons.get(def.key);
      if (!refs) continue;
      const lv = state.upgrades[def.key];
      const maxed = lv >= MAX_UPGRADE_LEVEL;
      const cost = getUpgradeCost(def.key, lv);
      const affordable = !maxed && state.currency + 1e-6 >= cost;
      refs.lvEl.textContent = maxed ? 'MAX' : `Lv.${lv}`;
      refs.effectEl.textContent = def.formatEffect(lv);
      refs.costEl.textContent = maxed ? '—' : formatCompactNumber(cost);
      refs.btn.disabled = !affordable;
      refs.btn.classList.toggle('is-affordable', affordable);
    }

    // Network stats
    networkStatsEl.textContent = `${state.graph.nodes.length} nodes · ${state.graph.edges.length} wires · ${formatRate(throughput.pulsesPerSec)}`;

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
    if (findNodeAtCell(gx, gy)) return;
    const count = getNodeCount(state.graph, type);
    const cost = getNodeCost(type, count);
    if (state.currency + 1e-6 < cost) {
      ctx.audio.playFail();
      showToast(`Need ${formatCompactNumber(cost)} pulses for ${NODE_META[type].label}`, 'danger', 1800);
      return;
    }

    state.currency = Math.max(0, state.currency - cost);
    const node: GraphNode = { id: genId('n'), type, gx, gy };
    state.graph.nodes.push(node);
    nodePopAnim.set(node.id, 0);

    const m = getGridMetrics();
    const pos = gridToScreen(gx, gy, m);
    const color = getNodeColor(type, theme);
    fx.shockwave(pos.x, pos.y, color, { startRadius: 8, maxRadius: m.nodeRadius * 2.1, life: 0.34 });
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

    // Explicit DAG cycle check FIRST so feedback is crystal clear
    if (fromId === toId || wouldCreateCycle(state.graph, fromId, toId)) {
      rejectedEdge = { fromId, toId, timer: 0.48, maxTimer: 0.48 };
      fx.shakeScreen(4.5, 0.22);
      ctx.audio.playFail();
      showToast('No loops allowed', 'danger', 2100);
      return;
    }

    // Trackpad-friendly auto-reroute: for 1-output nodes (Generator / Amplifier),
    // wiring to a new valid target smoothly replaces its single outgoing wire.
    const check = validateAddEdge(state.graph, fromId, toId);
    if (!check.ok) {
      if (check.reason === 'output-full' && NODE_META[fromNode.type].maxOutputs === 1) {
        state.graph.edges = state.graph.edges.filter((e) => e.from !== fromId);
      } else {
        ctx.audio.playFail();
        if (check.reason === 'sink-output') {
          showToast('Core Sinks only receive pulses', 'danger', 1800);
        } else if (check.reason === 'generator-input') {
          showToast('Generators cannot receive incoming wires', 'danger', 1800);
        } else if (check.reason === 'duplicate') {
          showToast('Nodes are already connected', 'neutral', 1600);
        } else if (check.reason === 'output-full') {
          showToast('Splitter max 2 outputs — right-click a wire to remove', 'danger', 2100);
        }
        return;
      }
    }

    const edge: GraphEdge = { id: genId('e'), from: fromId, to: toId };
    state.graph.edges.push(edge);

    const mid = { x: (fromPos.x + toPos.x) / 2, y: (fromPos.y + toPos.y) / 2 };
    const color = getNodeColor(fromNode.type, theme);
    fx.burst(mid.x, mid.y, color, 8, { speedMin: 30, speedMax: 100, size: 3, life: 0.3 });
    fx.shockwave(toPos.x, toPos.y, color, { startRadius: m.nodeRadius * 0.6, maxRadius: m.nodeRadius * 1.7, life: 0.28 });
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
      fx.floatText(pos.x, pos.y - 8, `+${formatCompactNumber(refund)} refund`, theme.success, {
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
      maxRadius: Math.min(surface.width, surface.height) * 0.38,
      life: 0.45,
      lineWidth: 2,
    });
    const def = UPGRADE_DEFS.find((d) => d.key === key)!;
    showToast(`${def.label} upgraded to Lv.${lv + 1} (${def.formatEffect(lv + 1)})`, 'success', 2200);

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
    h2.textContent = 'Reset Node Flow?';

    const p = document.createElement('p');
    p.textContent =
      `Choose how you want to reset. Clearing the board refunds 100% of placed nodes (+${formatCompactNumber(refundAmount)} pulses) while keeping your Upgrades and ×${state.prestigeMult.toFixed(1)} Prestige multiplier.`;

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'arcade-btn arcade-btn-primary';
    clearBtn.textContent = 'Clear Board & Refund Nodes';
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
      showToast(`Board cleared · +${formatCompactNumber(refund)} pulses refunded`, 'success', 2600);
    });

    const fullBtn = document.createElement('button');
    fullBtn.type = 'button';
    fullBtn.className = 'arcade-btn arcade-btn-danger';
    fullBtn.textContent = 'Full Reset';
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
      showToast('Full reset complete', 'neutral', 2000);
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'arcade-btn';
    cancelBtn.textContent = 'Cancel';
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
    const preview = getPrestigePreview(state.runEarned, state.prestigeCount, state.prestigeMult);
    if (!preview.canPrestige) return;

    activeModal = 'prestige';
    modalBox.replaceChildren();

    const badge = document.createElement('div');
    badge.className = 'nf-modal-highlight';
    badge.textContent = `×${preview.currentMult.toFixed(1)} → ×${preview.nextMult.toFixed(1)} Permanent Mult`;

    const h2 = document.createElement('h2');
    h2.textContent = 'Prestige Core Overload';

    const p = document.createElement('p');
    p.textContent = `Reset your factory layout, currency, and upgrades to gain a permanent ×${preview.nextMult.toFixed(1)} throughput multiplier across all Generators.`;

    const actions = document.createElement('div');
    actions.className = 'arcade-modal-actions';

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'arcade-btn arcade-btn-primary';
    confirmBtn.textContent = `Reset for ×${preview.nextMult.toFixed(1)} permanent mult`;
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
      showToast(`Prestige complete! Permanent ×${state.prestigeMult.toFixed(1)} active`, 'success', 3200);
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'arcade-btn';
    cancelBtn.textContent = 'Cancel';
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
    if (e.button === 2) return; // handled by contextmenu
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
      // Begin potential drag-to-wire or click-to-wire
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
      const snapped = screenToGrid(pos.x, pos.y, m);
      if (snapped.dist <= m.cellSize * 0.55) {
        placeNode(activeTool, snapped.gx, snapped.gy);
      }
      return;
    }

    // In select mode, clicking empty canvas clears selection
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

    // Update cursor affordance
    if (activeTool === 'eraser') {
      surface.canvas.style.cursor = hoveredNodeId || hoveredEdgeId ? 'pointer' : 'crosshair';
    } else if (isDraggingWire || hoveredNodeId) {
      surface.canvas.style.cursor = 'pointer';
    } else if (activeTool !== 'select') {
      surface.canvas.style.cursor = 'crosshair';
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

    // Click (not drag) on a node: support click-source-then-click-target wiring!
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
          `+${formatCompactNumber(offline.gain)} pulses while away`,
          'success',
          3600
        );
      }
      persistState();
      syncUI();
    }
  };

  const onVisibilityChange = (): void => {
    if (destroyed) return;
    if (document.hidden) {
      isHidden = true;
      hiddenAtMs = Date.now();
      persistState();
      syncLoop();
    } else {
      isHidden = false;
      const departedAt = hiddenAtMs;
      hiddenAtMs = null;
      if (departedAt !== null && !shellPaused) {
        applyOfflineReturn(departedAt);
      }
      syncLoop();
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);

  // ============================================================================
  // Canvas Rendering (Theme tokens only, crisp strokes & translucent fills)
  // ============================================================================
  const drawNodeShape = (
    c: CanvasRenderingContext2D,
    type: NodeType,
    x: number,
    y: number,
    r: number,
    color: string,
    fillAlpha: number,
    strokeWidth: number
  ): void => {
    c.save();
    c.translate(x, y);

    const tracePath = (radius: number): void => {
      c.beginPath();
      if (type === 'generator') {
        c.arc(0, 0, radius, 0, Math.PI * 2);
      } else if (type === 'amplifier') {
        const s = radius * 0.9;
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
        // Crisp 6-sided hexagon
        for (let i = 0; i < 6; i++) {
          const angle = (Math.PI / 3) * i;
          const px = Math.cos(angle) * radius * 1.05;
          const py = Math.sin(angle) * radius * 1.05;
          if (i === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
        c.closePath();
      } else {
        // Core Sink: crisp diamond
        const d = radius * 1.12;
        c.moveTo(0, -d);
        c.lineTo(d, 0);
        c.lineTo(0, d);
        c.lineTo(-d, 0);
        c.closePath();
      }
    };

    // Opaque canvas-matched backing so wires cleanly terminate behind the node
    tracePath(r);
    c.fillStyle = theme.canvasBg;
    c.fill();

    // Layered translucent tint fill
    tracePath(r);
    c.globalAlpha = fillAlpha;
    c.fillStyle = color;
    c.fill();

    // Crisp outer stroke
    c.globalAlpha = 1;
    c.strokeStyle = color;
    c.lineWidth = strokeWidth;
    c.stroke();

    // Inner geometric detail
    if (type === 'generator') {
      const ringPhase = (simClock * 1.35) % 1;
      c.beginPath();
      c.arc(0, 0, r * (0.28 + ringPhase * 0.56), 0, Math.PI * 2);
      c.globalAlpha = (1 - ringPhase) * 0.55;
      c.lineWidth = 1.5;
      c.stroke();

      c.globalAlpha = 1;
      c.beginPath();
      c.arc(0, 0, r * 0.24, 0, Math.PI * 2);
      c.fillStyle = color;
      c.fill();
    } else if (type === 'splitter') {
      // Crisp geometric 1 -> 2 fork glyph
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(-r * 0.45, 0);
      c.lineTo(0, 0);
      c.lineTo(r * 0.4, -r * 0.36);
      c.moveTo(0, 0);
      c.lineTo(r * 0.4, r * 0.36);
      c.stroke();
    } else if (type === 'sink') {
      // Inner concentric diamond
      tracePath(r * 0.54);
      c.globalAlpha = 0.55;
      c.lineWidth = 1.5;
      c.stroke();
    }

    c.restore();
  };

  const render = (): void => {
    const { ctx: c, width, height } = surface;
    const m = getGridMetrics();

    c.save();
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);

    fx.shake.apply(c);

    // 1. Clean Dot Grid
    c.fillStyle = theme.border;
    for (let gy = 0; gy < GRID_ROWS; gy++) {
      for (let gx = 0; gx < GRID_COLS; gx++) {
        const p = gridToScreen(gx, gy, m);
        c.globalAlpha = gx % 2 === 0 && gy % 2 === 0 ? 0.65 : 0.35;
        c.beginPath();
        c.arc(p.x, p.y, 1.8, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.globalAlpha = 1;

    // 2. Placement Ghost (when a placement tool is active over an empty dot)
    if (
      pointerInside &&
      pointerPos &&
      !isDraggingWire &&
      !hoveredNodeId &&
      activeTool !== 'select' &&
      activeTool !== 'eraser'
    ) {
      const snapped = screenToGrid(pointerPos.x, pointerPos.y, m);
      if (snapped.dist <= m.cellSize * 0.55 && !findNodeAtCell(snapped.gx, snapped.gy)) {
        const gp = gridToScreen(snapped.gx, snapped.gy, m);
        const cost = getNodeCost(activeTool, getNodeCount(state.graph, activeTool));
        const canAfford = state.currency + 1e-6 >= cost;
        const ghostColor = canAfford ? getNodeColor(activeTool, theme) : theme.danger;
        c.save();
        c.globalAlpha = 0.42;
        drawNodeShape(c, activeTool, gp.x, gp.y, m.nodeRadius, ghostColor, 0.16, 1.8);
        c.restore();
        drawLabel(
          c,
          cost === 0 ? 'Free' : `${formatCompactNumber(cost)}`,
          gp.x,
          gp.y + m.nodeRadius + 13,
          {
            color: ghostColor,
            fontSize: 11,
            fontWeight: 700,
            align: 'center',
            baseline: 'middle',
            mono: true,
          }
        );
      }
    }

    // 3. Directional Wires & Traveling Geometric Pulses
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

      const baseColor = isEraseHover
        ? theme.danger
        : reachesSink
          ? getNodeColor(fromNode.type, theme)
          : flow > 0
            ? theme.warning
            : theme.inkMuted;

      // Layered translucent halo for active sink-bound wires
      if (reachesSink || isHovered) {
        c.save();
        c.beginPath();
        c.moveTo(curve.p0.x, curve.p0.y);
        c.bezierCurveTo(curve.c1.x, curve.c1.y, curve.c2.x, curve.c2.y, curve.p3.x, curve.p3.y);
        c.strokeStyle = baseColor;
        c.lineWidth = isHovered ? 8 : 6.5;
        c.lineCap = 'round';
        c.globalAlpha = isEraseHover ? 0.28 : 0.16;
        c.stroke();
        c.restore();
      }

      // Main crisp wire stroke
      c.save();
      c.beginPath();
      c.moveTo(curve.p0.x, curve.p0.y);
      c.bezierCurveTo(curve.c1.x, curve.c1.y, curve.c2.x, curve.c2.y, curve.p3.x, curve.p3.y);
      c.strokeStyle = baseColor;
      c.lineWidth = isHovered ? 2.8 : reachesSink ? 2.2 : 1.75;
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

      // Animated geometric pulses traveling along energized wires
      if (flow > 0) {
        const pulseCount = Math.min(5, Math.max(1, Math.round(1 + Math.log2(1 + flow))));
        const phaseOffset = hashPhase(edge.id);
        const pulseColor = reachesSink ? getNodeColor(fromNode.type, theme) : theme.warning;
        const pulseSize = reachesSink ? 4.4 : 3.4;

        for (let k = 0; k < pulseCount; k++) {
          const t = (pulsePhase + phaseOffset + k / pulseCount) % 1;
          const pt = evalCubicBezier(curve.p0, curve.c1, curve.c2, curve.p3, t);
          const ptan = evalCubicTangent(curve.p0, curve.c1, curve.c2, curve.p3, t);
          const pang = Math.atan2(ptan.y, ptan.x);

          c.save();
          c.translate(pt.x, pt.y);
          c.rotate(pang);

          // Soft outer diamond ring
          c.globalAlpha = 0.25;
          c.fillStyle = pulseColor;
          c.beginPath();
          c.moveTo(pulseSize * 1.9, 0);
          c.lineTo(0, pulseSize * 1.25);
          c.lineTo(-pulseSize * 1.9, 0);
          c.lineTo(0, -pulseSize * 1.25);
          c.closePath();
          c.fill();

          // Crisp inner geometric pulse diamond
          c.globalAlpha = 1;
          c.fillStyle = pulseColor;
          c.beginPath();
          c.moveTo(pulseSize * 1.2, 0);
          c.lineTo(0, pulseSize * 0.72);
          c.lineTo(-pulseSize * 1.2, 0);
          c.lineTo(0, -pulseSize * 0.72);
          c.closePath();
          c.fill();
          c.restore();
        }
      }

      // Edge flow rate pill on hover
      if (isHovered && flow > 0) {
        drawLabel(c, formatRate(flow), mid.x, mid.y - 13, {
          color: baseColor,
          fontSize: 11,
          fontWeight: 700,
          align: 'center',
          baseline: 'middle',
          mono: true,
        });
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
              invalidReason = 'Loop!';
            } else if (!NODE_META[hoveredTarget.type].acceptsInput) {
              previewColor = theme.danger;
              invalidReason = 'No Input';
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
            drawLabel(c, invalidReason, mid.x, mid.y - 12, {
              color: theme.danger,
              fontSize: 11,
              fontWeight: 700,
              align: 'center',
              baseline: 'middle',
            });
          }
        }
      }
    }

    // 6. Geometric Nodes
    const ampMult = getAmplifierMultiplier(state.upgrades);
    const ampMultText = `×${ampMult % 1 === 0 ? ampMult.toFixed(0) : ampMult.toFixed(1)}`;

    for (const node of state.graph.nodes) {
      const pos = gridToScreen(node.gx, node.gy, m);
      const isSelected = selectedNodeId === node.id || dragStartNodeId === node.id;
      const isHovered = hoveredNodeId === node.id;
      const isEraseHover = isHovered && activeTool === 'eraser';

      // Pop-in & sink pulse bounce scale
      const popT = nodePopAnim.get(node.id);
      let scale = 1;
      if (popT !== undefined) {
        const eased = 1 - Math.pow(1 - popT, 3);
        scale = 0.55 + 0.45 * eased + Math.sin(popT * Math.PI) * 0.12;
      }
      if (node.type === 'sink') {
        const sinkBump = sinkPulseAnim.get(node.id) ?? 0;
        scale += sinkBump * 0.1;
      }

      const r = m.nodeRadius * scale;
      const color = isEraseHover ? theme.danger : getNodeColor(node.type, theme);

      // Selection halo ring
      if (isSelected || isHovered) {
        c.save();
        c.strokeStyle = isEraseHover ? theme.danger : isSelected ? theme.accent : color;
        c.lineWidth = isSelected ? 2 : 1.5;
        c.setLineDash(isSelected ? [4, 3] : []);
        c.globalAlpha = isSelected ? 0.95 : 0.55;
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
        theme.mode === 'dark' ? 0.22 : 0.14,
        isSelected || isHovered ? 2.5 : 2
      );

      // Inside label for Amplifier
      if (node.type === 'amplifier') {
        drawLabel(c, ampMultText, pos.x, pos.y + 0.5, {
          color: theme.ink,
          fontSize: Math.max(10, Math.round(r * 0.58)),
          fontWeight: 750,
          align: 'center',
          baseline: 'middle',
          mono: true,
        });
      }

      // Live throughput badge underneath active nodes
      let subLabel = '';
      if (node.type === 'generator') {
        const out = throughput.nodeOutputFlow.get(node.id) ?? 0;
        subLabel = formatRate(out);
      } else if (node.type === 'sink') {
        const inc = throughput.sinkInputFlow.get(node.id) ?? 0;
        subLabel = inc > 0 ? `+${formatRate(inc)}` : 'SINK';
      } else if (isHovered || isSelected) {
        const out = throughput.nodeOutputFlow.get(node.id) ?? 0;
        subLabel = out > 0 ? formatRate(out) : NODE_META[node.type].shortLabel;
      }

      if (subLabel) {
        drawLabel(c, subLabel, pos.x, pos.y + m.nodeRadius + 13, {
          color: node.type === 'sink' && (throughput.sinkInputFlow.get(node.id) ?? 0) > 0
            ? theme.success
            : theme.inkMuted,
          fontSize: 11,
          fontWeight: 700,
          align: 'center',
          baseline: 'middle',
          mono: true,
        });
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

    // Advance pulse travel phase (scales smoothly with Pulse Speed upgrade)
    const speedFactor = 0.58 + Math.min(state.upgrades.pulseSpeed, 12) * 0.1;
    const prevPhase = pulsePhase;
    pulsePhase = (pulsePhase + dt * speedFactor) % 1;

    // Update rejected-edge shake timer
    if (rejectedEdge) {
      rejectedEdge.timer -= dt;
      if (rejectedEdge.timer <= 0) {
        rejectedEdge = null;
      }
    }

    // Update node pop-in animations
    for (const [id, t] of nodePopAnim) {
      const nextT = t + dt * 4.5;
      if (nextT >= 1) nodePopAnim.delete(id);
      else nodePopAnim.set(id, nextT);
    }

    // Decay sink receive pulse animations
    for (const [id, v] of sinkPulseAnim) {
      const nextV = v - dt * 4.2;
      if (nextV <= 0) sinkPulseAnim.delete(id);
      else sinkPulseAnim.set(id, nextV);
    }

    // Trigger sink rim pulse whenever a pulse packet arrives at an energized Core Sink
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
            fx.floatText(p.x, p.y - m.nodeRadius - 4, `+${formatCompactNumber(packetVal)}`, theme.success, {
              size: 12,
              life: 0.72,
              vy: -36,
            });
          }
        }
      }
      if (sinkFloatCooldown <= 0) {
        sinkFloatCooldown = 0.85;
      }
    }

    // Accumulate steady-state currency smoothly
    if (throughput.pulsesPerSec > 0 && !activeModal) {
      const earned = throughput.pulsesPerSec * dt;
      state.currency += earned;
      state.runEarned += earned;
    }

    // Throttle DOM & HUD updates (~6x/sec) so we never thrash DOM every frame
    hudAccum += dt;
    if (hudAccum >= 0.16) {
      hudAccum = 0;
      syncUI();
    }

    // Throttled auto-save every 8 seconds (never every frame!)
    saveAccum += dt;
    if (saveAccum >= 8) {
      saveAccum = 0;
      persistState();
    }

    render();
  };

  const loop = createGameLoop(onTick, 0.05);

  const syncLoop = (): void => {
    const shouldRun = !destroyed && !shellPaused && !isHidden;
    if (shouldRun) {
      loop.start();
    } else {
      loop.stop();
    }
  };

  // Initial startup offline gain check (if returning to a saved factory after >= 10s)
  if (!loaded.wasFresh && state.savedAtMs > 0 && throughput.pulsesPerSec > 0) {
    applyOfflineReturn(state.savedAtMs);
  }

  // Initial score sync & peak registration
  if (throughput.pulsesPerSec > state.peakFlow) {
    state.peakFlow = throughput.pulsesPerSec;
    ctx.submitScore(throughput.pulsesPerSec);
  }
  syncUI();
  syncHudScore(true);

  // Defer one frame resize so flexbox toolbar heights settle cleanly
  const initialResizeRaf = requestAnimationFrame(() => {
    if (!destroyed) {
      surface.resize();
      render();
    }
  });

  syncLoop();

  return {
    pause() {
      if (shellPaused) return;
      shellPaused = true;
      persistState();
      syncLoop();
    },
    resume() {
      if (!shellPaused) return;
      shellPaused = false;
      syncLoop();
    },
    restart() {
      if (destroyed) return;
      openRestartModal();
    },
    resize() {
      if (destroyed) return;
      surface.resize();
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
