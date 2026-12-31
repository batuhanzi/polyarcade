import type { Text } from './tr';
import { SHAPES, SHAPE_LABELS, type ShapeType } from './deck';
import type { HandRankId } from './modifiers';

const BOSS_INTERVAL = 4;

export interface BossHandContext {
  handRank: HandRankId;
  scoredCount: number;
  /** Ranks of the hands already played this round; empty for the first hand. */
  ranksPlayed: readonly HandRankId[];
}

export interface BossDef {
  readonly id: string;
  /** Bosses of one kind share a single chance to be rolled. */
  readonly kind: string;
  readonly name: Text;
  readonly rule: Text;
  readonly extraHands?: number;
  readonly extraDiscards?: number;
  readonly noDiscards?: boolean;
  readonly handSizeDelta?: number;
  /** Cards of this shape still form hands, but add no chips, neither their value nor from modifiers. */
  readonly mutedShape?: ShapeType;
  /** Hands for which this is true score half. */
  readonly halves?: (hand: BossHandContext) => boolean;
}

export const BOSSES: readonly BossDef[] = [
  {
    id: 'slow-start',
    kind: 'slow-start',
    name: 'Slow start',
    rule: 'Your first hand scores half, but you get one more hand.',
    extraHands: 1,
    halves: (hand) => hand.ranksPlayed.length === 0,
  },
  {
    id: 'no-repeats',
    kind: 'no-repeats',
    name: 'No repeats',
    rule: 'A hand type you already played this round scores half.',
    halves: (hand) => hand.ranksPlayed.includes(hand.handRank),
  },
  {
    id: 'full-five',
    kind: 'full-five',
    name: 'Full five',
    rule: 'Hands with fewer than five scoring cards score half.',
    halves: (hand) => hand.scoredCount < 5,
  },
  {
    id: 'no-discards',
    kind: 'no-discards',
    name: 'No way back',
    rule: 'No discards, but one more hand.',
    noDiscards: true,
    extraHands: 1,
  },
  {
    id: 'short-round',
    kind: 'short-round',
    name: 'Short round',
    rule: 'One hand fewer, but two more discards.',
    extraHands: -1,
    extraDiscards: 2,
  },
  {
    id: 'small-hand',
    kind: 'small-hand',
    name: 'Tight grip',
    rule: 'You hold 7 cards, not 8, but get one more discard.',
    extraDiscards: 1,
    handSizeDelta: -1,
  },
  ...SHAPES.map(
    (shape): BossDef => ({
      id: `muted-${shape}`,
      kind: 'muted',
      name: `Muted ${shape}s`,
      rule: `${SHAPE_LABELS[shape]} cards add no chips. Mult still counts.`,
      mutedShape: shape,
    })
  ),
];

const BOSS_MAP: ReadonlyMap<string, BossDef> = new Map(BOSSES.map((b) => [b.id, b]));

export function getBossById(id: string): BossDef | undefined {
  return BOSS_MAP.get(id);
}

export function isBossRound(round: number): boolean {
  return round > 0 && round % BOSS_INTERVAL === 0;
}

/** The boss round at or after `round`. */
export function getNextBossRound(round: number): number {
  return Math.ceil(round / BOSS_INTERVAL) * BOSS_INTERVAL;
}

/** Rolls a boss of a different kind than the previous one. */
export function rollBoss(previous: BossDef | null, rng: () => number = Math.random): BossDef {
  const kinds = [...new Set(BOSSES.map((b) => b.kind))].filter((k) => k !== previous?.kind);
  const kind = kinds[Math.floor(rng() * kinds.length)];
  const pool = BOSSES.filter((b) => b.kind === kind);
  return pool[Math.floor(rng() * pool.length)];
}
