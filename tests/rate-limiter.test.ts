import { describe, expect, it } from "vitest";
import { TokenBucketRateLimiter } from "../src/middleware/rate-limiter.js";

describe("TokenBucketRateLimiter", () => {
  it("allows bursts up to capacity and blocks excess with Retry-After", () => {
    const nowMs = 1_000_000;
    const limiter = new TokenBucketRateLimiter({
      capacity: 3,
      refillPerSec: 1,
      now: () => nowMs,
    });

    const r1 = limiter.consume("10.0.0.1");
    const r2 = limiter.consume("10.0.0.1");
    const r3 = limiter.consume("10.0.0.1");
    const r4 = limiter.consume("10.0.0.1");

    expect(r1).toMatchObject({ allowed: true, limit: 3, remaining: 2, retryAfterSec: 0 });
    expect(r2).toMatchObject({ allowed: true, limit: 3, remaining: 1, retryAfterSec: 0 });
    expect(r3).toMatchObject({ allowed: true, limit: 3, remaining: 0, retryAfterSec: 0 });
    expect(r4).toMatchObject({ allowed: false, limit: 3, remaining: 0 });
    expect(r4.retryAfterSec).toBeGreaterThanOrEqual(1);
  });

  it("refills tokens over time without exceeding capacity", () => {
    let nowMs = 2_000_000;
    const limiter = new TokenBucketRateLimiter({
      capacity: 2,
      refillPerSec: 2,
      now: () => nowMs,
    });

    expect(limiter.consume("10.0.0.2").allowed).toBe(true);
    expect(limiter.consume("10.0.0.2").allowed).toBe(true);
    expect(limiter.consume("10.0.0.2").allowed).toBe(false);

    // Advance 500ms -> 1 token refilled
    nowMs += 500;
    const afterHalfSec = limiter.consume("10.0.0.2");
    expect(afterHalfSec.allowed).toBe(true);
    expect(afterHalfSec.remaining).toBe(0);

    // Advance 10s -> capped at capacity (2)
    nowMs += 10_000;
    const capped = limiter.consume("10.0.0.2");
    expect(capped.allowed).toBe(true);
    expect(capped.remaining).toBe(1);
  });

  it("isolates buckets per client IP", () => {
    const limiter = new TokenBucketRateLimiter({
      capacity: 1,
      refillPerSec: 1,
      now: () => 5_000_000,
    });

    expect(limiter.consume("192.168.1.10").allowed).toBe(true);
    expect(limiter.consume("192.168.1.10").allowed).toBe(false);
    expect(limiter.consume("192.168.1.20").allowed).toBe(true);
    expect(limiter.getBucketCount()).toBe(2);
  });
});
