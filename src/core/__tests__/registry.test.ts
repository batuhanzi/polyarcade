import { describe, expect, it } from 'vitest';
import { formatBestWithUnit, formatGameScore, GAMES, getGameById } from '../registry';

describe('Game Registry Metadata & Formatting', () => {
  it('registers all 7 games with sessionLength, controlHints, and SVG thumbnails', () => {
    expect(GAMES).toHaveLength(7);

    for (const meta of GAMES) {
      expect(meta.sessionLength).toBeTruthy();
      expect(meta.controlHints).toBeDefined();
      expect(meta.controlHints!.length).toBeGreaterThanOrEqual(3);
      for (const hint of meta.controlHints!) {
        expect(hint.keys.trim().length).toBeGreaterThan(0);
        expect(hint.action.trim().length).toBeGreaterThan(0);
      }
      expect(meta.thumbnailSvg).toContain('<svg');
      expect(meta.thumbnailSvg).toContain('thumb-anim-');
    }
  });

  it('formats Vector Putt without duplicate strokes label in Stage HUD, and with singular/plural unit in Best', () => {
    const vp = getGameById('vector-putt')!;
    expect(vp.scoreLabel).toBe('Strokes');
    expect(vp.lowerIsBetter).toBe(true);

    // Stage HUD value never duplicates "strokes" next to "Strokes" label
    expect(formatGameScore(vp, 0)).toBe('0');
    expect(formatGameScore(vp, 24)).toBe('24');
    expect(formatGameScore(vp, 24)).not.toContain('stroke');

    // Portal & Switcher Best always shows singular/plural unit
    expect(formatBestWithUnit(vp, null)).toBe('—');
    expect(formatBestWithUnit(vp, 1)).toBe('1 stroke');
    expect(formatBestWithUnit(vp, 24)).toBe('24 strokes');
  });

  it('formats Circuit Pulse cleanly without Lv. 0', () => {
    const cp = getGameById('circuit-pulse')!;
    expect(cp.scoreLabel).toBe('Cleared');

    expect(formatGameScore(cp, 0)).toBe('0');
    expect(formatGameScore(cp, 0)).not.toContain('Lv.');
    expect(formatGameScore(cp, 5)).toBe('Lv. 5');
    expect(formatBestWithUnit(cp, 5)).toBe('Lv. 5');
    expect(formatBestWithUnit(cp, null)).toBe('—');
  });

  it('uses clear Score label for PolyHand and compact rates for Node Flow', () => {
    const ph = getGameById('polyhand')!;
    expect(ph.scoreLabel).toBe('Score');
    expect(formatGameScore(ph, 12450)).toBe('12,450');
    expect(formatBestWithUnit(ph, 12450)).toBe('12,450');

    const nf = getGameById('node-flow')!;
    expect(nf.allowBackgroundProgress).toBe(true);
    expect(formatGameScore(nf, 14.3)).toBe('14.3/s');
    expect(formatBestWithUnit(nf, 14300)).toBe('14.3K/s');
  });
});
