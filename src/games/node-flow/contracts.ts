import {
  GRID_ROWS,
  MAX_HOP_DEPTH,
  computeBoardRefund,
  computeThroughput,
  formatRate,
  getAmplifierMultiplier,
  getGeneratorBaseOutput,
  getNodeCost,
  getNodeCount,
  getPulseSpeedMultiplier,
  type FactoryGraph,
  type NodeFlowSaveState,
  type ThroughputResult,
  type UpgradeState,
} from './graph';
import { t, type Text } from './tr';

export const CONTRACT_KINDS = [
  'few-amps',
  'equal-sinks',
  'few-nodes',
  'splitters',
  'few-gens',
  'no-merge',
  'long-chain',
  'no-splitters',
  'compact',
  'no-upgrades',
] as const;

export type ContractKind = (typeof CONTRACT_KINDS)[number];

/** A flow to reach while the network also has a certain shape. */
export interface Contract {
  kind: ContractKind;
  /** Pulses per second needed */
  target: number;
  /** The number in the shape rule: a maximum, a minimum or a size, depending on the kind */
  limit: number;
  reward: number;
  /** Once reached it stays reached, so the player can rebuild before claiming */
  done: boolean;
}

export interface ContractState {
  active: Contract | null;
  /** Seconds of play until the next one is offered */
  wait: number;
  /** Index into CONTRACT_KINDS of the kind to try next */
  turn: number;
  /** The player's choice to show or fold the card */
  open?: boolean;
}

/** Pacing. __tests__/pacing.test.ts holds the effect on the length of a run. */
export const CONTRACT_REWARD_SECONDS = 60;
export const CONTRACT_WAIT_AFTER_CLAIM = 120;
export const CONTRACT_WAIT_AFTER_SKIP = 60;
/** Nothing fits the network right now: look again soon */
export const CONTRACT_RETRY_SECONDS = 10;
/** Income a player may need to save up before the goal is in reach */
const REACH_SECONDS = 120;
/** Part of the best possible flow that is asked for, so the layout need not be perfect */
const PLAN_SHARE = 0.8;

export function createContractState(): ContractState {
  return { active: null, wait: CONTRACT_WAIT_AFTER_SKIP, turn: 0 };
}

interface Shape {
  longest: number;
  workingSplitters: number;
  equalSinks: number;
  merged: number;
  boxW: number;
  boxH: number;
}

function measureShape(graph: FactoryGraph, flow: ThroughputResult): Shape {
  const live = graph.edges.filter((e) => flow.edgeReachesSink.get(e.id));
  const longestFrom = new Map<string, number>();
  const longest = (id: string): number => {
    const known = longestFrom.get(id);
    if (known !== undefined) return known;
    let best = 0;
    for (const e of live) if (e.from === id) best = Math.max(best, 1 + longest(e.to));
    longestFrom.set(id, best);
    return best;
  };
  const inputs = new Map<string, number>();
  for (const e of graph.edges) inputs.set(e.to, (inputs.get(e.to) ?? 0) + 1);

  const sinks = [...flow.sinkInputFlow.values()].filter((v) => v > 0);
  const most = Math.max(0, ...sinks);
  const xs = graph.nodes.map((n) => n.gx);
  const ys = graph.nodes.map((n) => n.gy);
  const span = (v: number[]): number => (v.length ? Math.max(...v) - Math.min(...v) + 1 : 0);
  return {
    longest: Math.max(0, ...graph.nodes.filter((n) => n.type === 'generator').map((n) => longest(n.id))),
    workingSplitters: graph.nodes.filter(
      (n) => n.type === 'splitter' && live.filter((e) => e.from === n.id).length === 2
    ).length,
    equalSinks: sinks.every((v) => v >= most * (1 - 1e-6)) ? sinks.length : 0,
    merged: [...inputs.values()].filter((n) => n > 1).length,
    boxW: span(xs),
    boxH: span(ys),
  };
}

const upgradeLevels = (u: UpgradeState): number => u.pulseSpeed + u.ampBoost + u.genOverclock;

export interface ContractCheck {
  flowOk: boolean;
  shapeOk: boolean;
  /** Where the shape stands, for example "Amps 5/3" */
  shapeText: string;
  done: boolean;
}

export function checkContract(
  contract: Contract,
  graph: FactoryGraph,
  upgrades: UpgradeState,
  flow: ThroughputResult
): ContractCheck {
  const { kind, limit, target } = contract;
  const atMost = (text: Text, now: number): [boolean, string] => [now <= limit, t(text, { n: `${now}/${limit}` })];
  const atLeast = (text: Text, now: number): [boolean, string] => [now >= limit, t(text, { n: `${now}/${limit}` })];
  const rule = (): [boolean, string] => {
    const shape = measureShape(graph, flow);
    switch (kind) {
      case 'few-amps':
        return atMost('Amps {n}', getNodeCount(graph, 'amplifier'));
      case 'few-gens':
        return atMost('Gens {n}', getNodeCount(graph, 'generator'));
      case 'few-nodes':
        return atMost('Nodes {n}', graph.nodes.length);
      case 'no-splitters': {
        const n = getNodeCount(graph, 'splitter');
        return [n === 0, t('Splitters {n}', { n })];
      }
      case 'equal-sinks':
        return atLeast('Equal sinks {n}', shape.equalSinks);
      case 'splitters':
        return atLeast('Splitters {n}', shape.workingSplitters);
      case 'long-chain':
        return atLeast('Wires {n}', shape.longest);
      case 'no-merge':
        return [shape.merged === 0, t('Merges {n}', { n: shape.merged })];
      case 'compact':
        return [shape.boxW <= limit && shape.boxH <= limit, t('Area {n}', { n: `${shape.boxW}×${shape.boxH}` })];
      case 'no-upgrades': {
        const bought = upgradeLevels(upgrades) - limit;
        return [bought <= 0, t('Upgrades {n}', { n: Math.max(0, bought) })];
      }
    }
  };
  const [shapeOk, shapeText] = rule();
  const flowOk = flow.pulsesPerSec >= target * (1 - 1e-9);
  return { flowOk, shapeOk, shapeText, done: contract.done || (flowOk && shapeOk) };
}

export function describeContract({ kind, target, limit }: Contract): string {
  const values = { flow: formatRate(target), n: limit };
  switch (kind) {
    case 'few-amps':
      return t(limit === 1 ? 'Reach {flow} with at most {n} Amplifier' : 'Reach {flow} with at most {n} Amplifiers', values);
    case 'few-gens':
      return t(limit === 1 ? 'Reach {flow} with at most {n} Generator' : 'Reach {flow} with at most {n} Generators', values);
    case 'few-nodes':
      return t(limit === 1 ? 'Reach {flow} with at most {n} node' : 'Reach {flow} with at most {n} nodes', values);
    case 'no-splitters':
      return t('Reach {flow} without Splitters', values);
    case 'equal-sinks':
      return t(limit === 1 ? 'Reach {flow} split equally over {n} Sink' : 'Reach {flow} split equally over {n} Sinks', values);
    case 'splitters':
      return t(limit === 1 ? 'Reach {flow} with {n} fully wired Splitter' : 'Reach {flow} with {n} fully wired Splitters', values);
    case 'long-chain':
      return t(limit === 1 ? 'Reach {flow} with a path of {n} wire' : 'Reach {flow} with a path of {n} wires', values);
    case 'no-merge':
      return t('Reach {flow} with one wire into each node', values);
    case 'compact':
      return t('Reach {flow} with all nodes in a {n}×{n} area', values);
    case 'no-upgrades':
      return t('Reach {flow} without buying an upgrade', values);
  }
}

export interface Plan {
  flow: number;
  layout: 'chain' | 'split-end' | 'twin-lines' | 'tree';
  generators: number;
  amplifiers: number;
  splitters: number;
  sinks: number;
}

interface PlanRules {
  maxAmps?: number;
  maxGens?: number;
  maxNodes?: number;
  maxSplitters?: number;
  minSplitters?: number;
  minWires?: number;
  equalSinks?: number;
  noMerge?: boolean;
}

/**
 * What a row of splitters in front of the amplifiers multiplies the flow by, when each one feeds
 * the next two nodes in line.
 */
export function splitterGain(splitters: number, ampMult: number): number {
  let prev = 0;
  let now = 1;
  for (let i = 0; i < splitters; i++) [prev, now] = [now, prev + now];
  return now + prev / ampMult;
}

/**
 * The best flow a few simple layouts give for `budget` pulses. An under-estimate of what is
 * possible, which is what a goal needs: every plan can really be built.
 */
export function planBest(
  budget: number,
  upgrades: UpgradeState,
  prestigeMult: number,
  rules: PlanRules = {}
): Plan | null {
  const emission = getGeneratorBaseOutput(upgrades) * getPulseSpeedMultiplier(upgrades) * prestigeMult;
  const amp = getAmplifierMultiplier(upgrades);
  const {
    maxAmps = Infinity,
    maxGens = Infinity,
    maxNodes = 60,
    maxSplitters = Infinity,
    minSplitters = 0,
    minWires = 0,
    equalSinks = 0,
    noMerge = false,
  } = rules;
  const total = { generator: [0], amplifier: [0], splitter: [0], sink: [0] };
  const costOf = (type: keyof typeof total, count: number): number => {
    const sums = total[type];
    while (sums.length <= count) sums.push(sums[sums.length - 1] + getNodeCost(type, sums.length - 1));
    return sums[count];
  };

  let best: Plan | null = null;
  const consider = (layout: Plan['layout'], g: number, a: number, s: number, k: number, gain: number): boolean => {
    const cost = costOf('generator', g) + costOf('amplifier', a) + costOf('splitter', s) + costOf('sink', k);
    if (g > maxGens || g + a + s + k > maxNodes || cost > budget) return false;
    const flow = gain * emission;
    if (!best || flow > best.flow) best = { flow, layout, generators: g, amplifiers: a, splitters: s, sinks: k };
    return true;
  };

  const inner = MAX_HOP_DEPTH - 1;
  for (let a = 0; a <= Math.min(maxAmps, inner) && costOf('amplifier', a) <= budget; a++) {
    if (equalSinks > 0) {
      const s = equalSinks - 1;
      for (let g = 1; consider('split-end', g, a, s, equalSinks, equalSinks * g * amp ** a); g++);
      if (a % equalSinks === 0) {
        const step = equalSinks;
        for (let g = step; consider('twin-lines', g, a, 0, step, g * amp ** (a / step)); g += step);
      }
      continue;
    }
    for (let s = minSplitters; s <= Math.min(maxSplitters, inner - a) && costOf('splitter', s) <= budget; s++) {
      if (a + s + 1 < minWires) continue;
      if (noMerge) {
        for (let g = 1; consider('tree', g, a, s, s + g, amp ** a * (s + 1) + g - 1); g++);
      } else {
        // With no amplifier behind them, the splitters end in two sinks
        const sinks = a === 0 && s > 0 ? 2 : 1;
        const gain = sinks === 2 ? splitterGain(s, 1) : splitterGain(s, amp) * amp ** a;
        for (let g = 1; consider('chain', g, a, s, sinks, g * gain); g++);
      }
    }
  }
  return best;
}

/** Two significant digits as shown on screen, rounded down */
function roundTarget(value: number): number {
  const step = 10 ** Math.max(-1, Math.floor(Math.log10(value)) - 1);
  return Number((Math.floor(value / step + 1e-9) * step).toPrecision(3));
}

type NetworkState = Pick<NodeFlowSaveState, 'graph' | 'upgrades' | 'currency' | 'prestigeMult'>;

/** A contract of this kind that is not met yet, with a layout that would meet it; null if none fits. */
export function fitContract(
  kind: ContractKind,
  state: NetworkState
): { contract: Contract; plan: Plan } | null {
  const { graph, upgrades, prestigeMult } = state;
  const flow = computeThroughput(graph, upgrades, prestigeMult);
  const now = flow.pulsesPerSec;
  if (now <= 0) return null;
  const amps = getNodeCount(graph, 'amplifier');
  const gens = getNodeCount(graph, 'generator');
  const splitters = getNodeCount(graph, 'splitter');
  const nodes = graph.nodes.length;
  const ampMult = getAmplifierMultiplier(upgrades);
  const shape = measureShape(graph, flow);

  let limit = 0;
  let rules: PlanRules = {};
  /** Below this flow the goal would be met by taking something away, or be too small to matter */
  let floor = now * 0.1;
  let cap = now * 1.5;
  switch (kind) {
    case 'few-amps':
      limit = amps - 1;
      if (limit < 1) return null;
      rules = { maxAmps: limit };
      floor = (now / ampMult) * 1.05;
      break;
    case 'few-gens':
      limit = Math.floor(gens / 2);
      if (limit < 1) return null;
      rules = { maxGens: limit };
      floor = ((now * limit) / gens) * 1.05;
      break;
    case 'few-nodes':
      limit = Math.max(3, Math.floor(nodes * 0.7));
      if (nodes < 5) return null;
      rules = { maxNodes: limit };
      break;
    case 'no-splitters':
      if (splitters === 0) return null;
      rules = { maxSplitters: 0 };
      floor = (now / splitterGain(splitters, ampMult)) * 1.05;
      break;
    case 'equal-sinks':
      limit = shape.equalSinks < 2 ? 2 : 3;
      rules = { equalSinks: limit };
      break;
    case 'splitters':
      limit = shape.workingSplitters + 1;
      rules = { minSplitters: limit };
      cap = now * 2;
      floor = now * 0.8;
      break;
    case 'long-chain':
      limit = shape.longest + 1;
      if (limit < 4 || limit > MAX_HOP_DEPTH) return null;
      rules = { minWires: limit };
      cap = now * 2;
      floor = now * 0.8;
      break;
    case 'no-merge':
      rules = { noMerge: true };
      break;
    case 'compact':
      // A square with a little room to spare; the grid is only GRID_ROWS high
      limit = Math.max(4, Math.ceil(Math.sqrt(nodes + 4)));
      if (limit >= GRID_ROWS) return null;
      rules = { maxNodes: limit * limit };
      break;
    case 'no-upgrades':
      limit = upgradeLevels(upgrades);
      cap = now * 2;
      floor = now * 1.2;
      break;
  }

  const budget = state.currency + computeBoardRefund(graph) + now * REACH_SECONDS;
  const plan = planBest(budget, upgrades, prestigeMult, rules);
  if (!plan) return null;
  const target = roundTarget(Math.min(cap, plan.flow * PLAN_SHARE));
  if (target < floor) return null;
  const contract: Contract = {
    kind,
    target,
    limit,
    reward: Math.max(1, Math.round(now * CONTRACT_REWARD_SECONDS)),
    done: false,
  };
  return checkContract(contract, graph, upgrades, flow).done ? null : { contract, plan };
}

/** The next kind in turn that fits. It depends only on the save, so a reload changes nothing. */
export function offerContract(state: NetworkState, turn: number): Contract | null {
  for (let i = 0; i < CONTRACT_KINDS.length; i++) {
    const fit = fitContract(CONTRACT_KINDS[(turn + i) % CONTRACT_KINDS.length], state);
    if (fit) return fit.contract;
  }
  return null;
}

/** Moves on to the kind after this one, so each comes round before any repeats */
export function nextTurn(kind: ContractKind): number {
  return (CONTRACT_KINDS.indexOf(kind) + 1) % CONTRACT_KINDS.length;
}

export function sanitizeContracts(raw: unknown): ContractState {
  const fresh = createContractState();
  if (!raw || typeof raw !== 'object') return fresh;
  const obj = raw as Partial<ContractState>;
  const isNumber = (v: unknown, min: number): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v >= min;
  const a = obj.active as Partial<Contract> | null | undefined;
  const valid =
    a &&
    typeof a === 'object' &&
    CONTRACT_KINDS.includes(a.kind as ContractKind) &&
    isNumber(a.target, Number.MIN_VALUE) &&
    isNumber(a.limit, 0) &&
    isNumber(a.reward, 0);
  return {
    active: valid
      ? { kind: a.kind!, target: a.target!, limit: Math.floor(a.limit!), reward: a.reward!, done: a.done === true }
      : null,
    wait: isNumber(obj.wait, 0) ? Math.min(obj.wait, CONTRACT_WAIT_AFTER_CLAIM) : fresh.wait,
    turn: isNumber(obj.turn, 0) ? Math.floor(obj.turn) % CONTRACT_KINDS.length : 0,
    ...(typeof obj.open === 'boolean' ? { open: obj.open } : {}),
  };
}
