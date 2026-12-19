# Manual de Uso — Sentinel-API Gateway

**Versão:** 0.1.0  
**Autora:** Ana Beatriz Moreira Peixoto  
**Licença:** Apache-2.0 (Copyright 2026 Ana Peixoto)

---

## 1. Visão Geral do Sistema

O **Sentinel-API Gateway** é um proxy reverso e API Gateway resiliente desenvolvido em **TypeScript**, **Node.js 22**, **Fastify** e **Zod**. Seu propósito é atuar como camada de borda (edge layer) entre clientes externos e serviços de backend (*upstreams*), garantindo proteção contra sobrecarga, validação criptográfica de identidade, aceleração de leituras repetitivas e isolamento de falhas em cascata.

Principais pilares arquiteturais implementados:

1. **Controle de Taxa por IP (Token Bucket):** cada endereço IP cliente recebe um balde de fichas com capacidade máxima (`RATE_LIMIT_CAPACITY`) e taxa contínua de reposição (`RATE_LIMIT_REFILL_PER_SEC`). Rajadas legítimas são absorvidas até o limite da capacidade, enquanto floods abusivos recebem resposta `HTTP 429 Too Many Requests` acompanhada dos cabeçalhos `Retry-After`, `X-RateLimit-Limit` e `X-RateLimit-Remaining`.
2. **Autenticação JWT HS256 sem dependências externas:** assinatura e verificação HMAC-SHA256 construídas exclusivamente com `node:crypto` (`createHmac` e comparação em tempo constante via `timingSafeEqual`), validando cabeçalho (`alg: HS256`), integridade da assinatura e expiração (`exp`).
3. **Cache TTL em Memória com política LRU:** respostas `GET` com status `2xx` são armazenadas em memória durante `CACHE_TTL_MS` milissegundos, com despejo automático da entrada menos recentemente usada ao atingir `CACHE_MAX_ENTRIES`. Cada resposta sinaliza sua origem via cabeçalho `X-Cache: HIT` ou `X-Cache: MISS`.
4. **Circuit Breaker de Upstream:** máquina de estados finitos (`CLOSED`, `OPEN`, `HALF_OPEN`) que monitora timeouts e respostas `5xx` do serviço de destino. Ao atingir `CB_FAILURE_THRESHOLD` falhas consecutivas, o circuito abre e responde imediatamente `HTTP 503 Service Unavailable`, protegendo tanto o upstream degradado quanto os recursos do próprio gateway.
5. **Observabilidade Nativa:** painel web escuro em tempo real (`GET /`), verificação de saúde (`GET /health`) e métricas estruturadas no estilo Prometheus JSON (`GET /metrics`).

---

## 2. Requisitos e Instalação

### 2.1 Pré-requisitos

- **Node.js 22.0.0 ou superior** (com suporte nativo a `fetch` e `AbortController`);
- **npm 10+**;
- **Docker e Docker Compose** (opcional, para execução em contêiner).

### 2.2 Instalação Local

```bash
git clone https://github.com/anapeixotooficial/sentinel-api-gateway.git
cd sentinel-api-gateway
npm install
```

### 2.3 Variáveis de Ambiente

Copie o arquivo `.env.example` para `.env` e ajuste os parâmetros conforme o ambiente. Todos os valores de exemplo fornecidos no repositório são estritamente fictícios para desenvolvimento local.

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `PORT` | `3000` | Porta HTTP de escuta do gateway |
| `HOST` | `0.0.0.0` | Interface de rede vinculada |
| `MOCK_UPSTREAM` | `true` | Ativa o servidor upstream simulado embutido |
| `UPSTREAM_URL` | `http://127.0.0.1:4001` | URL do serviço de destino quando `MOCK_UPSTREAM=false` |
| `JWT_SECRET` | *(fictício de dev)* | Chave simétrica HMAC-SHA256 (mínimo 8 caracteres) |
| `JWT_EXPIRES_IN_SEC` | `3600` | Validade padrão (em segundos) dos tokens demo emitidos |
| `RATE_LIMIT_CAPACITY` | `30` | Capacidade máxima de rajada (tokens) por IP |
| `RATE_LIMIT_REFILL_PER_SEC` | `10` | Taxa de recarga de tokens por segundo por IP |
| `CACHE_TTL_MS` | `15000` | Tempo de vida das entradas do cache GET em milissegundos |
| `CACHE_MAX_ENTRIES` | `500` | Número máximo de respostas armazenadas no cache LRU |
| `CB_FAILURE_THRESHOLD` | `5` | Falhas consecutivas necessárias para abrir o Circuit Breaker |
| `CB_RESET_TIMEOUT_MS` | `10000` | Janela de espera em `OPEN` antes de sondar em `HALF_OPEN` |
| `CB_REQUEST_TIMEOUT_MS` | `3000` | Timeout máximo por chamada ao serviço upstream |

---

## 3. Guia de Operação e Endpoints

### 3.1 Inicialização em Modo Demonstração

Para iniciar o gateway com o mock upstream embutido (zero configuração externa):

```bash
npm run dev
```

Para compilação e execução em produção:

```bash
npm run build
npm run start
```

Com Docker Compose:

```bash
docker compose up --build
```

### 3.2 Mapa de Endpoints

| Método e Rota | Autenticação | Finalidade |
| --- | --- | --- |
| `GET /` | Pública | Painel de Status escuro interativo em pt-BR |
| `GET /health` | Pública | Verificação de disponibilidade e estado do Circuit Breaker |
| `GET /metrics` | Pública | Métricas JSON (requisições, 429, 401, 503, cache, p50/p95) |
| `POST /auth/demo-token` | Pública (dev) | Gera um token JWT HS256 válido para testes rápidos |
| `ALL /proxy/*` | `Bearer JWT` | Encaminha a requisição ao upstream com proteção completa |

### 3.3 Exemplos Práticos com `curl`

**1. Emitir token JWT de demonstração:**

```bash
curl -s -X POST http://localhost:3000/auth/demo-token \
  -H "Content-Type: application/json" \
  -d '{"sub":"operador-sre","role":"admin"}'
```

**2. Consultar endpoint protegido e observar o cabeçalho `X-Cache`:**

```bash
# Primeira chamada -> X-Cache: MISS (consulta o upstream)
curl -i -H "Authorization: Bearer SEU_TOKEN_JWT" \
  http://localhost:3000/proxy/items

# Segunda chamada dentro do TTL -> X-Cache: HIT (servido da memória)
curl -i -H "Authorization: Bearer SEU_TOKEN_JWT" \
  http://localhost:3000/proxy/items
```

**3. Inspecionar telemetria ao vivo:**

```bash
curl -s http://localhost:3000/metrics
```

---

## 4. Funcionamento dos Mecanismos de Resiliência

### 4.1 Algoritmo Token Bucket

O algoritmo Token Bucket associa um balde independente a cada IP (identificado por `X-Forwarded-For` ou `request.ip`). Ao chegar uma requisição, o módulo calcula o tempo decorrido desde a última atualização e repõe `elapsedSec * refillPerSec` fichas, limitadas a `capacity`. Se houver ao menos 1 ficha disponível, ela é consumida e a requisição prossegue; caso contrário, o cliente recebe `HTTP 429` com `Retry-After` calculado dinamicamente.

### 4.2 Validação Criptográfica JWT HS256

A verificação ocorre em quatro etapas estritas:

1. Validação estrutural de exatamente três segmentos separados por ponto (`header.payload.signature`);
2. Verificação de algoritmo permitido (`alg === "HS256"`), impedindo ataques de confusão de algoritmo (`alg: none`);
3. Recálculo da assinatura HMAC-SHA256 e comparação com `crypto.timingSafeEqual` para mitigar ataques de temporização;
4. Verificação de validade temporal (`nowSec < payload.exp`).

### 4.3 Cache TTL com Despejo LRU

Somente respostas `GET` com código `2xx` são elegíveis ao cache. Ao ocorrer um `HIT`, a entrada é removida e reinserida no final do `Map` JavaScript, mantendo a ordem de uso recente (LRU). Quando `maxEntries` é atingido, entradas expiradas são limpas primeiro e, persistindo o limite, o item menos recentemente acessado é descartado.

### 4.4 Máquina de Estados do Circuit Breaker

- **CLOSED (Fechado):** estado normal. Requisições fluem ao upstream com timeout controlado por `AbortController`. Cada falha (timeout, erro de rede ou HTTP `5xx`) incrementa `consecutiveFailures`.
- **OPEN (Aberto):** atingido `CB_FAILURE_THRESHOLD`, chamadas subsequentes são imediatamente interrompidas (*short-circuit*) com `HTTP 503` e código `CIRCUIT_OPEN`, evitando exaustão de conexões.
- **HALF_OPEN (Meio-Aberto):** após `CB_RESET_TIMEOUT_MS`, o circuito permite uma sondagem ao upstream. Em caso de sucesso, retorna a `CLOSED`; em caso de nova falha, retorna imediatamente a `OPEN`.

---

## 5. Verificação, Testes e Diagnóstico

### 5.1 Suíte de Qualidade

```bash
npm run lint       # Análise estática ESLint
npm run typecheck  # Verificação estrita TypeScript
npm run test       # 16 testes unitários e E2E (Vitest)
npm run load       # Teste de carga concorrente com 300 requisições
npm run build      # Compilação para dist/
```

### 5.2 Interpretação do Teste de Carga (`npm run load`)

O script `scripts/load-test.ts` sobe o gateway e o mock upstream em portas efêmeras e dispara **300 requisições concorrentes**: 10 clientes normais enviando 10 requisições cada (100 requisições legítimas) e 1 IP abusivo disparando 200 requisições em rajada. Em ambiente de referência, o gateway:

- Atende **100% das requisições dos clientes normais** (`100/100` HTTP 200);
- Bloqueia o excesso do IP abusivo com **HTTP 429 Too Many Requests** (`174/200`);
- Serve leituras repetidas diretamente da memória via **Cache TTL** (`124 HIT / 2 MISS`);
- Reduz a carga efetiva sobre o upstream para apenas **2 requisições reais** (**99,3% de proteção**), mantendo latência **p50 ~ 25 ms** e **p95 ~ 57 ms**.

### 5.3 Solução de Problemas Comuns

- **Erro `401 Unauthorized`:** confirme o envio do cabeçalho `Authorization: Bearer <token>` e se o token não expirou ou foi assinado com outro `JWT_SECRET`.
- **Erro `429 Too Many Requests`:** respeite o cabeçalho `Retry-After` ou ajuste `RATE_LIMIT_CAPACITY` e `RATE_LIMIT_REFILL_PER_SEC`.
- **Erro `503 Service Unavailable` (`CIRCUIT_OPEN`):** verifique a saúde do serviço definido em `UPSTREAM_URL` e aguarde o ciclo `CB_RESET_TIMEOUT_MS` para recuperação automática em `HALF_OPEN`.
