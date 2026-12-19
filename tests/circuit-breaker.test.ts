import { describe, expect, it } from "vitest";
import {
  CircuitBreaker,
  CircuitOpenError,
  UpstreamTimeoutError,
} from "../src/resilience/circuit-breaker.js";

describe("CircuitBreaker", () => {
  it("transitions CLOSED -> OPEN -> HALF_OPEN -> CLOSED cleanly", async () => {
    let nowMs = 50_000;
    const cb = new CircuitBreaker({
      failureThreshold: 2,
      resetTimeoutMs: 5_000,
      requestTimeoutMs: 500,
      now: () => nowMs,
    });

    expect(cb.getState()).toBe("CLOSED");

    await expect(
      cb.execute(async () => {
        throw new Error("boom-1");
      }),
    ).rejects.toThrow("boom-1");
    expect(cb.getState()).toBe("CLOSED");

    await expect(
      cb.execute(async () => {
        throw new Error("boom-2");
      }),
    ).rejects.toThrow("boom-2");
    expect(cb.getState()).toBe("OPEN");

    // Fast-fail while OPEN
    await expect(cb.execute(async () => "ok")).rejects.toBeInstanceOf(
      CircuitOpenError,
    );

    // Wait resetTimeoutMs -> HALF_OPEN
    nowMs += 5_000;
    expect(cb.getState()).toBe("HALF_OPEN");

    // Successful probe closes the circuit
    const res = await cb.execute(async () => "recovered");
    expect(res).toBe("recovered");
    expect(cb.getState()).toBe("CLOSED");
  });

  it("enforces per-request timeout and opens circuit on repeated timeouts", async () => {
    const cb = new CircuitBreaker({
      failureThreshold: 1,
      resetTimeoutMs: 5_000,
      requestTimeoutMs: 40,
    });

    await expect(
      cb.execute(
        () =>
          new Promise((resolve) => {
            setTimeout(() => resolve("late"), 200);
          }),
      ),
    ).rejects.toBeInstanceOf(UpstreamTimeoutError);

    expect(cb.getState()).toBe("OPEN");
  });
});
