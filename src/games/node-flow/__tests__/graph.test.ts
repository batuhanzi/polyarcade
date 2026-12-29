import { describe, expect, it } from 'vitest';
import {
  MAX_HOP_DEPTH,
  MAX_OFFLINE_SECONDS,
  STATE_VERSION,
  computeBoardRefund,
  computeOfflineGain,
  computeThroughput,
  createEmptyUpgrades,
  createInitialSaveState,
  createStarterGraph,
  getAmplifierMultiplier,
  getGeneratorBaseOutput,
  getNodeCost,
  getNodeRefund,
  PRESTIGE_MAX_GAIN,
  PRESTIGE_BASE_THRESHOLD,
  PRESTIGE_MIN_GAIN,
  getPrestigePreview,
  getPrestigeThreshold,
  getPulseSpeedMultiplier,
  formatCompactNumber,
  formatRate,
  insertIntoWire,
  sanitizeSaveState,
  validateAddEdge,
  wouldCreateCycle,
  wouldExceedHopLimit,
  type FactoryGraph,
  type GraphEdge,
  type GraphNode,
  type NodeType,
} from '../graph';

describe('Node Flow — DAG Cycle Detection', () => {
  it('rejects self-loops', () => {
    const graph: FactoryGraph = {
      nodes: [{ id: 'a1', type: 'amplifier', gx: 2, gy: 2 }],
      edges: [],
    };
    expect(wouldCreateCycle(graph, 'a1', 'a1')).toBe(true);
    expect(validateAddEdge(graph, 'a1', 'a1')).toEqual({ ok: false, reason: 'cycle' });
  });

  it('rejects direct 2-node feedback cycles', () => {
    const graph: FactoryGraph = {
      nodes: [
        { id: 'a1', type: 'amplifier', gx: 2, gy: 2 },
        { id: 'a2', type: 'amplifier', gx: 4, gy: 2 },
      ],
      edges: [{ id: 'e1', from: 'a1', to: 'a2' }],
    };
    expect(wouldCreateCycle(graph, 'a2', 'a1')).toBe(true);
    expect(validateAddEdge(graph, 'a2', 'a1')).toEqual({ ok: false, reason: 'cycle' });
  });

  it('rejects multi-hop feedback cycles (3+ hops)', () => {
    const graph: FactoryGraph = {
      nodes: [
        { id: 'g1', type: 'generator', gx: 1, gy: 2 },
        { id: 's1', type: 'splitter', gx: 3, gy: 2 },
        { id: 'a1', type: 'amplifier', gx: 5, gy: 1 },
        { id: 'a2', type: 'amplifier', gx: 7, gy: 2 },
        { id: 'a3', type: 'amplifier', gx: 5, gy: 4 },
      ],
      edges: [
        { id: 'e1', from: 'g1', to: 's1' },
        { id: 'e2', from: 's1', to: 'a1' },
        { id: 'e3', from: 'a1', to: 'a2' },
        { id: 'e4', from: 'a2', to: 'a3' },
      ],
    };
    // Closing back to s1 or a1 creates a multi-hop cycle
    expect(wouldCreateCycle(graph, 'a3', 's1')).toBe(true);
    expect(wouldCreateCycle(graph, 'a3', 'a1')).toBe(true);
    expect(validateAddEdge(graph, 'a3', 's1')).toEqual({ ok: false, reason: 'cycle' });
  });

  it('allows valid diamond DAG topologies without false cycle positives', () => {
    const graph: FactoryGraph = {
      nodes: [
        { id: 'g1', type: 'generator', gx: 1, gy: 3 },
        { id: 's1', type: 'splitter', gx: 3, gy: 3 },
        { id: 'a1', type: 'amplifier', gx: 6, gy: 2 },
        { id: 'a2', type: 'amplifier', gx: 6, gy: 4 },
        { id: 'k1', type: 'sink', gx: 9, gy: 3 },
      ],
      edges: [
        { id: 'e1', from: 'g1', to: 's1' },
        { id: 'e2', from: 's1', to: 'a1' },
        { id: 'e3', from: 's1', to: 'a2' },
        { id: 'e4', from: 'a1', to: 'k1' },
      ],
    };
    // Converging second branch into k1 forms a diamond DAG, NOT a cycle
    expect(wouldCreateCycle(graph, 'a2', 'k1')).toBe(false);
    expect(validateAddEdge(graph, 'a2', 'k1')).toEqual({ ok: true });
  });

  it('enforces port rules, duplicate checks, and output slot limits', () => {
    const graph: FactoryGraph = {
      nodes: [
        { id: 'g1', type: 'generator', gx: 1, gy: 3 },
        { id: 's1', type: 'splitter', gx: 3, gy: 3 },
        { id: 'a1', type: 'amplifier', gx: 6, gy: 2 },
        { id: 'a2', type: 'amplifier', gx: 6, gy: 4 },
        { id: 'k1', type: 'sink', gx: 9, gy: 3 },
      ],
      edges: [
        { id: 'e1', from: 'g1', to: 's1' },
        { id: 'e2', from: 's1', to: 'a1' },
        { id: 'e3', from: 's1', to: 'a2' },
      ],
    };

    expect(validateAddEdge(graph, 'k1', 'a1')).toEqual({ ok: false, reason: 'sink-output' });
    expect(validateAddEdge(graph, 'a1', 'g1')).toEqual({ ok: false, reason: 'generator-input' });
    expect(validateAddEdge(graph, 's1', 'a1')).toEqual({ ok: false, reason: 'duplicate' });
    // Splitter already has 2 outputs
    expect(validateAddEdge(graph, 's1', 'k1')).toEqual({ ok: false, reason: 'output-full' });
    // Generator already has 1 output
    expect(validateAddEdge(graph, 'g1', 'k1')).toEqual({ ok: false, reason: 'output-full' });
  });
});

describe('Node Flow — Analytical Steady-State Throughput', () => {
  it('computes +1.0/s for the starter Generator -> Core Sink topology', () => {
    const starter = createStarterGraph();
    const res = computeThroughput(starter, createEmptyUpgrades(), 1);
    expect(res.pulsesPerSec).toBeCloseTo(1.0, 6);
    expect(res.edgeFlow.get('e_start_1')).toBeCloseTo(1.0, 6);
    expect(res.edgeReachesSink.get('e_start_1')).toBe(true);
  });

  it('computes exact throughput across Generator -> Splitter -> parallel Amplifiers -> Sink', () => {
    const graph: FactoryGraph = {
      nodes: [
        { id: 'g1', type: 'generator', gx: 1, gy: 3 },
        { id: 's1', type: 'splitter', gx: 3, gy: 3 },
        { id: 'a1', type: 'amplifier', gx: 6, gy: 2 },
        { id: 'a2', type: 'amplifier', gx: 8, gy: 2 },
        { id: 'a3', type: 'amplifier', gx: 6, gy: 4 },
        { id: 'k1', type: 'sink', gx: 11, gy: 3 },
      ],
      edges: [
        { id: 'e1', from: 'g1', to: 's1' },
        { id: 'e2', from: 's1', to: 'a1' }, // branch 1: 1 -> a1 (2) -> a2 (4)
        { id: 'e3', from: 'a1', to: 'a2' },
        { id: 'e4', from: 'a2', to: 'k1' },
        { id: 'e5', from: 's1', to: 'a3' }, // branch 2: 1 -> a3 (2)
        { id: 'e6', from: 'a3', to: 'k1' },
      ],
    };

    const base = computeThroughput(graph, createEmptyUpgrades(), 1);
    expect(base.pulsesPerSec).toBeCloseTo(6.0, 6);
    expect(base.edgeFlow.get('e1')).toBeCloseTo(1.0, 6);
    expect(base.edgeFlow.get('e3')).toBeCloseTo(2.0, 6);
    expect(base.edgeFlow.get('e4')).toBeCloseTo(4.0, 6);
    expect(base.edgeFlow.get('e6')).toBeCloseTo(2.0, 6);

    // Now test with upgrades & prestige multiplier:
    // One generator feeds a two-amp branch and a one-amp branch
    const upgrades = { pulseSpeed: 2, ampBoost: 1, genOverclock: 2 };
    const emitted = 2 * getGeneratorBaseOutput(upgrades) * getPulseSpeedMultiplier(upgrades);
    const amp = getAmplifierMultiplier(upgrades);
    expect(emitted).toBeGreaterThan(2);
    expect(amp).toBeGreaterThan(2);
    const upgraded = computeThroughput(graph, upgrades, 2);
    expect(upgraded.pulsesPerSec).toBeCloseTo(emitted * (amp * amp + amp), 6);
  });

  it('reports 0 sink throughput for disconnected branches while tracking edge flow', () => {
    const graph: FactoryGraph = {
      nodes: [
        { id: 'g1', type: 'generator', gx: 1, gy: 2 },
        { id: 'a1', type: 'amplifier', gx: 4, gy: 2 },
        { id: 'k1', type: 'sink', gx: 9, gy: 2 },
      ],
      edges: [{ id: 'e1', from: 'g1', to: 'a1' }],
    };
    const res = computeThroughput(graph, createEmptyUpgrades(), 1);
    expect(res.pulsesPerSec).toBe(0);
    expect(res.edgeFlow.get('e1')).toBeCloseTo(1.0, 6);
    expect(res.edgeReachesSink.get('e1')).toBe(false);
  });

  it('enforces MAX_HOP_DEPTH as defense-in-depth against overly deep chains', () => {
    const nodes: GraphNode[] = [{ id: 'g0', type: 'generator', gx: 0, gy: 0 }];
    const edges: GraphEdge[] = [];
    // Build chain longer than MAX_HOP_DEPTH: g0 -> a1 -> ... -> a(MAX+2) -> sink
    const chainLen = MAX_HOP_DEPTH + 2;
    let prev = 'g0';
    for (let i = 1; i <= chainLen; i++) {
      const id = `a${i}`;
      nodes.push({ id, type: 'amplifier', gx: i % 14, gy: Math.floor(i / 14) });
      edges.push({ id: `e${i}`, from: prev, to: id });
      prev = id;
    }
    nodes.push({ id: 'sink', type: 'sink', gx: 13, gy: 7 });
    edges.push({ id: 'e_end', from: prev, to: 'sink' });

    const res = computeThroughput({ nodes, edges }, createEmptyUpgrades(), 1);
    expect(res.pulsesPerSec).toBe(0);
  });

  it('safely handles malformed cyclic graphs without infinite loops', () => {
    const corruptGraph: FactoryGraph = {
      nodes: [
        { id: 'g1', type: 'generator', gx: 1, gy: 2 },
        { id: 'a1', type: 'amplifier', gx: 3, gy: 2 },
        { id: 'a2', type: 'amplifier', gx: 5, gy: 2 },
        { id: 'k1', type: 'sink', gx: 7, gy: 2 },
      ],
      edges: [
        { id: 'e1', from: 'g1', to: 'a1' },
        { id: 'e2', from: 'a1', to: 'a2' },
        { id: 'e3', from: 'a2', to: 'a1' }, // illegal cycle injected
        { id: 'e4', from: 'a2', to: 'k1' },
      ],
    };
    const res = computeThroughput(corruptGraph, createEmptyUpgrades(), 1);
    expect(Number.isFinite(res.pulsesPerSec)).toBe(true);
    expect(res.pulsesPerSec).toBe(0);
  });
});

describe('Node Flow — Offline Progress Clamping', () => {
  it('clamps negative elapsed time (clock jump backwards) to 0', () => {
    const res = computeOfflineGain(1_000_000, 900_000, 25);
    expect(res.elapsedSec).toBe(0);
    expect(res.gain).toBe(0);
    expect(res.clamped).toBe(true);
  });

  it('computes exact analytical gain for normal elapsed intervals', () => {
    const savedAt = 1_700_000_000_000;
    const now = savedAt + 120_000; // 2 minutes = 120s
    const res = computeOfflineGain(savedAt, now, 7.5);
    expect(res.elapsedSec).toBeCloseTo(120, 6);
    expect(res.gain).toBeCloseTo(900, 6);
    expect(res.clamped).toBe(false);
  });

  it('clamps elapsed time strictly to 8 hours (28800s) for long absences', () => {
    const savedAt = 1_700_000_000_000;
    const now = savedAt + 24 * 3600 * 1000; // 24 hours
    const res = computeOfflineGain(savedAt, now, 10);
    expect(res.elapsedSec).toBe(MAX_OFFLINE_SECONDS);
    expect(res.gain).toBe(MAX_OFFLINE_SECONDS * 10);
    expect(res.clamped).toBe(true);
  });

  it('handles zero throughput and non-finite inputs safely', () => {
    expect(computeOfflineGain(0, 60_000, 0).gain).toBe(0);
    expect(computeOfflineGain(Number.NaN, 60_000, 10).gain).toBe(0);
    expect(computeOfflineGain(0, 60_000, -5).gain).toBe(0);
  });
});

describe('Node Flow — Refunds, Prestige & Save Sanitization', () => {
  it('guarantees exact 100% refund invariant across placement and removal', () => {
    const types: NodeType[] = ['generator', 'amplifier', 'splitter', 'sink'];
    for (const type of types) {
      let totalSpent = 0;
      for (let i = 0; i < 6; i++) {
        totalSpent += getNodeCost(type, i);
      }
      let totalRefunded = 0;
      for (let count = 6; count >= 1; count--) {
        totalRefunded += getNodeRefund(type, count);
      }
      expect(totalRefunded).toBe(totalSpent);
    }

    const graph: FactoryGraph = {
      nodes: [
        { id: 'g1', type: 'generator', gx: 1, gy: 1 },
        { id: 'g2', type: 'generator', gx: 1, gy: 3 },
        { id: 'a1', type: 'amplifier', gx: 3, gy: 1 },
        { id: 'a2', type: 'amplifier', gx: 3, gy: 3 },
        { id: 'k1', type: 'sink', gx: 6, gy: 2 },
      ],
      edges: [],
    };
    const expected =
      getNodeCost('generator', 0) +
      getNodeCost('generator', 1) +
      getNodeCost('amplifier', 0) +
      getNodeCost('amplifier', 1) +
      getNodeCost('sink', 0);
    expect(computeBoardRefund(graph)).toBe(expected);
  });

  it('previews the prestige gain at, below and above the goal', () => {
    const goal = PRESTIGE_BASE_THRESHOLD;
    const locked = getPrestigePreview(goal / 2, 1);
    expect(locked.canPrestige).toBe(false);
    expect(locked.nextMult).toBe(1 + PRESTIGE_MIN_GAIN);
    expect(locked.progress).toBeCloseTo(0.5, 6);

    const ready = getPrestigePreview(goal, 1);
    expect(ready.canPrestige).toBe(true);
    expect(ready.nextMult).toBe(1 + PRESTIGE_MIN_GAIN);

    const overshoot = getPrestigePreview(goal * 4, 1);
    expect(overshoot.nextMult).toBe(1 + PRESTIGE_MIN_GAIN * 2);
    expect(overshoot.atMaxGain).toBe(false);
  });

  it('limits how much one prestige can add, and raises the next goal with the multiplier', () => {
    const huge = getPrestigePreview(PRESTIGE_BASE_THRESHOLD * 1000, 1);
    expect(huge.gainMult).toBe(PRESTIGE_MAX_GAIN);
    expect(huge.atMaxGain).toBe(true);
    expect(getPrestigePreview(PRESTIGE_BASE_THRESHOLD * 9, 1).gainMult).toBe(PRESTIGE_MAX_GAIN);

    expect(getPrestigeThreshold(1.5)).toBeGreaterThan(getPrestigeThreshold(1) * 1.5);
    expect(getPrestigeThreshold(3)).toBeGreaterThan(getPrestigeThreshold(1.5) * 2);
  });

  it('starts over from a save made before the rebalance', () => {
    const old = { ...createInitialSaveState(1), version: 1, currency: 9e20, prestigeMult: 28 };
    expect(sanitizeSaveState(old, 2000)).toEqual({ state: createInitialSaveState(2000), wasFresh: true });
  });

  it('strips cyclic edges when sanitizing corrupted save payloads', () => {
    const rawCorrupt = {
      version: STATE_VERSION,
      graph: {
        nodes: [
          { id: 'g1', type: 'generator', gx: 1, gy: 2 },
          { id: 'a1', type: 'amplifier', gx: 3, gy: 2 },
          { id: 'a2', type: 'amplifier', gx: 5, gy: 2 },
        ],
        edges: [
          { id: 'e1', from: 'g1', to: 'a1' },
          { id: 'e2', from: 'a1', to: 'a2' },
          { id: 'e3', from: 'a2', to: 'a1' }, // illegal loop
        ],
      },
      currency: 50,
      runEarned: 100,
      peakFlow: 2,
      upgrades: { pulseSpeed: 1, ampBoost: 0, genOverclock: 0 },
      prestigeCount: 0,
      prestigeMult: 1,
      hintDismissed: false,
      savedAtMs: 1000,
    };

    const { state, wasFresh } = sanitizeSaveState(rawCorrupt, 2000);
    expect(wasFresh).toBe(false);
    expect(state.graph.edges.map((e) => e.id)).toEqual(['e1', 'e2']);
  });
});

describe('insertIntoWire', () => {
  it('puts an amplifier into the wire it was dropped on', () => {
    const graph = createStarterGraph();
    const before = computeThroughput(graph).pulsesPerSec;
    graph.nodes.push({ id: 'amp', type: 'amplifier', gx: 6, gy: 3 });
    expect(insertIntoWire(graph, 'amp', 'e_start_1', 'e_new')).toBe(true);
    expect(graph.edges.map((e) => [e.from, e.to])).toEqual([
      ['n_gen_1', 'amp'],
      ['amp', 'n_sink_1'],
    ]);
    expect(computeThroughput(graph).pulsesPerSec).toBe(before * 2);
  });

  it('leaves the wire alone for a node that cannot pass pulses on, or a route that is full', () => {
    const graph = createStarterGraph();
    graph.nodes.push({ id: 'gen', type: 'generator', gx: 6, gy: 3 });
    graph.nodes.push({ id: 'sink', type: 'sink', gx: 7, gy: 3 });
    const edges = [...graph.edges];
    expect(insertIntoWire(graph, 'gen', 'e_start_1', 'e_new')).toBe(false);
    expect(insertIntoWire(graph, 'sink', 'e_start_1', 'e_new')).toBe(false);
    expect(graph.edges).toEqual(edges);

    for (let i = 0; i < MAX_HOP_DEPTH; i++) {
      graph.nodes.push({ id: `a${i}`, type: 'amplifier', gx: i % 14, gy: 5 });
      const last = graph.edges.find((e) => e.to === 'n_sink_1')!;
      expect(insertIntoWire(graph, `a${i}`, last.id, `e${i}`)).toBe(i < MAX_HOP_DEPTH - 1);
    }
    expect(computeThroughput(graph).pulsesPerSec).toBeGreaterThan(0);
  });
});

describe('wouldExceedHopLimit', () => {
  /** gen -> amp_1 .. amp_n, with a sink placed but not yet wired */
  const chain = (amps: number): FactoryGraph => {
    const ids = ['gen', ...Array.from({ length: amps }, (_, i) => `amp_${i + 1}`)];
    return {
      nodes: [
        ...ids.map((id, i) => ({
          id,
          type: id === 'gen' ? ('generator' as const) : ('amplifier' as const),
          gx: i % 14,
          gy: Math.floor(i / 14),
        })),
        { id: 'sink', type: 'sink' as const, gx: 13, gy: 7 },
      ],
      edges: ids.slice(1).map((id, i) => ({ id: `e_${i}`, from: ids[i], to: id })),
    };
  };

  it('allows the longest chain that still pays out and rejects the next one', () => {
    for (const [amps, exceeds] of [
      [MAX_HOP_DEPTH - 1, false],
      [MAX_HOP_DEPTH, true],
    ] as const) {
      const graph = chain(amps);
      expect(wouldExceedHopLimit(graph, `amp_${amps}`, 'sink')).toBe(exceeds);
      graph.edges.push({ id: 'e_sink', from: `amp_${amps}`, to: 'sink' });
      expect(computeThroughput(graph).pulsesPerSec === 0).toBe(exceeds);
    }
  });

  it('checks the whole route when the closing wire is in the middle', () => {
    const graph = chain(MAX_HOP_DEPTH);
    graph.edges.push({ id: 'e_sink', from: `amp_${MAX_HOP_DEPTH}`, to: 'sink' });
    graph.edges = graph.edges.filter((e) => e.to !== 'amp_5');
    expect(wouldExceedHopLimit(graph, 'amp_4', 'amp_5')).toBe(true);
    expect(wouldExceedHopLimit(graph, 'amp_4', 'amp_6')).toBe(false);
  });
});

describe('Node Flow — number display and damaged saves', () => {
  it('keeps very large numbers short', () => {
    expect(formatCompactNumber(999)).toBe('999');
    expect(formatCompactNumber(2.5e6)).toBe('2.50M');
    expect(formatCompactNumber(1e16)).toBe('10.00Qa');
    expect(formatCompactNumber(1e22)).toBe('1.0e22');
    expect(formatRate(3e12)).toBe('3.00T/s');
  });

  it('drops nodes without a position', () => {
    const { state } = sanitizeSaveState(
      {
        version: STATE_VERSION,
        graph: { nodes: [{ id: 'a', type: 'generator' }, { id: 'b', type: 'sink', gx: 2, gy: 2 }], edges: [] },
      },
      2000
    );
    expect(state.graph.nodes.map((n) => n.id)).toEqual(['b']);
  });
});
