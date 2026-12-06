# 🧠 assistant.bd

[![CI](https://github.com/Sojib-programmer/assistant.bd/actions/workflows/ci.yml/badge.svg)](https://github.com/Sojib-programmer/assistant.bd/actions/workflows/ci.yml)

Open-source AI automation platform for businesses — web app, API gateway and AI orchestrator in one TypeScript monorepo, built in Bangladesh.

> Current state: **MVP baseline in progress**. This repository contains a working core plus multiple scaffolded roadmap modules.

---

## ✅ Implemented vs scaffolded

| Area                            | Module                                                              | Status        | Notes                                           |
| ------------------------------- | ------------------------------------------------------------------- | ------------- | ----------------------------------------------- |
| App                             | `apps/web`                                                          | ✅ Active     | Next.js app with home + billing test UI         |
| Service                         | `services/api-gateway`                                              | ✅ Active     | NestJS API with health/docs + billing endpoints |
| Service                         | `services/workflow-engine`                                          | ✅ Active     | Workflow execution core + health/metrics        |
| Service                         | `services/ai-orchestrator`                                          | ✅ Active     | Basic orchestrator service                      |
| Package                         | `packages/types`                                                    | ✅ Active     | Shared TypeScript types                         |
| Package                         | `packages/ai-core`                                                  | ✅ Active     | Shared AI abstraction package                   |
| Apps/Services/Packages (others) | e.g. inbox, builder, auth, crm, messaging, analytics, memory, queue | 🧱 Scaffolded | Placeholder directories or minimal stubs only   |

Scaffolded modules are **not production-ready** and should be treated as roadmap items.

---

## 🏗️ Repository structure

```text
apps/
  web/                active
  admin/ builder/ inbox/ landing/ workflow-canvas/ todo-app/   scaffolded
services/
  api-gateway/ workflow-engine/ ai-orchestrator/               active
  auth-service/ crm-service/ messaging-service/ billing-service/
  analytics-service/ event-bus/                                scaffolded
packages/
  types/ ai-core/                                              active
  memory/ connectors/ queue/ logger/ utils/                    scaffolded
```

---

## 🚀 Local development

### 1) Install

```bash
npm ci
```

### 2) Run active modules

```bash
npm run dev
```

### 3) Useful endpoints

- Web: `http://localhost:3000`
- API health: `http://localhost:3001/health`
- API docs: `http://localhost:3001/docs`
- Firecrawl scrape: `POST http://localhost:3001/tools/firecrawl/scrape`

---

## 🧪 Quality checks used by CI

```bash
npm run lint:active
npm run type-check:active
npm run test:active
npm run build:active
```

`test:active` currently uses `jest --passWithNoTests` in active services, so lack of test files does not fail CI.

---

## 🔐 Environment notes

- Use `.env.example` for local development values.
- `docker-compose.yml` is local/dev only.
- Use `.env.production.example` + `docker-compose.prod.yml` for production-style configuration.
- Do **not** use placeholder defaults/secrets outside local development.
- Optional self-hosted Ollama support is available in `services/ai-orchestrator` via `OLLAMA_BASE_URL` and `OLLAMA_MODEL`.
- `FIRECRAWL_API_KEY` is server-only and used by `services/api-gateway` for `POST /tools/firecrawl/scrape`.

The web billing page accepts either:

- `NEXT_PUBLIC_API_BASE_URL` (preferred)
- `NEXT_PUBLIC_API_URL` (compatibility)

### Optional: run Ollama locally for ai-orchestrator

```bash
ollama serve
ollama pull llama3.1:8b
```

Then set:

```bash
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.1:8b
```

Test inference (server-side endpoint):

```bash
curl -X POST http://localhost:3003/ollama/generate \
  -H "Content-Type: application/json" \
  -d '{"prompt":"Reply with: ok"}'
```

### Firecrawl scrape example

```bash
curl -X POST http://localhost:3001/tools/firecrawl/scrape \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com",
    "formats": ["markdown"],
    "onlyMainContent": true
  }'
```

---

## 📚 Key docs

- Project navigation: [`INDEX.md`](./INDEX.md)
- Setup status summary: [`SETUP_SUMMARY.md`](./SETUP_SUMMARY.md)
- Quick start: [`docs/QUICKSTART.md`](./docs/QUICKSTART.md)
- Architecture: [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)
- Agents guide: [`docs/AGENTS.md`](./docs/AGENTS.md)

---

## ⚠️ What this repo does not complete by itself

This repository can provide the application code, local Docker setup, and production-oriented configuration templates, but some production capabilities still depend on systems and approvals that must be created or managed outside the repo.

Examples include:

- **Billing providers** such as Stripe, which require a real external account and live API credentials.
- **Messaging providers** such as WhatsApp, Twilio, email, or social platform integrations, which require provider accounts, webhook setup, and channel approval.
- **Hosted infrastructure** such as production databases, Redis, DNS, TLS, secrets management, container hosting, and network/security configuration.
- **Operational / legal / compliance work** such as policies, consent flows, incident response, data retention, and any business-specific review or approval process.

In short: the codebase can prepare and integrate with these systems, but it cannot create the external accounts, provision third-party services, or satisfy non-code production requirements on its own.

---

## ⚖️ License

MIT — see [`LICENSE`](./LICENSE).
