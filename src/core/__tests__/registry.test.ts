import { describe, expect, it } from 'vitest';
import {
  CANONICAL_GENRES,
  formatBestWithUnit,
  formatCompactRate,
  formatGameScore,
  GAMES,
  getGameById,
} from '../registry';

describe('Game Registry Metadata & Formatting (20-Game Catalog)', () => {
  it('registers 20 unique games: 3 per genre, but 4 arcade games and 1 quiz', () => {
    expect(GAMES).toHaveLength(20);

    const ids = new Set(GAMES.map((g) => g.id));
    expect(ids.size).toBe(20);

    for (const genre of CANONICAL_GENRES) {
      const inGenre = GAMES.filter((g) => g.genre === genre);
      expect(inGenre).toHaveLength(genre === 'Quiz' ? 1 : genre === 'Arcade' ? 4 : 3);
    }

    for (const meta of GAMES) {
      expect(meta.sessionLength).toBeTruthy();
      expect(meta.controlHints).toBeDefined();
      expect(meta.controlHints!.length).toBeGreaterThanOrEqual(3);
      for (const hint of meta.controlHints!) {
        expect(hint.keys.trim().length).toBeGreaterThan(0);
        expect(hint.action.trim().length).toBeGreaterThan(0);
      }
      expect(meta.touchControls).not.toMatch(/click|hover|mouse|\bkey|space|enter|arrows? (or|key)/i);
      expect(meta.thumbnailSvg).toContain('<svg');
      expect(meta.thumbnailSvg).toContain('thumb-anim-');
      expect(formatBestWithUnit(meta, null)).toBe('—');
    }
  });

  it('scales formatCompactRate cleanly through K / M / B / T / Qa / Qi + exponential + non-finite guard', () => {
    expect(formatCompactRate(Number.NaN)).toBe('0/s');
    expect(formatCompactRate(Number.POSITIVE_INFINITY)).toBe('0/s');
    expect(formatCompactRate(0)).toBe('0/s');
    expect(formatCompactRate(14.3)).toBe('14.3/s');
    expect(formatCompactRate(14_300)).toBe('14.3K/s');
    expect(formatCompactRate(2_500_000)).toBe('2.5M/s');
    expect(formatCompactRate(4.2e9)).toBe('4.2B/s');
    expect(formatCompactRate(7.8e12)).toBe('7.8T/s');
    expect(formatCompactRate(3.1e15)).toBe('3.1Qa/s');
    expect(formatCompactRate(9.4e18)).toBe('9.4Qi/s');
    expect(formatCompactRate(2.5e21)).toBe('2.5e21/s');
  });

  it('formats Vector Putt, Gravity Flip, Tile Tactics, and Circuit Pulse cleanly without duplicate units', () => {
    const vp = getGameById('vector-putt')!;
    expect(vp.scoreLabel).toBe('Strokes');
    expect(vp.lowerIsBetter).toBe(true);
    expect(formatGameScore(vp, 0)).toBe('0');
    expect(formatGameScore(vp, 24)).toBe('24');
    expect(formatBestWithUnit(vp, 1)).toBe('1 stroke');
    expect(formatBestWithUnit(vp, 24)).toBe('24 strokes');

    const gf = getGameById('gravity-flip')!;
    expect(gf.scoreLabel).toBe('Time');
    expect(gf.lowerIsBetter).toBe(true);
    expect(formatGameScore(gf, 0)).toBe('0.0s');
    expect(formatGameScore(gf, 42.84)).toBe('42.8s');
    expect(formatBestWithUnit(gf, 42.84)).toBe('42.8s');

    const tt = getGameById('tile-tactics')!;
    expect(tt.scoreLabel).toBe('Waves');
    expect(formatGameScore(tt, 5)).toBe('5');
    expect(formatBestWithUnit(tt, 1)).toBe('1 wave');
    expect(formatBestWithUnit(tt, 5)).toBe('5 waves');

    const cp = getGameById('circuit-pulse')!;
    expect(cp.scoreLabel).toBe('Cleared');
    expect(formatGameScore(cp, 0)).toBe('0');
    expect(formatGameScore(cp, 0)).not.toContain('Lv.');
    expect(formatGameScore(cp, 5)).toBe('Lv. 5');
    expect(formatBestWithUnit(cp, 5)).toBe('Lv. 5');
  });

  it('configures all 3 idle games with allowBackgroundProgress and compact rate formatting', () => {
    for (const id of ['node-flow', 'micro-ledger', 'orbit-miner']) {
      const meta = getGameById(id)!;
      expect(meta.genre).toBe('Idle');
      expect(meta.allowBackgroundProgress).toBe(true);
      expect(formatGameScore(meta, 0)).toBe('0/s');
      expect(formatBestWithUnit(meta, 1.5e9)).toBe('1.5B/s');
    }
  });
});
