const ext = globalThis.browser ?? globalThis.chrome;

const $ = (id) => document.getElementById(id);

const state = {
  sites: [],
  status: {},
  hudEnabled: true,
  lastPoll: 0,
  refreshing: false,
  currentTab: null
};

let msgTimer = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function showMsg(text, kind = "") {
  const node = $("msg");
  node.className = `msg ${kind}`.trim();
  node.textContent = text;
  clearTimeout(msgTimer);
  if (text) {
    msgTimer = setTimeout(() => {
      node.textContent = "";
    }, 3200);
  }
}

function normalizeUrl(raw) {
  let value = String(raw || "").trim();
  if (!value) throw new Error("Enter a URL or host:port.");
  if (/^:\d+/.test(value)) value = `localhost${value}`;
  if (/^\d+$/.test(value)) value = `localhost:${value}`;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `http://${value}`;
  let u;
  try {
    u = new URL(value);
  } catch {
    throw new Error("That doesn't look like a valid URL.");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http:// and https:// URLs are supported.");
  if (u.username || u.password) throw new Error("URLs with credentials are not allowed.");
  u.hash = "";
  return u;
}

function isCoveredByDefaults(u) {
  const h = u.hostname;
  if (u.protocol === "http:") return h === "localhost" || h === "127.0.0.1";
  if (u.protocol === "https:") return h === "localhost";
  return false;
}

function requestHostIfNeeded(u) {
  if (isCoveredByDefaults(u)) return;
  try {
    const p = ext.permissions.request({ origins: [`${u.protocol}//${u.hostname}/*`] });
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {
    /* permission optional — reachability check still works via no-cors */
  }
}

function sameUrl(a, b) {
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    return (
      ua.origin === ub.origin &&
      ua.pathname.replace(/\/+$/, "") === ub.pathname.replace(/\/+$/, "") &&
      ua.search === ub.search
    );
  } catch {
    return a === b;
  }
}

function displayUrl(url) {
  try {
    const u = new URL(url);
    const path = u.pathname === "/" ? "" : u.pathname;
    const proto = u.protocol === "https:" ? "https://" : "";
    return `${proto}${u.host}${path}${u.search}`;
  } catch {
    return url;
  }
}

function relTime(ts) {
  if (!ts) return "never checked";
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 5) return "checked just now";
  if (s < 60) return `checked ${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `checked ${m}m ago`;
  return `checked ${Math.round(m / 60)}h ago`;
}

function latencyInfo(st) {
  if (!st) return { text: "—", cls: "" };
  if (st.state === "online") {
    const ms = Number(st.ms) || 0;
    const cls = ms < 150 ? "fast" : ms < 800 ? "mid" : "slow";
    return { text: `${ms}ms`, cls };
  }
  return { text: st.error === "timeout" ? "timeout" : "down", cls: "down" };
}

function renderSummary() {
  const total = state.sites.length;
  const online = state.sites.filter((s) => state.status[s.id] && state.status[s.id].state === "online").length;
  const offline = state.sites.filter((s) => state.status[s.id] && state.status[s.id].state === "offline").length;
  $("summary").textContent = total
    ? `${online}/${total} online · ${state.refreshing ? "checking…" : relTime(state.lastPoll)}`
    : "No sites configured";
  document.querySelector(".logo").classList.toggle("warn", offline > 0);
  const refreshBtn = $("refresh");
  refreshBtn.classList.toggle("spinning", state.refreshing);
  refreshBtn.disabled = state.refreshing;
}

function renderList() {
  const items = state.sites.map((site) => {
    const st = state.status[site.id];
    const li = el("li", "site");

    const dot = el("span", `dot ${st ? st.state : "unknown"}`);
    dot.title = st ? (st.state === "online" ? "Online" : "Offline") : "Not checked yet";

    const main = el("button", "site-main");
    main.type = "button";
    main.title = `Open ${site.url}`;
    main.append(el("span", "site-name", site.name), el("span", "site-url", displayUrl(site.url)));
    main.addEventListener("click", () => openSite(site.url));

    const lat = latencyInfo(st);
    const latNode = el("span", `lat ${lat.cls}`.trim(), lat.text);
    if (st && st.code) latNode.title = `HTTP ${st.code}`;

    const openBtn = el("button", "icon-btn sm", "↗");
    openBtn.type = "button";
    openBtn.title = "Open in new tab";
    openBtn.setAttribute("aria-label", `Open ${site.name}`);
    openBtn.addEventListener("click", () => openSite(site.url));

    const rmBtn = el("button", "icon-btn sm danger", "✕");
    rmBtn.type = "button";
    rmBtn.title = "Remove";
    rmBtn.setAttribute("aria-label", `Remove ${site.name}`);
    rmBtn.addEventListener("click", () => removeSite(site.id, site.name));

    li.append(dot, main, latNode, openBtn, rmBtn);
    return li;
  });
  $("list").replaceChildren(...items);
  $("empty").hidden = state.sites.length > 0;
}

function currentTabUrl() {
  const tab = state.currentTab;
  if (!tab || !tab.url) return null;
  try {
    const u = new URL(tab.url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return new URL(`${u.origin}/`);
  } catch {
    return null;
  }
}

function renderQuickAdd() {
  const btn = $("quick-add");
  const u = currentTabUrl();
  if (!u) {
    btn.disabled = true;
    btn.textContent = "Quick-Add Current Tab";
    btn.title = "Open an http(s) page to quick-add it";
    return;
  }
  const exists = state.sites.some((s) => sameUrl(s.url, u.href));
  btn.disabled = exists;
  btn.textContent = exists ? `${u.host} is already monitored` : `+ Quick-Add ${u.host}`;
  btn.title = u.href;
}

function render() {
  renderSummary();
  renderList();
  renderQuickAdd();
  $("hud-toggle").checked = state.hudEnabled;
}

async function send(message) {
  try {
    return await ext.runtime.sendMessage(message);
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
}

async function submitSite(url, name) {
  const res = await send({ type: "dsb:addSite", url, name });
  if (res && res.ok) {
    showMsg(`Added ${res.site.name}`, "ok");
    return true;
  }
  const reason = res && res.reason;
  if (reason === "exists") showMsg("That site is already in your list.", "err");
  else if (reason === "limit") showMsg("Site limit reached (50).", "err");
  else showMsg((res && res.error) || "Could not add site.", "err");
  return false;
}

async function removeSite(id, name) {
  const res = await send({ type: "dsb:removeSite", id });
  if (res && res.ok) showMsg(`Removed ${name}`);
}

function openSite(url) {
  Promise.resolve(ext.tabs.create({ url }))
    .then(() => window.close())
    .catch(() => showMsg("Could not open tab.", "err"));
}

async function refreshAll() {
  if (state.refreshing) return;
  state.refreshing = true;
  renderSummary();
  await send({ type: "dsb:poll" });
  state.refreshing = false;
  renderSummary();
}

function bindEvents() {
  $("add-form").addEventListener("submit", (e) => {
    e.preventDefault();
    let u;
    try {
      u = normalizeUrl($("add-url").value);
    } catch (err) {
      showMsg(err.message, "err");
      return;
    }
    const name = $("add-name").value;
    requestHostIfNeeded(u);
    submitSite(u.href, name).then((ok) => {
      if (ok) {
        $("add-url").value = "";
        $("add-name").value = "";
        $("add-url").focus();
      }
    });
  });

  $("quick-add").addEventListener("click", () => {
    const u = currentTabUrl();
    if (!u) return;
    const tabTitle = state.currentTab && typeof state.currentTab.title === "string" ? state.currentTab.title.trim() : "";
    const name = tabTitle && tabTitle.length <= 40 ? tabTitle : u.host;
    requestHostIfNeeded(u);
    submitSite(u.href, name);
  });

  $("refresh").addEventListener("click", refreshAll);

  $("hud-toggle").addEventListener("change", (e) => {
    state.hudEnabled = e.target.checked;
    Promise.resolve(ext.storage.local.set({ hudEnabled: state.hudEnabled })).catch(() => {});
  });

  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.sites) state.sites = Array.isArray(changes.sites.newValue) ? changes.sites.newValue : [];
    if (changes.status) state.status = changes.status.newValue || {};
    if (changes.lastPoll) state.lastPoll = changes.lastPoll.newValue || 0;
    if (changes.hudEnabled) state.hudEnabled = changes.hudEnabled.newValue !== false;
    render();
  });
}

async function init() {
  bindEvents();

  const [data, tabs] = await Promise.all([
    Promise.resolve(ext.storage.local.get(["sites", "status", "hudEnabled", "lastPoll"])).catch(() => ({})),
    Promise.resolve(ext.tabs.query({ active: true, currentWindow: true })).catch(() => [])
  ]);

  state.sites = Array.isArray(data.sites) ? data.sites : [];
  state.status = data.status && typeof data.status === "object" ? data.status : {};
  state.hudEnabled = data.hudEnabled !== false;
  state.lastPoll = Number(data.lastPoll) || 0;
  state.currentTab = Array.isArray(tabs) && tabs.length ? tabs[0] : null;

  render();

  if (Date.now() - state.lastPoll > 15000 && state.sites.length) {
    refreshAll();
  }

  setInterval(renderSummary, 5000);
}

init();
