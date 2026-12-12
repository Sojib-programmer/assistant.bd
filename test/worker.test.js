import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest, persistenceReady, configFromEnv } from "../src/worker.js";

const BIZ_A = "11111111-1111-4111-8111-111111111111";
const BIZ_B = "22222222-2222-4222-8222-222222222222";
const KN_A = "33333333-3333-4333-8333-333333333333";
const ENV = {
  NODE_ENV: "production",
  ASSISTANT_API_KEY: "k".repeat(40),
  ALLOWED_ORIGINS: "https://assistant.bd,https://dropshop.bd",
  SUPABASE_ENABLED: "true",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "s".repeat(40),
};

// Minimal in-memory PostgREST fake: honours business_id/id/status eq filters.
function fakeDb() {
  const tables = {
    businesses: [
      { id: BIZ_A, owner_id: BIZ_A, name: "A", allowed_origins: [] },
      { id: BIZ_B, owner_id: BIZ_B, name: "B", allowed_origins: [] },
    ],
    business_members: [], knowledge: [
      { id: KN_A, business_id: BIZ_A, category: "delivery", title: "Delivery",
        text: "Delivery charge is 60 taka inside Dhaka.", source_url: "https://a.example/delivery", status: "approved" },
    ],
    conversations: [], messages: [], followups: [], unanswered: [], audit_log: [], forms: [], form_responses: [],
  };
  let seq = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    const table = u.pathname.split("/").pop();
    const rows = tables[table];
    assert.ok(rows, `table ${table}`);
    assert.equal(opts.headers.apikey, ENV.SUPABASE_SERVICE_ROLE_KEY);
    const match = (row) => {
      for (const [k, v] of u.searchParams) {
        if (["select", "order", "limit"].includes(k)) continue;
        if (v.startsWith("eq.") && String(row[k]) !== v.slice(3)) return false;
        if (v.startsWith("lte.") && !(String(row[k]) <= v.slice(4))) return false;
      }
      return true;
    };
    let out;
    if ((opts.method || "GET") === "GET") out = rows.filter(match);
    else if (opts.method === "POST") {
      const row = { id: uuid(), created_at: new Date().toISOString(), ...JSON.parse(opts.body) };
      rows.push(row); out = [row];
    } else if (opts.method === "PATCH") {
      out = rows.filter(match);
      for (const r of out) Object.assign(r, JSON.parse(opts.body));
    }
    return new Response(JSON.stringify(out), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { tables, fetchImpl };
}
const req = (path, { method = "GET", body, key, origin } = {}) => new Request(`https://assistant.bd${path}`, {
  method,
  headers: { ...(body ? { "content-type": "application/json" } : {}),
             ...(key ? { "x-api-key": key } : {}), ...(origin ? { origin } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

test("worker ready reflects persistence, bedrock flag-off", async () => {
  const { fetchImpl } = fakeDb();
  const r = await handleRequest(req("/ready"), ENV, fetchImpl);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.ready, true); assert.equal(j.persistence, "supabase"); assert.equal(j.bedrock, "flag_off");
  const off = await handleRequest(req("/ready"), { ...ENV, SUPABASE_ENABLED: "false" }, fetchImpl);
  assert.equal(off.status, 503); assert.equal((await off.json()).ready, false);
  assert.equal(persistenceReady(configFromEnv(ENV)), true);
});

test("management API fail-closed without/with wrong key", async () => {
  const { fetchImpl } = fakeDb();
  assert.equal((await handleRequest(req(`/api/inbox?businessId=${BIZ_A}`), ENV, fetchImpl)).status, 401);
  assert.equal((await handleRequest(req(`/api/inbox?businessId=${BIZ_A}`, { key: "wrong".repeat(9) }), ENV, fetchImpl)).status, 401);
  const ok = await handleRequest(req(`/api/inbox?businessId=${BIZ_A}`, { key: ENV.ASSISTANT_API_KEY }), ENV, fetchImpl);
  assert.equal(ok.status, 200); assert.deepEqual(await ok.json(), []);
});

test("tenant flow: grounded message persisted, cross-tenant denied", async () => {
  const { tables, fetchImpl } = fakeDb();
  const r = await handleRequest(req("/api/messages", { method: "POST", origin: "https://dropshop.bd",
    body: { businessId: BIZ_A, text: "What is the delivery charge?", customer: "Guest" } }), ENV, fetchImpl);
  assert.equal(r.status, 201);
  const j = await r.json();
  assert.equal(j.stored, true);
  assert.ok(j.actions.includes("grounded_reply"));
  assert.equal(tables.conversations.length, 1);
  assert.equal(tables.messages.length, 2);
  // B inbox must not contain A's conversation
  const inboxB = await (await handleRequest(
    req(`/api/inbox?businessId=${BIZ_B}`, { key: ENV.ASSISTANT_API_KEY }), ENV, fetchImpl)).json();
  assert.deepEqual(inboxB, []);
  // Reviewing A's knowledge under B is denied
  const review = await handleRequest(req("/api/knowledge/review", { method: "POST",
    key: ENV.ASSISTANT_API_KEY, body: { businessId: BIZ_B, knowledgeId: KN_A, status: "rejected" } }), ENV, fetchImpl);
  assert.equal(review.status, 404);
  assert.equal(tables.knowledge[0].status, "approved");
  // Analytics scoped
  const an = await (await handleRequest(
    req(`/api/analytics?businessId=${BIZ_A}`, { key: ENV.ASSISTANT_API_KEY }), ENV, fetchImpl)).json();
  assert.equal(an.conversations, 1); assert.equal(an.knowledgeApproved, 1);
});

test("public message origin allowlist and unknown business", async () => {
  const { fetchImpl } = fakeDb();
  const bad = await handleRequest(req("/api/messages", { method: "POST", origin: "https://evil.example",
    body: { businessId: BIZ_A, text: "hi" } }), ENV, fetchImpl);
  assert.equal(bad.status, 403);
  const unknown = await handleRequest(req("/api/messages", { method: "POST",
    body: { businessId: "99999999-9999-4999-8999-999999999999", text: "hi" } }), ENV, fetchImpl);
  assert.equal(unknown.status, 404);
});

test("form submit persists tenant-scoped, consent/honeypot/validation", async () => {
  const { tables, fetchImpl } = fakeDb();
  const env = { ...ENV, PILOT_BUSINESS_ID: BIZ_A };
  const body = { slug: "onboarding", consent: true, contactName: "Synthetic",
    contactEmail: "synthetic@example.com",
    answers: { business: "Synthetic Shop", website: "https://shop.example",
      category: "ecommerce", channels: ["web_widget", "evil"], volume: "100-500", need: "COD?" } };
  const r = await handleRequest(req("/api/forms/submit", { method: "POST", origin: "https://assistant.bd", body }), env, fetchImpl);
  assert.equal(r.status, 201); assert.equal((await r.json()).stored, true);
  assert.equal(tables.forms.length, 1); assert.equal(tables.form_responses.length, 1);
  assert.deepEqual(tables.form_responses[0].answers.channels, ["web_widget"]);
  assert.equal(tables.audit_log.at(-1).event, "form_response_received");
  assert.doesNotMatch(JSON.stringify(tables.audit_log), /synthetic@example/);
  const noConsent = await handleRequest(req("/api/forms/submit", { method: "POST", body: { ...body, consent: false } }), env, fetchImpl);
  assert.equal(noConsent.status, 400);
  const honey = await handleRequest(req("/api/forms/submit", { method: "POST", body: { ...body, company_website: "spam" } }), env, fetchImpl);
  assert.equal(honey.status, 202); assert.equal(tables.form_responses.length, 1);
  const listA = await (await handleRequest(req(`/api/forms/responses?businessId=${BIZ_A}`, { key: ENV.ASSISTANT_API_KEY }), env, fetchImpl)).json();
  const listB = await (await handleRequest(req(`/api/forms/responses?businessId=${BIZ_B}`, { key: ENV.ASSISTANT_API_KEY }), env, fetchImpl)).json();
  assert.equal(listA.length, 1); assert.deepEqual(listB, []);
  assert.equal((await handleRequest(req(`/api/forms/responses?businessId=${BIZ_A}`), env, fetchImpl)).status, 401);
});
