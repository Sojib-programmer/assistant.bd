# assistant.bd — AI Customer Support, Trained on Your Business
Website-to-AI Support Agent for Bangladesh businesses, e-commerce first.

## MVP
- Crawl website/sitemap + import txt/md/csv docs (`src/knowledge.js`); PDF/DOCX via AWS Textract scaffolded
- Knowledge extraction by category, pending review → owner approves rules before AI uses them
- Source-grounded chat (Bangla/Banglish/English detection), fallback + unanswered queue, never invent policies/prices
- Embeddable widget (`public/widget.js`), shared inbox, human handoff, follow-up presets/rules
- Tenant isolation, audit log, analytics (`src/core.js`); Supabase schema + RLS `supabase/schema.sql`, persistence adapter flag-off/fail-closed `src/persistence.js`
- Mini lightweight templates registry (`src/templates.js`): shop/fashion/food/resale/support subdomains under assistant.bd (candidates, size unverified)
- Pilot: DropShop (`pilot/dropshop.md`) — observe, then case study after publish with real numbers only
- Stack: Cloudflare + Supabase + GitHub; AWS Bedrock/S3/SQS/SES adapters flag-off (`src/aws.js`), credit only, cost guardrails

## Hardening
- Production config fails closed without API key, explicit origin allowlist and Supabase (`src/config.js`)
- Management API requires `x-api-key`; widget intake is origin-allowlisted + rate-limited
- Body caps, JSON validation, security headers, SSRF-safe crawl, PII redaction
- `/health` and `/ready` endpoints; CI in `.github/workflows/ci.yml`

## Run
```bash
npm test && npm run build && npm start
```
Honest status: hardened MVP proof, in-memory store locally. Production still needs Supabase schema apply + RLS proof before enabling persistence, Bedrock IAM wiring, live DropShop embed + verification. No pricing/customer/revenue/uptime claims. See `docs/RUNBOOK.md` and `docs/ACCEPTANCE.md`.
