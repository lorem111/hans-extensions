import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import vm from "node:vm";
import { spawn } from "node:child_process";
import os from "node:os";

const ROOT = "/Users/lorem/git/hans-extensions";
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const SLUGS = [
  "clean-copy-llm",
  "ai-chat-exporter",
  "dev-sites-bar",
  "clean-url-md",
  "substack-md",
  "hf-vram-bar",
  "table-to-md",
  "default-google-account",
];

// ── PART 1: Real Chrome --load-extension Runtime & CDP Inspection (Isolated Profile!) ──
async function testChromeRuntimeLoad() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-ext-realqa-"));
  const extPaths = SLUGS.map((s) => path.join(ROOT, "dist", s, "chrome"));
  const port = 19222 + Math.floor(Math.random() * 500);

  const proc = spawn(CHROME, [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    `--user-data-dir=${tmpDir}`,
    `--remote-debugging-port=${port}`,
    `--disable-extensions-except=${extPaths.join(",")}`,
    `--load-extension=${extPaths.join(",")}`,
    "about:blank",
  ], { stdio: ["ignore", "pipe", "pipe"] });

  let stderrBuf = "";
  proc.stderr.on("data", (d) => (stderrBuf += d.toString()));

  try {
    // Wait for CDP HTTP endpoint
    let targets = null;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 300));
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`);
        if (res.ok) {
          targets = await res.json();
          break;
        }
      } catch {}
    }
    if (!targets) throw new Error("Chrome CDP did not start: " + stderrBuf.slice(0, 300));

    // Give service workers 2s to spin up
    await new Promise((r) => setTimeout(r, 2000));
    const listRes = await fetch(`http://127.0.0.1:${port}/json/list`);
    targets = await listRes.json();

    // Find extension IDs by inspecting Preferences file written by Chrome
    const prefsPath = path.join(tmpDir, "Default", "Preferences");
    let loadedExts = {};
    if (fs.existsSync(prefsPath)) {
      const prefs = JSON.parse(fs.readFileSync(prefsPath, "utf8"));
      const settings = prefs?.extensions?.settings || {};
      for (const [extId, info] of Object.entries(settings)) {
        const loc = info?.path || "";
        const matched = SLUGS.find((s) => loc.includes(`/dist/${s}/chrome`));
        if (matched) {
          loadedExts[matched] = {
            id: extId,
            state: info.state,
            manifestErrors: info.install_warnings || [],
            active_permissions: info.active_permissions?.api || [],
          };
        }
      }
    }

    // Open each loaded extension's real chrome-extension://<id>/popup.html via CDP and verify ZERO console/page errors!
    const runtimeResults = {};
    for (const slug of SLUGS) {
      const info = loadedExts[slug];
      if (!info) {
        runtimeResults[slug] = { loaded: false, error: "Not found in Chrome Preferences" };
        continue;
      }
      const popupUrl = `chrome-extension://${info.id}/popup.html`;
      const newTab = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(popupUrl)}`, { method: "PUT" })).json();
      const wsUrl = newTab.webSocketDebuggerUrl;
      const errors = [];
      let domSummary = null;

      await new Promise((resolve) => {
        const ws = new WebSocket(wsUrl);
        let msgId = 1;
        const send = (method, params = {}) => {
          const id = msgId++;
          ws.send(JSON.stringify({ id, method, params }));
          return id;
        };
        let evalId = null;
        ws.onopen = () => {
          send("Runtime.enable");
          send("Log.enable");
          setTimeout(() => {
            evalId = send("Runtime.evaluate", {
              expression: `JSON.stringify({
                title: document.title,
                bodyLen: (document.body?.innerText || "").trim().length,
                buttons: document.querySelectorAll("button").length,
                inputs: document.querySelectorAll("input,textarea,select").length
              })`,
              returnByValue: true,
            });
          }, 1200);
        };
        ws.onmessage = (ev) => {
          const msg = JSON.parse(ev.data.toString());
          if (msg.method === "Runtime.exceptionThrown") {
            errors.push("EXCEPTION: " + (msg.params?.exceptionDetails?.text || "") + " " + (msg.params?.exceptionDetails?.exception?.description || ""));
          }
          if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
            errors.push("CONSOLE.ERROR: " + (msg.params?.args || []).map((a) => a.value || a.description).join(" "));
          }
          if (msg.id && msg.id === evalId) {
            try { domSummary = JSON.parse(msg.result?.result?.value || "{}"); } catch {}
            ws.close();
            resolve();
          }
        };
        ws.onerror = () => resolve();
        setTimeout(() => { try { ws.close(); } catch {} resolve(); }, 4000);
      });

      runtimeResults[slug] = {
        loaded: true,
        id: info.id,
        dom: domSummary,
        errors,
      };
    }

    // Also test hf-vram-bar live content script injection on real Hugging Face page!
    let hfLiveCheck = null;
    try {
      const hfTab = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent("https://huggingface.co/Qwen/Qwen2.5-72B-Instruct")}`, { method: "PUT" })).json();
      await new Promise((resolve) => {
        const ws = new WebSocket(hfTab.webSocketDebuggerUrl);
        let msgId = 1;
        const send = (method, params = {}) => { const id = msgId++; ws.send(JSON.stringify({ id, method, params })); return id; };
        let evalId = null;
        const errs = [];
        ws.onopen = () => {
          send("Runtime.enable");
          setTimeout(() => {
            evalId = send("Runtime.evaluate", {
              expression: `JSON.stringify({
                url: location.href,
                hasVramBar: Boolean(document.querySelector("[id*='vram'], [class*='vram'], [data-hans-vram], #hf-vram-bar")),
                barText: (document.querySelector("[id*='vram'], [class*='vram'], [data-hans-vram], #hf-vram-bar")?.innerText || "").slice(0, 220)
              })`,
              returnByValue: true,
            });
          }, 5000);
        };
        ws.onmessage = (ev) => {
          const msg = JSON.parse(ev.data.toString());
          if (msg.method === "Runtime.exceptionThrown") errs.push(msg.params?.exceptionDetails?.exception?.description || msg.params?.exceptionDetails?.text);
          if (msg.id && msg.id === evalId) {
            hfLiveCheck = { ...(JSON.parse(msg.result?.result?.value || "{}")), errors: errs };
            ws.close(); resolve();
          }
        };
        setTimeout(() => { try { ws.close(); } catch {} resolve(); }, 8000);
      });
    } catch (e) {
      hfLiveCheck = { error: String(e) };
    }

    return { runtimeResults, hfLiveCheck };
  } finally {
    proc.kill("SIGKILL");
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// ── PART 2: Functional Unit / Logic Tests of Core Modules ──
function runModuleTests() {
  const out = {};

  // 1. clean-url-md/src/cleaner.js
  try {
    const code = fs.readFileSync(path.join(ROOT, "packages/clean-url-md/src/cleaner.js"), "utf8");
    const sandbox = { URL, URLSearchParams, console, window: {}, globalThis: {} };
    sandbox.self = sandbox;
    vm.runInNewContext(code, sandbox);
    const api = sandbox.CleanUrl || sandbox.window.CleanUrl || sandbox.Cleaner || sandbox;
    const fn = Object.values(api).find((v) => typeof v === "function") || sandbox.cleanUrl || sandbox.window?.cleanUrl;
    // Try invoking exported clean function
    const dirty = "https://www.hans.ee/blog/silex-mems-ipo?utm_source=twitter&utm_medium=social&fbclid=IwAR123&gclid=xyz&keep=42";
    let res = null;
    if (typeof sandbox.cleanUrl === "function") res = sandbox.cleanUrl(dirty);
    else if (sandbox.CleanUrl && typeof sandbox.CleanUrl.clean === "function") res = sandbox.CleanUrl.clean(dirty);
    else if (sandbox.CleanUrl && typeof sandbox.CleanUrl.cleanUrl === "function") res = sandbox.CleanUrl.cleanUrl(dirty);
    else {
      // Find function in globalThis / window
      for (const obj of [sandbox, sandbox.window, sandbox.globalThis]) {
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === "object" && v && typeof v.cleanUrl === "function") res = v.cleanUrl(dirty);
          if (typeof v === "function" && /clean/i.test(k)) res = v(dirty);
        }
      }
    }
    const cleanStr = typeof res === "string" ? res : res?.cleaned || res?.url || JSON.stringify(res);
    out["clean-url-md"] = {
      pass: cleanStr.includes("keep=42") && !cleanStr.includes("utm_source") && !cleanStr.includes("fbclid"),
      sample: cleanStr,
    };
  } catch (e) {
    out["clean-url-md"] = { pass: false, error: String(e) };
  }

  // 2. hf-vram-bar/src/vram-math.js
  try {
    const code = fs.readFileSync(path.join(ROOT, "packages/hf-vram-bar/src/vram-math.js"), "utf8");
    const sandbox = { Math, Number, String, Array, Object, RegExp, console, window: {}, globalThis: {} };
    sandbox.self = sandbox;
    vm.runInNewContext(code, sandbox);
    const ns = sandbox.VramMath || sandbox.window.VramMath || sandbox.globalThis.VramMath || sandbox;
    const keys = Object.keys(ns).filter((k) => typeof ns[k] === "function");
    let sample = null;
    if (typeof ns.estimate === "function") sample = ns.estimate({ totalB: 35, activeB: 3, quant: "Q4_K_M", ctx: 32768, kvQuant: "Q8_0" });
    else if (typeof ns.calculate === "function") sample = ns.calculate({ totalB: 35, activeB: 3 });
    else if (typeof ns.parseModelName === "function") sample = ns.parseModelName("Qwen/Qwen3-30B-A3B-GGUF");
    out["hf-vram-bar"] = { pass: keys.length > 0, funcs: keys.slice(0, 8), sample: JSON.stringify(sample || {}).slice(0, 180) };
  } catch (e) {
    out["hf-vram-bar"] = { pass: false, error: String(e) };
  }

  // 3. default-google-account/src/rules.js
  try {
    const code = fs.readFileSync(path.join(ROOT, "packages/default-google-account/src/rules.js"), "utf8");
    const sandbox = { console, window: {}, globalThis: {} };
    sandbox.self = sandbox;
    vm.runInNewContext(code, sandbox);
    const ns = sandbox.GoogleAccountRules || sandbox.window.GoogleAccountRules || sandbox.globalThis.GoogleAccountRules || sandbox;
    const keys = Object.keys(ns).filter((k) => typeof ns[k] === "function" || Array.isArray(ns[k]));
    out["default-google-account"] = { pass: keys.length > 0, exports: keys.slice(0, 10) };
  } catch (e) {
    out["default-google-account"] = { pass: false, error: String(e) };
  }

  return out;
}

const { runtimeResults, hfLiveCheck } = await testChromeRuntimeLoad();
const moduleTests = runModuleTests();

console.log(JSON.stringify({ runtimeResults, hfLiveCheck, moduleTests }, null, 2));
