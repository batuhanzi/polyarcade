export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const SCHEMA_VERSION = 1;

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

  constructor(primary: StorageLike | null) {
    this.primary = primary;
  }

  getItem(key: string): string | null {
    if (this.primary) {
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
      } catch {
        // QuotaExceededError or SecurityError: keep in-memory fallback active without crashing
      }
    }
  }

  removeItem(key: string): void {
    this.memory.removeItem(key);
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

  getPref<T>(prefKey: string, fallback: T): T {
    const res = this.readEnvelope<T>(this.key('pref', prefKey));
    return res.ok ? res.data : fallback;
  }

  setPref<T>(prefKey: string, value: T): void {
    this.writeEnvelope(this.key('pref', prefKey), value);
  }
}

export const storage = new StorageManager();
