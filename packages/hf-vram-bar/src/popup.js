/* HF VRAM Bar — standalone popup calculator. */
(() => {
  'use strict';
  const ext = globalThis.browser ?? globalThis.chrome;
  const M = globalThis.HFVRAM;
  if (!M) return;
  const { el } = M;

  const SETTINGS_KEY = 'hfvb:settings';
  const POPUP_KEY = 'hfvb:popup';
  const $ = (id) => document.getElementById(id);

  const f = {
    model: $('model'), total: $('total'), active: $('active'),
    layers: $('layers'), kvHeads: $('kvheads'), headDim: $('headdim')
  };
  const out = {
    table: $('table'), gpus: $('gpus'), gpuLabel: $('gpuLabel'),
    cmd: $('cmd'), copy: $('copy'), moe: $('moe'), archInfo: $('archInfo')
  };

  const settings = { ctx: 32768, kvType: 'f16', quant: 'Q4_K_M', collapsed: false };
  let saveTimer = 0;

  async function get(key) {
    try { return (await ext.storage.local.get(key))?.[key]; } catch { return undefined; }
  }
  function set(key, val) {
    try {
      const p = ext.storage.local.set({ [key]: val });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* ignore */ }
  }

  function setSetting(k, v) {
    settings[k] = v;
    set(SETTINGS_KEY, { ...settings });
    render();
  }

  const ctxSeg = M.seg(M.CONTEXTS.map((c) => ({ value: c.v, label: c.label })), (v) => setSetting('ctx', v), 'Context length');
  const kvSeg = M.seg([{ value: 'f16', label: 'FP16' }, { value: 'q8_0', label: 'Q8_0' }], (v) => setSetting('kvType', v), 'KV cache type');
  $('ctx').append(ctxSeg.node);
  $('kv').append(kvSeg.node);

  const num = (v) => { const n = parseFloat(v); return n > 0 ? n : 0; };

  function saveState() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      set(POPUP_KEY, {
        model: f.model.value, total: f.total.value, active: f.active.value,
        layers: f.layers.value, kvHeads: f.kvHeads.value, headDim: f.headDim.value
      });
    }, 250);
  }

  function render() {
    ctxSeg.set(settings.ctx);
    kvSeg.set(settings.kvType);

    const total = num(f.total.value);
    const active = num(f.active.value);
    const L = num(f.layers.value);
    const kvh = num(f.kvHeads.value);
    const hd = num(f.headDim.value);
    const est = total ? M.estimateArch(total) : null;

    if (est) {
      f.layers.placeholder = String(est.fullLayers);
      f.kvHeads.placeholder = est.mlaDim ? 'MLA' : String(est.kvHeads);
      f.headDim.placeholder = est.mlaDim ? String(est.mlaDim) : String(est.headDim);
    }
    const arch = L && kvh && hd ? M.manualArch(L, kvh, hd) : est;

    if (!total || !arch) {
      out.table.replaceChildren(el('p', { class: 'hint', text: 'Enter a model name (e.g. "Llama-3.3-70B", "Qwen3-30B-A3B") or a parameter count.' }));
      out.gpus.replaceChildren();
      out.gpuLabel.textContent = '';
      out.cmd.textContent = '';
      out.moe.hidden = true;
      out.archInfo.textContent = '';
      return;
    }

    out.archInfo.textContent = `KV ${M.archLabel(arch)} · ${arch.source === 'manual'
      ? 'manual'
      : 'estimated from size — open a HF model page for exact config.json values'}`;

    const rows = M.compute({ totalB: total, ctx: settings.ctx, kvType: settings.kvType, arch });
    const sel = rows.find((r) => r.quant.id === settings.quant) || rows[1];

    out.table.replaceChildren(M.renderTable(rows, {
      selected: sel.quant.id,
      available: null,
      onSelect: (id) => setSetting('quant', id)
    }));

    out.gpuLabel.textContent = `GPU fit · ${sel.quant.id} @ ${M.ctxLabel(settings.ctx)} · ${M.fmtGB(sel.total)} GB`;
    out.gpus.replaceChildren(M.renderGpus(sel.total));

    const moe = active > 0 && active < total;
    out.moe.hidden = !moe;
    out.moe.textContent = moe
      ? `MoE · ${M.fmtParams(active)} active per token — offload experts with --n-cpu-moe N if VRAM is short.`
      : '';

    const model = f.model.value.trim();
    out.cmd.textContent = M.buildCommand({
      repo: model,
      isGguf: /gguf/i.test(model),
      quantId: sel.quant.id,
      ctx: settings.ctx,
      kvType: settings.kvType
    });
  }

  f.model.addEventListener('input', () => {
    const p = M.parseParams(f.model.value);
    if (p) {
      f.total.value = String(M.round2(p.total));
      f.active.value = p.active ? String(M.round2(p.active)) : '';
    }
    render();
    saveState();
  });
  for (const k of ['total', 'active', 'layers', 'kvHeads', 'headDim']) {
    f[k].addEventListener('input', () => { render(); saveState(); });
  }

  out.copy.addEventListener('click', async () => {
    const text = out.cmd.textContent;
    if (!text) return;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { ok = false; }
    out.copy.textContent = ok ? 'Copied ✓' : 'Failed';
    out.copy.classList.toggle('is-done', ok);
    setTimeout(() => { out.copy.textContent = 'Copy'; out.copy.classList.remove('is-done'); }, 1500);
  });

  (async () => {
    const [s, p] = await Promise.all([get(SETTINGS_KEY), get(POPUP_KEY)]);
    if (s && typeof s === 'object') Object.assign(settings, s);
    if (p && typeof p === 'object') {
      f.model.value = p.model || '';
      f.total.value = p.total || '';
      f.active.value = p.active || '';
      f.layers.value = p.layers || '';
      f.kvHeads.value = p.kvHeads || '';
      f.headDim.value = p.headDim || '';
    }
    render();
  })();
})();
