// Supabase persistence adapter. Flag-off by default and fail-closed:
// enabling without URL/key, or calling while disabled, throws. No schema is
// applied here and no secret is ever included in errors or return values.
// Tenant scope is mandatory: every operation requires a businessId and the
// adapter always filters/writes business_id, on top of RLS in schema.sql.
export const PERSISTENCE_TABLES = [
  "businesses", "business_members", "api_keys", "knowledge", "conversations",
  "messages", "followups", "unanswered", "audit_log",
];

export function persistenceStatus(config) {
  if (!config.supabaseEnabled) return "flag_off_in_memory_only";
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey) return "misconfigured_fail_closed";
  return "supabase_configured_not_verified";
}

function assertEnabled(config) {
  if (!config.supabaseEnabled)
    throw new Error("Supabase persistence is flag-off; set SUPABASE_ENABLED only after schema apply + RLS proof");
  if (!config.supabaseUrl || !config.supabaseServiceRoleKey)
    throw new Error("Supabase persistence misconfigured: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY required");
  const u = new URL(config.supabaseUrl);
  const local = ["localhost", "127.0.0.1"].includes(u.hostname);
  if (u.protocol !== "https:" && !local)
    throw new Error("SUPABASE_URL must be https");
  return u.origin;
}

function assertTable(table) {
  if (!PERSISTENCE_TABLES.includes(table)) throw new Error(`table not allowlisted: ${table}`);
}
function assertBusiness(businessId) {
  if (typeof businessId !== "string" || !businessId.trim())
    throw new Error("businessId required (tenant scope)");
  return businessId.trim();
}

export function createSupabasePersistence(config, { fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const origin = assertEnabled(config);
  async function request(method, table, { businessId, query = "", body } = {}) {
    assertTable(table);
    const bid = assertBusiness(businessId);
    const sep = query ? "&" : "";
    const url = `${origin}/rest/v1/${table}?business_id=eq.${encodeURIComponent(bid)}${sep}${query}`;
    const res = await fetchImpl(url, {
      method,
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        apikey: config.supabaseServiceRoleKey,
        authorization: `Bearer ${config.supabaseServiceRoleKey}`,
        "content-type": "application/json",
        prefer: "return=representation",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Supabase ${method} ${table} failed: HTTP ${res.status}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }
  return {
    status: () => persistenceStatus(config),
    // Row is forced into the caller's tenant; a mismatched business_id is rejected.
    async insert(table, businessId, row) {
      const bid = assertBusiness(businessId);
      if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("row object required");
      if (row.business_id !== undefined && row.business_id !== bid)
        throw new Error("tenant isolation: row business_id mismatch");
      return request("POST", table, { businessId: bid, body: { ...row, business_id: bid } });
    },
    async select(table, businessId, query = "select=*") {
      return request("GET", table, { businessId, query });
    },
    async update(table, businessId, id, patch) {
      if (typeof id !== "string" || !id.trim()) throw new Error("id required");
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new Error("patch object required");
      if (patch.business_id !== undefined) throw new Error("business_id is immutable");
      return request("PATCH", table, {
        businessId, query: `id=eq.${encodeURIComponent(id.trim())}`, body: patch,
      });
    },
  };
}
