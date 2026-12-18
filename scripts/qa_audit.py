import os, re, json, glob, subprocess, tempfile, shutil

ROOT = "/Users/lorem/git/hans-extensions"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PKGS = sorted(os.listdir(os.path.join(ROOT, "packages")))

DANGEROUS_PATTERNS = [
    ("eval()", re.compile(r"\beval\s*\(")),
    ("new Function()", re.compile(r"\bnew\s+Function\s*\(")),
    ("innerHTML=", re.compile(r"\.innerHTML\s*[+]?=")),
    ("outerHTML=", re.compile(r"\.outerHTML\s*=")),
    ("document.write", re.compile(r"\bdocument\.write\s*\(")),
    ("external http script", re.compile(r"<script[^>]+src=['\"]https?://", re.I)),
]

report = []
for slug in PKGS:
    pdir = os.path.join(ROOT, "packages", slug)
    sdir = os.path.join(pdir, "src")
    mpath = os.path.join(sdir, "manifest.base.json")
    if not os.path.exists(mpath):
        report.append({"slug": slug, "status": "PENDING_BUILD"})
        continue
    m = json.load(open(mpath))
    issues = []
    if len(m.get("name", "")) > 45:
        issues.append(f"name > 45 chars ({len(m['name'])})")
    for sz in ("16", "32", "48", "128"):
        ip = os.path.join(sdir, "icons", f"icon-{sz}.png")
        if not os.path.exists(ip) or os.path.getsize(ip) < 100:
            issues.append(f"missing/empty icon-{sz}.png")
    if not os.path.exists(os.path.join(pdir, "STORE.md")):
        issues.append("missing STORE.md")
    if not os.path.exists(os.path.join(pdir, "promo-1280x800.png")):
        issues.append("missing promo-1280x800.png")

    js_files = glob.glob(os.path.join(sdir, "**", "*.js"), recursive=True)
    html_files = glob.glob(os.path.join(sdir, "**", "*.html"), recursive=True)
    for jf in js_files:
        r = subprocess.run(["node", "--check", jf], capture_output=True, text=True)
        if r.returncode != 0:
            issues.append(f"JS syntax error in {os.path.relpath(jf, sdir)}: {r.stderr.strip()[:120]}")
        txt = open(jf, errors="ignore").read()
        for label, rx in DANGEROUS_PATTERNS:
            if rx.search(txt):
                issues.append(f"{label} in {os.path.relpath(jf, sdir)}")
    for hf in html_files:
        txt = open(hf, errors="ignore").read()
        for label, rx in DANGEROUS_PATTERNS:
            if rx.search(txt):
                issues.append(f"{label} in {os.path.relpath(hf, sdir)}")

    # Render popup.html in isolated headless Chrome to verify layout & zero crash
    popup_shot = None
    popup_html = os.path.join(sdir, "popup.html")
    if os.path.exists(popup_html):
        tmp_p = tempfile.mkdtemp(prefix=f"chrome-qa-{slug}-")
        try:
            out_shot = os.path.join(pdir, "qa-popup.png")
            subprocess.run([
                CHROME, "--headless=new", "--disable-gpu", "--no-sandbox",
                f"--user-data-dir={tmp_p}", "--window-size=440,620",
                "--force-device-scale-factor=1", "--hide-scrollbars",
                f"--screenshot={out_shot}", f"file://{popup_html}"
            ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            popup_shot = os.path.getsize(out_shot)
        except Exception as e:
            issues.append(f"popup render failed: {e}")
        finally:
            shutil.rmtree(tmp_p, ignore_errors=True)

    report.append({
        "slug": slug,
        "name": m.get("name"),
        "name_len": len(m.get("name", "")),
        "permissions": m.get("permissions", []),
        "host_permissions": m.get("host_permissions", []),
        "js_files": len(js_files),
        "popup_shot_bytes": popup_shot,
        "issues": issues,
        "status": "PASS" if not issues else "ISSUES",
    })

print(json.dumps(report, indent=2))
