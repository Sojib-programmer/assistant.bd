#!/usr/bin/env python3
"""Build Cloudflare Pages dist: public/ + src/worker.js as _worker.js + mini shells.
Builds to dist.tmp then swaps, so a failed build never empties the live dist source."""
import os, shutil, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "public")
DIST = os.environ.get("ASSISTANT_DIST", "/home/hatch/workspace/assistant-bd/dist")
assert os.path.isabs(DIST)
TMP = DIST + ".tmp"
if os.path.exists(TMP):
    shutil.rmtree(TMP)
shutil.copytree(SRC, TMP)
shutil.copyfile(os.path.join(ROOT, "src", "worker.js"), os.path.join(TMP, "_worker.js"))
for name in ["shop", "fashion", "food", "resale", "support"]:
    d = os.path.join(TMP, name); os.makedirs(d)
    open(os.path.join(d, "index.html"), "w").write(
        f"<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
        f"<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
        f"<title>{name}.assistant.bd — mini template pilot</title>"
        f"<link rel=\"stylesheet\" href=\"https://assistant.bd/styles.css\"></head>"
        f"<body><main class=\"wrap\"><h1>{name}.assistant.bd</h1>"
        f"<p>Mini lightweight {name} template pilot with Assistant.bd support/sales widget. "
        f"Candidate template, size/content unverified. No pricing, stock, payment or availability claims.</p>"
        f"<p><a href=\"https://assistant.bd\">Assistant.bd</a> · "
        f"<a href=\"https://assistant.bd/templates\">Templates</a> · "
        f"<a href=\"https://assistant.bd/dashboard\">Dashboard</a></p>"
        f"<script src=\"https://assistant.bd/widget.js\" data-business=\"pilot-{name}\" "
        f"data-api=\"https://assistant.bd\"></script></body></html>")
for root, _, files in os.walk(TMP):
    for f in files:
        p = os.path.join(root, f)
        assert os.path.getsize(p) > 0, p
for page in ["index", "features", "templates", "pricing", "docs", "help",
             "privacy", "terms", "contact", "login", "signup", "dashboard"]:
    assert os.path.exists(os.path.join(TMP, page + ".html")), page
idx = open(os.path.join(TMP, "index.html")).read()
assert "AI Customer Support, Trained on Your Business (Pilot)" in idx
assert "friendly AI helper" not in idx
worker = open(os.path.join(TMP, "_worker.js")).read()
assert "SUPABASE_SERVICE_ROLE_KEY" in worker and "flag_off" in worker
if os.path.exists(DIST):
    shutil.rmtree(DIST)
os.replace(TMP, DIST)
print("dist ok", DIST, sorted(os.listdir(DIST)))
