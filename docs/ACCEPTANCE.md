# Acceptance checklist

Local proof required:
- [ ] `npm test` pass
- [ ] `npm run build` pass
- [ ] Production config fails closed without API key / origins / Supabase
- [ ] Management API rejects missing/wrong API key
- [ ] Disallowed origin rejected; no `*` CORS
- [ ] Rate limit and body cap enforced
- [ ] Security headers present; static path traversal blocked
- [ ] Crawl blocks private/localhost/IP-literal hosts (SSRF)
- [ ] Unapproved knowledge never answers; approved answers carry source
- [ ] Tenant isolation: cross-tenant knowledge/conversation access fails
- [ ] PII (email/phone/card/long number) redacted in messages and audit
- [ ] AWS adapters flag-off and fail closed; cost guardrail enforced
- [ ] Mini templates registry: shop/fashion/food/resale/support subdomains

Live proof still required before any production claim:
- [ ] Supabase schema applied + RLS cross-tenant test on live project
- [ ] Persistence adapter enabled live after schema/RLS proof (wired locally, flag-off)
- [ ] Bedrock scoped IAM + measured cost/conversation
- [ ] DropShop widget embedded live + verified rendered
- [ ] Observed metrics for case study (real numbers, zero PII)
