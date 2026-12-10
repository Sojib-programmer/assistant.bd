# Runbook

## Local
```bash
npm test && npm run build && npm start
curl localhost:3000/health
curl localhost:3000/ready
```

## Production gate (fail-closed)
Server refuses to start in production unless all are set:
- `ASSISTANT_API_KEY` (32+ chars; management API `x-api-key` header)
- `ALLOWED_ORIGINS` explicit origins, never `*`
- `SUPABASE_ENABLED=true` + `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (adapter flag-off by default, fail-closed; in-memory store is not production persistence)

## Before live
1. Apply `supabase/schema.sql`; verify RLS with two tenants (cross-tenant read/write must fail).
2. Persistence adapter wired locally (`src/persistence.js`, tenant-scoped, table allowlist); enable only after schema apply + RLS proof, then re-run acceptance checklist.
3. AWS Bedrock/S3/SQS/SES stay flag-off until scoped IAM, model access and cost/conversation proof exist. Credit only, monthly budget guardrail on.
4. DropShop embed only after stale knowledge fix, widget key/origin/retention decision and publish go.
5. Observe grounded rate, unanswered, handoffs, follow-ups, cost. Case study only with real numbers, zero PII, exact wording approval.

## Rollback
Remove widget snippet from host site; set AWS flags off; revoke API key; previous local commit is the code rollback target.
