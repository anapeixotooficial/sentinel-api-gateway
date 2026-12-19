import Fastify, { type FastifyInstance } from "fastify";

export interface MockUpstreamHandle {
  app: FastifyInstance;
  getHitCount: () => number;
  resetHitCount: () => void;
}

/**
 * Built-in mock upstream service for zero-setup demos, integration tests, and load tests.
 */
export function createMockUpstream(logger = false): MockUpstreamHandle {
  const app = Fastify({ logger, forceCloseConnections: true });
  let hitCount = 0;

  app.addHook("onRequest", async (req) => {
    if (req.url !== "/health") {
      hitCount += 1;
    }
  });

  app.get("/health", async () => ({
    status: "ok",
    service: "sentinel-mock-upstream",
    hits: hitCount,
  }));

  app.get("/items", async () => ({
    source: "sentinel-mock-upstream",
    upstreamHitNumber: hitCount,
    items: [
      { id: "itm-001", name: "Edge Firewall Policy", tier: "critical" },
      { id: "itm-002", name: "Token Bucket Profile", tier: "high" },
      { id: "itm-003", name: "Circuit Breaker Guard", tier: "high" },
    ],
  }));

  app.get("/users", async () => ({
    source: "sentinel-mock-upstream",
    upstreamHitNumber: hitCount,
    users: [
      { id: "usr-01", name: "Ana Beatriz", role: "architect" },
      { id: "usr-02", name: "Operador SRE", role: "sre" },
    ],
  }));

  app.get("/slow", async (request) => {
    const query = request.query as { ms?: string };
    const delayMs = Math.min(5000, Math.max(10, Number(query.ms ?? 250)));
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return {
      source: "sentinel-mock-upstream",
      delayedMs: delayMs,
      upstreamHitNumber: hitCount,
    };
  });

  app.get("/fail", async (_request, reply) => {
    return reply.code(502).send({
      error: "Simulated upstream failure",
      upstreamHitNumber: hitCount,
    });
  });

  app.all("/echo", async (request) => ({
    method: request.method,
    url: request.url,
    query: request.query,
    body: request.body ?? null,
    upstreamHitNumber: hitCount,
  }));

  return {
    app,
    getHitCount: () => hitCount,
    resetHitCount: () => {
      hitCount = 0;
    },
  };
}
