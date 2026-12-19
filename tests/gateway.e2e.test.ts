import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createGateway, type GatewayInstance } from "../src/gateway.js";
import {
  createMockUpstream,
  type MockUpstreamHandle,
} from "../src/mock-upstream.js";

describe("Sentinel-API Gateway E2E", () => {
  let upstream: MockUpstreamHandle;
  let gateway: GatewayInstance;
  let upstreamUrl: string;
  let gatewayUrl: string;

  beforeAll(async () => {
    upstream = createMockUpstream(false);
    upstreamUrl = await upstream.app.listen({ port: 0, host: "127.0.0.1" });

    gateway = createGateway({
      upstreamUrl,
      jwtSecret: "e2e-fictitious-secret-key-2026",
      rateLimitCapacity: 5,
      rateLimitRefillPerSec: 1,
      cacheTtlMs: 10_000,
      cacheMaxEntries: 50,
      cbFailureThreshold: 2,
      cbResetTimeoutMs: 2_000,
      cbRequestTimeoutMs: 1_000,
    });
    gatewayUrl = await gateway.app.listen({ port: 0, host: "127.0.0.1" });
  });

  afterAll(async () => {
    await gateway.app.close();
    await upstream.app.close();
  });

  it("serves dashboard, health, and metrics endpoints", async () => {
    const rootRes = await fetch(`${gatewayUrl}/`);
    expect(rootRes.status).toBe(200);
    expect(await rootRes.text()).toContain("Sentinel-API Gateway");

    const healthRes = await fetch(`${gatewayUrl}/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string };
    expect(health.status).toBe("ok");

    const metricsRes = await fetch(`${gatewayUrl}/metrics`);
    expect(metricsRes.status).toBe(200);
    const metrics = (await metricsRes.json()) as { service: string };
    expect(metrics.service).toBe("sentinel-api-gateway");
  });

  it("blocks unauthenticated proxy requests with 401", async () => {
    const res = await fetch(`${gatewayUrl}/proxy/items`, {
      headers: { "x-forwarded-for": "10.10.0.1" },
    });
    expect(res.status).toBe(401);
  });

  it("authenticates via demo-token, caches GET responses (MISS -> HIT), and protects upstream", async () => {
    upstream.resetHitCount();
    const tokenRes = await fetch(`${gatewayUrl}/auth/demo-token`, {
      method: "POST",
    });
    const { token } = (await tokenRes.json()) as { token: string };

    const first = await fetch(`${gatewayUrl}/proxy/items`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "x-forwarded-for": "10.10.0.2",
      },
    });
    expect(first.status).toBe(200);
    expect(first.headers.get("x-cache")).toBe("MISS");

    const second = await fetch(`${gatewayUrl}/proxy/items`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "x-forwarded-for": "10.10.0.2",
      },
    });
    expect(second.status).toBe(200);
    expect(second.headers.get("x-cache")).toBe("HIT");
    expect(upstream.getHitCount()).toBe(1);
  });

  it("enforces Token Bucket rate limit with 429 and Retry-After", async () => {
    const tokenRes = await fetch(`${gatewayUrl}/auth/demo-token`, {
      method: "POST",
    });
    const { token } = (await tokenRes.json()) as { token: string };

    const statuses: number[] = [];
    let sawRetryAfter = false;
    for (let i = 0; i < 8; i++) {
      const res = await fetch(`${gatewayUrl}/proxy/items`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-forwarded-for": "10.10.0.99",
        },
      });
      statuses.push(res.status);
      if (res.status === 429 && res.headers.get("retry-after")) {
        sawRetryAfter = true;
      }
    }

    expect(statuses.filter((s) => s === 200).length).toBe(5);
    expect(statuses.filter((s) => s === 429).length).toBe(3);
    expect(sawRetryAfter).toBe(true);
  });

  it("trips Circuit Breaker to OPEN on upstream 5xx and returns 503 cleanly", async () => {
    const tokenRes = await fetch(`${gatewayUrl}/auth/demo-token`, {
      method: "POST",
    });
    const { token } = (await tokenRes.json()) as { token: string };

    // Two failures hit cbFailureThreshold=2
    const f1 = await fetch(`${gatewayUrl}/proxy/fail`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "x-forwarded-for": "10.10.0.50",
      },
    });
    expect(f1.status).toBe(503);

    const f2 = await fetch(`${gatewayUrl}/proxy/fail`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "x-forwarded-for": "10.10.0.50",
      },
    });
    expect(f2.status).toBe(503);

    // Third call is short-circuited immediately with CIRCUIT_OPEN
    const f3 = await fetch(`${gatewayUrl}/proxy/users`, {
      headers: {
        Authorization: `Bearer ${token}`,
        "x-forwarded-for": "10.10.0.50",
      },
    });
    expect(f3.status).toBe(503);
    const body = (await f3.json()) as { code: string; circuitState: string };
    expect(body.code).toBe("CIRCUIT_OPEN");
    expect(body.circuitState).toBe("OPEN");
  });
});
