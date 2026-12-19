import type { CircuitBreakerSnapshot } from "./resilience/circuit-breaker.js";

export interface MetricsSnapshot {
  service: string;
  uptimeSec: number;
  requests: {
    total: number;
    proxied: number;
    blockedRateLimit429: number;
    blockedUnauthorized401: number;
    blockedCircuitBreaker503: number;
    upstreamErrors: number;
  };
  cache: {
    hits: number;
    misses: number;
    hitRatio: number;
    entries: number;
  };
  latencyMs: {
    samples: number;
    avg: number;
    p50: number;
    p95: number;
  };
  rateLimiter: {
    activeBuckets: number;
  };
  circuitBreaker: CircuitBreakerSnapshot;
}

const MAX_LATENCY_SAMPLES = 1000;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return Number((sorted[idx] ?? 0).toFixed(2));
}

export class MetricsRegistry {
  private readonly startedAtMs = Date.now();
  private totalRequests = 0;
  private proxiedRequests = 0;
  private blockedRateLimit429 = 0;
  private blockedUnauthorized401 = 0;
  private blockedCircuitBreaker503 = 0;
  private upstreamErrors = 0;
  private cacheHits = 0;
  private cacheMisses = 0;
  private readonly latencies: number[] = [];

  public incTotal(): void {
    this.totalRequests += 1;
  }

  public incProxied(): void {
    this.proxiedRequests += 1;
  }

  public incRateLimitBlocked(): void {
    this.blockedRateLimit429 += 1;
  }

  public incUnauthorized(): void {
    this.blockedUnauthorized401 += 1;
  }

  public incCircuitBreakerBlocked(): void {
    this.blockedCircuitBreaker503 += 1;
  }

  public incUpstreamErrors(): void {
    this.upstreamErrors += 1;
  }

  public incCacheHit(): void {
    this.cacheHits += 1;
  }

  public incCacheMiss(): void {
    this.cacheMisses += 1;
  }

  public observeLatency(ms: number): void {
    if (this.latencies.length >= MAX_LATENCY_SAMPLES) {
      this.latencies.shift();
    }
    this.latencies.push(ms);
  }

  public getSnapshot(
    circuitBreaker: CircuitBreakerSnapshot,
    cacheEntries: number,
    activeBuckets: number,
  ): MetricsSnapshot {
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const avg =
      sorted.length > 0
        ? Number(
            (sorted.reduce((sum, v) => sum + v, 0) / sorted.length).toFixed(2),
          )
        : 0;
    const totalCacheLookups = this.cacheHits + this.cacheMisses;
    const hitRatio =
      totalCacheLookups > 0
        ? Number((this.cacheHits / totalCacheLookups).toFixed(4))
        : 0;

    return {
      service: "sentinel-api-gateway",
      uptimeSec: Math.floor((Date.now() - this.startedAtMs) / 1000),
      requests: {
        total: this.totalRequests,
        proxied: this.proxiedRequests,
        blockedRateLimit429: this.blockedRateLimit429,
        blockedUnauthorized401: this.blockedUnauthorized401,
        blockedCircuitBreaker503: this.blockedCircuitBreaker503,
        upstreamErrors: this.upstreamErrors,
      },
      cache: {
        hits: this.cacheHits,
        misses: this.cacheMisses,
        hitRatio,
        entries: cacheEntries,
      },
      latencyMs: {
        samples: sorted.length,
        avg,
        p50: percentile(sorted, 50),
        p95: percentile(sorted, 95),
      },
      rateLimiter: {
        activeBuckets,
      },
      circuitBreaker,
    };
  }
}
