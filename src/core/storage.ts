export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StorageStatsSummary {
  playedCount: number;
  bestCount: number;
  totalGames: number;
}

const SCHEMA_VERSION = 1;
const RECENT_GAMES_PREF_KEY = 'recentGames';
const MAX_RECENT_GAMES = 24;

interface VersionedEnvelope<T> {
  v: number;
  data: T;
}

export class MemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) ?? null) : null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }
}

class ResilientStorage implements StorageLike {
  private readonly memory = new MemoryStorage();
  private primary: StorageLike | null;
  /** Keys whose latest value the browser refused (e.g. quota full), so it only lives in memory */
  private readonly memoryOnly = new Set<string>();

  constructor(primary: StorageLike | null) {
    this.primary = primary;
  }

  getItem(key: string): string | null {
    if (this.primary && !this.memoryOnly.has(key)) {
      try {
        const val = this.primary.getItem(key);
        if (val !== null) return val;
      } catch {
        this.primary = null;
      }
    }
    return this.memory.getItem(key);
  }

  setItem(key: string, value: string): void {
    this.memory.setItem(key, value);
    if (this.primary) {
      try {
        this.primary.setItem(key, value);
        this.memoryOnly.delete(key);
      } catch {
        this.memoryOnly.add(key);
        // QuotaExceededError or SecurityError: keep in-memory fallback active without crashing
      }
    }
  }

  removeItem(key: string): void {
    this.memory.removeItem(key);
    this.memoryOnly.delete(key);
    if (this.primary) {
      try {
        this.primary.removeItem(key);
      } catch {
        this.primary = null;
      }
    }
  }
}

function getSafeBrowserStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null;
    const ls = window.localStorage;
    if (!ls) return null;
    const probeKey = '__polyarcade_probe__';
    ls.setItem(probeKey, '1');
    ls.removeItem(probeKey);
    return ls;
  } catch {
    return null;
  }
}

export class StorageManager {
  private readonly backend: ResilientStorage;
  private readonly namespace: string;

  constructor(backend?: StorageLike, namespace = 'polyarcade') {
    const primary = backend ?? getSafeBrowserStorage();
    this.backend = new ResilientStorage(primary);
    this.namespace = namespace;
  }

  private key(category: string, id: string): string {
    return `${this.namespace}:v${SCHEMA_VERSION}:${category}:${id}`;
  }

  private readEnvelope<T>(fullKey: string): { ok: true; data: T } | { ok: false } {
    const raw = this.backend.getItem(fullKey);
    if (raw === null) return { ok: false };
    try {
      const parsed = JSON.parse(raw) as Partial<VersionedEnvelope<T>> | null;
      if (
        parsed &&
        typeof parsed === 'object' &&
        parsed.v === SCHEMA_VERSION &&
        'data' in parsed
      ) {
        return { ok: true, data: parsed.data as T };
      }
      return { ok: false };
    } catch {
      return { ok: false };
    }
  }

  private writeEnvelope<T>(fullKey: string, data: T): void {
    try {
      const payload: VersionedEnvelope<T> = { v: SCHEMA_VERSION, data };
      this.backend.setItem(fullKey, JSON.stringify(payload));
    } catch {
      // Unserializable values should not crash callers
    }
  }

  getBest(gameId: string): number | null {
    const res = this.readEnvelope<number>(this.key('best', gameId));
    if (!res.ok || typeof res.data !== 'number' || !Number.isFinite(res.data)) {
      return null;
    }
    return res.data;
  }

  submitBest(gameId: string, score: number, lowerIsBetter = false): boolean {
    if (typeof score !== 'number' || !Number.isFinite(score)) {
      return false;
    }
    const current = this.getBest(gameId);
    const isNewBest =
      current === null || (lowerIsBetter ? score < current : score > current);
    if (isNewBest) {
      this.writeEnvelope(this.key('best', gameId), score);
    }
    return isNewBest;
  }

  loadState<T>(gameId: string, fallback: T): T {
    const res = this.readEnvelope<T>(this.key('state', gameId));
    return res.ok ? res.data : fallback;
  }

  saveState<T>(gameId: string, data: T): void {
    this.writeEnvelope(this.key('state', gameId), data);
  }

  clearState(gameId: string): void {
    this.backend.removeItem(this.key('state', gameId));
  }

  hasSeenRules(gameId: string): boolean {
    return this.getPref<unknown[]>('rulesSeen', []).includes(gameId);
  }

  setRulesSeen(gameId: string): void {
    if (!this.hasSeenRules(gameId)) {
      this.setPref('rulesSeen', [...this.getPref<unknown[]>('rulesSeen', []), gameId]);
    }
  }

  getFavourites(): string[] {
    const raw = this.getPref<unknown>('favourites', []);
    return Array.isArray(raw) ? [...new Set(raw.filter((id) => typeof id === 'string'))] : [];
  }

  /** Returns true if the game is a favourite now. */
  toggleFavourite(gameId: string): boolean {
    const list = this.getFavourites();
    const added = !list.includes(gameId);
    this.setPref('favourites', added ? [...list, gameId] : list.filter((id) => id !== gameId));
    return added;
  }

  /** Forgets the save and best score of these games, once per tag for each browser. */
  resetGamesOnce(tag: string, gameIds: readonly string[]): void {
    const prefKey = `reset:${tag}`;
    if (this.getPref(prefKey, false)) return;
    for (const id of gameIds) {
      this.clearState(id);
      this.backend.removeItem(this.key('best', id));
    }
    this.setPref(prefKey, true);
  }

  getPref<T>(prefKey: string, fallback: T): T {
    const res = this.readEnvelope<T>(this.key('pref', prefKey));
    return res.ok ? res.data : fallback;
  }

  setPref<T>(prefKey: string, value: T): void {
    this.writeEnvelope(this.key('pref', prefKey), value);
  }

  private readRecentList(): string[] {
    const raw = this.getPref<unknown>(RECENT_GAMES_PREF_KEY, []);
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const clean: string[] = [];
    for (const entry of raw) {
      if (typeof entry === 'string' && entry.length > 0 && !seen.has(entry)) {
        seen.add(entry);
        clean.push(entry);
      }
    }
    return clean;
  }

  recordPlayed(gameId: string): void {
    if (!gameId || typeof gameId !== 'string') return;
    const prev = this.readRecentList();
    const next = [gameId, ...prev.filter((id) => id !== gameId)].slice(0, MAX_RECENT_GAMES);
    this.setPref(RECENT_GAMES_PREF_KEY, next);
  }

  getRecentGameIds(limit = 10): string[] {
    if (limit <= 0) return [];
    return this.readRecentList().slice(0, limit);
  }

  getStatsSummary(gameIds: readonly string[]): StorageStatsSummary {
    const recentSet = new Set(this.readRecentList());
    let playedCount = 0;
    let bestCount = 0;

    for (const id of gameIds) {
      const hasBest = this.getBest(id) !== null;
      if (hasBest) bestCount++;
      if (recentSet.has(id) || hasBest) playedCount++;
    }

    return {
      playedCount,
      bestCount,
      totalGames: gameIds.length,
    };
  }
}

export const storage = new StorageManager();
