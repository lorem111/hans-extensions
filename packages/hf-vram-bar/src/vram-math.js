/*
 * HF VRAM Bar — shared VRAM math + tiny safe DOM helpers.
 * Zero dependencies. No innerHTML. Exposes globalThis.HFVRAM.
 */
(function (root) {
  'use strict';
  if (root.HFVRAM) return;

  const GiB = 1073741824;
  const OVERHEAD_GB = 1.2;

  const QUANTS = Object.freeze([
    { id: 'IQ4_XS', bpw: 4.25, tag: 'IQ4_XS', match: /iq4_xs/i },
    { id: 'Q4_K_M', bpw: 4.85, tag: 'Q4_K_M', match: /q4_k_m/i },
    { id: 'Q6_K', bpw: 6.56, tag: 'Q6_K', match: /q6_k/i },
    { id: 'Q8_0', bpw: 8.5, tag: 'Q8_0', match: /q8_0/i },
    { id: 'FP16', bpw: 16, tag: 'F16', match: /(?:^|[^a-z])b?f16|fp16|\.safetensors$/i }
  ]);

  const CONTEXTS = Object.freeze([
    { v: 8192, label: '8k' },
    { v: 32768, label: '32k' },
    { v: 65536, label: '64k' },
    { v: 131072, label: '128k' }
  ]);

  const KV_TYPES = Object.freeze({
    f16: { id: 'f16', label: 'FP16', bytes: 2 },
    q8_0: { id: 'q8_0', label: 'Q8_0', bytes: 34 / 32 }
  });

  const GPUS = Object.freeze([
    { id: 'g16', label: '16GB', sub: '4080 / 5080', usable: 16 },
    { id: 'g24', label: '24GB', sub: '3090 / 4090', usable: 24 },
    { id: 'g32', label: '32GB', sub: '5090', usable: 32 },
    { id: 'g48', label: '48GB', sub: '2×3090', usable: 48 - OVERHEAD_GB },
    { id: 'm64', label: '64GB', sub: 'Mac', usable: 48, mac: true },
    { id: 'm128', label: '128GB', sub: 'Mac', usable: 96, mac: true }
  ]);

  // [maxTotalB, layers, kvHeads, headDim] — typical GQA shapes by size class.
  const ARCH_TABLE = [
    [0.7, 24, 4, 64],
    [1.3, 16, 8, 64],
    [2.2, 28, 2, 128],
    [4.5, 36, 8, 128],
    [9.5, 32, 8, 128],
    [16, 40, 8, 128],
    [36, 64, 8, 128],
    [80, 80, 8, 128],
    [160, 88, 8, 128],
    [500, 126, 8, 128]
  ];

  const UNIT = { m: 1e-3, b: 1, t: 1e3 };
  const round2 = (x) => Math.round(x * 100) / 100;

  function parseParams(text) {
    if (!text) return null;
    const s = String(text);
    const mx = /(?:^|[^a-z0-9.])(\d{1,3})x(\d+(?:\.\d+)?)([bm])(?![a-z0-9])/i.exec(s);
    if (mx) {
      const n = parseFloat(mx[1]);
      const b = parseFloat(mx[2]) * UNIT[mx[3].toLowerCase()];
      if (n > 1 && b > 0) return { total: round2(n * b * 0.82), active: round2(b * 2 * 0.9) };
    }
    const re = /(?:^|[^a-z0-9.])(\d+(?:\.\d+)?)\s?([bmt])(?:[-_.\s]?a(\d+(?:\.\d+)?)([bm]))?(?![a-z0-9])/gi;
    let first = null;
    let m;
    while ((m = re.exec(s))) {
      const total = parseFloat(m[1]) * UNIT[m[2].toLowerCase()];
      const active = m[3] ? parseFloat(m[3]) * UNIT[m[4].toLowerCase()] : null;
      if (!(total > 0) || total > 5000) continue;
      if (active && active < total) return { total: round2(total), active: round2(active) };
      if (!first) first = { total: round2(total), active: null };
    }
    return first;
  }

  function mkArch(layers, kvHeads, headDim, source) {
    return {
      layers, fullLayers: layers, slidingLayers: 0, slidingWindow: 0,
      kvHeads, headDim, mlaDim: 0, isMoE: false, maxCtx: 0, source
    };
  }

  function estimateArch(totalB) {
    if (!(totalB > 0)) return null;
    for (const [max, L, kv, hd] of ARCH_TABLE) {
      if (totalB <= max) return mkArch(L, kv, hd, 'estimated');
    }
    const a = mkArch(61, 1, 128, 'estimated');
    a.mlaDim = 576;
    return a;
  }

  function manualArch(layers, kvHeads, headDim) {
    return mkArch(Math.round(layers), Math.round(kvHeads), Math.round(headDim), 'manual');
  }

  function archFromConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return null;
    const c = cfg.text_config || cfg.llm_config || cfg.language_config || cfg;
    const pick = (...v) => v.find((x) => Number.isFinite(x) && x > 0);
    const layers = pick(c.num_hidden_layers, c.n_layer, c.num_layers, c.n_layers);
    const heads = pick(c.num_attention_heads, c.n_head, c.n_heads);
    const hidden = pick(c.hidden_size, c.d_model, c.n_embd, c.dim);
    if (!layers || !heads) return null;
    const kvHeads = pick(c.num_key_value_heads, c.multi_query_group_num, c.n_kv_heads, c.num_kv_heads) || heads;
    const headDim = pick(c.head_dim, hidden ? hidden / heads : 0);
    if (!headDim) return null;
    let mlaDim = 0;
    if (pick(c.kv_lora_rank)) mlaDim = c.kv_lora_rank + (pick(c.qk_rope_head_dim) || 64);
    const win = pick(c.sliding_window) || 0;
    let full = layers;
    let sliding = 0;
    if (Array.isArray(c.layer_types) && c.layer_types.length) {
      const cnt = (fn) => c.layer_types.filter(fn).length;
      full = cnt((t) => t === 'full_attention' || t === 'attention' || t === 'global');
      const sw = cnt((t) => t === 'sliding_attention');
      if (win) sliding = sw; else full += sw;
    } else if (pick(c.full_attention_interval)) {
      full = Math.max(1, Math.floor(layers / c.full_attention_interval));
    } else if (win && pick(c.sliding_window_pattern)) {
      full = Math.max(1, Math.floor(layers / c.sliding_window_pattern));
      sliding = layers - full;
    }
    const experts = pick(c.num_experts, c.num_local_experts, c.n_routed_experts) || 0;
    return {
      layers, fullLayers: full, slidingLayers: sliding, slidingWindow: win,
      kvHeads, headDim: Math.round(headDim), mlaDim,
      isMoE: experts > 1,
      maxCtx: pick(c.max_position_embeddings, c.n_positions, c.seq_length) || 0,
      source: 'config.json'
    };
  }

  function weightsGiB(totalB, bpw) {
    return (totalB * 1e9 * bpw) / 8 / GiB;
  }

  function kvGiB(arch, ctx, kvType) {
    if (!arch) return 0;
    const bytes = (KV_TYPES[kvType] || KV_TYPES.f16).bytes;
    const perTok = arch.mlaDim ? arch.mlaDim : 2 * arch.kvHeads * arch.headDim;
    const win = arch.slidingWindow || ctx;
    const tokens = arch.fullLayers * ctx + arch.slidingLayers * Math.min(ctx, win);
    return (tokens * perTok * bytes) / GiB;
  }

  function fitStatus(totalGiB, gpu) {
    if (totalGiB <= gpu.usable * 0.92) return 'fit';
    if (totalGiB <= gpu.usable) return 'tight';
    return 'no';
  }

  function smallestFit(totalGiB) {
    for (const g of GPUS) {
      const s = fitStatus(totalGiB, g);
      if (s !== 'no') return { gpu: g, status: s };
    }
    return null;
  }

  function compute({ totalB, ctx, kvType, arch }) {
    if (!(totalB > 0) || !arch) return [];
    const kv = kvGiB(arch, ctx, kvType);
    return QUANTS.map((q) => {
      const w = weightsGiB(totalB, q.bpw);
      const total = w + kv + OVERHEAD_GB;
      return { quant: q, weights: w, kv, total, best: smallestFit(total) };
    });
  }

  function ctxLabel(v) {
    return v >= 1024 ? Math.round(v / 1024) + 'k' : String(v);
  }

  function fmtGB(x) {
    if (!Number.isFinite(x)) return '—';
    return x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2);
  }

  function fmtParams(b) {
    if (!(b > 0)) return '—';
    if (b >= 1000) return +(b / 1000).toFixed(2) + 'T';
    if (b >= 1) return +(b >= 100 ? b.toFixed(0) : b.toFixed(1)) + 'B';
    return Math.round(b * 1000) + 'M';
  }

  function archLabel(a) {
    if (!a) return '';
    if (a.mlaDim) return `${a.fullLayers}L × MLA ${a.mlaDim}`;
    let s = `${a.fullLayers}L × ${a.kvHeads}KV × ${a.headDim}d`;
    if (a.slidingLayers) s += ` + ${a.slidingLayers} SWA@${ctxLabel(a.slidingWindow)}`;
    const rest = (a.layers || 0) - a.fullLayers - a.slidingLayers;
    if (rest > 0) s += ` (+${rest} linear)`;
    return s;
  }

  function buildCommand({ repo, isGguf, quantId, ctx, kvType }) {
    const q = QUANTS.find((x) => x.id === quantId) || QUANTS[1];
    const clean = String(repo || '').trim().replace(/[^\w./-]/g, '');
    let src;
    if (isGguf && /^[\w.-]+\/[\w.-]+$/.test(clean)) {
      src = `-hf ${clean}:${q.tag}`;
    } else {
      const base = (clean.split('/').pop() || 'model').replace(/[-_.]?gguf$/i, '') || 'model';
      src = `-m ./${base}-${q.tag}.gguf`;
    }
    const parts = ['llama-server', src, '-c', String(ctx), '-ngl', '99', '-fa', 'on'];
    if (kvType === 'q8_0') parts.push('-ctk', 'q8_0', '-ctv', 'q8_0');
    parts.push('--jinja', '--host', '127.0.0.1', '--port', '8080');
    return parts.join(' ');
  }

  /* ---------- tiny safe DOM helpers (createElement / textContent only) ---------- */

  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    if (props) {
      if (props.class) n.className = props.class;
      if (props.text != null) n.textContent = String(props.text);
      if (props.attrs) {
        for (const [k, v] of Object.entries(props.attrs)) {
          if (v != null && v !== false) n.setAttribute(k, v === true ? '' : String(v));
        }
      }
      if (props.on) for (const [k, f] of Object.entries(props.on)) n.addEventListener(k, f);
    }
    for (const k of kids.flat()) {
      if (k != null && k !== false) n.append(k instanceof Node ? k : String(k));
    }
    return n;
  }

  function seg(opts, onPick, label) {
    const btns = opts.map((o) =>
      el('button', {
        class: 'hfvb-seg-btn',
        text: o.label,
        attrs: { type: 'button', 'aria-pressed': 'false' },
        on: { click: () => onPick(o.value) }
      })
    );
    const node = el('div', { class: 'hfvb-seg', attrs: { role: 'group', 'aria-label': label || '' } }, btns);
    return {
      node,
      set(v) {
        btns.forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i].value === v)));
      }
    };
  }

  function renderTable(rows, { selected, onSelect, available }) {
    const head = el('thead', null,
      el('tr', null,
        el('th', { text: 'Quant' }),
        el('th', { class: 'hfvb-n', text: 'Weights' }),
        el('th', { class: 'hfvb-n', text: 'KV' }),
        el('th', { class: 'hfvb-n', text: 'Total' }),
        el('th', { text: 'Min GPU' })
      )
    );
    const body = el('tbody');
    for (const r of rows) {
      const sel = r.quant.id === selected;
      const pick = () => onSelect && onSelect(r.quant.id);
      const best = r.best;
      body.append(
        el('tr', {
          class: 'hfvb-row' + (sel ? ' is-sel' : ''),
          attrs: { tabindex: '0', role: 'button', 'aria-pressed': String(sel), title: `${r.quant.bpw} bits/weight — click to select` },
          on: {
            click: pick,
            keydown: (e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); }
            }
          }
        },
          el('td', { class: 'hfvb-q' },
            el('span', { text: r.quant.id }),
            available && available.has(r.quant.id)
              ? el('span', { class: 'hfvb-dot', attrs: { title: 'File available in this repo' } })
              : null
          ),
          el('td', { class: 'hfvb-n', text: fmtGB(r.weights) }),
          el('td', { class: 'hfvb-n hfvb-mut', text: fmtGB(r.kv) }),
          el('td', { class: 'hfvb-n hfvb-tot', text: fmtGB(r.total) + ' GB' }),
          el('td', null,
            best
              ? el('span', { class: 'hfvb-fit is-' + best.status, text: best.gpu.label + (best.gpu.mac ? ' Mac' : best.gpu.id === 'g48' ? ' 2×' : '') })
              : el('span', { class: 'hfvb-fit is-no', text: '>128GB' })
          )
        )
      );
    }
    return el('table', { class: 'hfvb-table' }, head, body);
  }

  function renderGpus(totalGiB) {
    const txt = { fit: 'fits', tight: 'tight fit', no: 'does not fit' };
    return el('div', { class: 'hfvb-gpus' },
      GPUS.map((g) => {
        const s = fitStatus(totalGiB, g);
        return el('span', {
          class: 'hfvb-gpu is-' + s,
          attrs: { title: `${g.label} ${g.sub}: ~${fmtGB(g.usable)} GB usable — ${txt[s]}` }
        },
          el('b', { text: g.label }),
          el('small', { text: g.sub })
        );
      })
    );
  }

  root.HFVRAM = Object.freeze({
    GiB, OVERHEAD_GB, QUANTS, CONTEXTS, KV_TYPES, GPUS,
    parseParams, estimateArch, manualArch, archFromConfig,
    weightsGiB, kvGiB, fitStatus, smallestFit, compute,
    ctxLabel, fmtGB, fmtParams, archLabel, buildCommand, round2,
    el, seg, renderTable, renderGpus
  });
})(globalThis);
