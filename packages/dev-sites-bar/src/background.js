const ext = globalThis.browser ?? globalThis.chrome;

const ALARM_NAME = "dsb-poll";
const TIMEOUT_MS = 4000;
const MAX_SITES = 50;
const MAX_URL_LENGTH = 2048;

const PRESETS = [
  { url: "http://localhost:3000/", name: "App :3000" },
  { url: "http://localhost:5173/", name: "Vite :5173" },
  { url: "http://localhost:8080/", name: "Server :8080" }
];

function makeId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function now() {
  return globalThis.performance && typeof globalThis.performance.now === "function"
    ? globalThis.performance.now()
    : Date.now();
}

function parseSiteUrl(raw) {
  if (typeof raw !== "string") throw new Error("Invalid URL");
  const value = raw.trim();
  if (!value || value.length > MAX_URL_LENGTH) throw new Error("Invalid URL");
  const u = new URL(value);
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http(s) URLs are supported");
  if (u.username || u.password) throw new Error("URLs with credentials are not allowed");
  u.hash = "";
  return u;
}

function sameUrl(a, b) {
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    const pa = ua.pathname.replace(/\/+$/, "");
    const pb = ub.pathname.replace(/\/+$/, "");
    return ua.origin === ub.origin && pa === pb && ua.search === ub.search;
  } catch {
    return a === b;
  }
}

async function ensureDefaults() {
  const data = await ext.storage.local.get(["sites", "hudEnabled", "hudCollapsed", "status"]);
  const patch = {};
  if (!Array.isArray(data.sites)) {
    patch.sites = PRESETS.map((p) => ({ id: makeId(), url: p.url, name: p.name }));
  }
  if (typeof data.hudEnabled !== "boolean") patch.hudEnabled = true;
  if (typeof data.hudCollapsed !== "boolean") patch.hudCollapsed = true;
  if (!data.status || typeof data.status !== "object") patch.status = {};
  if (Object.keys(patch).length) await ext.storage.local.set(patch);
}

async function ensureAlarm() {
  try {
    const existing = await ext.alarms.get(ALARM_NAME);
    if (!existing) {
      await ext.alarms.create(ALARM_NAME, { delayInMinutes: 1, periodInMinutes: 1 });
    }
  } catch {
    /* alarms unavailable — instant polls still work */
  }
}

async function checkSite(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = now();
  try {
    const res = await fetch(url, {
      method: "HEAD",
      mode: "no-cors",
      cache: "no-store",
      credentials: "omit",
      redirect: "follow",
      signal: controller.signal
    });
    const ms = Math.max(0, Math.round(now() - started));
    const code = res && res.type !== "opaque" && typeof res.status === "number" && res.status > 0 ? res.status : null;
    return { state: "online", ms, code, error: null };
  } catch (err) {
    const timedOut = err && err.name === "AbortError";
    return { state: "offline", ms: null, code: null, error: timedOut ? "timeout" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

function updateBadge(sites, status) {
  try {
    const offline = sites.filter((s) => status[s.id] && status[s.id].state === "offline").length;
    const text = offline > 0 ? String(offline) : "";
    Promise.resolve(ext.action.setBadgeText({ text })).catch(() => {});
    if (offline > 0) {
      Promise.resolve(ext.action.setBadgeBackgroundColor({ color: "#EF4444" })).catch(() => {});
    }
    const title = sites.length
      ? `Dev Sites Status Bar — ${sites.length - offline}/${sites.length} online`
      : "Dev Sites Status Bar";
    Promise.resolve(ext.action.setTitle({ title })).catch(() => {});
  } catch {
    /* badge is cosmetic */
  }
}

let inflight = null;

function pollAll() {
  if (inflight) return inflight;
  inflight = (async () => {
    const { sites = [] } = await ext.storage.local.get("sites");
    const list = Array.isArray(sites) ? sites : [];
    const entries = await Promise.all(
      list.map(async (site) => {
        const result = await checkSite(site.url);
        return [site.id, { ...result, checkedAt: Date.now() }];
      })
    );
    const status = Object.fromEntries(entries);
    await ext.storage.local.set({ status, lastPoll: Date.now() });
    updateBadge(list, status);
    return status;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

async function pollOne(id) {
  const { sites = [] } = await ext.storage.local.get("sites");
  const site = (Array.isArray(sites) ? sites : []).find((s) => s.id === id);
  if (!site) return null;
  const result = { ...(await checkSite(site.url)), checkedAt: Date.now() };
  const fresh = await ext.storage.local.get(["status", "sites"]);
  const status = { ...(fresh.status || {}) };
  status[id] = result;
  await ext.storage.local.set({ status });
  updateBadge(Array.isArray(fresh.sites) ? fresh.sites : [], status);
  return result;
}

async function addSite(msg) {
  let u;
  try {
    u = parseSiteUrl(msg.url);
  } catch (err) {
    return { ok: false, reason: "invalid", error: err.message };
  }
  const { sites = [] } = await ext.storage.local.get("sites");
  const list = Array.isArray(sites) ? sites.slice() : [];
  if (list.some((s) => sameUrl(s.url, u.href))) {
    return { ok: false, reason: "exists" };
  }
  if (list.length >= MAX_SITES) {
    return { ok: false, reason: "limit" };
  }
  const rawName = typeof msg.name === "string" ? msg.name.trim().slice(0, 60) : "";
  const site = { id: makeId(), url: u.href, name: rawName || u.host };
  list.push(site);
  await ext.storage.local.set({ sites: list });
  pollOne(site.id).catch(() => {});
  return { ok: true, site };
}

async function removeSite(id) {
  if (typeof id !== "string") return { ok: false };
  const { sites = [], status = {} } = await ext.storage.local.get(["sites", "status"]);
  const list = (Array.isArray(sites) ? sites : []).filter((s) => s.id !== id);
  const nextStatus = { ...status };
  delete nextStatus[id];
  await ext.storage.local.set({ sites: list, status: nextStatus });
  updateBadge(list, nextStatus);
  return { ok: true };
}

const handlers = {
  "dsb:poll": () => pollAll().then((status) => ({ ok: true, status })),
  "dsb:pollOne": (msg) => pollOne(msg.id).then((result) => ({ ok: true, result })),
  "dsb:addSite": (msg) => addSite(msg),
  "dsb:removeSite": (msg) => removeSite(msg.id)
};

const CONTENT_ALLOWED = new Set(["dsb:poll"]);

ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== "string") return false;
  if (!sender || sender.id !== ext.runtime.id) return false;
  if (sender.tab && !CONTENT_ALLOWED.has(msg.type)) return false;
  const handler = handlers[msg.type];
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(msg))
    .then(
      (res) => sendResponse(res),
      (err) => sendResponse({ ok: false, error: String((err && err.message) || err) })
    );
  return true;
});

ext.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === ALARM_NAME) {
    pollAll().catch(() => {});
  }
});

ext.runtime.onInstalled.addListener(() => {
  ensureDefaults()
    .then(ensureAlarm)
    .then(() => pollAll())
    .catch(() => {});
});

if (ext.runtime.onStartup) {
  ext.runtime.onStartup.addListener(() => {
    ensureAlarm()
      .then(() => pollAll())
      .catch(() => {});
  });
}

ensureAlarm();
