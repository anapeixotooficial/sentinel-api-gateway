import { createGateway } from "../src/gateway.js";
import { createMockUpstream } from "../src/mock-upstream.js";

interface RequestOutcome {
  status: number;
  xCache: string | null;
  latencyMs: number;
  group: "normal" | "abusive";
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return Number((sorted[idx] ?? 0).toFixed(2));
}

async function runLoadTest(): Promise<void> {
  const upstream = createMockUpstream(false);
  const upstreamUrl = await upstream.app.listen({
    port: 0,
    host: "127.0.0.1",
    backlog: 511,
  });

  const gateway = createGateway({
    upstreamUrl,
    jwtSecret: "load-test-fictitious-secret-2026",
    rateLimitCapacity: 25,
    rateLimitRefillPerSec: 10,
    cacheTtlMs: 30_000,
    cacheMaxEntries: 200,
    cbFailureThreshold: 5,
    cbResetTimeoutMs: 5_000,
    cbRequestTimeoutMs: 3_000,
  });
  const gatewayUrl = await gateway.app.listen({
    port: 0,
    host: "127.0.0.1",
    backlog: 511,
  });

  try {
    const tokenRes = await fetch(`${gatewayUrl}/auth/demo-token`, {
      method: "POST",
    });
    const { token } = (await tokenRes.json()) as { token: string };

    // Warmup single request to establish baseline
    const totalRequests = 300;
    const normalClientCount = 10; // 10 normal IPs x 10 reqs = 100 reqs (within capacity 25)
    const abusiveRequestCount = 200; // 1 abusive IP blasting 200 reqs (flood!)

    const jobs: Array<{ ip: string; path: string; group: "normal" | "abusive" }> = [];
    for (let i = 0; i < normalClientCount; i++) {
      for (let r = 0; r < 10; r++) {
        jobs.push({
          ip: `192.168.10.${i + 1}`,
          path: r % 2 === 0 ? "/proxy/items" : "/proxy/users",
          group: "normal",
        });
      }
    }
    for (let i = 0; i < abusiveRequestCount; i++) {
      jobs.push({
        ip: "203.0.113.66",
        path: "/proxy/items",
        group: "abusive",
      });
    }

    const executeJob = async (job: {
      ip: string;
      path: string;
      group: "normal" | "abusive";
    }): Promise<RequestOutcome> => {
      const t0 = performance.now();
      const res = await fetch(`${gatewayUrl}${job.path}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-forwarded-for": job.ip,
        },
      });
      await res.text();
      return {
        status: res.status,
        xCache: res.headers.get("x-cache"),
        latencyMs: performance.now() - t0,
        group: job.group,
      };
    };

    const runWithConcurrency = async (
      batch: Array<{ ip: string; path: string; group: "normal" | "abusive" }>,
      concurrency: number,
    ): Promise<RequestOutcome[]> => {
      const results: RequestOutcome[] = [];
      let cursor = 0;
      const workers = Array.from(
        { length: Math.min(concurrency, batch.length) },
        async () => {
          while (cursor < batch.length) {
            const idx = cursor++;
            const job = batch[idx];
            if (job) {
              results.push(await executeJob(job));
            }
          }
        },
      );
      await Promise.all(workers);
      return results;
    };

    const startedAll = performance.now();
    // Seed initial endpoints (2 requests) then blast remaining 298 with 40 concurrent workers
    const seedOutcomes = await runWithConcurrency(jobs.slice(0, 2), 2);
    const burstOutcomes = await runWithConcurrency(jobs.slice(2), 40);
    const outcomes: RequestOutcome[] = [...seedOutcomes, ...burstOutcomes];
    const totalElapsedMs = performance.now() - startedAll;

    const status200 = outcomes.filter((o) => o.status === 200).length;
    const status429 = outcomes.filter((o) => o.status === 429).length;
    const normal200 = outcomes.filter(
      (o) => o.group === "normal" && o.status === 200,
    ).length;
    const abusive429 = outcomes.filter(
      (o) => o.group === "abusive" && o.status === 429,
    ).length;
    const cacheHits = outcomes.filter((o) => o.xCache === "HIT").length;
    const cacheMisses = outcomes.filter((o) => o.xCache === "MISS").length;
    const upstreamHits = upstream.getHitCount();
    const latencies = outcomes.map((o) => o.latencyMs);
    const p50 = percentile(latencies, 50);
    const p95 = percentile(latencies, 95);
    const rps = Number(((totalRequests / totalElapsedMs) * 1000).toFixed(1));
    const protectionPct = Number(
      (((totalRequests - upstreamHits) / totalRequests) * 100).toFixed(1),
    );

    console.log("================================================================");
    console.log("  SENTINEL-API GATEWAY — RELATORIO DE TESTE DE CARGA (300 REQS) ");
    console.log("================================================================");
    console.log(`  Total de requisicoes simultaneas : ${totalRequests}`);
    console.log(`  Tempo total                      : ${totalElapsedMs.toFixed(1)} ms (${rps} req/s)`);
    console.log(`  HTTP 200 OK                      : ${status200} (clientes normais: ${normal200}/100)`);
    console.log(`  HTTP 429 Too Many Requests       : ${status429} (IP abusivo bloqueado: ${abusive429}/${abusiveRequestCount})`);
    console.log(`  Cache TTL (HIT / MISS)           : ${cacheHits} HIT / ${cacheMisses} MISS`);
    console.log(`  Requisicoes reais ao Upstream    : ${upstreamHits} (${protectionPct}% absorvido pelo gateway)`);
    console.log(`  Latencia p50 / p95               : ${p50} ms / ${p95} ms`);
    console.log("================================================================");

    if (status429 === 0) {
      throw new Error("Load test failed: expected Token Bucket to block abusive flood with 429.");
    }
    if (cacheHits === 0) {
      throw new Error("Load test failed: expected TTL cache HITs on repeated GETs.");
    }
    if (upstreamHits >= totalRequests) {
      throw new Error("Load test failed: upstream was not protected by gateway.");
    }
  } finally {
    await gateway.app.close();
    await upstream.app.close();
  }
}

runLoadTest().catch((err) => {
  console.error("Erro no teste de carga:", err);
  process.exit(1);
});
