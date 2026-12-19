# Sentinel-API Gateway

**API Gateway e Proxy Reverso Resiliente** construído em **TypeScript + Node.js 22 + Fastify + Zod**, projetado para proteger microsserviços de tráfego abusivo, acessos não autorizados, gargalos de leitura e falhas em cascata.

## Recursos Principais

- **Rate Limiting por IP (Token Bucket):** Controle preciso de rajadas (`capacity`) e recarga contínua (`refillPerSec`), respondendo `429 Too Many Requests` com cabeçalhos padrão `Retry-After`, `X-RateLimit-Limit` e `X-RateLimit-Remaining`.
- **Autenticação JWT HS256 (Zero Dependências):** Assinatura e verificação HMAC-SHA256 implementadas diretamente com `node:crypto` (`createHmac` e `timingSafeEqual`), validando integridade, algoritmo e expiração (`exp`).
- **Cache TTL em Memória (GET 2xx):** Cache de respostas com tempo de vida configurável, remoção LRU ao atingir `maxEntries` e cabeçalho de observabilidade `X-Cache: HIT | MISS`.
- **Circuit Breaker de Upstream:** Máquina de estados `CLOSED` → `OPEN` → `HALF_OPEN` com limite de falhas consecutivas e timeout por requisição, retornando `503 Service Unavailable` de forma limpa quando o serviço de origem falha.
- **Painel de Status Escuro e Métricas JSON:** Dashboard interativo em `GET /`, healthcheck em `GET /health`, telemetria em `GET /metrics` (latência p50/p95, taxa de cache, bloqueios 429/401/503, estado do Circuit Breaker) e emissor de token de demonstração em `POST /auth/demo-token`.
- **Modo Mock Upstream Embutido:** Execute e teste todo o fluxo sem precisar subir serviços externos.

## Arquitetura do Fluxo de Requisição

```text
Cliente HTTP
   │
   ▼
[1. Token Bucket Rate Limiter] ──(sem fichas)──▶ 429 Too Many Requests + Retry-After
   │
   ▼
[2. Verificador JWT HS256]     ──(inválido)────▶ 401 Unauthorized
   │
   ▼
[3. Cache TTL em Memória]      ──(GET HIT)─────▶ 200 OK (X-Cache: HIT)
   │ (MISS ou não-GET)
   ▼
[4. Circuit Breaker]           ──(OPEN/falha)──▶ 503 Service Unavailable
   │
   ▼
Serviço Upstream (/proxy/*)
```

## Início Rápido

### Pré-requisitos
- Node.js 22+
- npm 10+

### Instalação e Execução

```bash
npm install
npm run dev
```

Acesse o painel interativo em `http://localhost:3000/`.

### Testando com `curl`

```bash
# 1. Obter token JWT de demonstração (somente desenvolvimento)
TOKEN=$(curl -s -X POST http://localhost:3000/auth/demo-token | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(d.token)")

# 2. Primeira consulta (X-Cache: MISS)
curl -i -H "Authorization: Bearer $TOKEN" http://localhost:3000/proxy/items

# 3. Segunda consulta (X-Cache: HIT)
curl -i -H "Authorization: Bearer $TOKEN" http://localhost:3000/proxy/items

# 4. Consultar métricas do gateway
curl -s http://localhost:3000/metrics
```

## Scripts Disponíveis

| Script | Descrição |
| --- | --- |
| `npm run dev` | Inicia o gateway em modo desenvolvimento com `mock-upstream` embutido |
| `npm run build` | Compila o código TypeScript para `dist/` |
| `npm run start` | Executa a versão compilada (`dist/index.js`) |
| `npm run lint` | Executa ESLint em `src/`, `scripts/` e `tests/` |
| `npm run typecheck` | Verifica tipagem estrita TypeScript (`tsc --noEmit`) |
| `npm run test` | Executa suíte completa de testes unitários e E2E (Vitest) |
| `npm run load` | Executa teste de carga concorrente (300 requisições: clientes normais + IP abusivo) |
| `npm run docs:manual` | Gera o manual em PDF (`docs/manual/Manual-de-Uso.pdf`) |

## Variáveis de Ambiente

Consulte `.env.example` para a lista completa de variáveis (todos os valores de exemplo são fictícios para ambiente de desenvolvimento).

## Execução com Docker

```bash
docker compose up --build
```

## Documentação e Entregáveis Acadêmicos

- **Manual de Uso (PDF):** `docs/manual/Manual-de-Uso.pdf`

## Licença

Distribuído sob a licença **Apache-2.0**. Copyright 2026 Ana Peixoto. Consulte `LICENSE` para mais detalhes.
