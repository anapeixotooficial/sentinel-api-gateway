export interface RateLimiterOptions {
  capacity: number;
  refillPerSec: number;
  now?: () => number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSec: number;
}

interface BucketState {
  tokens: number;
  lastRefillMs: number;
}

/**
 * Per-client Token Bucket rate limiter.
 * Supports burst traffic up to `capacity` and steady refill at `refillPerSec`.
 */
export class TokenBucketRateLimiter {
  private readonly capacity: number;
  private readonly refillPerSec: number;
  private readonly now: () => number;
  private readonly buckets = new Map<string, BucketState>();

  constructor(options: RateLimiterOptions) {
    if (options.capacity <= 0) {
      throw new Error("TokenBucket capacity must be positive");
    }
    if (options.refillPerSec <= 0) {
      throw new Error("TokenBucket refillPerSec must be positive");
    }
    this.capacity = options.capacity;
    this.refillPerSec = options.refillPerSec;
    this.now = options.now ?? (() => Date.now());
  }

  public consume(clientKey: string, cost = 1): RateLimitDecision {
    const currentMs = this.now();
    let bucket = this.buckets.get(clientKey);

    if (!bucket) {
      bucket = {
        tokens: this.capacity,
        lastRefillMs: currentMs,
      };
      this.buckets.set(clientKey, bucket);
    } else {
      const elapsedSec = Math.max(0, (currentMs - bucket.lastRefillMs) / 1000);
      if (elapsedSec > 0) {
        bucket.tokens = Math.min(
          this.capacity,
          bucket.tokens + elapsedSec * this.refillPerSec,
        );
        bucket.lastRefillMs = currentMs;
      }
    }

    if (bucket.tokens >= cost) {
      bucket.tokens -= cost;
      return {
        allowed: true,
        limit: this.capacity,
        remaining: Math.floor(bucket.tokens),
        retryAfterSec: 0,
      };
    }

    const deficit = cost - bucket.tokens;
    const retryAfterSec = Math.max(1, Math.ceil(deficit / this.refillPerSec));

    return {
      allowed: false,
      limit: this.capacity,
      remaining: 0,
      retryAfterSec,
    };
  }

  public getBucketCount(): number {
    return this.buckets.size;
  }

  public reset(): void {
    this.buckets.clear();
  }
}
