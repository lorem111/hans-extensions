/*
 * HF VRAM Bar — content script for huggingface.co model pages.
 * Same-origin reads only (/api/models/<repo>, /<repo>/raw/main/config.json).
 */
(() => {
  'use strict';
  const ext = globalThis.browser ?? globalThis.chrome;
  const M = globalThis.HFVRAM;
  if (!M || globalThis.__hfvbLoaded) return;
  globalThis.__hfvbLoaded = true;
  const { el } = M;

  const SETTINGS_KEY = 'hfvb:settings';
  const OV_PREFIX = 'hfvb:ov:';
  const DEFAULTS = { ctx: 32768, kvType: 'f16', quant: 'Q4_K_M', collapsed: false };
  const RESERVED = new Set([
    'models', 'datasets', 'spaces', 'docs', 'blog', 'settings', 'organizations', 'collections',
    'papers', 'login', 'join', 'pricing', 'enterprise', 'chat', 'tasks', 'learn', 'posts', 'api',
    'new', 'new-space', 'new-dataset', 'notifications', 'inference-endpoints', 'search', 'privacy',
    'terms-of-service', 'huggingchat', 'hub', 'changelog', 'mcp', 'welcome', 'oauth', 'billing',
    'inference', 'storage', 'support', 'brand', 'careers', 'leaderboard', 'subscribe', 'pro'
  ]);

  let S = null;
  let ui = null;
  let lastPath = null;
  let gen = 0;
  let ovTimer = 0;

  const store = {
    async get(key, fallback) {
      try { const r = await ext.storage.local.get(key); return r?.[key] ?? fallback; } catch { return fallback; }
    },
    async set(key, val) { try { await ext.storage.local.set({ [key]: val }); } catch { /* ignore */ } },
    async remove(key) { try { await ext.storage.local.remove(key); } catch { /* ignore */ } }
  };

  function repoFromPath(p) {
    const seg = p.split('/').filter(Boolean);
    if (seg.length !== 2) return null;
    if (RESERVED.has(seg[0].toLowerCase())) return null;
    if (!/^[\w.-]+$/.test(seg[0]) || !/^[\w.-]+$/.test(seg[1])) return null;
    return seg.join('/');
  }

  async function fetchJSON(path) {
    try {
      const r = await fetch(location.origin + path, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!r.ok) return null;
      return await r.json();
    } catch { return null; }
  }

  function findAnchor() {
    return document.querySelector('.model-card-content') ||
      document.querySelector('[class*="model-card-content"]') ||
      document.querySelector('main section .prose');
  }

  function waitFor(fn, timeout) {
    return new Promise((resolve) => {
      const hit = fn();
      if (hit) return resolve(hit);
      const obs = new MutationObserver(() => {
        const n = fn();
        if (n) { obs.disconnect(); clearTimeout(t); resolve(n); }
      });
      const t = setTimeout(() => { obs.disconnect(); resolve(null); }, timeout);
      obs.observe(document.documentElement, { childList: true, subtree: true });
    });
  }

  function detectFromPage(repo) {
    let p = M.parseParams(repo.split('/')[1]);
    if (p) return { ...p, source: 'model name' };
    p = M.parseParams(document.title.split('·')[0]);
    if (p) return { ...p, source: 'page title' };
    const txt = document.body ? document.body.innerText || '' : '';
    const m = /Model size[\s:]*([\d.]+)\s*([MBT])\s*params/i.exec(txt);
    if (m) {
      p = M.parseParams(m[1] + m[2]);
      if (p) return { ...p, source: 'metadata badge' };
    }
    return { total: null, active: null, source: 'none' };
  }

  async function loadArch(repo, api) {
    const tryRepo = async (r) =>
      r && /^[\w.-]+\/[\w.-]+$/.test(r) ? M.archFromConfig(await fetchJSON(`/${r}/raw/main/config.json`)) : null;
    let a = await tryRepo(repo);
    if (a) return a;
    let base = api?.cardData?.base_model;
    if (Array.isArray(base)) base = base[0];
    if (typeof base === 'string') {
      a = await tryRepo(base);
      if (a) { a.source = 'base config.json'; return a; }
    }
    return null;
  }

  function eff() {
    const total = S.override?.total > 0 ? S.override.total : S.det.total;
    const active = S.override?.active > 0 ? S.override.active : S.det.active;
    const arch = S.arch || (total > 0 ? M.estimateArch(total) : null);
    return { total, active, arch };
  }

  function setSetting(k, v) {
    if (!S) return;
    S.settings = { ...S.settings, [k]: v };
    update(false);
    store.set(SETTINGS_KEY, S.settings);
  }

  function onParamInput() {
    if (!S || !ui) return;
    const t = parseFloat(ui.totalIn.value);
    const a = parseFloat(ui.activeIn.value);
    const ov = {};
    if (t > 0 && Math.abs(t - (S.det.total || 0)) > 0.005) ov.total = t;
    if (a > 0 && Math.abs(a - (S.det.active || 0)) > 0.005) ov.active = a;
    S.override = Object.keys(ov).length ? ov : null;
    update(false);
    const key = OV_PREFIX + S.repo;
    const val = S.override;
    clearTimeout(ovTimer);
    ovTimer = setTimeout(() => (val ? store.set(key, val) : store.remove(key)), 400);
  }

  function resetOverride() {
    if (!S) return;
    S.override = null;
    store.remove(OV_PREFIX + S.repo);
    update(true);
  }

  async function copyText(text, btn) {
    if (!text) return;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      const ta = el('textarea', { attrs: { readonly: true, 'aria-hidden': 'true' } });
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    btn.textContent = ok ? 'Copied ✓' : 'Copy failed';
    btn.classList.toggle('is-done', ok);
    setTimeout(() => { btn.textContent = 'Copy'; btn.classList.remove('is-done'); }, 1600);
  }

  function buildUI() {
    const chip = el('span', { class: 'hfvb-chip' });
    const summary = el('span', { class: 'hfvb-sum' });
    const head = el('button', {
      class: 'hfvb-head',
      attrs: { type: 'button', 'aria-expanded': 'true', title: 'Toggle VRAM bar' },
      on: { click: () => setSetting('collapsed', !S?.settings.collapsed) }
    },
      el('span', { class: 'hfvb-logo', attrs: { 'aria-hidden': 'true' } }),
      el('span', { class: 'hfvb-title', text: 'VRAM' }),
      chip,
      summary,
      el('span', { class: 'hfvb-chev', attrs: { 'aria-hidden': 'true' }, text: '▾' })
    );

    const numAttrs = (label, ph) => ({ type: 'number', min: '0.01', step: '0.1', inputmode: 'decimal', 'aria-label': label, placeholder: ph });
    const totalIn = el('input', { class: 'hfvb-in', attrs: numAttrs('Total parameters in billions', 'e.g. 27'), on: { input: onParamInput } });
    const activeIn = el('input', { class: 'hfvb-in', attrs: numAttrs('Active MoE parameters in billions', 'MoE'), on: { input: onParamInput } });
    const srcTag = el('span', { class: 'hfvb-src' });
    const resetBtn = el('button', { class: 'hfvb-linkbtn', text: 'reset', attrs: { type: 'button', hidden: true }, on: { click: resetOverride } });

    const ctxSeg = M.seg(M.CONTEXTS.map((c) => ({ value: c.v, label: c.label })), (v) => setSetting('ctx', v), 'Context length');
    const kvSeg = M.seg([{ value: 'f16', label: 'FP16' }, { value: 'q8_0', label: 'Q8_0' }], (v) => setSetting('kvType', v), 'KV cache type');

    const controls = el('div', { class: 'hfvb-controls' },
      el('label', { class: 'hfvb-field' }, el('span', { class: 'hfvb-lbl', text: 'Params B' }), totalIn),
      el('label', { class: 'hfvb-field' }, el('span', { class: 'hfvb-lbl', text: 'Active B' }), activeIn),
      el('span', { class: 'hfvb-srcwrap' }, srcTag, resetBtn),
      el('div', { class: 'hfvb-field' }, el('span', { class: 'hfvb-lbl', text: 'Context' }), ctxSeg.node),
      el('div', { class: 'hfvb-field' }, el('span', { class: 'hfvb-lbl', text: 'KV cache' }), kvSeg.node)
    );

    const archLine = el('div', { class: 'hfvb-arch' });
    const tableWrap = el('div', { class: 'hfvb-tablewrap' });
    const moeNote = el('div', { class: 'hfvb-note', attrs: { hidden: true } });
    const gpuLabel = el('div', { class: 'hfvb-label' });
    const gpuWrap = el('div');
    const cmdCode = el('code', { class: 'hfvb-cmd-code' });
    const copyBtn = el('button', { class: 'hfvb-btn', text: 'Copy', attrs: { type: 'button' }, on: { click: () => copyText(cmdCode.textContent, copyBtn) } });

    const body = el('div', { class: 'hfvb-body' },
      controls,
      archLine,
      tableWrap,
      moeNote,
      gpuLabel,
      gpuWrap,
      el('div', { class: 'hfvb-label', text: 'llama-server' }),
      el('div', { class: 'hfvb-cmd' }, cmdCode, copyBtn),
      el('div', { class: 'hfvb-foot' },
        el('span', { text: `Weights + KV + ${M.OVERHEAD_GB} GB CUDA overhead · Mac ≈75% unified memory` }),
        el('a', {
          class: 'hfvb-full',
          text: 'Full Multi-GPU Calculator → hans.ee/tools/vram',
          attrs: { href: 'https://www.hans.ee/tools/vram', target: '_blank', rel: 'noopener noreferrer' }
        })
      )
    );

    const root = el('section', { attrs: { id: 'hfvb-root', 'aria-label': 'VRAM calculator' } }, head, body);
    return { root, head, chip, summary, totalIn, activeIn, srcTag, resetBtn, ctxSeg, kvSeg, archLine, tableWrap, moeNote, gpuLabel, gpuWrap, cmdCode };
  }

  function update(syncInputs = true) {
    if (!ui || !S) return;
    const { total, active, arch } = eff();
    const st = S.settings;

    if (syncInputs) {
      ui.totalIn.value = total > 0 ? String(M.round2(total)) : '';
      ui.activeIn.value = active > 0 ? String(M.round2(active)) : '';
    }
    ui.ctxSeg.set(st.ctx);
    ui.kvSeg.set(st.kvType);
    ui.resetBtn.hidden = !S.override;
    ui.srcTag.textContent = S.override ? 'manual' : S.det.source !== 'none' ? S.det.source : 'enter size';
    ui.srcTag.classList.toggle('is-manual', !!S.override);
    ui.root.classList.toggle('is-collapsed', !!st.collapsed);
    ui.head.setAttribute('aria-expanded', String(!st.collapsed));
    ui.chip.textContent = total > 0
      ? M.fmtParams(total) + (active > 0 && active < total ? ` · A${M.fmtParams(active)}` : '')
      : '— params';

    if (!(total > 0) || !arch) {
      ui.tableWrap.replaceChildren(el('div', { class: 'hfvb-empty', text: 'Parameter count not detected — enter it above (e.g. 7, 27, 70).' }));
      ui.gpuWrap.replaceChildren();
      ui.gpuLabel.textContent = '';
      ui.archLine.replaceChildren();
      ui.cmdCode.textContent = '';
      ui.summary.textContent = '';
      ui.moeNote.hidden = true;
      return;
    }

    const rows = M.compute({ totalB: total, ctx: st.ctx, kvType: st.kvType, arch });
    const sel = rows.find((r) => r.quant.id === st.quant) || rows[1];

    ui.tableWrap.replaceChildren(M.renderTable(rows, {
      selected: sel.quant.id,
      available: S.available,
      onSelect: (id) => setSetting('quant', id)
    }));

    const cl = M.ctxLabel(st.ctx);
    ui.summary.textContent = `${sel.quant.id} @ ${cl} → ${M.fmtGB(sel.total)} GB`;
    ui.gpuLabel.textContent = `GPU fit · ${sel.quant.id} @ ${cl} · ${M.fmtGB(sel.total)} GB`;
    ui.gpuWrap.replaceChildren(M.renderGpus(sel.total));

    const archKids = [
      el('span', { text: 'KV ' + M.archLabel(arch) }),
      el('span', { class: 'hfvb-mut', text: S.arch ? S.arch.source : 'estimated from size' })
    ];
    if (S.maxCtx) archKids.push(el('span', { class: 'hfvb-mut', text: `native ${M.ctxLabel(S.maxCtx)}` }));
    if (S.maxCtx && st.ctx > S.maxCtx) archKids.push(el('span', { class: 'hfvb-warn', text: `⚠ ${cl} exceeds native context` }));
    ui.archLine.replaceChildren(...archKids);

    const moe = active > 0 && active < total;
    ui.moeNote.hidden = !moe && !S.isMoE;
    ui.moeNote.textContent = moe
      ? `MoE · ${M.fmtParams(active)} active per token — if it doesn't fit, keep experts in RAM with --n-cpu-moe N and it stays fast.`
      : 'MoE model — experts can be offloaded to system RAM with --n-cpu-moe N.';

    ui.cmdCode.textContent = M.buildCommand({ repo: S.repo, isGguf: S.isGguf, quantId: sel.quant.id, ctx: st.ctx, kvType: st.kvType });
  }

  function place(anchor) {
    if (!ui) return;
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(ui.root, anchor);
    else {
      const main = document.querySelector('main');
      if (main) main.prepend(ui.root);
    }
  }

  async function init(repo) {
    const my = ++gen;
    const settings = { ...DEFAULTS, ...(await store.get(SETTINGS_KEY, {})) };
    const override = await store.get(OV_PREFIX + repo, null);
    if (my !== gen) return;

    S = {
      repo, settings, override,
      det: detectFromPage(repo),
      arch: null,
      isGguf: /gguf/i.test(repo),
      available: new Set(),
      maxCtx: 0,
      isMoE: false
    };

    const api = await fetchJSON(`/api/models/${repo}`);
    if (my !== gen) return;

    if (api && api.id) {
      const tags = Array.isArray(api.tags) ? api.tags : [];
      S.isGguf = S.isGguf || tags.includes('gguf') || !!api.gguf;
      const totalParams = api.safetensors?.total || api.gguf?.total;
      if (totalParams > 0) {
        const nameP = M.parseParams(repo.split('/')[1]);
        S.det = {
          total: totalParams / 1e9,
          active: nameP?.active ?? null,
          source: api.safetensors?.total ? 'safetensors' : 'GGUF header'
        };
      }
      if (api.gguf?.context_length > 0) S.maxCtx = api.gguf.context_length;
      if (Array.isArray(api.siblings)) {
        const names = api.siblings.map((s) => String(s?.rfilename || ''));
        for (const q of M.QUANTS) if (names.some((n) => q.match.test(n))) S.available.add(q.id);
      }
    } else if (!(await waitFor(findAnchor, 4000)) || my !== gen) {
      return;
    }

    const anchor = await waitFor(findAnchor, 8000);
    if (my !== gen || !S) return;
    ui = buildUI();
    update(true);
    place(anchor);

    const arch = await loadArch(repo, api);
    if (my !== gen || !S) return;
    if (arch) {
      S.arch = arch;
      S.maxCtx = S.maxCtx || arch.maxCtx;
      S.isMoE = arch.isMoE;
      update(false);
    }
  }

  function teardown() {
    gen++;
    clearTimeout(ovTimer);
    if (ui) ui.root.remove();
    ui = null;
    S = null;
  }

  function check() {
    const path = location.pathname;
    if (path !== lastPath) {
      lastPath = path;
      teardown();
      const repo = repoFromPath(path);
      if (repo) init(repo);
      return;
    }
    if (ui && S && !ui.root.isConnected) place(findAnchor());
  }

  try {
    ext.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !S || !changes[SETTINGS_KEY]) return;
      S.settings = { ...DEFAULTS, ...(changes[SETTINGS_KEY].newValue || {}) };
      update(false);
    });
  } catch { /* storage events unavailable */ }

  addEventListener('popstate', check);
  setInterval(check, 1000);
  check();
})();
