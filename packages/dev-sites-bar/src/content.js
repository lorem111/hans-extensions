(() => {
  if (window.top !== window) return;
  if (document.getElementById("dsb-hud-root")) return;

  const ext = globalThis.browser ?? globalThis.chrome;
  if (!ext || !ext.storage) return;

  const state = {
    sites: [],
    status: {},
    enabled: true,
    collapsed: true,
    dismissed: false,
    refreshing: false
  };

  const root = document.createElement("div");
  root.id = "dsb-hud-root";
  root.hidden = true;
  root.setAttribute("aria-label", "Dev Sites status");

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function stateOf(site) {
    const st = state.status[site.id];
    return st ? st.state : "unknown";
  }

  function isCurrent(site) {
    try {
      return new URL(site.url).origin === location.origin;
    } catch {
      return false;
    }
  }

  function latencyText(site) {
    const st = state.status[site.id];
    if (!st) return "—";
    if (st.state === "online") return `${st.ms}ms`;
    return st.error === "timeout" ? "timeout" : "down";
  }

  async function refresh() {
    if (state.refreshing) return;
    state.refreshing = true;
    render();
    try {
      await ext.runtime.sendMessage({ type: "dsb:poll" });
    } catch {
      /* extension reloaded or unavailable */
    }
    state.refreshing = false;
    render();
  }

  function setCollapsed(value) {
    state.collapsed = value;
    render();
    try {
      Promise.resolve(ext.storage.local.set({ hudCollapsed: value })).catch(() => {});
    } catch {
      /* ignore */
    }
  }

  function render() {
    if (!state.enabled || state.dismissed || state.sites.length === 0) {
      root.hidden = true;
      root.replaceChildren();
      return;
    }
    root.hidden = false;

    const total = state.sites.length;
    const online = state.sites.filter((s) => stateOf(s) === "online").length;
    const anyOffline = state.sites.some((s) => stateOf(s) === "offline");

    const nodes = [];

    if (!state.collapsed) {
      const panel = el("div", "dsb-panel");
      const head = el("div", "dsb-head");
      head.append(el("span", "dsb-title", "Dev Sites"), el("span", "dsb-meta", `${online}/${total} up`));
      panel.append(head);

      const list = el("div", "dsb-list");
      for (const site of state.sites) {
        const row = el("a", `dsb-row${isCurrent(site) ? " dsb-current" : ""}`);
        row.href = site.url;
        row.rel = "noopener";
        row.title = site.url;
        const s = stateOf(site);
        row.append(
          el("span", `dsb-dot dsb-${s}`),
          el("span", "dsb-name", site.name),
          el("span", `dsb-ms dsb-ms-${s}`, latencyText(site))
        );
        list.append(row);
      }
      panel.append(list);
      nodes.push(panel);
    }

    const bar = el("div", `dsb-bar${anyOffline ? " dsb-has-offline" : ""}`);

    const toggle = el("button", "dsb-toggle");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", String(!state.collapsed));
    toggle.title = state.collapsed ? "Expand dev sites" : "Collapse dev sites";
    const dots = el("span", "dsb-dots");
    for (const site of state.sites.slice(0, 8)) {
      dots.append(el("span", `dsb-dot dsb-sm dsb-${stateOf(site)}`));
    }
    toggle.append(dots, el("span", "dsb-count", `${online}/${total}`));
    toggle.addEventListener("click", () => setCollapsed(!state.collapsed));

    const refreshBtn = el("button", `dsb-ic${state.refreshing ? " dsb-spin" : ""}`, "↻");
    refreshBtn.type = "button";
    refreshBtn.title = "Refresh all";
    refreshBtn.setAttribute("aria-label", "Refresh all");
    refreshBtn.addEventListener("click", refresh);

    const closeBtn = el("button", "dsb-ic", "✕");
    closeBtn.type = "button";
    closeBtn.title = "Hide on this page";
    closeBtn.setAttribute("aria-label", "Hide on this page");
    closeBtn.addEventListener("click", () => {
      state.dismissed = true;
      render();
    });

    bar.append(toggle, refreshBtn, closeBtn);
    nodes.push(bar);

    root.replaceChildren(...nodes);
  }

  function apply(data) {
    if (Array.isArray(data.sites)) state.sites = data.sites;
    if (data.status && typeof data.status === "object") state.status = data.status;
    if (typeof data.hudEnabled === "boolean") state.enabled = data.hudEnabled;
    if (typeof data.hudCollapsed === "boolean") state.collapsed = data.hudCollapsed;
  }

  function mount() {
    if (!root.isConnected) document.documentElement.appendChild(root);
  }

  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const patch = {};
    for (const key of ["sites", "status", "hudEnabled", "hudCollapsed"]) {
      if (changes[key]) patch[key] = changes[key].newValue;
    }
    if (Object.keys(patch).length === 0) return;
    if (changes.hudEnabled && changes.hudEnabled.newValue === true) state.dismissed = false;
    apply(patch);
    mount();
    render();
  });

  Promise.resolve(ext.storage.local.get(["sites", "status", "hudEnabled", "hudCollapsed"]))
    .then((data) => {
      apply(data || {});
      mount();
      render();
    })
    .catch(() => {});
})();
