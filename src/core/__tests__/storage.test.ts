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
});
