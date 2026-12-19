import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { GatewayConfigSchema, type GatewayConfig } from "./config.js";
import { renderDashboardHtml } from "./dashboard.js";
import { MetricsRegistry } from "./metrics.js";
import { TtlResponseCache } from "./middleware/cache.js";
import {
  extractBearerToken,
  signJwt,
  verifyJwt,
} from "./middleware/jwt-auth.js";
import { TokenBucketRateLimiter } from "./middleware/rate-limiter.js";
import {
  CircuitBreaker,
  CircuitOpenError,
  UpstreamTimeoutError,
} from "./resilience/circuit-breaker.js";

export interface GatewayInstance {
  app: FastifyInstance;
  config: GatewayConfig;
  rateLimiter: TokenBucketRateLimiter;
  cache: TtlResponseCache;
  circuitBreaker: CircuitBreaker;
  metrics: MetricsRegistry;
}

class UpstreamHttpError extends Error {
  public readonly statusCode: number;

  constructor(statusCode: number) {
    super(`Upstream returned HTTP ${statusCode}`);
    this.name = "UpstreamHttpError";
    this.statusCode = statusCode;
  }
}

function resolveClientIp(request: FastifyRequest): string {
  const forwarded = request.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim().length > 0) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.ip || "127.0.0.1";
}

export function createGateway(
  partialConfig: Partial<GatewayConfig> = {},
  options: { logger?: boolean; now?: () => number } = {},
): GatewayInstance {
  const config = GatewayConfigSchema.parse(partialConfig);
  const now = options.now ?? (() => Date.now());

  const app = Fastify({
    logger: options.logger ?? false,
    forceCloseConnections: true,
  });
  const rateLimiter = new TokenBucketRateLimiter({
    capacity: config.rateLimitCapacity,
    refillPerSec: config.rateLimitRefillPerSec,
    now,
  });
  const cache = new TtlResponseCache({
    ttlMs: config.cacheTtlMs,
    maxEntries: config.cacheMaxEntries,
    now,
  });
  const circuitBreaker = new CircuitBreaker({
    failureThreshold: config.cbFailureThreshold,
    resetTimeoutMs: config.cbResetTimeoutMs,
    requestTimeoutMs: config.cbRequestTimeoutMs,
    now,
  });
  const metrics = new MetricsRegistry();

  app.get("/", async (_request, reply) => {
    return reply.type("text/html; charset=utf-8").send(renderDashboardHtml());
  });

  app.get("/health", async () => ({
    status: "ok",
    service: "sentinel-api-gateway",
    upstreamUrl: config.upstreamUrl,
    circuitBreaker: circuitBreaker.getState(),
  }));

  app.get("/metrics", async () =>
    metrics.getSnapshot(
      circuitBreaker.getSnapshot(),
      cache.size(),
      rateLimiter.getBucketCount(),
    ),
  );

  const issueDemoToken = async (request: FastifyRequest) => {
    const body = (request.body ?? {}) as { sub?: string; role?: string };
    const sub = body.sub ?? "demo-client";
    const role = body.role ?? "developer";
    const token = signJwt({ sub, role }, config.jwtSecret, {
      expiresInSec: config.jwtExpiresInSec,
      nowSec: Math.floor(now() / 1000),
    });
    return {
      tokenType: "Bearer",
      expiresInSec: config.jwtExpiresInSec,
      claims: { sub, role },
      token,
    };
  };

  app.get("/auth/demo-token", issueDemoToken);
  app.post("/auth/demo-token", issueDemoToken);

  app.all("/proxy/*", async (request, reply) => {
    const startedAt = performance.now();
    metrics.incTotal();

    // 1. Token Bucket Rate Limiting per client IP
    const clientIp = resolveClientIp(request);
    const rateDecision = rateLimiter.consume(clientIp);
    reply.header("X-RateLimit-Limit", String(rateDecision.limit));
    reply.header("X-RateLimit-Remaining", String(rateDecision.remaining));

    if (!rateDecision.allowed) {
      metrics.incRateLimitBlocked();
      metrics.observeLatency(performance.now() - startedAt);
      reply.header("Retry-After", String(rateDecision.retryAfterSec));
      return reply.code(429).send({
        error: "Too Many Requests",
        message: "Limite de taxa excedido. Aguarde antes de tentar novamente.",
        retryAfterSec: rateDecision.retryAfterSec,
      });
    }

    // 2. HMAC-SHA256 JWT Verification
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      metrics.incUnauthorized();
      metrics.observeLatency(performance.now() - startedAt);
      return reply.code(401).send({
        error: "Unauthorized",
        message: "Cabecalho Authorization Bearer JWT ausente.",
      });
    }

    const verification = verifyJwt(token, config.jwtSecret, {
      nowSec: Math.floor(now() / 1000),
    });
    if (!verification.valid) {
      metrics.incUnauthorized();
      metrics.observeLatency(performance.now() - startedAt);
      return reply.code(401).send({
        error: "Unauthorized",
        message: verification.reason,
      });
    }

    // Build upstream target URL preserving path and query string
    const rawTarget = request.url.replace(/^\/proxy/, "") || "/";
    const upstreamBase = config.upstreamUrl.replace(/\/$/, "");
    const targetUrl = `${upstreamBase}${rawTarget}`;
    const isGet = request.method.toUpperCase() === "GET";
    const cacheKey = `${request.method.toUpperCase()}:${rawTarget}`;

    // 3. In-memory TTL Response Cache (GET only)
    if (isGet) {
      const cached = cache.get(cacheKey);
      if (cached) {
        metrics.incCacheHit();
        metrics.incProxied();
        metrics.observeLatency(performance.now() - startedAt);
        reply.header("X-Cache", "HIT");
        reply.header("X-Gateway-Upstream", "cache");
        return reply
          .code(cached.statusCode)
          .type(cached.contentType)
          .send(cached.body);
      }
      metrics.incCacheMiss();
      reply.header("X-Cache", "MISS");
    }

    // 4. Forward to upstream protected by Circuit Breaker
    try {
      const upstreamResult = await circuitBreaker.execute(async (signal) => {
        const headers: Record<string, string> = {
          "x-forwarded-by": "sentinel-api-gateway",
          "x-authenticated-subject": String(verification.payload.sub ?? "unknown"),
        };

        let requestBody: string | undefined;
        if (
          !isGet &&
          request.method.toUpperCase() !== "HEAD" &&
          request.body !== undefined
        ) {
          headers["content-type"] = "application/json";
          requestBody =
            typeof request.body === "string"
              ? request.body
              : JSON.stringify(request.body);
        }

        const response = await fetch(targetUrl, {
          method: request.method,
          headers,
          body: requestBody,
          signal,
        });

        if (response.status >= 500) {
          throw new UpstreamHttpError(response.status);
        }

        const contentType =
          response.headers.get("content-type") ?? "application/json; charset=utf-8";
        const text = await response.text();
        return {
          statusCode: response.status,
          contentType,
          body: text,
        };
      });

      if (
        isGet &&
        upstreamResult.statusCode >= 200 &&
        upstreamResult.statusCode < 300
      ) {
        cache.set(cacheKey, upstreamResult);
      }

      metrics.incProxied();
      metrics.observeLatency(performance.now() - startedAt);
      reply.header("X-Gateway-Upstream", "origin");
      return reply
        .code(upstreamResult.statusCode)
        .type(upstreamResult.contentType)
        .send(upstreamResult.body);
    } catch (error) {
      metrics.observeLatency(performance.now() - startedAt);

      if (error instanceof CircuitOpenError) {
        metrics.incCircuitBreakerBlocked();
        return reply.code(503).send({
          error: "Service Unavailable",
          code: "CIRCUIT_OPEN",
          circuitState: circuitBreaker.getState(),
          retryAfterMs: error.retryAfterMs,
        });
      }

      metrics.incUpstreamErrors();
      metrics.incCircuitBreakerBlocked();
      const reason =
        error instanceof UpstreamTimeoutError
          ? "UPSTREAM_TIMEOUT"
          : error instanceof UpstreamHttpError
            ? `UPSTREAM_HTTP_${error.statusCode}`
            : "UPSTREAM_UNREACHABLE";

      return reply.code(503).send({
        error: "Service Unavailable",
        code: reason,
        circuitState: circuitBreaker.getState(),
        message: error instanceof Error ? error.message : "Upstream failure",
      });
    }
  });

  return {
    app,
    config,
    rateLimiter,
    cache,
    circuitBreaker,
    metrics,
  };
}
