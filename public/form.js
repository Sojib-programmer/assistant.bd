// Assistant.bd Typeform-style onboarding form: one question at a time.
(function () {
  const qs = [...document.querySelectorAll("[data-q]")];
  const bar = document.querySelector("#bar"), label = document.querySelector("#step-label");
  const back = document.querySelector("#back"), next = document.querySelector("#next");
  const submit = document.querySelector("#submit"), err = document.querySelector("#form-error");
  let i = 0;
  const val = (id) => document.querySelector("#" + id).value.trim();
  function valid() {
    err.textContent = "";
    const fail = (m) => { err.textContent = m; return false; };
    if (i === 0 && !val("business")) return fail("Business name required.");
    if (i === 1) { try { const u = new URL(val("website")); if (!/^https?:$/.test(u.protocol)) throw 0; } catch { return fail("Enter a valid website URL, e.g. https://your-shop.example"); } }
    if (i === 2 && !val("category")) return fail("Choose a category.");
    if (i === 3 && !document.querySelector("input[name=channels]:checked")) return fail("Choose at least one channel.");
    if (i === 4 && !val("volume")) return fail("Choose a volume.");
    if (i === 6) {
      if (!val("contactName")) return fail("Your name required.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val("contactEmail"))) return fail("Enter a valid work email.");
    }
    if (i === 7 && !document.querySelector("#consent").checked) return fail("Consent required to submit.");
    return true;
  }
  function show() {
    qs.forEach((q, n) => { q.hidden = n !== i; });
    bar.style.width = Math.round(((i + 1) / qs.length) * 100) + "%";
    label.textContent = "Question " + (i + 1) + " of " + qs.length;
    back.disabled = i === 0;
    next.hidden = i === qs.length - 1;
    submit.hidden = i !== qs.length - 1;
    const first = qs[i].querySelector("input,select,textarea");
    if (first) first.focus({ preventScroll: true });
  }
  next.addEventListener("click", () => { if (valid() && i < qs.length - 1) { i++; show(); } });
  back.addEventListener("click", () => { if (i > 0) { i--; err.textContent = ""; show(); } });
  document.querySelector("#typeform").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.tagName !== "TEXTAREA" && i < qs.length - 1) {
      e.preventDefault(); next.click();
    }
  });
  document.querySelector("#typeform").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!valid()) return;
    submit.disabled = true; submit.textContent = "Submitting…";
    const body = {
      slug: "onboarding", consent: true,
      language: /[\u0980-\u09FF]/.test(val("business") + val("need")) ? "bn" : "en",
      company_website: document.querySelector("input[name=company_website]").value,
      contactName: val("contactName"), contactEmail: val("contactEmail"), contactPhone: val("contactPhone"),
      answers: {
        business: val("business"), website: val("website"), category: val("category"),
        channels: [...document.querySelectorAll("input[name=channels]:checked")].map((c) => c.value),
        volume: val("volume"), need: val("need"),
      },
    };
    try {
      const r = await fetch("/api/forms/submit", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.stored) throw new Error(j.error || ("HTTP " + r.status));
      document.querySelector("#typeform").hidden = true;
      label.textContent = ""; bar.style.width = "100%";
      document.querySelector("#success").hidden = false;
    } catch (ex) {
      err.textContent = "Could not submit (" + ex.message + "). Please try again.";
      submit.disabled = false; submit.textContent = "Submit · জমা দিন";
    }
  });
  show();
})();
