/*
 * table-parser.js
 * Shared module:
 *  - In the popup: provides pure formatters (Markdown / CSV / TSV) and helpers.
 *  - In the page (injected via scripting.executeScript): scans tables, builds
 *    span-aware grids, highlights tables and runs the click-to-copy picker.
 * Safe to load multiple times (idempotent guard). No network, no unsafe DOM APIs.
 */
(() => {
  'use strict';

  if (globalThis.__t2m && globalThis.__t2m.version === 1) return;

  const Z_TOP = '2147483647';
  const MAX_ROWS = 5000;
  const MAX_COLS = 200;
  const MAX_TABLES = 300;
  const LABEL = { md: 'Markdown', csv: 'CSV', tsv: 'TSV' };

  const CURRENCY_ONLY = /^(?:US\$|C\$|A\$|HK\$|NZ\$|S\$|[$€£¥₹])$/;
  const TRAILER_ONLY = /^(?:\)|%|\)%|%\))$/;
  const CURRENCY_PREFIX = /^(?:US|C|A|HK|NZ|S)?[$€£¥₹]/;
  const NUMBER_CORE = /^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/;

  /* ------------------------------------------------------------------ */
  /* Numbers                                                             */
  /* ------------------------------------------------------------------ */

  /**
   * Parses a financial-looking number: "$ (1,234.5)", "-12.5 %", "€1,000".
   * lenient=true accepts an unclosed "(" (SEC splits ")" into its own cell).
   * Returns { neg, digits, pct } or null.
   */
  function parseNumber(text, lenient) {
    let s = String(text == null ? '' : text).replace(/\s+/g, '').replace(/[−–]/g, (m, i) => (i === 0 || m === '−' ? '-' : m));
    if (!s || s.length > 40) return null;
    let neg = false;
    let paren = 0; // 0 none, 1 open, 2 closed
    for (let i = 0; i < 5; i += 1) {
      const m = s.match(CURRENCY_PREFIX);
      if (m) { s = s.slice(m[0].length); continue; }
      if (s[0] === '(') { if (paren) return null; paren = 1; s = s.slice(1); continue; }
      if (s[0] === '-') { if (neg) return null; neg = true; s = s.slice(1); continue; }
      if (s[0] === '+') { s = s.slice(1); continue; }
      break;
    }
    let pct = false;
    for (let i = 0; i < 3; i += 1) {
      if (s.endsWith(')')) { if (paren !== 1) return null; paren = 2; s = s.slice(0, -1); continue; }
      if (s.endsWith('%')) { if (pct) return null; pct = true; s = s.slice(0, -1); continue; }
      if (/[$€£¥₹]$/.test(s)) { s = s.slice(0, -1); continue; }
      break;
    }
    if (paren === 1 && !lenient) return null;
    if (!NUMBER_CORE.test(s)) return null;
    return { neg: neg || paren === 2, digits: s.replace(/,/g, ''), pct };
  }

  function isNumberish(text) {
    return parseNumber(text, false) !== null;
  }

  /** "$ (1,234.50)" -> "-1234.50", "12.5 %" -> "12.5%". Non-numbers unchanged. */
  function normalizeNumber(text) {
    const p = parseNumber(text, false);
    if (!p) return text;
    const zero = /^[0.]+$/.test(p.digits);
    return (p.neg && !zero ? '-' : '') + p.digits + (p.pct ? '%' : '');
  }

  /* ------------------------------------------------------------------ */
  /* Formatters (pure — used in popup and page)                          */
  /* ------------------------------------------------------------------ */

  function allRows(t) {
    return [t.header, ...t.body];
  }

  function numericColumns(t) {
    return t.header.map((_, k) => {
      let filled = 0;
      let numeric = 0;
      for (const row of t.body) {
        const v = row[k];
        if (!v) continue;
        filled += 1;
        if (isNumberish(v) || /^[—–-]$/.test(v)) numeric += 1;
      }
      return filled > 0 && numeric / filled >= 0.6;
    });
  }

  function mdCell(s) {
    return String(s == null ? '' : s).replace(/\|/g, '\\|');
  }

  /** GitHub-Flavored Markdown pipe table, right-aligning numeric columns. */
  function toMarkdown(t) {
    const rows = allRows(t).map((r) => r.map(mdCell));
    const right = numericColumns(t);
    const widths = t.header.map((_, k) => {
      let w = 3;
      for (const r of rows) {
        const len = (r[k] || '').length;
        if (len > w) w = len;
      }
      return Math.min(w, 40);
    });
    const pad = (s, k) => (right[k] ? s.padStart(widths[k]) : s.padEnd(widths[k]));
    const line = (r) => `| ${widths.map((_, k) => pad(r[k] || '', k)).join(' | ')} |`;
    const sep = `| ${widths.map((w, k) => (right[k] ? `${'-'.repeat(w - 1)}:` : '-'.repeat(w))).join(' | ')} |`;
    return [line(rows[0]), sep, ...rows.slice(1).map(line)].join('\n');
  }

  /** Neutralise spreadsheet formula injection without touching real numbers. */
  function guardFormula(s) {
    if (/^[=@\t\r]/.test(s)) return `'${s}`;
    if (/^[+-]./.test(s) && !isNumberish(s)) return `'${s}`;
    return s;
  }

  function csvCell(v) {
    const s = guardFormula(String(v == null ? '' : v));
    return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  /** RFC 4180: comma separated, CRLF line breaks, double-quote escaping. */
  function toCSV(t) {
    return allRows(t).map((r) => r.map(csvCell).join(',')).join('\r\n');
  }

  function tsvCell(v) {
    let s = guardFormula(String(v == null ? '' : v)).replace(/[\t\r\n]+/g, ' ');
    if (s.startsWith('"')) s = `"${s.replace(/"/g, '""')}"`;
    return s;
  }

  /** Tab separated — pastes straight into Excel / Google Sheets / Numbers. */
  function toTSV(t) {
    return allRows(t).map((r) => r.map(tsvCell).join('\t')).join('\n');
  }

  const FORMATTERS = { md: toMarkdown, csv: toCSV, tsv: toTSV };

  function format(t, fmt) {
    return (FORMATTERS[fmt] || toMarkdown)(t);
  }

  function slug(text) {
    const s = String(text || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/g, '');
    return s || 'table';
  }

  /* ------------------------------------------------------------------ */
  /* Grid builder (page only)                                            */
  /* ------------------------------------------------------------------ */

  function cellText(cell, opts) {
    let t = typeof cell.innerText === 'string' ? cell.innerText : (cell.textContent || '');
    t = t.replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '').replace(/[\s\u00A0\u2007\u202F]+/g, ' ').trim();
    if (opts.stripRefs) {
      t = t
        .replace(/\[(?:\d{1,3}|[a-z]{1,2}|note \d+|nb \d+|citation needed|clarification needed|when\?|who\?|which\?)\]/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }
    return t;
  }

  /**
   * Builds a clean 2D model of a <table>:
   *  - rowspan values are filled downward, colspan header cells are repeated
   *    across their columns (body colspans occupy the first column only),
   *  - SEC-style split cells ("$" | "1,234" | ")") are merged,
   *  - purely structural/empty columns and rows are dropped,
   *  - multi-row headers are combined into one header row.
   */
  function parseTable(table, opts) {
    const o = opts || {};
    const trs = Array.from(table.rows);
    if (!trs.length) return null;
    const n = Math.min(trs.length, MAX_ROWS);
    const theadRows = table.tHead ? table.tHead.rows.length : 0;

    const grid = [];
    const cells = [];
    const hidden = [];

    for (let r = 0; r < n; r += 1) {
      const tr = trs[r];
      hidden[r] = tr.getClientRects().length === 0;
      if (!grid[r]) grid[r] = [];
      let c = 0;
      for (const td of tr.cells) {
        while (grid[r][c]) c += 1;
        if (c >= MAX_COLS) break;
        const cs = Math.max(1, Math.min(td.colSpan || 1, MAX_COLS - c));
        let rs = Number(td.rowSpan);
        if (!Number.isFinite(rs) || rs < 0) rs = 1;
        if (rs === 0) rs = n - r;
        rs = Math.max(1, Math.min(rs, n - r));
        const info = { text: cellText(td, o), r, c, cs, rs, th: td.tagName === 'TH' };
        cells.push(info);
        for (let dr = 0; dr < rs; dr += 1) {
          const row = grid[r + dr] || (grid[r + dr] = []);
          for (let dc = 0; dc < cs; dc += 1) row[c + dc] = info;
        }
        c += cs;
      }
    }

    let width = 0;
    for (let r = 0; r < n; r += 1) width = Math.max(width, grid[r].length);
    if (!width) return null;

    // Merge split financial cells: "$" + "1,234" and "(1,234" + ")".
    for (let r = 0; r < n; r += 1) {
      const seq = [];
      for (let c = 0; c < width; c += 1) {
        const info = grid[r][c];
        if (info && info.r === r && info.c === c) seq.push(info);
      }
      for (let i = 0; i < seq.length; i += 1) {
        const cur = seq[i];
        if (cur.rs !== 1 || !cur.text) continue;
        if (CURRENCY_ONLY.test(cur.text)) {
          let j = i + 1;
          while (j < seq.length && !seq[j].text) j += 1;
          const next = seq[j];
          if (next && next.rs === 1 && parseNumber(next.text, true)) {
            next.text = cur.text + next.text;
            cur.text = '';
          }
        } else if (TRAILER_ONLY.test(cur.text)) {
          let j = i - 1;
          while (j >= 0 && !seq[j].text) j -= 1;
          const prev = seq[j];
          if (prev && prev.rs === 1 && parseNumber(prev.text, true)) {
            prev.text += cur.text;
            cur.text = '';
          }
        }
      }
    }

    if (o.cleanNumbers) {
      for (const info of cells) info.text = normalizeNumber(info.text);
    }

    // Header rows: <thead>, else leading rows made only of <th>.
    const isHead = new Array(n).fill(false);
    if (theadRows > 0) {
      for (let r = 0; r < Math.min(theadRows, n); r += 1) isHead[r] = true;
    } else {
      for (let r = 0; r < n; r += 1) {
        let any = false;
        let allTh = true;
        for (let c = 0; c < width; c += 1) {
          const info = grid[r][c];
          if (!info) continue;
          any = true;
          if (!info.th) { allTh = false; break; }
        }
        if (any && allTh) isHead[r] = true;
        else break;
      }
    }
    let hasBody = false;
    for (let r = 0; r < n; r += 1) if (!isHead[r] && !hidden[r]) { hasBody = true; break; }
    if (!hasBody) for (let r = 1; r < n; r += 1) isHead[r] = false;

    // Keep only columns that carry real content.
    const keep = new Array(width).fill(false);
    const live = cells.filter((i) => i.text && !hidden[i.r]);
    for (const i of live) if (i.cs === 1) keep[i.c] = true;
    for (const i of live) {
      if (i.cs === 1) continue;
      let covered = false;
      for (let c = i.c; c < i.c + i.cs; c += 1) if (keep[c]) { covered = true; break; }
      if (!covered) keep[i.c] = true;
    }
    const cols = [];
    keep.forEach((k, c) => { if (k) cols.push(c); });
    if (!cols.length) return null;

    const firstKept = (info) => {
      for (const c of cols) if (c >= info.c && c < info.c + info.cs) return c;
      return -1;
    };

    const headRows = [];
    const bodyRows = [];
    for (let r = 0; r < n; r += 1) {
      if (hidden[r]) continue;
      const head = isHead[r];
      const out = cols.map((c) => {
        const info = grid[r][c];
        if (!info) return '';
        if (!head && info.cs > 1) return firstKept(info) === c ? info.text : '';
        return info.text;
      });
      if (!out.some(Boolean)) continue;
      (head ? headRows : bodyRows).push(out);
    }

    let header = null;
    if (headRows.length) {
      header = cols.map((_, k) => {
        const parts = [];
        for (const hr of headRows) {
          const t = hr[k];
          if (t && !parts.includes(t)) parts.push(t);
        }
        return parts.join(' ');
      });
    } else if (bodyRows.length) {
      header = bodyRows.shift();
    }
    if (!header) return null;

    return {
      header,
      body: bodyRows,
      rows: bodyRows.length + 1,
      cols: cols.length,
      truncated: trs.length > MAX_ROWS
    };
  }

  /* ------------------------------------------------------------------ */
  /* Page helpers                                                        */
  /* ------------------------------------------------------------------ */

  function isVisible(el) {
    if (typeof el.checkVisibility === 'function') {
      const ok = el.checkVisibility({
        visibilityProperty: true,
        opacityProperty: true,
        checkVisibilityCSS: true,
        checkOpacity: true
      });
      if (!ok) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width >= 2 && r.height >= 2;
  }

  function clip(text, max) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    return t.length > max ? `${t.slice(0, max - 1)}…` : t;
  }

  function findTitle(table) {
    if (table.caption) {
      const t = clip(table.caption.textContent, 80);
      if (t) return t;
    }
    const aria = table.getAttribute('aria-label') || table.getAttribute('summary');
    if (aria && aria.trim()) return clip(aria, 80);
    let node = table;
    for (let depth = 0; depth < 6 && node && node !== document.body; depth += 1) {
      let sib = node.previousElementSibling;
      for (let steps = 0; sib && steps < 6; steps += 1) {
        if (/^H[1-6]$/.test(sib.tagName)) return clip(sib.textContent, 80);
        if (sib.children.length <= 3) {
          const h = sib.querySelector('h1,h2,h3,h4,h5,h6');
          if (h) return clip(h.textContent, 80);
        }
        if (sib.tagName === 'TABLE') break;
        sib = sib.previousElementSibling;
      }
      node = node.parentElement;
    }
    return '';
  }

  function headerPreview(header) {
    return clip(header.filter(Boolean).join(' · '), 110);
  }

  const state = {
    tables: [],
    meta: [],
    overlay: null,
    label: null,
    target: null,
    ttl: 0,
    raf: 0,
    listening: false,
    toast: null,
    toastTimer: 0,
    picker: null
  };

  function mountPoint() {
    return document.body || document.documentElement;
  }

  function ensureOverlay() {
    if (state.overlay && state.overlay.isConnected) return;
    const box = document.createElement('div');
    box.setAttribute('data-t2m', 'overlay');
    box.style.cssText = [
      'all:initial', 'position:fixed', `z-index:${Z_TOP}`, 'pointer-events:none', 'box-sizing:border-box',
      'border:2px solid #34D399', 'border-radius:6px', 'background:rgba(52,211,153,0.08)',
      'box-shadow:0 0 0 4px rgba(52,211,153,0.18),0 12px 32px rgba(0,0,0,0.35)',
      'transition:top .08s ease,left .08s ease,width .08s ease,height .08s ease', 'display:none'
    ].join(';');
    const label = document.createElement('div');
    label.style.cssText = [
      'all:initial', 'position:absolute', 'left:-2px', 'top:-26px', 'background:#09090B', 'color:#F4F4F5',
      'border:1px solid #34D399', 'border-radius:5px', 'padding:3px 8px', 'white-space:nowrap',
      'font:600 11px/16px ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif',
      'font-variant-numeric:tabular-nums', 'max-width:70vw', 'overflow:hidden', 'text-overflow:ellipsis'
    ].join(';');
    box.appendChild(label);
    mountPoint().appendChild(box);
    state.overlay = box;
    state.label = label;
    if (!state.listening) {
      window.addEventListener('scroll', schedule, { capture: true, passive: true });
      window.addEventListener('resize', schedule, { passive: true });
      state.listening = true;
    }
  }

  function reposition() {
    state.raf = 0;
    const box = state.overlay;
    const el = state.target;
    if (!box || !el) return;
    if (!el.isConnected) { hideOverlay(); return; }
    const r = el.getBoundingClientRect();
    const pad = 3;
    box.style.top = `${r.top - pad}px`;
    box.style.left = `${r.left - pad}px`;
    box.style.width = `${r.width + pad * 2}px`;
    box.style.height = `${r.height + pad * 2}px`;
    const inside = r.top < 30;
    state.label.style.top = inside ? '4px' : '-26px';
    state.label.style.left = inside ? '4px' : '-2px';
  }

  function schedule() {
    if (state.target && !state.raf) state.raf = requestAnimationFrame(reposition);
  }

  function showOverlay(el, text, ttl) {
    ensureOverlay();
    state.target = el;
    state.label.textContent = text;
    state.overlay.style.display = 'block';
    reposition();
    clearTimeout(state.ttl);
    if (ttl) {
      state.ttl = setTimeout(() => { if (!state.picker) hideOverlay(); }, ttl);
    }
  }

  function hideOverlay() {
    clearTimeout(state.ttl);
    state.target = null;
    if (state.overlay) state.overlay.style.display = 'none';
  }

  function toast(text) {
    let t = state.toast;
    if (!t || !t.isConnected) {
      t = document.createElement('div');
      t.setAttribute('data-t2m', 'toast');
      t.setAttribute('role', 'status');
      t.style.cssText = [
        'all:initial', 'position:fixed', 'left:50%', 'bottom:24px', 'transform:translateX(-50%) translateY(8px)',
        `z-index:${Z_TOP}`, 'background:#111114', 'color:#F4F4F5', 'border:1px solid #27272A',
        'border-left:3px solid #34D399', 'border-radius:8px', 'padding:9px 14px',
        'font:500 12.5px/18px ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif',
        'font-variant-numeric:tabular-nums', 'box-shadow:0 12px 32px rgba(0,0,0,.45)', 'opacity:0',
        'transition:opacity .16s ease,transform .16s ease', 'pointer-events:none', 'max-width:80vw'
      ].join(';');
      mountPoint().appendChild(t);
      state.toast = t;
    }
    t.textContent = text;
    void t.offsetWidth;
    t.style.opacity = '1';
    t.style.transform = 'translateX(-50%) translateY(0)';
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      t.style.opacity = '0';
      t.style.transform = 'translateX(-50%) translateY(8px)';
    }, 2400);
  }

  function copyText(text) {
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.setAttribute('data-t2m', 'clip');
      ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
      mountPoint().appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
      ta.remove();
      return ok;
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(() => true, () => fallback());
    }
    return Promise.resolve(fallback());
  }

  /* ------------------------------------------------------------------ */
  /* Public page API                                                     */
  /* ------------------------------------------------------------------ */

  function scan(opts) {
    hideOverlay();
    state.tables = [];
    state.meta = [];
    const out = [];
    const all = document.querySelectorAll('table');
    for (const table of all) {
      if (out.length >= MAX_TABLES) break;
      const role = (table.getAttribute('role') || '').toLowerCase();
      if (role === 'presentation' || role === 'none') continue;
      if (!isVisible(table)) continue;
      let parsed = null;
      try { parsed = parseTable(table, opts); } catch (_) { parsed = null; }
      if (!parsed || parsed.rows * parsed.cols < 2) continue;
      const index = state.tables.length;
      const title = findTitle(table);
      state.tables.push(table);
      state.meta.push(`${title || `Table ${index + 1}`} · ${parsed.rows} × ${parsed.cols}`);
      out.push({
        index,
        title,
        preview: headerPreview(parsed.header),
        header: parsed.header,
        body: parsed.body,
        rows: parsed.rows,
        cols: parsed.cols,
        truncated: parsed.truncated
      });
    }
    return out;
  }

  function highlight(index, scroll) {
    const el = state.tables[index];
    if (!el || !el.isConnected) return false;
    if (scroll) {
      const r = el.getBoundingClientRect();
      el.scrollIntoView({ behavior: 'smooth', block: r.height > window.innerHeight * 0.8 ? 'start' : 'center' });
    }
    showOverlay(el, state.meta[index] || `Table ${index + 1}`, scroll ? 2800 : 6000);
    return true;
  }

  function clear() {
    if (!state.picker) hideOverlay();
    return true;
  }

  function pickTable(target) {
    let node = target;
    if (node && node.nodeType !== 1) node = node.parentElement;
    if (!node || typeof node.closest !== 'function') return null;
    if (node.closest('[data-t2m]')) return null;
    const table = node.closest('table');
    return table && isVisible(table) ? table : null;
  }

  function copyFromPicker(table, picker) {
    let parsed = null;
    try { parsed = parseTable(table, picker.opts); } catch (_) { parsed = null; }
    if (!parsed) { toast('Could not read this table'); return; }
    const text = format(parsed, picker.format);
    showOverlay(table, `Copying ${parsed.rows} × ${parsed.cols}…`, 0);
    copyText(text).then((ok) => {
      toast(ok
        ? `Copied ${parsed.rows} × ${parsed.cols} as ${LABEL[picker.format]}`
        : 'Clipboard blocked by this page — use the toolbar popup instead');
      if (state.target === table) state.label.textContent = ok ? 'Copied ✓' : 'Copy blocked';
    });
  }

  function setPicker(on, fmt, opts) {
    const formatKey = LABEL[fmt] ? fmt : 'md';
    if (on) {
      if (state.picker) {
        state.picker.format = formatKey;
        state.picker.opts = opts || {};
        return true;
      }
      const p = {
        format: formatKey,
        opts: opts || {},
        prevCursor: document.documentElement.style.cursor
      };
      p.over = (e) => {
        const t = pickTable(e.target);
        if (t) {
          if (state.target !== t) showOverlay(t, `Click to copy as ${LABEL[p.format]} · Esc to exit`, 0);
        } else if (state.target) {
          hideOverlay();
        }
      };
      p.block = (e) => {
        if (e.button === 0 && pickTable(e.target)) { e.preventDefault(); e.stopPropagation(); }
      };
      p.click = (e) => {
        if (e.button !== 0) return;
        const t = pickTable(e.target);
        if (!t) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        copyFromPicker(t, p);
      };
      p.key = (e) => {
        if (e.key === 'Escape') {
          setPicker(false);
          toast('Table picker off');
        }
      };
      window.addEventListener('mouseover', p.over, true);
      window.addEventListener('mousedown', p.block, true);
      window.addEventListener('click', p.click, true);
      window.addEventListener('keydown', p.key, true);
      document.documentElement.style.cursor = 'copy';
      state.picker = p;
      toast(`Table picker on — click any table to copy as ${LABEL[p.format]}. Esc to exit.`);
      return true;
    }
    const p = state.picker;
    if (!p) return false;
    window.removeEventListener('mouseover', p.over, true);
    window.removeEventListener('mousedown', p.block, true);
    window.removeEventListener('click', p.click, true);
    window.removeEventListener('keydown', p.key, true);
    document.documentElement.style.cursor = p.prevCursor;
    state.picker = null;
    hideOverlay();
    return false;
  }

  function pickerState() {
    return { on: !!state.picker, format: state.picker ? state.picker.format : null };
  }

  globalThis.__t2m = Object.freeze({
    version: 1,
    // pure
    parseNumber,
    isNumberish,
    normalizeNumber,
    toMarkdown,
    toCSV,
    toTSV,
    format,
    slug,
    // page
    scan,
    highlight,
    clear,
    setPicker,
    pickerState
  });
})();
