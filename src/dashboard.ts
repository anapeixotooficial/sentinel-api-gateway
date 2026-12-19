export function renderDashboardHtml(): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Sentinel-API Gateway — Painel de Status</title>
  <style>
    :root {
      --bg: #0b1120;
      --panel: #111827;
      --border: #1f2937;
      --text: #f3f4f6;
      --muted: #9ca3af;
      --accent: #38bdf8;
      --ok: #22c55e;
      --warn: #f59e0b;
      --danger: #ef4444;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at top right, #0f172a, var(--bg) 60%);
      color: var(--text);
      min-height: 100vh;
      padding: 28px;
    }
    .container { max-width: 1120px; margin: 0 auto; }
    header {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
      gap: 16px; padding-bottom: 20px; border-bottom: 1px solid var(--border); margin-bottom: 24px;
    }
    .brand h1 { font-size: 1.6rem; letter-spacing: -0.02em; color: #fff; }
    .brand p { color: var(--muted); font-size: 0.92rem; margin-top: 4px; }
    .badge {
      display: inline-flex; align-items: center; gap: 8px;
      padding: 6px 14px; border-radius: 999px; font-weight: 600; font-size: 0.85rem;
      background: rgba(34, 197, 94, 0.14); color: var(--ok); border: 1px solid rgba(34, 197, 94, 0.35);
    }
    .badge.open { background: rgba(239, 68, 68, 0.14); color: var(--danger); border-color: rgba(239, 68, 68, 0.35); }
    .badge.half { background: rgba(245, 158, 11, 0.14); color: var(--warn); border-color: rgba(245, 158, 11, 0.35); }
    .grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 16px; margin-bottom: 24px;
    }
    .card {
      background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
      padding: 18px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
    }
    .card .label { font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
    .card .value { font-size: 1.85rem; font-weight: 700; margin-top: 8px; color: #fff; }
    .card .sub { font-size: 0.82rem; color: var(--muted); margin-top: 6px; }
    .controls {
      background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
      padding: 20px; margin-bottom: 24px;
    }
    .controls h2 { font-size: 1.05rem; margin-bottom: 12px; color: var(--accent); }
    .btn-row { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
    button {
      background: #1e293b; color: var(--text); border: 1px solid #334155;
      padding: 9px 15px; border-radius: 8px; cursor: pointer; font-weight: 600; font-size: 0.88rem;
      transition: background 0.15s, border-color 0.15s;
    }
    button:hover { background: #334155; border-color: var(--accent); }
    button.primary { background: #0284c7; border-color: #38bdf8; color: #fff; }
    button.primary:hover { background: #0369a1; }
    pre {
      background: #020617; border: 1px solid var(--border); border-radius: 8px;
      padding: 14px; overflow-x: auto; font-size: 0.82rem; color: #cbd5e1; max-height: 280px;
    }
    footer { text-align: center; color: var(--muted); font-size: 0.8rem; margin-top: 24px; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div class="brand">
        <h1>Sentinel-API Gateway</h1>
        <p>Proxy Reverso Resiliente • Token Bucket • JWT HS256 • Cache TTL • Circuit Breaker</p>
      </div>
      <div id="cb-badge" class="badge">Circuit Breaker: CLOSED</div>
    </header>

    <section class="grid">
      <div class="card">
        <div class="label">Requisições Totais</div>
        <div class="value" id="m-total">0</div>
        <div class="sub" id="m-proxied">Proxied: 0 • 401: 0</div>
      </div>
      <div class="card">
        <div class="label">Bloqueios 429 (Rate Limit)</div>
        <div class="value" id="m-429">0</div>
        <div class="sub" id="m-buckets">Buckets ativos: 0</div>
      </div>
      <div class="card">
        <div class="label">Taxa de Cache (Hit Ratio)</div>
        <div class="value" id="m-cache">0%</div>
        <div class="sub" id="m-cache-detail">Hits: 0 • Misses: 0</div>
      </div>
      <div class="card">
        <div class="label">Latência p50 / p95</div>
        <div class="value" id="m-latency">0 / 0 ms</div>
        <div class="sub" id="m-cb-503">Short-circuits 503: 0</div>
      </div>
    </section>

    <section class="controls">
      <h2>Laboratório Interativo do Gateway</h2>
      <div class="btn-row">
        <button class="primary" onclick="getDemoToken()">1. Gerar Token JWT Demo</button>
        <button onclick="callProxy()">2. Consultar /proxy/items</button>
        <button onclick="simulateBurst()">3. Simular Rajada (35 reqs)</button>
        <button onclick="refreshMetrics()">Atualizar Métricas</button>
      </div>
      <pre id="output">Clique em "Gerar Token JWT Demo" para iniciar os testes no gateway.</pre>
    </section>

    <footer>
      Sentinel-API Gateway v0.1.0 • Apache-2.0 • Atualização automática a cada 3s
    </footer>
  </div>

  <script>
    let demoToken = null;
    const out = document.getElementById("output");

    async function refreshMetrics() {
      try {
        const res = await fetch("/metrics");
        const data = await res.json();
        document.getElementById("m-total").textContent = data.requests.total;
        document.getElementById("m-proxied").textContent =
          "Proxied: " + data.requests.proxied + " • 401: " + data.requests.blockedUnauthorized401;
        document.getElementById("m-429").textContent = data.requests.blockedRateLimit429;
        document.getElementById("m-buckets").textContent =
          "Buckets ativos: " + data.rateLimiter.activeBuckets;
        document.getElementById("m-cache").textContent =
          (data.cache.hitRatio * 100).toFixed(1) + "%";
        document.getElementById("m-cache-detail").textContent =
          "Hits: " + data.cache.hits + " • Misses: " + data.cache.misses;
        document.getElementById("m-latency").textContent =
          data.latencyMs.p50 + " / " + data.latencyMs.p95 + " ms";
        document.getElementById("m-cb-503").textContent =
          "Short-circuits 503: " + data.requests.blockedCircuitBreaker503;

        const badge = document.getElementById("cb-badge");
        const state = data.circuitBreaker.state;
        badge.textContent = "Circuit Breaker: " + state;
        badge.className = "badge" + (state === "OPEN" ? " open" : state === "HALF_OPEN" ? " half" : "");
      } catch (err) {
        out.textContent = "Erro ao consultar /metrics: " + err.message;
      }
    }

    async function getDemoToken() {
      const res = await fetch("/auth/demo-token", { method: "POST" });
      const data = await res.json();
      demoToken = data.token;
      out.textContent = JSON.stringify(data, null, 2);
      refreshMetrics();
    }

    async function callProxy() {
      if (!demoToken) await getDemoToken();
      const res = await fetch("/proxy/items", {
        headers: { Authorization: "Bearer " + demoToken }
      });
      const body = await res.json();
      out.textContent = JSON.stringify({
        status: res.status,
        xCache: res.headers.get("x-cache"),
        xRateLimitRemaining: res.headers.get("x-ratelimit-remaining"),
        body
      }, null, 2);
      refreshMetrics();
    }

    async function simulateBurst() {
      if (!demoToken) await getDemoToken();
      const counts = { 200: 0, 429: 0, other: 0, cacheHits: 0 };
      const reqs = Array.from({ length: 35 }, () =>
        fetch("/proxy/items", { headers: { Authorization: "Bearer " + demoToken } })
          .then((r) => {
            if (r.status === 200) counts[200]++;
            else if (r.status === 429) counts[429]++;
            else counts.other++;
            if (r.headers.get("x-cache") === "HIT") counts.cacheHits++;
          })
      );
      await Promise.all(reqs);
      out.textContent = "Resultado da rajada (35 requisições simultâneas):\\n" + JSON.stringify(counts, null, 2);
      refreshMetrics();
    }

    refreshMetrics();
    setInterval(refreshMetrics, 3000);
  </script>
</body>
</html>`;
}
