import { describe, expect, it } from 'vitest';
import { MemoryStorage, StorageManager, type StorageLike } from '../storage';

describe('StorageManager', () => {
  it('tracks higher-is-better personal bests accurately', () => {
    const store = new StorageManager(new MemoryStorage(), 'test');

    expect(store.getBest('orbit-swarm')).toBeNull();
    expect(store.submitBest('orbit-swarm', 150)).toBe(true);
    expect(store.getBest('orbit-swarm')).toBe(150);

    // Equal or lower scores should not overwrite PB
    expect(store.submitBest('orbit-swarm', 150)).toBe(false);
    expect(store.submitBest('orbit-swarm', 90)).toBe(false);
    expect(store.getBest('orbit-swarm')).toBe(150);

    // Higher score beats PB
    expect(store.submitBest('orbit-swarm', 320)).toBe(true);
    expect(store.getBest('orbit-swarm')).toBe(320);
  });

  it('tracks lowerIsBetter personal bests accurately (e.g. Vector Putt strokes)', () => {
    const store = new StorageManager(new MemoryStorage(), 'test');

    expect(store.submitBest('vector-putt', 32, true)).toBe(true);
    expect(store.getBest('vector-putt')).toBe(32);

    // Higher or equal strokes do not beat PB
    expect(store.submitBest('vector-putt', 35, true)).toBe(false);
    expect(store.submitBest('vector-putt', 32, true)).toBe(false);
    expect(store.getBest('vector-putt')).toBe(32);

    // Fewer strokes beat PB
    expect(store.submitBest('vector-putt', 27, true)).toBe(true);
    expect(store.getBest('vector-putt')).toBe(27);
  });

  it('reads back the newest value when the browser refuses a write, then recovers', () => {
    const disk = new MemoryStorage();
    let full = false;
    const store = new StorageManager(
      {
        getItem: (k) => disk.getItem(k),
        setItem: (k, v) => {
          if (full) throw new Error('QuotaExceededError');
          disk.setItem(k, v);
        },
        removeItem: (k) => disk.removeItem(k),
      },
      'test'
    );

    store.saveState('polyhand', { round: 1 });
    full = true;
    store.saveState('polyhand', { round: 2 });
    expect(store.loadState('polyhand', null)).toEqual({ round: 2 });

    full = false;
    store.saveState('polyhand', { round: 3 });
    expect(store.loadState('polyhand', null)).toEqual({ round: 3 });
    expect(disk.getItem('test:v1:state:polyhand')).toContain('"round":3');
  });

  it('ignores non-finite scores', () => {
    const store = new StorageManager(new MemoryStorage(), 'test');

    expect(store.submitBest('geo-merge', Number.NaN)).toBe(false);
    expect(store.submitBest('geo-merge', Number.POSITIVE_INFINITY)).toBe(false);
    expect(store.getBest('geo-merge')).toBeNull();
  });

  it('recovers cleanly from corrupt JSON or mismatched schema versions', () => {
    const raw = new MemoryStorage();
    raw.setItem('test:v1:best:polyhand', '{not-valid-json');
    raw.setItem('test:v1:state:polyhand', '{"v":999,"data":{"round":4}}');

    const store = new StorageManager(raw, 'test');

    expect(store.getBest('polyhand')).toBeNull();
    expect(store.loadState('polyhand', { round: 1 })).toEqual({ round: 1 });

    // Writing fresh data repairs the key
    expect(store.submitBest('polyhand', 1200)).toBe(true);
    expect(store.getBest('polyhand')).toBe(1200);
    store.saveState('polyhand', { round: 2 });
    expect(store.loadState('polyhand', { round: 1 })).toEqual({ round: 2 });
    store.clearState('polyhand');
    expect(store.loadState('polyhand', { round: 1 })).toEqual({ round: 1 });
  });

  it('falls back seamlessly to in-memory storage when backend throws', () => {
    const throwingBackend: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError: storage denied');
      },
      setItem: () => {
        throw new Error('QuotaExceededError: storage full');
      },
      removeItem: () => {
        throw new Error('SecurityError: storage denied');
      },
    };

    const store = new StorageManager(throwingBackend, 'test');

    expect(() => store.submitBest('ricochet-dash', 500)).not.toThrow();
    expect(store.getBest('ricochet-dash')).toBe(500);

    store.saveState('node-flow', { pulses: 42 });
    expect(store.loadState('node-flow', { pulses: 0 })).toEqual({ pulses: 42 });

    store.clearState('node-flow');
    expect(store.loadState('node-flow', { pulses: 0 })).toEqual({ pulses: 0 });
  });

  it('records played games in recency order, deduplicates, and caps list', () => {
    const store = new StorageManager(new MemoryStorage(), 'test');

    expect(store.getRecentGameIds()).toEqual([]);

    store.recordPlayed('vector-putt');
    store.recordPlayed('polyhand');
    store.recordPlayed('geo-merge');
    expect(store.getRecentGameIds()).toEqual(['geo-merge', 'polyhand', 'vector-putt']);

    // Replaying an earlier game moves it to front without duplicates
    store.recordPlayed('vector-putt');
    expect(store.getRecentGameIds()).toEqual(['vector-putt', 'geo-merge', 'polyhand']);
    expect(store.getRecentGameIds(2)).toEqual(['vector-putt', 'geo-merge']);
    expect(store.getRecentGameIds(0)).toEqual([]);

    // Cap enforcement (>24 unique ids)
    for (let i = 0; i < 30; i++) {
      store.recordPlayed(`game-${i}`);
    }
    expect(store.getRecentGameIds(50).length).toBeLessThanOrEqual(24);
    expect(store.getRecentGameIds(1)).toEqual(['game-29']);
  });

  it('recovers cleanly if recentGames preference contains corrupt data', () => {
    const raw = new MemoryStorage();
    raw.setItem('test:v1:pref:recentGames', JSON.stringify({ v: 1, data: 'not-an-array' }));
    const store = new StorageManager(raw, 'test');

    expect(store.getRecentGameIds()).toEqual([]);
    store.recordPlayed('circuit-pulse');
    expect(store.getRecentGameIds()).toEqual(['circuit-pulse']);
  });

  it('computes accurate portal stats summary across played and best games', () => {
    const store = new StorageManager(new MemoryStorage(), 'test');
    const allIds = ['vector-putt', 'geo-merge', 'polyhand', 'node-flow'];

    expect(store.getStatsSummary(allIds)).toEqual({
      playedCount: 0,
      bestCount: 0,
      totalGames: 4,
    });

    store.recordPlayed('vector-putt');
    store.recordPlayed('polyhand');
    store.submitBest('polyhand', 1200);
    // Best recorded even without explicit recordPlayed counts as played too
    store.submitBest('node-flow', 45);

    expect(store.getStatsSummary(allIds)).toEqual({
      playedCount: 3,
      bestCount: 2,
      totalGames: 4,
    });
  });

  it('keeps favourites and ignores a broken list', () => {
    const store = new StorageManager(new MemoryStorage());
    expect(store.getFavourites()).toEqual([]);
    expect(store.toggleFavourite('chess')).toBe(true);
    expect(store.toggleFavourite('hex-shift')).toBe(true);
    expect(store.toggleFavourite('chess')).toBe(false);
    expect(store.getFavourites()).toEqual(['hex-shift']);
    store.setPref('favourites', ['chess', 5, null, 'chess']);
    expect(store.getFavourites()).toEqual(['chess']);
    store.setPref('favourites', 'chess');
    expect(store.getFavourites()).toEqual([]);
  });

  it('resets chosen games once per browser and leaves the others alone', () => {
    const store = new StorageManager(new MemoryStorage());
    for (const id of ['node-flow', 'chess']) {
      store.saveState(id, { a: 1 });
      store.submitBest(id, 7);
    }
    store.resetGamesOnce('test', ['node-flow']);
    expect(store.getBest('node-flow')).toBeNull();
    expect(store.loadState('node-flow', null)).toBeNull();
    expect(store.getBest('chess')).toBe(7);
    expect(store.loadState('chess', null)).toEqual({ a: 1 });

    // New progress survives the next visit
    store.submitBest('node-flow', 3);
    store.resetGamesOnce('test', ['node-flow']);
    expect(store.getBest('node-flow')).toBe(3);
  });
});
