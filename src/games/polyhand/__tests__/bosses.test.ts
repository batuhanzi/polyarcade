import { describe, expect, it } from 'vitest';
import { BOSSES, getBossById, getNextBossRound, isBossRound, rollBoss } from '../bosses';
import { getCardById, type Card } from '../deck';
import { getModifierById, type ModifierDef } from '../modifiers';
import { scoreHand, type ScoreOptions } from '../scoring';

const cards = (...ids: string[]): Card[] => ids.map((id) => getCardById(id)!);
const mods = (...ids: string[]): ModifierDef[] => ids.map((id) => getModifierById(id)!);
const withBoss = (id: string, ranksPlayed: ScoreOptions['ranksPlayed'] = []): ScoreOptions => ({
  boss: getBossById(id)!,
  ranksPlayed,
});

const PAIR = cards('circle-8', 'square-8');
const STRAIGHT = cards('circle-3', 'circle-4', 'square-5', 'square-6', 'diamond-7');

describe('PolyHand bosses', () => {
  it('come every fourth round, endless included', () => {
    expect([1, 3, 4, 5, 8, 9, 12, 16].filter(isBossRound)).toEqual([4, 8, 12, 16]);
    expect([1, 4, 5, 8, 9].map(getNextBossRound)).toEqual([4, 4, 8, 8, 12]);
  });

  it('roll every boss, but never the same kind twice in a row', () => {
    const seen = new Set<string>();
    let last = rollBoss(null);
    for (let i = 0; i < 500; i++) {
      const next = rollBoss(last);
      expect(next.kind).not.toBe(last.kind);
      seen.add(next.id);
      last = next;
    }
    expect(seen.size).toBe(BOSSES.length);
    expect(rollBoss(null, () => 0.999)).toBeDefined();
  });

  it('always leave hands to play and enough cards for a five-card hand', () => {
    for (const boss of BOSSES) {
      expect(4 + (boss.extraHands ?? 0)).toBeGreaterThanOrEqual(3);
      expect(8 + (boss.handSizeDelta ?? 0)).toBeGreaterThanOrEqual(5);
    }
  });

  it('Slow start halves only the first hand', () => {
    const full = scoreHand(PAIR, []).total;
    const first = scoreHand(PAIR, [], withBoss('slow-start'));
    expect(first.total).toBe(full / 2);
    expect(first.bossHit).toBe(true);
    expect(first.steps[first.steps.length - 1].multAfter).toBe(first.finalMult);
    const second = scoreHand(PAIR, [], withBoss('slow-start', ['straight']));
    expect(second.total).toBe(full);
    expect(second.bossHit).toBe(false);
  });

  it('No repeats halves a hand type played before', () => {
    const full = scoreHand(PAIR, []).total;
    expect(scoreHand(PAIR, [], withBoss('no-repeats', ['straight'])).total).toBe(full);
    expect(scoreHand(PAIR, [], withBoss('no-repeats', ['straight', 'pair'])).total).toBe(full / 2);
  });

  it('Full five halves hands with fewer than five scoring cards', () => {
    const padded = [...PAIR, ...cards('circle-1', 'circle-2', 'circle-3')];
    expect(scoreHand(padded, [], withBoss('full-five')).bossHit).toBe(true);
    expect(scoreHand(STRAIGHT, [], withBoss('full-five')).total).toBe(scoreHand(STRAIGHT, []).total);
  });

  it('a muted shape gives no chips, but keeps its mult', () => {
    // Pair: 15 x 2. The circle's 8 and its halo are silent, the square's 8 and Even Echo are not
    const res = scoreHand(PAIR, mods('circle-halo', 'even-echo'), withBoss('muted-circle'));
    expect(res.finalChips).toBe(15 + 8);
    expect(res.finalMult).toBe(2 + 4 + 4);
    expect(res.bossHit).toBe(true);
    expect(res.triggeredModifierIds).toEqual(['even-echo']);
    expect(scoreHand(PAIR, [], withBoss('muted-triangle')).bossHit).toBe(false);
  });
});
