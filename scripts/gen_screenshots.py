import os, subprocess, tempfile, shutil

ROOT = "/Users/lorem/git/hans-extensions"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

CARDS = [
    ("clean-copy-llm", "Clean Copy for LLMs", "Copy any webpage as clean Markdown with live token count.",
     "#38bdf8", "#0ea5e9", ["Zero Tracking", "Token Counter", "YAML Frontmatter", "Chrome + Firefox"],
     """<div class="ui-head"><span>Clean Copy for LLMs</span><span class="pill">~1,420 tokens</span></div>
     <div class="ui-code">---<br>title: CoWoS-L Interposer Yields in 2026<br>source: https://www.hans.ee/blog/semis<br>---<br><br>## Key Supply Chain Bottlenecks<br>- HBM4 base-die logic foundry allocation<br>- CoWoS-L silicon bridge bonding capacity<br>- InP optical laser wafer epitaxy...</div>
     <div class="ui-btns"><span class="btn primary">Copy Markdown</span><span class="btn">Copy Selection</span><span class="btn">Download .md</span></div>"""),
    ("ai-chat-exporter", "AI Chat Vault — Markdown Exporter", "Export ChatGPT, Claude, Gemini & Perplexity threads to clean .md & .json.",
     "#a78bfa", "#7c3aed", ["4 AI Platforms", "100% Local", "Preserves Code Blocks", "Zero Paywall"],
     """<div class="ui-head"><span>AI Chat Vault</span><span class="pill">24 turns · 8.4k tokens</span></div>
     <div class="ui-code"># Architecture Review: Local Voice Agent<br><br>**User:** How do we cut STT → LLM → TTS TTFA below 450ms?<br><br>**Assistant:** Stream Silero VAD frames directly into Whisper.cpp,<br>pipe partial transcripts to local llama.cpp Q4_K_M...</div>
     <div class="ui-btns"><span class="btn primary">Export .md</span><span class="btn">Export .json</span><span class="btn">Copy Prompt Log</span></div>"""),
    ("dev-sites-bar", "Dev Sites Status Bar", "Instant localhost, .local & .lab health monitor right in your toolbar.",
     "#34d399", "#059669", ["Live Latency ms", "Custom Services", "Export/Import JSON", "MV3 Zero-Bloat"],
     """<div class="ui-head"><span>Dev Sites Status Bar</span><span class="pill">5 / 5 ONLINE</span></div>
     <div class="ui-list">
       <div class="row"><span class="dot ok"></span><b>llama.cpp Router</b><span class="mono">:30000 · 4ms</span></div>
       <div class="row"><span class="dot ok"></span><b>Next.js Dev</b><span class="mono">localhost:3000 · 2ms</span></div>
       <div class="row"><span class="dot ok"></span><b>Forgejo Git</b><span class="mono">git.lab · 9ms</span></div>
       <div class="row"><span class="dot ok"></span><b>Fleet Brain</b><span class="mono">fleet.lab · 6ms</span></div>
       <div class="row"><span class="dot ok"></span><b>Fiber LLM</b><span class="mono">fiber.llm.lab · 11ms</span></div>
     </div>"""),
    ("clean-url-md", "Clean URL & Markdown Link Copier", "Strip UTM, fbclid, gclid & tracking params and copy clean URLs or [Title](URL).",
     "#fbbf24", "#d97706", ["50+ Trackers Stripped", "1-Click Markdown Link", "Keyboard Shortcut", "No Permissions"],
     """<div class="ui-head"><span>Clean URL & Markdown Copier</span><span class="pill">4 Trackers Stripped</span></div>
     <div class="ui-code"><span class="strike">https://example.com/post?utm_source=x&amp;fbclid=IwAR3...&amp;si=9x2k</span><br><br><b>Cleaned Markdown:</b><br>[Silex Microsystems IPO &amp; Pure-Play MEMS](https://www.hans.ee/blog/silex)</div>
     <div class="ui-btns"><span class="btn primary">Copy [Title](URL)</span><span class="btn">Copy Clean URL</span></div>"""),
    ("substack-md", "Substack & Newsletter to Markdown", "Save any Substack, Ghost, or Beehiiv essay as clean Markdown with frontmatter.",
     "#fb923c", "#ea580c", ["Substack + Ghost + Beehiiv", "Keeps Footnotes & Tables", "Obsidian-Ready", "Free Forever"],
     """<div class="ui-head"><span>Substack → Markdown</span><span class="pill">3,810 words</span></div>
     <div class="ui-code">---<br>author: Hans Kärtner<br>publication: hans.ee<br>date: 2026-12-18<br>---<br><br># Why Physical Compute Bottlenecks Outlast Software Moats<br><br>Every cycle, investors overestimate application lock-in and underestimate...</div>
     <div class="ui-btns"><span class="btn primary">Download .md</span><span class="btn">Copy for Obsidian</span></div>"""),
    ("hf-vram-bar", "Hugging Face VRAM & llama.cpp Bar", "Instant VRAM requirements, MoE offload fit, and ready-to-run llama-server flags on Hugging Face.",
     "#facc15", "#ca8a04", ["Live GGUF & Safetensors", "RTX 3090 / 4090 / Mac Preset", "Copy llama-server CLI", "Zero API Keys"],
     """<div class="ui-head"><span>HF VRAM &amp; llama.cpp Bar</span><span class="pill">FITS 24GB RTX 3090</span></div>
     <div class="ui-list">
       <div class="row"><b>Qwen4-35B-A3B · Q4_K_M</b><span class="mono">21.4 GB / 24 GB (32K Q8_0 KV)</span></div>
       <div class="row"><b>Est. Speed (RTX 3090)</b><span class="mono">~118 tok/s · 99 GPU layers</span></div>
     </div>
     <div class="ui-code">llama-server -hf Qwen/Qwen4-35B-A3B-GGUF:Q4_K_M -c 32768 -fa on -ctk q8_0 -ctv q8_0</div>"""),
    ("table-to-md", "Table to Markdown & CSV Copier", "Turn any HTML, Wikipedia, or SEC filing table into crisp Markdown, CSV, or TSV.",
     "#2dd4bf", "#0d9488", ["Hover Picker", "Markdown / CSV / TSV", "Handles Colspan", "Offline First"],
     """<div class="ui-head"><span>Table to Markdown &amp; CSV</span><span class="pill">3 tables detected</span></div>
     <div class="ui-code">| Ticker | Layer      | Bottleneck Role           | Margin |<br>|--------|------------|---------------------------|--------|<br>| TSM    | Foundry    | N2 / CoWoS-L Packaging    | 54.2%  |<br>| MU     | Memory     | HBM4 12-Hi Stack          | 41.8%  |<br>| COHR   | Photonics  | 1.6T Optical Transceivers | 38.5%  |</div>
     <div class="ui-btns"><span class="btn primary">Copy Markdown</span><span class="btn">Copy CSV</span><span class="btn">Download .csv</span></div>"""),
    ("default-google-account", "Default Google Account Switcher", "Always open Gmail, Drive, Docs, Calendar & Meet with your chosen Google account.",
     "#60a5fa", "#2563eb", ["MV3 declarativeNetRequest", "Per-Service Rules", "Zero Redirect Loops", "Zero Telemetry"],
     """<div class="ui-head"><span>Default Google Account</span><span class="pill">DNR Active · 0ms</span></div>
     <div class="ui-list">
       <div class="row"><b>Gmail &amp; Calendar</b><span class="mono">Account /u/1/ (Work)</span></div>
       <div class="row"><b>Google Drive &amp; Docs</b><span class="mono">Account /u/1/ (Work)</span></div>
       <div class="row"><b>YouTube &amp; Meet</b><span class="mono">Account /u/0/ (Personal)</span></div>
     </div>"""),
]

TMPL = """<!doctype html><html><head><meta charset="utf-8"><style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 1280px; height: 800px; overflow: hidden;
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "SF Pro Display", sans-serif;
  background: radial-gradient(circle at 18% 20%, ACCENT22, transparent 48%),
              radial-gradient(circle at 84% 78%, ACCENT18, transparent 45%),
              #09090b;
  color: #fafafa;
  display: flex; align-items: center; justify-content: space-between;
  padding: 72px 80px; gap: 56px;
}
.left { flex: 1.05; display: flex; flex-direction: column; gap: 22px; }
.badge {
  display: inline-flex; align-items: center; gap: 8px; width: fit-content;
  padding: 7px 14px; border-radius: 999px; font-size: 13px; font-weight: 600; letter-spacing: .04em;
  text-transform: uppercase; color: ACCENT; background: ACCENT14; border: 1px solid ACCENT38;
}
h1 { font-size: 50px; line-height: 1.08; letter-spacing: -0.03em; font-weight: 800; }
p { font-size: 21px; line-height: 1.45; color: #a1a1aa; max-width: 520px; }
.chips { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 8px; }
.chip {
  padding: 8px 14px; border-radius: 10px; font-size: 14px; font-weight: 600;
  background: #18181b; border: 1px solid #27272a; color: #e4e4e7;
}
.foot { margin-top: 20px; font-size: 15px; color: #71717a; font-family: ui-monospace, SFMono-Regular, monospace; }
.foot b { color: #e4e4e7; }
.right {
  flex: 0.95; background: #111114; border: 1px solid #27272a; border-radius: 20px;
  padding: 26px; box-shadow: 0 30px 80px rgba(0,0,0,.65), 0 0 0 1px rgba(255,255,255,.04) inset;
  display: flex; flex-direction: column; gap: 16px;
}
.ui-head {
  display: flex; align-items: center; justify-content: space-between;
  padding-bottom: 14px; border-bottom: 1px solid #27272a; font-size: 16px; font-weight: 700;
}
.pill {
  font-size: 12px; font-weight: 700; padding: 4px 10px; border-radius: 999px;
  background: ACCENT20; color: ACCENT; border: 1px solid ACCENT44;
  font-family: ui-monospace, SFMono-Regular, monospace;
}
.ui-code {
  background: #09090b; border: 1px solid #27272a; border-radius: 12px; padding: 16px;
  font-family: ui-monospace, SFMono-Regular, monospace; font-size: 13.5px; line-height: 1.6;
  color: #d4d4d8; white-space: pre-wrap;
}
.strike { color: #71717a; text-decoration: line-through; }
.ui-list { display: flex; flex-direction: column; gap: 10px; }
.row {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  background: #09090b; border: 1px solid #27272a; border-radius: 10px; padding: 12px 14px;
  font-size: 14px;
}
.dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; margin-right: 8px; }
.dot.ok { background: #34d399; box-shadow: 0 0 8px #34d399; }
.mono { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12.5px; color: #a1a1aa; }
.ui-btns { display: flex; gap: 10px; margin-top: 4px; }
.btn {
  padding: 10px 14px; border-radius: 10px; font-size: 13px; font-weight: 600;
  background: #18181b; border: 1px solid #3f3f46; color: #e4e4e7;
}
.btn.primary { background: ACCENT; border-color: ACCENT; color: #09090b; }
</style></head><body>
  <div class="left">
    <div class="badge">Open-Source · Zero Tracking · MV3</div>
    <h1>TITLE</h1>
    <p>DESC</p>
    <div class="chips">CHIPS</div>
    <div class="foot">Built by <b>hans.ee/extensions</b> · Chrome &amp; Firefox</div>
  </div>
  <div class="right">MOCKUP</div>
</body></html>"""

tmp_profile = tempfile.mkdtemp(prefix="chrome-ext-shots-")
try:
    for slug, title, desc, accent, accent2, chips, mockup in CARDS:
        html = (TMPL
                .replace("ACCENT", accent)
                .replace("TITLE", title)
                .replace("DESC", desc)
                .replace("CHIPS", "".join(f'<span class="chip">{c}</span>' for c in chips))
                .replace("MOCKUP", mockup))
        hpath = os.path.join(tmp_profile, f"{slug}.html")
        out = os.path.join(ROOT, "packages", slug, "promo-1280x800.png")
        os.makedirs(os.path.dirname(out), exist_ok=True)
        open(hpath, "w").write(html)
        subprocess.run([
            CHROME, "--headless=new", "--disable-gpu", "--no-sandbox",
            f"--user-data-dir={tmp_profile}/p-{slug}",
            "--window-size=1280,800", "--force-device-scale-factor=1",
            "--hide-scrollbars", f"--screenshot={out}", f"file://{hpath}"
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        print("SHOT:", out, os.path.getsize(out), "bytes")
finally:
    shutil.rmtree(tmp_profile, ignore_errors=True)
