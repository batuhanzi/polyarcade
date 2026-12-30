import { describe, expect, it } from 'vitest';
import {
  CONTRACT_KINDS,
  CONTRACT_REWARD_SECONDS,
  checkContract,
  createContractState,
  describeContract,
  fitContract,
  nextTurn,
  offerContract,
  planBest,
  sanitizeContracts,
  type Contract,
  type ContractKind,
  type Plan,
} from '../contracts';
import {
  computeBoardRefund,
  computeThroughput,
  createEmptyUpgrades,
  createInitialSaveState,
  createStarterGraph,
  sanitizeSaveState,
  validateAddEdge,
  wouldExceedHopLimit,
  type FactoryGraph,
  type NodeType,
} from '../graph';

/** Builds a plan with the wires the game allows, in a square as small as possible */
function build(plan: Plan): FactoryGraph {
  const graph: FactoryGraph = { nodes: [], edges: [] };
  const total = plan.generators + plan.amplifiers + plan.splitters + plan.sinks;
  const width = Math.max(4, Math.ceil(Math.sqrt(total)));
  const add = (type: NodeType, count: number): string[] =>
    Array.from({ length: count }, () => {
      const i = graph.nodes.length;
      graph.nodes.push({ id: `n${i}`, type, gx: i % width, gy: Math.floor(i / width) });
      return `n${i}`;
    });
  const wire = (from: string, to: string): void => {
    expect(validateAddEdge(graph, from, to)).toEqual({ ok: true });
    expect(wouldExceedHopLimit(graph, from, to)).toBe(false);
    graph.edges.push({ id: `e${graph.edges.length}`, from, to });
  };
  const line = (ids: string[]): void => ids.slice(1).forEach((id, i) => wire(ids[i], id));

  const gens = add('generator', plan.generators);
  const amps = add('amplifier', plan.amplifiers);
  const splits = add('splitter', plan.splitters);
  const sinks = add('sink', plan.sinks);
  if (plan.layout === 'twin-lines') {
    const lines = sinks.length;
    sinks.forEach((sink, l) => {
      const mine = (ids: string[]): string[] => ids.filter((_, i) => i % lines === l);
      const chain = [...mine(amps), sink];
      line(chain);
      for (const g of mine(gens)) wire(g, chain[0]);
    });
    return graph;
  }
  if (plan.layout === 'chain') {
    const row = [...splits, ...amps, ...sinks];
    row.forEach((id, i) => {
      if (i + 1 < row.length && !sinks.includes(id)) wire(id, row[i + 1]);
      if (splits.includes(id) && i + 2 < row.length) wire(id, row[i + 2]);
    });
    for (const g of gens) wire(g, row[0]);
    return graph;
  }
  // 'split-end' and 'tree': amplifiers first, then each splitter feeds a sink and the next one
  const row = [...amps, ...splits];
  line(row);
  const free = [...sinks];
  splits.forEach((s, i) => {
    wire(s, free.shift()!);
    if (i === splits.length - 1) wire(s, free.shift()!);
  });
  if (splits.length === 0 && amps.length > 0) wire(amps[amps.length - 1], free.shift()!);
  gens.forEach((g, i) => {
    if (row.length > 0 && (i === 0 || plan.layout === 'split-end')) wire(g, row[0]);
    else wire(g, free.shift()!);
  });
  return graph;
}

/** Networks a player could have, from the first minutes to a late run */
function* networks() {
  const levels = [0, 1, 3, 6];
  for (const mult of [1, 2, 6]) {
    for (const lv of levels) {
      for (const budget of [150, 700, 4e3, 3e4, 3e5, 4e6, 1e8, 5e9, 1e12]) {
        const upgrades = { pulseSpeed: lv * 2, ampBoost: lv, genOverclock: lv * 2 };
        for (const [style, rules] of Object.entries({ any: {}, plain: { maxSplitters: 0 }, tree: { noMerge: true } })) {
          const plan = planBest(budget, upgrades, mult, rules)!;
          const graph = build(plan);
          const spare = budget - computeBoardRefund(graph);
          yield { name: `×${mult} lv${lv} ${budget} ${style}`, plan, graph, upgrades, prestigeMult: mult, currency: spare };
        }
      }
    }
  }
}

const check = (kind: ContractKind, limit: number, target: number, graph: FactoryGraph, bought = 0) => {
  const upgrades = { ...createEmptyUpgrades(), pulseSpeed: bought };
  const contract: Contract = { kind, limit, target, reward: 1, done: false };
  return checkContract(contract, graph, upgrades, computeThroughput(graph, upgrades));
};

describe('Node Flow contracts', () => {
  it('plans layouts that give the promised flow when built', () => {
    for (const { name, plan, graph, upgrades, prestigeMult } of networks()) {
      const real = computeThroughput(graph, upgrades, prestigeMult).pulsesPerSec;
      expect(real / plan.flow, name).toBeCloseTo(1, 6);
    }
  });

  it('offers only goals that are open, in reach and worth a minute of flow', () => {
    const seen = new Set<ContractKind>();
    for (const state of networks()) {
      const now = computeThroughput(state.graph, state.upgrades, state.prestigeMult).pulsesPerSec;
      let fitting = 0;
      for (const kind of CONTRACT_KINDS) {
        const fit = fitContract(kind, state);
        if (!fit) continue;
        fitting++;
        seen.add(kind);
        const { contract, plan } = fit;
        const where = `${state.name} ${kind}`;
        expect(contract.reward, where).toBe(Math.round(now * CONTRACT_REWARD_SECONDS));
        expect(contract.target, where).toBeGreaterThan(now * 0.09);
        const before = computeThroughput(state.graph, state.upgrades, state.prestigeMult);
        expect(checkContract(contract, state.graph, state.upgrades, before).done, where).toBe(false);
        const graph = build(plan);
        const cost = computeBoardRefund(graph) - computeBoardRefund(state.graph) - state.currency;
        expect(cost / now, where).toBeLessThanOrEqual(120 + 1e-6);
        const after = computeThroughput(graph, state.upgrades, state.prestigeMult);
        expect(checkContract(contract, graph, state.upgrades, after).done, where).toBe(true);
      }
      // A perfect late network leaves little to ask for, but never nothing
      const least = state.name.endsWith('any') ? 1 : 3;
      if (state.graph.nodes.length >= 4) expect(fitting, state.name).toBeGreaterThanOrEqual(least);
    }
    expect([...seen].sort()).toEqual([...CONTRACT_KINDS].sort());
  });

  it('asks nothing of a network without flow', () => {
    const state = { ...createInitialSaveState(0), graph: { nodes: [], edges: [] } };
    expect(offerContract(state, 0)).toBeNull();
  });

  it('gives a torn-down board a reward to match', () => {
    const rich = { ...createInitialSaveState(0), currency: 1e9 };
    for (let turn = 0; turn < CONTRACT_KINDS.length; turn++) {
      expect(offerContract(rich, turn)?.reward ?? 0).toBeLessThanOrEqual(CONTRACT_REWARD_SECONDS);
    }
  });

  it('offers the same contract again for the same save, and moves on after it', () => {
    const state = [...networks()][20];
    const first = offerContract(state, 3)!;
    expect(offerContract(structuredClone(state), 3)).toEqual(first);
    expect(offerContract(state, nextTurn(first.kind))!.kind).not.toBe(first.kind);
  });

  it('checks the shape of the network', () => {
    const graph: FactoryGraph = {
      nodes: [
        { id: 'g', type: 'generator', gx: 0, gy: 0 },
        { id: 's', type: 'splitter', gx: 1, gy: 0 },
        { id: 'k1', type: 'sink', gx: 2, gy: 0 },
        { id: 'a', type: 'amplifier', gx: 1, gy: 1 },
        { id: 'k2', type: 'sink', gx: 2, gy: 4 },
      ],
      edges: [
        { id: '1', from: 'g', to: 's' },
        { id: '2', from: 's', to: 'k1' },
        { id: '3', from: 's', to: 'a' },
        { id: '4', from: 'a', to: 'k2' },
      ],
    };
    expect(check('few-amps', 1, 3, graph)).toEqual({
      flowOk: true,
      shapeOk: true,
      shapeText: 'Amps 1/1',
      done: true,
    });
    expect(check('few-amps', 1, 3.1, graph).done).toBe(false);
    expect(check('few-gens', 0, 3, graph).done).toBe(false);
    expect(check('few-nodes', 4, 3, graph)).toMatchObject({ shapeOk: false, shapeText: 'Nodes 5/4' });
    expect(check('no-splitters', 0, 3, graph).shapeOk).toBe(false);
    expect(check('equal-sinks', 2, 3, graph).shapeOk).toBe(false);
    expect(check('splitters', 1, 3, graph).shapeOk).toBe(true);
    expect(check('long-chain', 3, 3, graph).shapeOk).toBe(true);
    expect(check('long-chain', 4, 3, graph).shapeOk).toBe(false);
    expect(check('no-merge', 0, 3, graph).shapeOk).toBe(true);
    expect(check('compact', 4, 3, graph)).toMatchObject({ shapeOk: false, shapeText: 'Area 3×5' });
    expect(check('compact', 5, 3, graph).shapeOk).toBe(true);
    expect(check('no-upgrades', 0, 1, graph).shapeOk).toBe(true);
    expect(check('no-upgrades', 0, 1, graph, 1)).toMatchObject({ shapeOk: false, shapeText: 'Upgrades 1' });

    // Without the amplifier both sinks get the same; a splitter with one wire is not at work
    graph.edges.splice(2, 2, { id: '3', from: 's', to: 'k2' });
    expect(check('equal-sinks', 2, 2, graph).done).toBe(true);
    graph.edges.pop();
    expect(check('splitters', 1, 1, graph).shapeOk).toBe(false);
    graph.edges.push({ id: '3', from: 's', to: 'a' }, { id: '4', from: 'a', to: 'k1' });
    expect(check('no-merge', 0, 1, graph)).toMatchObject({ shapeOk: false, shapeText: 'Merges 1' });
  });

  it('stays done after the network changes', () => {
    const graph = createStarterGraph();
    const contract: Contract = { kind: 'few-amps', limit: 1, target: 50, reward: 1, done: true };
    const flow = computeThroughput(graph);
    expect(checkContract(contract, graph, createEmptyUpgrades(), flow).done).toBe(true);
  });

  it('describes every kind in one short line', () => {
    for (const kind of CONTRACT_KINDS) {
      const text = describeContract({ kind, limit: 3, target: 123_000, reward: 1, done: false });
      expect(text).toMatch(/^Reach 123\.0K\/s /);
      expect(text.length).toBeLessThan(47);
    }
    const one = describeContract({ kind: 'few-amps', limit: 1, target: 50, reward: 1, done: false });
    expect(one).toBe('Reach 50/s with at most 1 Amplifier');
  });

  it('keeps an old save and drops broken contract data', () => {
    const { contracts: _, ...old } = { ...createInitialSaveState(1), currency: 77 };
    const { state, wasFresh } = sanitizeSaveState(old, 2);
    expect(wasFresh).toBe(false);
    expect(state.currency).toBe(77);
    expect(state.contracts).toEqual(createContractState());

    const active: Contract = { kind: 'compact', target: 12, limit: 5, reward: 900, done: true };
    const good = { active, wait: 30, turn: 4, open: false };
    expect(sanitizeContracts(good)).toEqual(good);
    expect(sanitizeContracts(JSON.parse(JSON.stringify(good)))).toEqual(good);
    for (const bad of [{ kind: 'x' }, { target: 0 }, { reward: Infinity }, { limit: '3' }]) {
      expect(sanitizeContracts({ ...good, active: { ...active, ...bad } }).active).toBeNull();
    }
    expect(sanitizeContracts({ wait: 1e9, turn: -1, open: 'yes' })).toEqual({ active: null, wait: 120, turn: 0 });
  });
});
