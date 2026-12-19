export interface TtlCacheOptions {
  ttlMs: number;
  maxEntries: number;
  now?: () => number;
}

export interface CachedResponse {
  statusCode: number;
  contentType: string;
  body: string;
  cachedAtMs: number;
  expiresAtMs: number;
}

/**
 * In-memory TTL response cache with LRU-style eviction when `maxEntries` is reached.
 */
export class TtlResponseCache {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;
  private readonly store = new Map<string, CachedResponse>();

  constructor(options: TtlCacheOptions) {
    if (options.ttlMs < 0) {
      throw new Error("TtlResponseCache ttlMs must be non-negative");
    }
    if (options.maxEntries <= 0) {
      throw new Error("TtlResponseCache maxEntries must be positive");
    }
    this.ttlMs = options.ttlMs;
    this.maxEntries = options.maxEntries;
    this.now = options.now ?? (() => Date.now());
  }

  public get(key: string): CachedResponse | null {
    const entry = this.store.get(key);
    if (!entry) return null;

    if (this.now() >= entry.expiresAtMs) {
      this.store.delete(key);
      return null;
    }

    // Refresh insertion order for LRU eviction behavior
    this.store.delete(key);
    this.store.set(key, entry);
    return entry;
  }

  public set(
    key: string,
    value: Omit<CachedResponse, "cachedAtMs" | "expiresAtMs">,
    ttlOverrideMs?: number,
  ): void {
    const effectiveTtl = ttlOverrideMs ?? this.ttlMs;
    if (effectiveTtl <= 0) return;

    const currentMs = this.now();
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      this.pruneExpired(currentMs);
      if (this.store.size >= this.maxEntries) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey !== undefined) {
          this.store.delete(oldestKey);
        }
      }
    }

    this.store.set(key, {
      ...value,
      cachedAtMs: currentMs,
      expiresAtMs: currentMs + effectiveTtl,
    });
  }

  public pruneExpired(referenceMs = this.now()): number {
    let removed = 0;
    for (const [key, entry] of this.store.entries()) {
      if (referenceMs >= entry.expiresAtMs) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  public size(): number {
    return this.store.size;
  }

  public clear(): void {
    this.store.clear();
  }
}
