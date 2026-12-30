import Matter from 'matter-js';
import { describe, expect, it } from 'vitest';
import {
  computeMergeScore,
  DANGER_DWELL_SEC,
  hasDangerViolation,
  MergeQueue,
  nextChain,
  resolveSimultaneousMerges,
  stepDangerDwell,
} from '../merge-logic';
import {
  MAX_TIER_INDEX,
  pickRandomSpawnTier,
  SPAWN_MAX_TIER,
  SUPERNOVA_BONUS_POINTS,
  TIERS,
} from '../tiers';

describe('geo-merge tiers', () => {
  it('defines 8 geometric tiers in strictly ascending size order', () => {
    expect(TIERS).toHaveLength(8);
    expect(MAX_TIER_INDEX).toBe(7);

    for (let i = 0; i < TIERS.length; i++) {
      expect(TIERS[i].index).toBe(i);
      expect(TIERS[i].colorIndex).toBe(i);
      if (i > 0) {
        expect(TIERS[i].radius).toBeGreaterThan(TIERS[i - 1].radius);
        expect(TIERS[i].mergePoints).toBeGreaterThan(TIERS[i - 1].mergePoints);
      }
    }
    expect(TIERS[0].name).toBe('Dot');
    expect(TIERS[MAX_TIER_INDEX].name).toBe('Star');
    expect(TIERS[MAX_TIER_INDEX].isStar).toBe(true);
  });

  it('spawns only tiers 0 through 3', () => {
    const samples = [0, 0.1, 0.33, 0.35, 0.63, 0.65, 0.85, 0.99, 1.0];
    for (const s of samples) {
      const tier = pickRandomSpawnTier(() => s);
      expect(tier).toBeGreaterThanOrEqual(0);
      expect(tier).toBeLessThanOrEqual(SPAWN_MAX_TIER);
    }
  });
});

describe('geo-merge deduplication & progression', () => {
  it('deduplicates simultaneous 3-way collisions so only one upgrade spawns', () => {
    const a = { id: 1, tier: 2, x: 100, y: 200, vx: 2, vy: 0 };
    const b = { id: 2, tier: 2, x: 120, y: 200, vx: -2, vy: 0 };
    const c = { id: 3, tier: 2, x: 110, y: 215, vx: 0, vy: -1 };

    // All three identical Square bodies collide in the same tick: (A,B), (B,C), (A,C)
    const actions = resolveSimultaneousMerges([
      { bodyA: a, bodyB: b },
      { bodyA: b, bodyB: c },
      { bodyA: a, bodyB: c },
    ]);

    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      kind: 'upgrade',
      removeIds: [1, 2],
      sourceTier: 2,
      resultTier: 3,
      x: 110,
      y: 200,
      basePoints: TIERS[3].mergePoints,
    });
  });

  it('allows two disjoint pairs to merge in the same tick without cross-blocking', () => {
    const actions = resolveSimultaneousMerges([
      {
        bodyA: { id: 10, tier: 0, x: 40, y: 100 },
        bodyB: { id: 11, tier: 0, x: 60, y: 100 },
      },
      {
        bodyA: { id: 20, tier: 4, x: 200, y: 300 },
        bodyB: { id: 21, tier: 4, x: 240, y: 320 },
      },
    ]);

    expect(actions).toHaveLength(2);
    expect(actions[0]).toMatchObject({ kind: 'upgrade', sourceTier: 0, resultTier: 1 });
    expect(actions[1]).toMatchObject({ kind: 'upgrade', sourceTier: 4, resultTier: 5 });
  });

  it('progresses cleanly across every tier 0 -> 1 -> ... -> 7 and rejects mismatched/invalid tiers', () => {
    const queue = new MergeQueue();

    // Mismatched tiers & self-collision ignored
    expect(
      queue.enqueuePair(
        { id: 1, tier: 0, x: 0, y: 0 },
        { id: 2, tier: 1, x: 10, y: 0 }
      )
    ).toBeNull();
    expect(
      queue.enqueuePair(
        { id: 1, tier: 0, x: 0, y: 0 },
        { id: 1, tier: 0, x: 0, y: 0 }
      )
    ).toBeNull();
    expect(
      queue.enqueuePair(
        { id: 1, tier: -1, x: 0, y: 0 },
        { id: 2, tier: -1, x: 0, y: 0 }
      )
    ).toBeNull();
    expect(
      queue.enqueuePair(
        { id: 1, tier: 8, x: 0, y: 0 },
        { id: 2, tier: 8, x: 0, y: 0 }
      )
    ).toBeNull();
    expect(queue.drain()).toEqual([]);

    for (let t = 0; t < MAX_TIER_INDEX; t++) {
      const action = queue.enqueuePair(
        { id: 100 + t * 2, tier: t, x: 50, y: 100 },
        { id: 101 + t * 2, tier: t, x: 70, y: 120 }
      );
      expect(action).not.toBeNull();
      expect(action?.kind).toBe('upgrade');
      if (action?.kind === 'upgrade') {
        expect(action.resultTier).toBe(t + 1);
        expect(action.basePoints).toBe(TIERS[t + 1].mergePoints);
      }
      const drained = queue.drain();
      expect(drained).toHaveLength(1);
      // Queue resets cleanly after drain so IDs/slots are fresh for next tick
      expect(queue.pendingCount).toBe(0);
    }
  });

  it('handles Tier-8 (index 7 Star) + Tier-8 supernova cleanly without indexing TIERS[8]', () => {
    const starA = { id: 70, tier: MAX_TIER_INDEX, x: 160, y: 400 };
    const starB = { id: 71, tier: MAX_TIER_INDEX, x: 260, y: 420 };
    const starC = { id: 72, tier: MAX_TIER_INDEX, x: 210, y: 310 };

    // Simultaneous 3-way Star collision still produces exactly one supernova
    const actions = resolveSimultaneousMerges([
      { bodyA: starA, bodyB: starB },
      { bodyA: starB, bodyB: starC },
      { bodyA: starA, bodyB: starC },
    ]);

    expect(actions).toHaveLength(1);
    const supernova = actions[0];
    expect(supernova.kind).toBe('supernova');
    expect(supernova).toEqual({
      kind: 'supernova',
      removeIds: [70, 71],
      sourceTier: MAX_TIER_INDEX,
      x: 210,
      y: 410,
      basePoints: SUPERNOVA_BONUS_POINTS,
    });
    expect('resultTier' in supernova).toBe(false);
  });

  it('extends a chain only from a shape that merged moments ago', () => {
    const dropped = { chain: 0, chainLeft: 0 };
    expect(nextChain(dropped, dropped)).toBe(1);
    expect(nextChain({ chain: 2, chainLeft: 0.5 }, dropped)).toBe(3);
    expect(nextChain({ chain: 2, chainLeft: 0.5 }, { chain: 4, chainLeft: 0.1 })).toBe(5);
    // Too late: the shape counts as an ordinary one again
    expect(nextChain({ chain: 4, chainLeft: 0 }, dropped)).toBe(1);
  });

  it('computes chain score multipliers and continuous 2.0s danger dwell fairly', () => {
    expect(computeMergeScore(100, 1)).toEqual({ points: 100, multiplier: 1 });
    expect(computeMergeScore(100, 3)).toEqual({ points: 300, multiplier: 3 });
    expect(computeMergeScore(100, 99)).toEqual({ points: 600, multiplier: 6 });

    // Unsettled freshly dropped shape above danger line must NOT trigger danger
    expect(
      hasDangerViolation([{ y: 40, radius: 22, settled: false }], 92)
    ).toBe(false);
    // Settled shape above danger line DOES trigger danger
    expect(
      hasDangerViolation([{ y: 100, radius: 22, settled: true }], 92)
    ).toBe(true);

    // Requires full continuous 2.0s dwell; clearing resets elapsed to 0
    let s = stepDangerDwell(0, true, 1.2);
    expect(s.triggered).toBe(false);
    expect(s.elapsed).toBeCloseTo(1.2);

    s = stepDangerDwell(s.elapsed, false, 0.1);
    expect(s.elapsed).toBe(0);
    expect(s.triggered).toBe(false);

    s = stepDangerDwell(s.elapsed, true, 1.5);
    expect(s.triggered).toBe(false);
    s = stepDangerDwell(s.elapsed, true, 0.5);
    expect(s.elapsed).toBeCloseTo(DANGER_DWELL_SEC);
    expect(s.triggered).toBe(true);
  });
});

describe('geo-merge Matter.js collisionStart + afterUpdate integration', () => {
  it('applies 3-way merge cleanly in afterUpdate and clears Star+Star supernova', () => {
    const engine = Matter.Engine.create({ gravity: { x: 0, y: 0, scale: 0.001 } });
    const queue = new MergeQueue();
    const tiersById = new Map<number, { body: Matter.Body; tier: number }>();
    const results: Array<{ kind: string; tier?: number }> = [];

    const addShape = (x: number, y: number, tier: number): Matter.Body => {
      const body = Matter.Bodies.circle(x, y, TIERS[tier].radius, {
        friction: 0.08,
        restitution: 0.18,
      });
      tiersById.set(body.id, { body, tier });
      Matter.Composite.add(engine.world, body);
      return body;
    };

    const onCollisionStart = (ev: Matter.IEventCollision<Matter.Engine>): void => {
      for (const pair of ev.pairs) {
        const a = tiersById.get(pair.bodyA.id);
        const b = tiersById.get(pair.bodyB.id);
        if (a && b && a.tier === b.tier) {
          queue.enqueuePair(
            { id: a.body.id, tier: a.tier, x: a.body.position.x, y: a.body.position.y },
            { id: b.body.id, tier: b.tier, x: b.body.position.x, y: b.body.position.y }
          );
        }
      }
    };

    const onAfterUpdate = (): void => {
      for (const action of queue.drain()) {
        const a = tiersById.get(action.removeIds[0]);
        const b = tiersById.get(action.removeIds[1]);
        if (!a || !b) continue;
        Matter.Composite.remove(engine.world, [a.body, b.body]);
        tiersById.delete(action.removeIds[0]);
        tiersById.delete(action.removeIds[1]);
        if (action.kind === 'upgrade') {
          addShape(action.x, action.y, action.resultTier);
          results.push({ kind: 'upgrade', tier: action.resultTier });
        } else {
          results.push({ kind: 'supernova' });
        }
      }
    };

    Matter.Events.on(engine, 'collisionStart', onCollisionStart);
    Matter.Events.on(engine, 'afterUpdate', onAfterUpdate);

    // Place 3 overlapping Tier-1 Triangles -> must merge into exactly 1 Tier-2 Square + 1 leftover Tier-1 Triangle
    addShape(100, 100, 1);
    addShape(110, 100, 1);
    addShape(105, 108, 1);
    Matter.Engine.update(engine, 1000 / 60);

    expect(results).toEqual([{ kind: 'upgrade', tier: 2 }]);
    expect(tiersById.size).toBe(2);
    const remainingTiers = Array.from(tiersById.values())
      .map((s) => s.tier)
      .sort((x, y) => x - y);
    expect(remainingTiers).toEqual([1, 2]);

    // Clear and test overlapping Tier-7 Stars -> Supernova clears both with 0 spawns
    Matter.Composite.clear(engine.world, false);
    tiersById.clear();
    results.length = 0;

    addShape(150, 200, MAX_TIER_INDEX);
    addShape(170, 200, MAX_TIER_INDEX);
    Matter.Engine.update(engine, 1000 / 60);

    expect(results).toEqual([{ kind: 'supernova' }]);
    expect(tiersById.size).toBe(0);

    Matter.Events.off(engine, 'collisionStart', onCollisionStart);
    Matter.Events.off(engine, 'afterUpdate', onAfterUpdate);
    Matter.Composite.clear(engine.world, false);
    Matter.Engine.clear(engine);
  });
});
