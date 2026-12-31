import { formatFixed } from '../../core/i18n';
import { createContractState, sanitizeContracts, type ContractState } from './contracts';
import { t, type Text } from './tr';

export type NodeType = 'generator' | 'amplifier' | 'splitter' | 'sink';

export interface GraphNode {
  id: string;
  type: NodeType;
  gx: number;
  gy: number;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
}

export interface FactoryGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface UpgradeState {
  pulseSpeed: number;
  ampBoost: number;
  genOverclock: number;
}

export type UpgradeKey = keyof UpgradeState;

export interface ThroughputResult {
  pulsesPerSec: number;
  edgeFlow: Map<string, number>;
  edgeReachesSink: Map<string, boolean>;
  nodeOutputFlow: Map<string, number>;
  sinkInputFlow: Map<string, number>;
}

export interface OfflineGainResult {
  elapsedSec: number;
  gain: number;
  clamped: boolean;
}

export interface PrestigePreview {
  canPrestige: boolean;
  threshold: number;
  currentMult: number;
  nextMult: number;
  gainMult: number;
  /** Earning more this run will not raise the gain any further */
  atMaxGain: boolean;
  progress: number;
}

export interface NodeFlowSaveState {
  version: typeof STATE_VERSION;
  graph: FactoryGraph;
  currency: number;
  runEarned: number;
  peakFlow: number;
  upgrades: UpgradeState;
  prestigeCount: number;
  prestigeMult: number;
  hintDismissed: boolean;
  contracts: ContractState;
  savedAtMs: number;
}

export const GRID_COLS = 14;
export const GRID_ROWS = 8;
export const MAX_HOP_DEPTH = 16;
export const MAX_OFFLINE_SECONDS = 28800; // 8 hours
export const MAX_UPGRADE_LEVEL = 25;
export const STARTING_CURRENCY = 15;
/** Saves of another version are dropped: version 1 numbers do not fit the current prices */
export const STATE_VERSION = 2;
/** Pacing. __tests__/pacing.test.ts holds the timings. */
export const PRESTIGE_BASE_THRESHOLD = 120_000;
/** How fast that goal grows with the multiplier. Above 1 every run takes longer than the last. */
export const PRESTIGE_GOAL_POWER = 10;
/** Growth of the multiplier for a prestige right at the threshold */
export const PRESTIGE_MIN_GAIN = 0.5;
/** Most the multiplier can grow per prestige, reached at 9× the threshold */
export const PRESTIGE_MAX_GAIN = 1.5;

export const NODE_META: Record<
  NodeType,
  {
    label: Text;
    shortLabel: Text;
    maxOutputs: number;
    acceptsInput: boolean;
    description: Text;
  }
> = {
  generator: {
    label: 'Generator',
    shortLabel: 'GEN',
    maxOutputs: 1,
    acceptsInput: false,
    description: 'Emits base pulses/sec',
  },
  amplifier: {
    label: 'Amplifier',
    shortLabel: 'AMP',
    maxOutputs: 1,
    acceptsInput: true,
    description: 'Multiplies incoming pulse value',
  },
  splitter: {
    label: 'Splitter',
    shortLabel: 'SPL',
    maxOutputs: 2,
    acceptsInput: true,
    description: 'Copies its input to 2 outputs',
  },
  sink: {
    label: 'Core Sink',
    shortLabel: 'SINK',
    maxOutputs: 0,
    acceptsInput: true,
    description: 'Collects pulses into currency',
  },
};

export function createEmptyUpgrades(): UpgradeState {
  return {
    pulseSpeed: 0,
    ampBoost: 0,
    genOverclock: 0,
  };
}

export function getNodeCount(graph: FactoryGraph, type: NodeType): number {
  let count = 0;
  for (const n of graph.nodes) {
    if (n.type === type) count++;
  }
  return count;
}

/**
 * Dynamic scaling node placement cost.
 * The first Generator and first Core Sink are always free (0) so a board can never soft-lock
 * and starter nodes can be freely repositioned without loss or currency exploits.
 */
export function getNodeCost(type: NodeType, currentCountOfType: number): number {
  const n = Math.max(0, Math.floor(currentCountOfType));
  switch (type) {
    case 'generator':
      return n === 0 ? 0 : Math.round(100 * Math.pow(3, n - 1));
    case 'sink':
      return n === 0 ? 0 : Math.round(40 * Math.pow(1.75, n - 1));
    case 'amplifier':
      return Math.round(12 * Math.pow(12, n));
    case 'splitter':
      return Math.round(1200 * Math.pow(24, n));
  }
}

/**
 * 100% marginal cost refund when removing a node of `type` given `currentCountOfType` on board.
 * Removing all N nodes of a type refunds the exact sum paid to place them.
 */
export function getNodeRefund(type: NodeType, currentCountOfType: number): number {
  if (currentCountOfType <= 0) return 0;
  return getNodeCost(type, currentCountOfType - 1);
}

/**
 * Total refund if clearing all nodes of a graph down to a fresh starter board (1 Generator + 1 Sink).
 */
export function computeBoardRefund(graph: FactoryGraph): number {
  let total = 0;
  const types: NodeType[] = ['generator', 'amplifier', 'splitter', 'sink'];
  for (const type of types) {
    const count = getNodeCount(graph, type);
    for (let i = 0; i < count; i++) {
      total += getNodeCost(type, i);
    }
  }
  return total;
}

export function getUpgradeCost(key: UpgradeKey, level: number): number {
  const lv = Math.max(0, Math.floor(level));
  switch (key) {
    case 'pulseSpeed':
      return Math.round(110 * Math.pow(2.8, lv));
    case 'ampBoost':
      return Math.round(3000 * Math.pow(6, lv));
    case 'genOverclock':
      return Math.round(40 * Math.pow(2.8, lv));
  }
}

export function getPulseSpeedMultiplier(upgrades: UpgradeState): number {
  return 1 + Math.max(0, upgrades.pulseSpeed) * 0.2;
}

export function getAmplifierMultiplier(upgrades: UpgradeState): number {
  return 2 + Math.max(0, upgrades.ampBoost) * 0.1;
}

export function getGeneratorBaseOutput(upgrades: UpgradeState): number {
  return 1 + Math.max(0, upgrades.genOverclock) * 0.2;
}

/** Pulses one run must earn. Follows the multiplier, so a big prestige also raises the next goal. */
export function getPrestigeThreshold(prestigeMult: number): number {
  const mult = Number.isFinite(prestigeMult) ? Math.max(1, prestigeMult) : 1;
  return Math.round(PRESTIGE_BASE_THRESHOLD * Math.pow(mult, PRESTIGE_GOAL_POWER));
}

export function getPrestigePreview(
  runEarned: number,
  prestigeMult: number
): PrestigePreview {
  const safeEarned = Number.isFinite(runEarned) ? Math.max(0, runEarned) : 0;
  const safeMult = Number.isFinite(prestigeMult) ? Math.max(1, prestigeMult) : 1;
  const threshold = getPrestigeThreshold(safeMult);
  const canPrestige = safeEarned >= threshold;
  const ratio = threshold > 0 ? safeEarned / threshold : 0;
  // Uncapped, one long wait earned a multiplier that made every later threshold trivial
  const rawGain = canPrestige
    ? Math.min(
        PRESTIGE_MAX_GAIN,
        Math.max(PRESTIGE_MIN_GAIN, Math.floor(Math.sqrt(ratio) * PRESTIGE_MIN_GAIN * 10) / 10)
      )
    : PRESTIGE_MIN_GAIN;
  const nextMult = Number((safeMult + rawGain).toFixed(1));
  return {
    canPrestige,
    threshold,
    currentMult: safeMult,
    nextMult,
    gainMult: rawGain,
    atMaxGain: rawGain >= PRESTIGE_MAX_GAIN,
    progress: Math.min(1, ratio),
  };
}

/**
 * DFS Cycle Detection: returns true if adding a directed edge `fromId -> toId`
 * would introduce any cycle (including a direct self-loop or multi-hop feedback loop).
 */
export function wouldCreateCycle(
  graph: FactoryGraph,
  fromId: string,
  toId: string
): boolean {
  if (fromId === toId) return true;

  const adj = new Map<string, string[]>();
  for (const e of graph.edges) {
    let list = adj.get(e.from);
    if (!list) {
      list = [];
      adj.set(e.from, list);
    }
    list.push(e.to);
  }

  // If `fromId` is already reachable starting from `toId`, adding `fromId -> toId` closes a cycle.
  const visited = new Set<string>();
  const stack: string[] = [toId];
  visited.add(toId);

  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (curr === fromId) return true;
    const nextList = adj.get(curr);
    if (!nextList) continue;
    for (const next of nextList) {
      if (next === fromId) return true;
      if (!visited.has(next)) {
        visited.add(next);
        stack.push(next);
      }
    }
  }

  return false;
}

/**
 * True if wiring from -> to would create a Generator -> Sink route longer than MAX_HOP_DEPTH,
 * past which computeThroughput drops the flow. Existing outputs of a single-output node are
 * ignored because the UI replaces them. Assumes the wire creates no cycle.
 */
export function wouldExceedHopLimit(graph: FactoryGraph, fromId: string, toId: string): boolean {
  const types = new Map(graph.nodes.map((n) => [n.id, n.type]));
  const fromType = types.get(fromId);
  const replacesOutput = fromType !== undefined && NODE_META[fromType].maxOutputs === 1;
  const edges = replacesOutput ? graph.edges.filter((e) => e.from !== fromId) : graph.edges;

  const longest = (
    id: string,
    goal: NodeType,
    next: (id: string) => string[],
    memo: Map<string, number>
  ): number => {
    if (types.get(id) === goal) return 0;
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    let best = -Infinity;
    memo.set(id, best);
    for (const n of next(id)) best = Math.max(best, 1 + longest(n, goal, next, memo));
    memo.set(id, best);
    return best;
  };

  const upstream = longest(
    fromId,
    'generator',
    (id) => edges.filter((e) => e.to === id).map((e) => e.from),
    new Map()
  );
  const downstream = longest(
    toId,
    'sink',
    (id) => edges.filter((e) => e.from === id).map((e) => e.to),
    new Map()
  );
  return upstream + 1 + downstream > MAX_HOP_DEPTH;
}

/**
 * Puts a new Amplifier or Splitter into the wire it was placed on, so A -> B becomes
 * A -> node -> B. Changes nothing and returns false if that route would get too long.
 */
export function insertIntoWire(
  graph: FactoryGraph,
  nodeId: string,
  edgeId: string,
  newEdgeId: string
): boolean {
  const edge = graph.edges.find((e) => e.id === edgeId);
  const node = graph.nodes.find((n) => n.id === nodeId);
  if (!edge || !node) return false;
  const { acceptsInput, maxOutputs } = NODE_META[node.type];
  if (!acceptsInput || maxOutputs === 0) return false;

  const edges = [
    ...graph.edges.filter((e) => e !== edge),
    { id: edge.id, from: edge.from, to: nodeId },
  ];
  if (wouldExceedHopLimit({ nodes: graph.nodes, edges }, nodeId, edge.to)) return false;
  graph.edges = [...edges, { id: newEdgeId, from: nodeId, to: edge.to }];
  return true;
}

export type AddEdgeRejection =
  | 'missing-node'
  | 'cycle'
  | 'sink-output'
  | 'generator-input'
  | 'duplicate'
  | 'output-full';

export function validateAddEdge(
  graph: FactoryGraph,
  fromId: string,
  toId: string
): { ok: true } | { ok: false; reason: AddEdgeRejection } {
  const fromNode = graph.nodes.find((n) => n.id === fromId);
  const toNode = graph.nodes.find((n) => n.id === toId);
  if (!fromNode || !toNode) {
    return { ok: false, reason: 'missing-node' };
  }
  if (fromId === toId) {
    return { ok: false, reason: 'cycle' };
  }
  if (NODE_META[fromNode.type].maxOutputs === 0) {
    return { ok: false, reason: 'sink-output' };
  }
  if (!NODE_META[toNode.type].acceptsInput) {
    return { ok: false, reason: 'generator-input' };
  }
  if (graph.edges.some((e) => e.from === fromId && e.to === toId)) {
    return { ok: false, reason: 'duplicate' };
  }
  if (wouldCreateCycle(graph, fromId, toId)) {
    return { ok: false, reason: 'cycle' };
  }
  const outCount = graph.edges.reduce((acc, e) => acc + (e.from === fromId ? 1 : 0), 0);
  if (outCount >= NODE_META[fromNode.type].maxOutputs) {
    return { ok: false, reason: 'output-full' };
  }
  return { ok: true };
}

/**
 * Analytical steady-state throughput solver over a DAG.
 * - Uses Kahn's topological sort so even corrupted cyclic graphs safely yield 0 on cycle nodes.
 * - Enforces MAX_HOP_DEPTH as defense-in-depth against runaway path depth.
 * - Computes exact total pulsesPerSec collected by Core Sinks + per-edge flow rate + sink reachability.
 */
export function computeThroughput(
  graph: FactoryGraph,
  upgrades: UpgradeState = createEmptyUpgrades(),
  prestigeMult = 1
): ThroughputResult {
  const edgeFlow = new Map<string, number>();
  const edgeReachesSink = new Map<string, boolean>();
  const nodeOutputFlow = new Map<string, number>();
  const sinkInputFlow = new Map<string, number>();

  const nodeMap = new Map<string, GraphNode>();
  const outEdges = new Map<string, GraphEdge[]>();
  const inEdges = new Map<string, GraphEdge[]>();
  const inDegree = new Map<string, number>();

  for (const node of graph.nodes) {
    nodeMap.set(node.id, node);
    outEdges.set(node.id, []);
    inEdges.set(node.id, []);
    inDegree.set(node.id, 0);
  }

  const validEdges: GraphEdge[] = [];
  for (const edge of graph.edges) {
    edgeFlow.set(edge.id, 0);
    edgeReachesSink.set(edge.id, false);
    if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to) || edge.from === edge.to) {
      continue;
    }
    validEdges.push(edge);
    outEdges.get(edge.from)!.push(edge);
    inEdges.get(edge.to)!.push(edge);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  // Kahn's topological sort (guarantees termination and isolates any malformed cycles)
  const queue: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) queue.push(id);
  }

  const topoOrder: string[] = [];
  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    topoOrder.push(curr);
    const outs = outEdges.get(curr)!;
    for (const edge of outs) {
      const nextDeg = (inDegree.get(edge.to) ?? 1) - 1;
      inDegree.set(edge.to, nextDeg);
      if (nextDeg === 0) {
        queue.push(edge.to);
      }
    }
  }

  // Reverse reachability: mark which nodes can reach at least one Core Sink
  const canReachSink = new Set<string>();
  const revStack: string[] = [];
  for (const node of graph.nodes) {
    if (node.type === 'sink') {
      canReachSink.add(node.id);
      revStack.push(node.id);
    }
  }
  while (revStack.length > 0) {
    const curr = revStack.pop()!;
    const ins = inEdges.get(curr);
    if (!ins) continue;
    for (const edge of ins) {
      if (!canReachSink.has(edge.from)) {
        canReachSink.add(edge.from);
        revStack.push(edge.from);
      }
    }
  }

  const safePrestige = Number.isFinite(prestigeMult) ? Math.max(0, prestigeMult) : 1;
  const genEmission =
    getGeneratorBaseOutput(upgrades) * getPulseSpeedMultiplier(upgrades) * safePrestige;
  const ampMult = getAmplifierMultiplier(upgrades);

  // Per-node incoming flow bucketed by hop count (0..MAX_HOP_DEPTH)
  const incomingBuckets = new Map<string, Float64Array>();
  const getIncoming = (id: string): Float64Array => {
    let arr = incomingBuckets.get(id);
    if (!arr) {
      arr = new Float64Array(MAX_HOP_DEPTH + 1);
      incomingBuckets.set(id, arr);
    }
    return arr;
  };

  let pulsesPerSec = 0;

  for (const nodeId of topoOrder) {
    const node = nodeMap.get(nodeId);
    if (!node) continue;

    const inArr = incomingBuckets.get(nodeId);
    let outArr: Float64Array | null = null;

    if (node.type === 'generator') {
      outArr = new Float64Array(MAX_HOP_DEPTH + 1);
      outArr[0] = genEmission;
    } else if (node.type === 'amplifier') {
      if (inArr) {
        outArr = new Float64Array(MAX_HOP_DEPTH + 1);
        for (let h = 0; h <= MAX_HOP_DEPTH; h++) {
          outArr[h] = inArr[h] * ampMult;
        }
      }
    } else if (node.type === 'splitter') {
      if (inArr) {
        outArr = new Float64Array(MAX_HOP_DEPTH + 1);
        for (let h = 0; h <= MAX_HOP_DEPTH; h++) {
          outArr[h] = inArr[h];
        }
      }
    } else if (node.type === 'sink') {
      let sinkSum = 0;
      if (inArr) {
        for (let h = 0; h <= MAX_HOP_DEPTH; h++) {
          sinkSum += inArr[h];
        }
      }
      sinkInputFlow.set(nodeId, sinkSum);
      pulsesPerSec += sinkSum;
      continue;
    }

    if (!outArr) {
      nodeOutputFlow.set(nodeId, 0);
      continue;
    }

    let totalOut = 0;
    let forwardableOut = 0;
    for (let h = 0; h <= MAX_HOP_DEPTH; h++) {
      totalOut += outArr[h];
      if (h < MAX_HOP_DEPTH) {
        forwardableOut += outArr[h];
      }
    }
    nodeOutputFlow.set(nodeId, totalOut);

    const outs = outEdges.get(nodeId)!;
    const maxOuts = NODE_META[node.type].maxOutputs;
    const limit = Math.min(outs.length, maxOuts);

    for (let i = 0; i < limit; i++) {
      const edge = outs[i];
      edgeFlow.set(edge.id, forwardableOut);
      edgeReachesSink.set(edge.id, forwardableOut > 0 && canReachSink.has(edge.to));
      if (forwardableOut > 0) {
        const targetIn = getIncoming(edge.to);
        for (let h = 0; h < MAX_HOP_DEPTH; h++) {
          if (outArr[h] > 0) {
            targetIn[h + 1] += outArr[h];
          }
        }
      }
    }
  }

  return {
    pulsesPerSec,
    edgeFlow,
    edgeReachesSink,
    nodeOutputFlow,
    sinkInputFlow,
  };
}

/**
 * Analytical offline progress calculation.
 * Clamps elapsed time strictly to [0, 28800] seconds (0 to 8 hours) so negative clock jumps
 * or multi-day absences behave safely.
 */
export function computeOfflineGain(
  savedAtMs: number,
  nowMs: number,
  pulsesPerSec: number
): OfflineGainResult {
  if (
    !Number.isFinite(savedAtMs) ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(pulsesPerSec) ||
    pulsesPerSec <= 0
  ) {
    return { elapsedSec: 0, gain: 0, clamped: false };
  }

  const rawElapsed = (nowMs - savedAtMs) / 1000;
  const elapsedSec = Math.max(0, Math.min(rawElapsed, MAX_OFFLINE_SECONDS));
  const clamped = rawElapsed > MAX_OFFLINE_SECONDS || rawElapsed < 0;
  return {
    elapsedSec,
    gain: elapsedSec * pulsesPerSec,
    clamped,
  };
}

/**
 * Creates the instant-comprehension starter graph:
 * 1 Generator already wired to 1 Core Sink visibly pulsing (+1.0/s).
 */
export function createStarterGraph(): FactoryGraph {
  return {
    nodes: [
      { id: 'n_gen_1', type: 'generator', gx: 3, gy: 3 },
      { id: 'n_sink_1', type: 'sink', gx: 10, gy: 3 },
    ],
    edges: [{ id: 'e_start_1', from: 'n_gen_1', to: 'n_sink_1' }],
  };
}

export function createInitialSaveState(nowMs: number): NodeFlowSaveState {
  return {
    version: STATE_VERSION,
    graph: createStarterGraph(),
    currency: STARTING_CURRENCY,
    runEarned: 0,
    peakFlow: 0,
    upgrades: createEmptyUpgrades(),
    prestigeCount: 0,
    prestigeMult: 1,
    hintDismissed: false,
    contracts: createContractState(),
    savedAtMs: nowMs,
  };
}

/**
 * Sanitizes a loaded save payload so corrupt or partial data never crashes the engine
 * or injects cyclic edges.
 */
export function sanitizeSaveState(
  raw: unknown,
  nowMs: number
): { state: NodeFlowSaveState; wasFresh: boolean } {
  if (!raw || typeof raw !== 'object') {
    return { state: createInitialSaveState(nowMs), wasFresh: true };
  }
  const obj = raw as Partial<NodeFlowSaveState>;
  if (obj.version !== STATE_VERSION || !obj.graph || !Array.isArray(obj.graph.nodes) || !Array.isArray(obj.graph.edges)) {
    return { state: createInitialSaveState(nowMs), wasFresh: true };
  }

  const validTypes = new Set<NodeType>(['generator', 'amplifier', 'splitter', 'sink']);
  const nodes: GraphNode[] = [];
  const usedIds = new Set<string>();
  const usedCells = new Set<string>();

  for (const item of obj.graph.nodes) {
    if (!item || typeof item !== 'object') continue;
    if (typeof item.id !== 'string' || !item.id || usedIds.has(item.id)) continue;
    if (!validTypes.has(item.type)) continue;
    const gx = Math.round(Number(item.gx));
    const gy = Math.round(Number(item.gy));
    if (!Number.isFinite(gx) || !Number.isFinite(gy)) continue;
    if (gx < 0 || gx >= GRID_COLS || gy < 0 || gy >= GRID_ROWS) continue;
    const cellKey = `${gx},${gy}`;
    if (usedCells.has(cellKey)) continue;
    usedIds.add(item.id);
    usedCells.add(cellKey);
    nodes.push({ id: item.id, type: item.type, gx, gy });
  }

  const graph: FactoryGraph = { nodes, edges: [] };
  const usedEdgeIds = new Set<string>();
  for (const edge of obj.graph.edges) {
    if (!edge || typeof edge !== 'object') continue;
    if (typeof edge.id !== 'string' || !edge.id || usedEdgeIds.has(edge.id)) continue;
    if (typeof edge.from !== 'string' || typeof edge.to !== 'string') continue;
    const check = validateAddEdge(graph, edge.from, edge.to);
    if (check.ok) {
      usedEdgeIds.add(edge.id);
      graph.edges.push({ id: edge.id, from: edge.from, to: edge.to });
    }
  }

  const clampNum = (v: unknown, fallback: number, min = 0): number => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, n) : fallback;
  };
  const clampLevel = (v: unknown): number =>
    Math.min(MAX_UPGRADE_LEVEL, Math.floor(clampNum(v, 0, 0)));

  const upg = (obj.upgrades ?? {}) as Partial<UpgradeState>;

  return {
    wasFresh: false,
    state: {
      version: STATE_VERSION,
      graph,
      currency: clampNum(obj.currency, STARTING_CURRENCY, 0),
      runEarned: clampNum(obj.runEarned, 0, 0),
      peakFlow: clampNum(obj.peakFlow, 0, 0),
      upgrades: {
        pulseSpeed: clampLevel(upg.pulseSpeed),
        ampBoost: clampLevel(upg.ampBoost),
        genOverclock: clampLevel(upg.genOverclock),
      },
      prestigeCount: Math.floor(clampNum(obj.prestigeCount, 0, 0)),
      prestigeMult: Math.max(1, Number(clampNum(obj.prestigeMult, 1, 1).toFixed(1))),
      hintDismissed: Boolean(obj.hintDismissed),
      contracts: sanitizeContracts(obj.contracts),
      savedAtMs: clampNum(obj.savedAtMs, nowMs, 0),
    },
  };
}

const LARGE_TIERS: readonly [number, string][] = [
  [1e18, 'Qi'],
  [1e15, 'Qa'],
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
];

/** Compacts values of a million and up; returns null below that. */
function formatLarge(value: number): string | null {
  const abs = Math.abs(value);
  if (abs >= 1e21) return value.toExponential(1).replace('+', '');
  for (const [threshold, suffix] of LARGE_TIERS) {
    if (abs >= threshold) return `${formatFixed(value / threshold, 2)}${suffix}`;
  }
  return null;
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  const large = formatLarge(value);
  if (large !== null) return large;
  if (abs >= 10_000) return `${formatFixed(value / 1_000, 1)}K`;
  if (abs >= 1_000) return `${formatFixed(value / 1_000, 2)}K`;
  if (abs >= 100) return Math.floor(value).toString();
  if (abs >= 10) return formatFixed(value, value % 1 === 0 ? 0 : 1);
  return formatFixed(value, value % 1 === 0 ? 0 : 1);
}

export function formatRate(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return t('{n}/s', { n: 0 });
  const large = formatLarge(value);
  if (large !== null) return t('{n}/s', { n: large });
  if (value >= 1_000) return t('{n}/s', { n: `${formatFixed(value / 1_000, 1)}K` });
  return t('{n}/s', { n: formatFixed(value, value % 1 === 0 ? 0 : 1) });
}
