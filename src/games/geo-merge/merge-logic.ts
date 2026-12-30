import {
  isValidTier,
  MAX_TIER_INDEX,
  SUPERNOVA_BONUS_POINTS,
  TIERS,
} from './tiers';

export interface MergeBodyRef {
  readonly id: number;
  readonly tier: number;
  readonly x: number;
  readonly y: number;
  readonly vx?: number;
  readonly vy?: number;
}

export interface CollisionPair {
  readonly bodyA: MergeBodyRef;
  readonly bodyB: MergeBodyRef;
}

export interface UpgradeMergeAction {
  readonly kind: 'upgrade';
  readonly removeIds: readonly [number, number];
  readonly sourceTier: number;
  readonly resultTier: number;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly basePoints: number;
}

export interface SupernovaMergeAction {
  readonly kind: 'supernova';
  readonly removeIds: readonly [number, number];
  readonly sourceTier: number;
  readonly x: number;
  readonly y: number;
  readonly basePoints: number;
}

export type MergeAction = UpgradeMergeAction | SupernovaMergeAction;

/** How long a freshly merged shape can still extend its chain */
export const CHAIN_WINDOW_SEC = 1.35;
export const MAX_CHAIN_MULTIPLIER = 6;
export const DANGER_DWELL_SEC = 2.0;

/**
 * Pure per-tick merge deduplication queue.
 *
 * During Matter.js `collisionStart`, call `enqueuePair(a, b)` for colliding shape pairs.
 * A `mergedIds` Set prevents any body participating in a 3-way (or N-way) simultaneous
 * collision from spawning duplicate upgraded bodies.
 *
 * Inside Matter.js `afterUpdate`, call `drain()` to retrieve the deduplicated list of
 * `MergeAction`s and reset the queue for the next physics step.
 */
export class MergeQueue {
  private readonly mergedIds = new Set<number>();
  private pending: MergeAction[] = [];

  enqueuePair(bodyA: MergeBodyRef, bodyB: MergeBodyRef): MergeAction | null {
    if (bodyA.id === bodyB.id) return null;
    if (!isValidTier(bodyA.tier) || !isValidTier(bodyB.tier)) return null;
    if (bodyA.tier !== bodyB.tier) return null;
    if (this.mergedIds.has(bodyA.id) || this.mergedIds.has(bodyB.id)) return null;

    this.mergedIds.add(bodyA.id);
    this.mergedIds.add(bodyB.id);

    const midX = (bodyA.x + bodyB.x) * 0.5;
    const midY = (bodyA.y + bodyB.y) * 0.5;

    // Max-tier (Tier 7 Star + Tier 7 Star): Supernova clear + massive bonus points.
    // Never indexes TIERS[MAX_TIER_INDEX + 1].
    if (bodyA.tier >= MAX_TIER_INDEX) {
      const action: SupernovaMergeAction = {
        kind: 'supernova',
        removeIds: [bodyA.id, bodyB.id],
        sourceTier: MAX_TIER_INDEX,
        x: midX,
        y: midY,
        basePoints: SUPERNOVA_BONUS_POINTS,
      };
      this.pending.push(action);
      return action;
    }

    const resultTier = bodyA.tier + 1;
    const resultSpec = TIERS[resultTier];
    const vx = ((bodyA.vx ?? 0) + (bodyB.vx ?? 0)) * 0.5;
    const vy = ((bodyA.vy ?? 0) + (bodyB.vy ?? 0)) * 0.5;

    const action: UpgradeMergeAction = {
      kind: 'upgrade',
      removeIds: [bodyA.id, bodyB.id],
      sourceTier: bodyA.tier,
      resultTier,
      x: midX,
      y: midY,
      vx,
      vy,
      basePoints: resultSpec.mergePoints,
    };
    this.pending.push(action);
    return action;
  }

  enqueuePairs(pairs: readonly CollisionPair[]): MergeAction[] {
    const accepted: MergeAction[] = [];
    for (const pair of pairs) {
      const action = this.enqueuePair(pair.bodyA, pair.bodyB);
      if (action) accepted.push(action);
    }
    return accepted;
  }

  hasMerged(bodyId: number): boolean {
    return this.mergedIds.has(bodyId);
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  drain(): MergeAction[] {
    if (this.pending.length === 0) {
      this.mergedIds.clear();
      return [];
    }
    const actions = this.pending;
    this.pending = [];
    this.mergedIds.clear();
    return actions;
  }

  reset(): void {
    this.pending = [];
    this.mergedIds.clear();
  }
}

/**
 * Convenience pure function for resolving a batch of simultaneous collision pairs
 * in one physics tick without retaining state.
 */
export function resolveSimultaneousMerges(pairs: readonly CollisionPair[]): MergeAction[] {
  const queue = new MergeQueue();
  queue.enqueuePairs(pairs);
  return queue.drain();
}

/**
 * A chain is a freshly merged shape merging again: the result continues the longer chain of its two parents.
 * Merges elsewhere in the well, and shapes that were just dropped, do not count towards it.
 */
export function nextChain(
  a: { readonly chain: number; readonly chainLeft: number },
  b: { readonly chain: number; readonly chainLeft: number }
): number {
  return 1 + Math.max(a.chainLeft > 0 ? a.chain : 0, b.chainLeft > 0 ? b.chain : 0);
}

export function computeMergeScore(
  basePoints: number,
  chainCount: number
): { points: number; multiplier: number } {
  const safeBase = Math.max(0, Math.round(basePoints));
  const multiplier = Math.max(1, Math.min(MAX_CHAIN_MULTIPLIER, Math.floor(chainCount)));
  return {
    points: safeBase * multiplier,
    multiplier,
  };
}

export interface DangerBodySnapshot {
  readonly y: number;
  readonly radius: number;
  readonly settled: boolean;
}

/**
 * Returns true when at least one settled (post-first-collision) shape extends
 * above the horizontal dashed danger line.
 */
export function hasDangerViolation(
  bodies: readonly DangerBodySnapshot[],
  dangerY: number
): boolean {
  for (const b of bodies) {
    if (b.settled && b.y - b.radius < dangerY) {
      return true;
    }
  }
  return false;
}

/**
 * Advances continuous danger dwell time. Resets to 0 immediately when no settled
 * body breaches the line so Game Over requires a true 2.0s continuous dwell.
 */
export function stepDangerDwell(
  currentElapsed: number,
  inDanger: boolean,
  dt: number,
  thresholdSec: number = DANGER_DWELL_SEC
): { elapsed: number; triggered: boolean; ratio: number } {
  if (!inDanger) {
    return { elapsed: 0, triggered: false, ratio: 0 };
  }
  const next = Math.max(0, currentElapsed) + Math.max(0, dt);
  return {
    elapsed: next,
    triggered: next >= thresholdSec,
    ratio: Math.min(1, next / thresholdSec),
  };
}
