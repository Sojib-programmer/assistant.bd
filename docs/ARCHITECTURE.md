# Architecture

Widget/channels -> API (origin allowlist, rate limit, body cap) -> rules engine -> grounded reply from owner-approved knowledge OR human handoff task -> follow-up presets -> inbox.
Management API requires `x-api-key`. Production config fails closed (`src/config.js`).
Persistence target: Supabase with RLS on every table (`supabase/schema.sql`); local store is in-memory proof only.
AWS direction: Bedrock for AI, S3/SQS ingestion, SES email. Adapters in `src/aws.js` are flag-off and fail closed until scoped IAM and cost measurement exist.
Mini templates: lightweight candidates on shop/fashion/food/resale/support subdomains (`src/templates.js`), main domain assistant.bd.
Privacy: redact PII in messages and audit, least-privilege access, human approval for sensitive money/identity cases, retention/delete control before production.
