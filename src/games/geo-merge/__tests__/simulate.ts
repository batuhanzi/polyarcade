import Matter from 'matter-js';
import {
  CHAIN_WINDOW_SEC,
  computeMergeScore,
  DANGER_DWELL_SEC,
  hasDangerViolation,
  MergeQueue,
  nextChain,
  stepDangerDwell,
} from '../merge-logic';
import {
  applyRadialPush,
  computeLanding,
  createShapeBody,
  createWellEngine,
  clampDropX,
  DANGER_Y,
  DROP_Y,
  FIXED_STEP_MS,
  FIXED_STEP_SEC,
  WELL_W,
} from '../physics';
import { getTier, pickRandomSpawnTier } from '../tiers';

export interface SimShape {
  readonly body: Matter.Body;
  readonly tier: number;
  settled: boolean;
  readonly chain: number;
  readonly chainEnds: number;
}

export type Aim = (shapes: SimShape[], tier: number, rng: () => number) => number;

export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const randomAim: Aim = (_shapes, _tier, rng) => rng() * WELL_W;

/** Drops onto an equal shape it can reach; otherwise as low as possible, preferably beside the next size up */
export const planningAim: Aim = (shapes, tier) => {
  const radius = getTier(tier).radius;
  let bestX = WELL_W / 2;
  let bestValue = -Infinity;
  for (let x = 0; x <= WELL_W; x += 6) {
    const cx = clampDropX(x, tier);
    const { y, hitTier } = computeLanding(shapes, cx, radius);
    const value =
      y + (hitTier === tier ? 1000 : hitTier === tier + 1 ? 80 : hitTier >= 0 && hitTier < tier ? -80 : 0);
    if (value > bestValue) {
      bestValue = value;
      bestX = cx;
    }
  }
  return bestX;
};

/** Plays one game as index.ts does, without the drawing */
export function simulateGame(
  aim: Aim,
  dropEverySec: number,
  seed: number,
  maxSec: number
): { seconds: number; drops: number; score: number } {
  const rng = seeded(seed);
  const engine = createWellEngine();
  const shapes = new Map<number, SimShape>();
  const queue = new MergeQueue();
  let score = 0;
  let time = 0;
  let drops = 0;
  let nextDrop = 0;
  let danger = 0;
  let current = pickRandomSpawnTier(rng);

  const add = (tier: number, x: number, y: number, vx: number, vy: number, chain: number): void => {
    const body = createShapeBody(tier, x, y, { x: vx, y: vy }, rng);
    shapes.set(body.id, { body, tier, settled: chain > 0, chain, chainEnds: time + CHAIN_WINDOW_SEC });
    Matter.Composite.add(engine.world, body);
  };
  const bodies = () => [...shapes.values()].map((s) => s.body);

  Matter.Events.on(engine, 'collisionStart', (event: Matter.IEventCollision<Matter.Engine>) => {
    for (const { bodyA, bodyB } of event.pairs) {
      const a = shapes.get(bodyA.id);
      const b = shapes.get(bodyB.id);
      if (a) a.settled = true;
      if (b) b.settled = true;
      if (!a || !b || a.tier !== b.tier) continue;
      const ref = (s: SimShape) => ({
        id: s.body.id,
        tier: s.tier,
        x: s.body.position.x,
        y: s.body.position.y,
        vx: s.body.velocity.x,
        vy: s.body.velocity.y,
      });
      queue.enqueuePair(ref(a), ref(b));
    }
  });

  Matter.Events.on(engine, 'afterUpdate', () => {
    for (const action of queue.drain()) {
      const pair = action.removeIds.map((id) => shapes.get(id)!);
      Matter.Composite.remove(engine.world, pair.map((s) => s.body));
      for (const id of action.removeIds) shapes.delete(id);
      const [a, b] = pair.map((s) => ({ chain: s.chain, chainLeft: s.chainEnds - time }));
      const chain = nextChain(a, b);
      score += computeMergeScore(action.basePoints, chain).points;
      if (action.kind === 'supernova') {
        applyRadialPush(bodies(), action.x, action.y, 260, 0.055);
      } else {
        add(action.resultTier, action.x, action.y, action.vx * 0.35, Math.min(action.vy * 0.35, -1.1), chain);
        applyRadialPush(
          bodies(),
          action.x,
          action.y,
          getTier(action.resultTier).radius * 2.4,
          0.012 + action.resultTier * 0.003
        );
      }
    }
  });

  while (time < maxSec) {
    if (time >= nextDrop) {
      add(current, clampDropX(aim([...shapes.values()], current, rng), current), DROP_Y, 0, 0.4, 0);
      drops += 1;
      current = pickRandomSpawnTier(rng);
      nextDrop = time + dropEverySec;
    }
    Matter.Engine.update(engine, FIXED_STEP_MS);
    time += FIXED_STEP_SEC;
    const snaps = [...shapes.values()].map((s) => ({
      y: s.body.position.y,
      radius: getTier(s.tier).radius,
      settled: s.settled,
    }));
    const state = stepDangerDwell(danger, hasDangerViolation(snaps, DANGER_Y), FIXED_STEP_SEC, DANGER_DWELL_SEC);
    danger = state.elapsed;
    if (state.triggered) break;
  }
  return { seconds: time, drops, score };
}
