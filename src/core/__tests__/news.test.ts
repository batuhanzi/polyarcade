import { describe, expect, it } from 'vitest';
import { bannerSlides, latestByGame, NEWS, newsLabel, type NewsItem } from '../news';
import { GAMES } from '../registry';

const ids = GAMES.map((g) => g.id);
const now = new Date('2027-01-02T12:00:00');

describe('news', () => {
  it('is newest first, with real dates and games', () => {
    NEWS.forEach((item, i) => {
      expect(item.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Date.parse(item.date)).not.toBeNaN();
      if (i > 0) expect(item.date <= NEWS[i - 1].date, item.text).toBe(true);
      if (item.game !== undefined) expect(ids).toContain(item.game);
    });
  });

  it('labels a game New until it is played, and Updated for those who know it', () => {
    const label = (game: string, played: boolean, seen?: string, at = now): string | undefined =>
      newsLabel(game, { played, seen, now: at })?.label;
    expect(label('car-park', false)).toBe('new');
    expect(label('car-park', true)).toBeUndefined();
    expect(label('chess', false)).toBe('new');
    expect(label('chess', true)).toBe('update');
    expect(label('chess', true, '2026-12-30')).toBeUndefined();
    expect(label('orbit-swarm', false)).toBeUndefined();
    expect(label('hex-shift', true)).toBeUndefined();
    expect(label('car-park', false, undefined, new Date('2027-01-27T12:00:00'))).toBe('new');
    expect(label('car-park', false, undefined, new Date('2027-01-29T12:00:00'))).toBeUndefined();
  });

  it('labels a game again when something newer comes', () => {
    const news: NewsItem[] = [{ ...NEWS[0], date: '2027-01-01', game: 'chess', kind: 'update' }, ...NEWS];
    expect(newsLabel('chess', { played: true, seen: '2026-12-30', now }, news)?.item.date).toBe('2027-01-01');
  });

  it('lists every game once, the newest first', () => {
    const list = latestByGame(100);
    expect(new Set(list.map((n) => n.game)).size).toBe(list.length);
    expect(list[0].game).toBe('car-park');
    expect(list.find((n) => n.game === 'chess')?.kind).toBe('update');
    expect(latestByGame(3)).toHaveLength(3);
  });

  it('shows new games, big updates and one pick, each game once', () => {
    const slides = bannerSlides(now);
    expect(slides.map((s) => s.kind)).toEqual(['new', 'new', 'update', 'update', 'pick']);
    expect(new Set(slides.map((s) => s.game)).size).toBe(slides.length);
  });

  it('keeps the pick all day and gives every game a turn', () => {
    const later = (days: number, hour = 9): Date => new Date(2027, 5, 1 + days, hour);
    // Old news has left the banner by then
    expect(bannerSlides(later(0))).toHaveLength(1);
    expect(bannerSlides(later(0, 0))).toEqual(bannerSlides(later(0, 23)));
    const picks = ids.map((_, day) => bannerSlides(later(day))[0].game);
    expect(new Set(picks).size).toBe(ids.length);
  });
});
