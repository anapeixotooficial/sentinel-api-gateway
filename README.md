# Sentinel-API Gateway

**API Gateway e Proxy Reverso Resiliente** construÃ­do em **TypeScript + Node.js 22 + Fastify + Zod**, projetado para proteger microsserviÃ§os de trÃ¡fego abusivo, acessos nÃ£o autorizados, gargalos de leitura e falhas em cascata.

## Recursos Principais

- **Rate Limiting por IP (Token Bucket):** Controle preciso de rajadas (`capacity`) e recarga contÃ­nua (`refillPerSec`), respondendo `429 Too Many Requests` com cabeÃ§alhos padrÃ£o `Retry-After`, `X-RateLimit-Limit` e `X-RateLimit-Remaining`.
- **AutenticaÃ§Ã£o JWT HS256 (Zero DependÃªncias):** Assinatura e verificaÃ§Ã£o HMAC-SHA256 implementadas diretamente com `node:crypto` (`createHmac` e `timingSafeEqual`), validando integridade, algoritmo e expiraÃ§Ã£o (`exp`).
- **Cache TTL em MemÃ³ria (GET 2xx):** Cache de respostas com tempo de vida configurÃ¡vel, remoÃ§Ã£o LRU ao atingir `maxEntries` e cabeÃ§alho de observabilidade `X-Cache: HIT | MISS`.
- **Circuit Breaker de Upstream:** MÃ¡quina de estados `CLOSED` â†’ `OPEN` â†’ `HALF_OPEN` com limite de falhas consecutivas e timeout por requisiÃ§Ã£o, retornando `503 Service Unavailable` de forma limpa quando o serviÃ§o de origem falha.
- **Painel de Status Escuro e MÃ©tricas JSON:** Dashboard interativo em `GET /`, healthcheck em `GET /health`, telemetria em `GET /metrics` (latÃªncia p50/p95, taxa de cache, bloqueios 429/401/503, estado do Circuit Breaker) e emissor de token de demonstraÃ§Ã£o em `POST /auth/demo-token`.
- **Modo Mock Upstream Embutido:** Execute e teste todo o fluxo sem precisar subir serviÃ§os externos.

## Arquitetura do Fluxo de RequisiÃ§Ã£o

```text
Cliente HTTP
   â”‚
   â–¼
[1. Token Bucket Rate Limiter] â”€â”€(sem fichas)â”€â”€â–¶ 429 Too Many Requests + Retry-After
   â”‚
   â–¼
[2. Verificador JWT HS256]     â”€â”€(invÃ¡lido)â”€â”€â”€â”€â–¶ 401 Unauthorized
   â”‚
   â–¼
[3. Cache TTL em MemÃ³ria]      â”€â”€(GET HIT)â”€â”€â”€â”€â”€â–¶ 200 OK (X-Cache: HIT)
   â”‚ (MISS ou nÃ£o-GET)
   â–¼
[4. Circuit Breaker]           â”€â”€(OPEN/falha)â”€â”€â–¶ 503 Service Unavailable
   â”‚
   â–¼
ServiÃ§o Upstream (/proxy/*)
```

## InÃ­cio RÃ¡pido

### PrÃ©-requisitos
- Node.js 22+
- npm 10+

### InstalaÃ§Ã£o e ExecuÃ§Ã£o

```bash
npm install
npm run dev
```

Acesse o painel interativo em `http://localhost:3000/`.

### Testando com `curl`

```bash
# 1. Obter token JWT de demonstraÃ§Ã£o (somente desenvolvimento)
TOKEN=$(curl -s -X POST http://localhost:3000/auth/demo-token | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(d.token)")

# 2. Primeira consulta (X-Cache: MISS)
curl -i -H "Authorization: Bearer $TOKEN" http://localhost:3000/proxy/items

# 3. Segunda consulta (X-Cache: HIT)
curl -i -H "Authorization: Bearer $TOKEN" http://localhost:3000/proxy/items

# 4. Consultar mÃ©tricas do gateway
curl -s http://localhost:3000/metrics
```

## Scripts DisponÃ­veis

| Script | DescriÃ§Ã£o |
| --- | --- |
| `npm run dev` | Inicia o gateway em modo desenvolvimento com `mock-upstream` embutido |
| `npm run build` | Compila o cÃ³digo TypeScript para `dist/` |
| `npm run start` | Executa a versÃ£o compilada (`dist/index.js`) |
| `npm run lint` | Executa ESLint em `src/`, `scripts/` e `tests/` |
| `npm run typecheck` | Verifica tipagem estrita TypeScript (`tsc --noEmit`) |
| `npm run test` | Executa suÃ­te completa de testes unitÃ¡rios e E2E (Vitest) |
| `npm run load` | Executa teste de carga concorrente (300 requisiÃ§Ãµes: clientes normais + IP abusivo) |
| `npm run docs:manual` | Gera o manual em PDF (`docs/manual/Manual-de-Uso.pdf`) |

## VariÃ¡veis de Ambiente

Consulte `.env.example` para a lista completa de variÃ¡veis (todos os valores de exemplo sÃ£o fictÃ­cios para ambiente de desenvolvimento).

## ExecuÃ§Ã£o com Docker

```bash
docker compose up --build
```

## DocumentaÃ§Ã£o e EntregÃ¡veis AcadÃªmicos

- **Manual de Uso (PDF):** `docs/manual/Manual-de-Uso.pdf`

## LicenÃ§a

DistribuÃ­do sob a licenÃ§a **Apache-2.0**. Copyright 2026 Ana Peixoto. Consulte `LICENSE` para mais detalhes.
