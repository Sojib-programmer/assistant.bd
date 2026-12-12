// Assistant.bd pilot dashboard + request-access shell.
// API key is held in memory only, never stored or rendered.
(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const form = $("#request-form");
  if (form) form.addEventListener("submit", (e) => {
    e.preventDefault();
    $("#out").textContent = "Pilot shell: nothing was submitted or stored. Prepared request for " +
      $("#biz").value + " (" + $("#site").value + "). Onboarding will review your website and knowledge before activation.";
  });

  if (!$("#status")) return;
  const commandGo = $("#command-go");
  if (commandGo) commandGo.addEventListener("click", () => {
    const target = $("#command-input").value.trim().toLowerCase();
    const allowed = ["inbox", "knowledge", "templates", "analytics", "followups", "settings", "overview", "command"];
    if (allowed.includes(target)) document.getElementById(target).scrollIntoView({ behavior: "smooth" });
  });
  let apiKey = "";
  const renderList = (el, items, empty) => {
    el.innerHTML = items && items.length
      ? "<ul>" + items.map((i) => "<li>" + esc(typeof i === "string" ? i : JSON.stringify(i)) + "</li>").join("") + "</ul>"
      : empty;
    el.className = items && items.length ? "" : "empty";
  };
  async function loadPublic() {
    try {
      const [health, ready, meta, templates] = await Promise.all([
        fetch("/health").then((r) => r.json()).catch(() => ({})),
        fetch("/ready").then((r) => r.json()).catch(() => ({})),
        fetch("/api/meta").then((r) => r.json()).catch(() => ({})),
        fetch("/api/templates").then((r) => r.json()).catch(() => []),
      ]);
      $("#status").className = "";
      $("#status").innerHTML = "<p>Health: " + esc(health.ok ? "ok" : "unknown") + " · Mode: " + esc(health.mode || meta.pilot ? "pilot" : "local") +
        " · Ready for production: " + esc(ready.ready ? "yes" : "no") + "</p>" +
        (ready.reason ? "<p class='muted'>" + esc(ready.reason) + "</p>" : "") +
        "<p class='muted'>Channels/integrations are scaffolded until proven live.</p>";
      const list = Array.isArray(templates) ? templates : (meta.templates || []);
      renderList($("#templates-body"), list.map((t) => (t.subdomain || t.id) + " — " + (t.category || "mini template")),
        "No templates returned.");
    } catch { $("#status").textContent = "Pilot status unavailable."; }
  }
  async function loadPrivate() {
    const businessId = $("#businessId").value.trim();
    if (!apiKey || !businessId) { $("#settings-out").textContent = "Fail-closed: enter business ID and API key to load private data."; return; }
    const headers = { "x-api-key": apiKey };
    const get = async (path) => { const r = await fetch(path, { headers }); if (!r.ok) throw new Error(path + " " + r.status); return r.json(); };
    try {
      const [inbox, knowledge, analytics, due, responses] = await Promise.all([
        get("/api/inbox?businessId=" + encodeURIComponent(businessId)),
        get("/api/knowledge?businessId=" + encodeURIComponent(businessId)),
        get("/api/analytics?businessId=" + encodeURIComponent(businessId)),
        get("/api/followups/due?businessId=" + encodeURIComponent(businessId)),
        get("/api/forms/responses?businessId=" + encodeURIComponent(businessId)),
      ]);
      renderList($("#inbox-body"), inbox.map((c) => c.customer + " · " + c.status + " · " + c.channel), "No conversations yet.");
      renderList($("#knowledge-body"), knowledge.map((k) => k.status + " · " + (k.title || k.sourceUrl || k.id)), "No knowledge yet. Review and approve before use.");
      $("#analytics-body").className = ""; $("#analytics-body").textContent = JSON.stringify(analytics, null, 2);
      renderList($("#forms-body"), responses.map((r) => (r.answers?.business || "Business") + " · " + (r.answers?.category || "") + " · " + r.status + " · " + r.created_at), "No form responses yet. Share /form.");
      renderList($("#followups-body"), due.map((f) => f.preset + " · due " + f.dueAt), "No follow-ups due.");
      $("#settings-out").textContent = "Connected. Key kept in memory only.";
    } catch (e) { $("#settings-out").textContent = "Could not load private data (" + e.message + "). Pilot APIs may be fail-closed."; }
  }
  $("#connect").addEventListener("click", () => { apiKey = $("#apiKey").value; $("#apiKey").value = ""; loadPrivate(); });
  $("#disconnect").addEventListener("click", () => { apiKey = ""; $("#settings-out").textContent = "Disconnected. Key cleared from memory."; });
  loadPublic();
})();
