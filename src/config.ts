import { z } from "zod";

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === "boolean") return val;
    return val.toLowerCase() === "true" || val === "1";
  });

export const GatewayConfigSchema = z.object({
  port: z.coerce.number().int().min(0).max(65535).default(3000),
  host: z.string().min(1).default("0.0.0.0"),
  mockUpstream: booleanFromEnv.default(true),
  upstreamUrl: z.string().url().default("http://127.0.0.1:4001"),
  jwtSecret: z
    .string()
    .min(8)
    .default("sentinel-dev-only-fictitious-key-change-in-prod"),
  jwtExpiresInSec: z.coerce.number().int().positive().default(3600),
  rateLimitCapacity: z.coerce.number().positive().default(30),
  rateLimitRefillPerSec: z.coerce.number().positive().default(10),
  cacheTtlMs: z.coerce.number().int().nonnegative().default(15000),
  cacheMaxEntries: z.coerce.number().int().positive().default(500),
  cbFailureThreshold: z.coerce.number().int().positive().default(5),
  cbResetTimeoutMs: z.coerce.number().int().positive().default(10000),
  cbRequestTimeoutMs: z.coerce.number().int().positive().default(3000),
});

export type GatewayConfig = z.infer<typeof GatewayConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  return GatewayConfigSchema.parse({
    port: env.PORT,
    host: env.HOST,
    mockUpstream: env.MOCK_UPSTREAM,
    upstreamUrl: env.UPSTREAM_URL,
    jwtSecret: env.JWT_SECRET,
    jwtExpiresInSec: env.JWT_EXPIRES_IN_SEC,
    rateLimitCapacity: env.RATE_LIMIT_CAPACITY,
    rateLimitRefillPerSec: env.RATE_LIMIT_REFILL_PER_SEC,
    cacheTtlMs: env.CACHE_TTL_MS,
    cacheMaxEntries: env.CACHE_MAX_ENTRIES,
    cbFailureThreshold: env.CB_FAILURE_THRESHOLD,
    cbResetTimeoutMs: env.CB_RESET_TIMEOUT_MS,
    cbRequestTimeoutMs: env.CB_REQUEST_TIMEOUT_MS,
  });
}
