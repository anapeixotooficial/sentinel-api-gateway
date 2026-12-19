export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CircuitBreakerOptions {
  failureThreshold: number;
  resetTimeoutMs: number;
  requestTimeoutMs: number;
  now?: () => number;
}

export interface CircuitBreakerSnapshot {
  state: CircuitState;
  consecutiveFailures: number;
  failureThreshold: number;
  totalSuccesses: number;
  totalFailures: number;
  totalShortCircuits: number;
  openedAtMs: number | null;
}

export class CircuitOpenError extends Error {
  public readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    super("Circuit breaker is OPEN; upstream temporarily unavailable");
    this.name = "CircuitOpenError";
    this.retryAfterMs = retryAfterMs;
  }
}

export class UpstreamTimeoutError extends Error {
  public readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`Upstream request timed out after ${timeoutMs}ms`);
    this.name = "UpstreamTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

/**
 * Upstream Circuit Breaker implementing CLOSED -> OPEN -> HALF_OPEN state machine
 * with per-request timeout enforcement.
 */
export class CircuitBreaker {
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly requestTimeoutMs: number;
  private readonly now: () => number;

  private state: CircuitState = "CLOSED";
  private consecutiveFailures = 0;
  private totalSuccesses = 0;
  private totalFailures = 0;
  private totalShortCircuits = 0;
  private openedAtMs: number | null = null;

  constructor(options: CircuitBreakerOptions) {
    if (options.failureThreshold <= 0) {
      throw new Error("CircuitBreaker failureThreshold must be positive");
    }
    if (options.resetTimeoutMs <= 0) {
      throw new Error("CircuitBreaker resetTimeoutMs must be positive");
    }
    if (options.requestTimeoutMs <= 0) {
      throw new Error("CircuitBreaker requestTimeoutMs must be positive");
    }
    this.failureThreshold = options.failureThreshold;
    this.resetTimeoutMs = options.resetTimeoutMs;
    this.requestTimeoutMs = options.requestTimeoutMs;
    this.now = options.now ?? (() => Date.now());
  }

  public getState(): CircuitState {
    if (
      this.state === "OPEN" &&
      this.openedAtMs !== null &&
      this.now() - this.openedAtMs >= this.resetTimeoutMs
    ) {
      this.state = "HALF_OPEN";
    }
    return this.state;
  }

  public async execute<T>(
    operation: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const currentState = this.getState();

    if (currentState === "OPEN") {
      this.totalShortCircuits += 1;
      const elapsed = this.openedAtMs !== null ? this.now() - this.openedAtMs : 0;
      const remaining = Math.max(0, this.resetTimeoutMs - elapsed);
      throw new CircuitOpenError(remaining);
    }

    const controller = new AbortController();
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutHandle = setTimeout(() => {
        controller.abort();
        reject(new UpstreamTimeoutError(this.requestTimeoutMs));
      }, this.requestTimeoutMs);
    });

    try {
      const result = await Promise.race([
        operation(controller.signal),
        timeoutPromise,
      ]);
      this.recordSuccess();
      return result;
    } catch (error) {
      this.recordFailure();
      throw error;
    } finally {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  private recordSuccess(): void {
    this.totalSuccesses += 1;
    this.consecutiveFailures = 0;
    this.state = "CLOSED";
    this.openedAtMs = null;
  }

  private recordFailure(): void {
    this.totalFailures += 1;
    this.consecutiveFailures += 1;

    if (
      this.state === "HALF_OPEN" ||
      this.consecutiveFailures >= this.failureThreshold
    ) {
      this.state = "OPEN";
      this.openedAtMs = this.now();
    }
  }

  public getSnapshot(): CircuitBreakerSnapshot {
    return {
      state: this.getState(),
      consecutiveFailures: this.consecutiveFailures,
      failureThreshold: this.failureThreshold,
      totalSuccesses: this.totalSuccesses,
      totalFailures: this.totalFailures,
      totalShortCircuits: this.totalShortCircuits,
      openedAtMs: this.openedAtMs,
    };
  }

  public reset(): void {
    this.state = "CLOSED";
    this.consecutiveFailures = 0;
    this.openedAtMs = null;
  }
}
