import test from "node:test"; import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createSupabasePersistence, persistenceStatus } from "../src/persistence.js";

const KEY = "k".repeat(40);
const enabled = (extra = {}) => loadConfig({
  SUPABASE_ENABLED: "true", SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "test-key-not-real", ...extra,
});

test("persistence flag-off by default and fail-closed", () => {
  assert.equal(persistenceStatus(loadConfig({})), "flag_off_in_memory_only");
  assert.throws(() => createSupabasePersistence(loadConfig({})), /flag-off/);
  assert.throws(() => createSupabasePersistence(loadConfig({ SUPABASE_ENABLED: "true" })), /misconfigured/);
  assert.throws(() => createSupabasePersistence(enabled({ SUPABASE_URL: "http://example.com" })), /https/);
  assert.equal(persistenceStatus(enabled()), "supabase_configured_not_verified");
});

test("production requires persistence enabled", () => {
  const base = { NODE_ENV: "production", ASSISTANT_API_KEY: KEY, ALLOWED_ORIGINS: "https://dropshop.bd",
    SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "x" };
  assert.ok(loadConfig(base).errors.some(e => e.includes("SUPABASE_ENABLED")));
  assert.equal(loadConfig({ ...base, SUPABASE_ENABLED: "true" }).errors.length, 0);
});

test("adapter forces tenant scope, allowlist, no secret in errors", async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    return { ok: true, status: 201, text: async () => JSON.stringify([{ id: "1" }]) };
  };
  const p = createSupabasePersistence(enabled(), { fetchImpl });
  await p.insert("knowledge", "biz-1", { text: "COD available", status: "approved" });
  assert.match(calls[0].url, /\/rest\/v1\/knowledge\?business_id=eq\.biz-1/);
  assert.equal(JSON.parse(calls[0].opts.body).business_id, "biz-1");
  await assert.rejects(() => p.insert("knowledge", "biz-1", { business_id: "biz-2" }), /tenant isolation/);
  await assert.rejects(() => p.select("users", "biz-1"), /not allowlisted/);
  await assert.rejects(() => p.select("knowledge", ""), /businessId required/);
  await assert.rejects(() => p.update("knowledge", "biz-1", "1", { business_id: "biz-2" }), /immutable/);

  const failing = createSupabasePersistence(enabled(), {
    fetchImpl: async () => ({ ok: false, status: 500, text: async () => "test-key-not-real" }),
  });
  await assert.rejects(() => failing.select("knowledge", "biz-1"),
    (e) => /HTTP 500/.test(e.message) && !e.message.includes("test-key-not-real"));
});
