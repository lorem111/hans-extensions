'use strict';

const ext = globalThis.browser ?? globalThis.chrome;
const T = globalThis.__t2m;

const DEFAULTS = Object.freeze({ pickerFormat: 'md', cleanNumbers: true, stripRefs: true });
const FORMAT_LABEL = Object.freeze({ md: 'Markdown', csv: 'CSV', tsv: 'TSV' });

function $(id) {
  return document.getElementById(id);
}

const ui = {
  list: $('list'),
  count: $('count'),
  rescan: $('rescan'),
  picker: $('picker'),
  clean: $('cleanNumbers'),
  refs: $('stripRefs'),
  seg: Array.from(document.querySelectorAll('[data-format]')),
  toast: $('toast')
};

const state = {
  tabId: null,
  tabTitle: '',
  tables: [],
  prefs: { ...DEFAULTS },
  picker: false,
  toastTimer: 0,
  hoverTimer: 0,
  scanning: false
};

/* ---------------------------------------------------------------- */
/* DOM helper (createElement + textContent only)                     */
/* ---------------------------------------------------------------- */

function el(tag, props, ...kids) {
  const node = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
  }
  for (const kid of kids) if (kid != null) node.append(kid);
  return node;
}

function toast(text) {
  ui.toast.textContent = text;
  ui.toast.classList.add('show');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 1800);
}

function flash(btn, text, ok) {
  if (!btn.dataset.label) btn.dataset.label = btn.textContent;
  btn.textContent = text;
  btn.classList.remove('done', 'fail');
  btn.classList.add(ok ? 'done' : 'fail');
  clearTimeout(Number(btn.dataset.timer) || 0);
  btn.dataset.timer = String(setTimeout(() => {
    btn.textContent = btn.dataset.label;
    btn.classList.remove('done', 'fail');
  }, 1200));
}

function message(title, detail, kind) {
  ui.list.replaceChildren(
    el('div', { class: `empty ${kind || ''}`.trim() },
      el('div', { class: 'empty-icon', 'aria-hidden': 'true', text: kind === 'error' ? '!' : '⌗' }),
      el('p', { class: 'empty-title', text: title }),
      detail ? el('p', { class: 'empty-detail', text: detail }) : null
    )
  );
}

function showLoading() {
  ui.list.replaceChildren(
    el('div', { class: 'skeleton' }),
    el('div', { class: 'skeleton' }),
    el('div', { class: 'skeleton' })
  );
}

/* ---------------------------------------------------------------- */
/* Tab / scripting bridge                                            */
/* ---------------------------------------------------------------- */

async function activeTab() {
  const tabs = await ext.tabs.query({ active: true, currentWindow: true });
  return tabs && tabs[0];
}

async function inject() {
  await ext.scripting.executeScript({ target: { tabId: state.tabId }, files: ['table-parser.js'] });
}

function pageCall(method, args) {
  const api = globalThis.__t2m;
  if (!api || typeof api[method] !== 'function') return null;
  return api[method](...args);
}

async function call(method, ...args) {
  if (state.tabId == null) return null;
  try {
    const res = await ext.scripting.executeScript({
      target: { tabId: state.tabId },
      func: pageCall,
      args: [method, args]
    });
    return res && res[0] && res[0].result !== undefined ? res[0].result : null;
  } catch (err) {
    console.warn('[table-to-md]', method, err);
    return null;
  }
}

/* ---------------------------------------------------------------- */
/* Prefs                                                             */
/* ---------------------------------------------------------------- */

async function loadPrefs() {
  try {
    const got = await ext.storage.local.get({ ...DEFAULTS });
    state.prefs = { ...DEFAULTS, ...got };
  } catch (_) {
    state.prefs = { ...DEFAULTS };
  }
  if (!FORMAT_LABEL[state.prefs.pickerFormat]) state.prefs.pickerFormat = 'md';
}

function savePrefs() {
  Promise.resolve(ext.storage.local.set({ ...state.prefs })).catch(() => {});
}

function parseOpts() {
  return { cleanNumbers: !!state.prefs.cleanNumbers, stripRefs: !!state.prefs.stripRefs };
}

function syncControls() {
  ui.clean.checked = !!state.prefs.cleanNumbers;
  ui.refs.checked = !!state.prefs.stripRefs;
  ui.picker.checked = state.picker;
  for (const b of ui.seg) b.setAttribute('aria-checked', String(b.dataset.format === state.prefs.pickerFormat));
}

/* ---------------------------------------------------------------- */
/* Clipboard + download                                              */
/* ---------------------------------------------------------------- */

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    const ta = el('textarea', { readonly: true });
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (__) { ok = false; }
    ta.remove();
    return ok;
  }
}

function fileName(t, i) {
  const base = T.slug(t.title || state.tabTitle || 'table');
  return `${base}-table-${i + 1}.csv`;
}

function downloadCSV(t, i, btn) {
  try {
    const blob = new Blob(['\uFEFF', T.toCSV(t)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: fileName(t, i) });
    a.style.display = 'none';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    flash(btn, 'Saved', true);
    toast(`Downloaded ${fileName(t, i)}`);
  } catch (err) {
    console.warn('[table-to-md] download', err);
    flash(btn, 'Failed', false);
  }
}

async function doCopy(t, fmt, btn) {
  const text = T.format(t, fmt);
  const ok = await copyText(text);
  flash(btn, ok ? 'Copied' : 'Failed', ok);
  toast(ok ? `Copied ${FORMAT_LABEL[fmt]} · ${t.rows} × ${t.cols}` : 'Clipboard blocked — try again');
}

/* ---------------------------------------------------------------- */
/* Rendering                                                         */
/* ---------------------------------------------------------------- */

function setActive(card) {
  for (const c of ui.list.querySelectorAll('.card.active')) c.classList.remove('active');
  if (card) card.classList.add('active');
}

function renderCard(t, i) {
  const title = t.title || `Table ${i + 1}`;
  const dims = `${t.rows} × ${t.cols}`;

  const actionBtn = (label, fmt, primary) => el('button', {
    class: primary ? 'btn primary' : 'btn',
    type: 'button',
    title: `Copy as ${FORMAT_LABEL[fmt]}`,
    text: label,
    onclick: (e) => { e.stopPropagation(); doCopy(t, fmt, e.currentTarget); }
  });

  const card = el('article', {
    class: 'card',
    tabindex: '0',
    'aria-label': `${title}, ${t.rows} rows by ${t.cols} columns`,
    onmouseenter: () => {
      clearTimeout(state.hoverTimer);
      state.hoverTimer = setTimeout(() => { call('highlight', t.index, false); }, 60);
    },
    onmouseleave: () => {
      clearTimeout(state.hoverTimer);
      call('clear');
    },
    onfocus: () => { call('highlight', t.index, false); },
    onclick: (e) => {
      if (e.target.closest('button')) return;
      setActive(card);
      call('highlight', t.index, true);
    },
    onkeydown: (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target === card) {
        e.preventDefault();
        setActive(card);
        call('highlight', t.index, true);
      }
    }
  },
    el('div', { class: 'card-head' },
      el('span', { class: 'idx mono', text: String(i + 1).padStart(2, '0') }),
      el('h2', { class: 'title', title, text: title }),
      el('span', { class: 'dims mono', title: 'rows × columns', text: dims })
    ),
    el('p', { class: 'preview', title: t.preview || '', text: t.preview || 'No header text' }),
    t.truncated ? el('p', { class: 'note', text: 'Very large table — first 5,000 rows only.' }) : null,
    el('div', { class: 'actions' },
      actionBtn('MD', 'md', true),
      actionBtn('CSV', 'csv', false),
      actionBtn('TSV', 'tsv', false),
      el('button', {
        class: 'btn',
        type: 'button',
        title: 'Download .csv',
        text: '↓ .csv',
        onclick: (e) => { e.stopPropagation(); downloadCSV(t, i, e.currentTarget); }
      })
    )
  );
  return card;
}

function render() {
  ui.count.textContent = String(state.tables.length);
  if (!state.tables.length) {
    message('No visible tables found', 'This page has no visible <table> elements. Tables inside iframes are not scanned.');
    return;
  }
  ui.list.replaceChildren(...state.tables.map(renderCard));
}

async function scan() {
  if (state.scanning) return;
  state.scanning = true;
  ui.rescan.classList.toggle('spin');
  showLoading();
  const result = await call('scan', parseOpts());
  state.scanning = false;
  if (!Array.isArray(result)) {
    ui.count.textContent = '0';
    message('Could not scan this page', 'Reload the page and open the popup again.', 'error');
    return;
  }
  state.tables = result;
  render();
}

/* ---------------------------------------------------------------- */
/* Events                                                            */
/* ---------------------------------------------------------------- */

async function updatePicker() {
  await call('setPicker', state.picker, state.prefs.pickerFormat, parseOpts());
}

function bind() {
  ui.rescan.addEventListener('click', () => { scan(); });

  ui.picker.addEventListener('change', async () => {
    state.picker = ui.picker.checked;
    await updatePicker();
    if (state.picker) {
      toast(`Picker on — click any table to copy ${FORMAT_LABEL[state.prefs.pickerFormat]}`);
      setTimeout(() => window.close(), 750);
    } else {
      toast('Picker off');
    }
  });

  for (const b of ui.seg) {
    b.addEventListener('click', async () => {
      state.prefs.pickerFormat = b.dataset.format;
      savePrefs();
      syncControls();
      if (state.picker) await updatePicker();
    });
  }

  const onOpt = async () => {
    state.prefs.cleanNumbers = ui.clean.checked;
    state.prefs.stripRefs = ui.refs.checked;
    savePrefs();
    if (state.picker) await updatePicker();
    await scan();
  };
  ui.clean.addEventListener('change', onOpt);
  ui.refs.addEventListener('change', onOpt);
}

/* ---------------------------------------------------------------- */
/* Init                                                              */
/* ---------------------------------------------------------------- */

async function init() {
  await loadPrefs();
  syncControls();
  bind();

  let tab = null;
  try { tab = await activeTab(); } catch (_) { tab = null; }
  if (!tab || tab.id == null) {
    document.body.classList.add('disabled');
    message('No active tab', 'Open a web page with tables and try again.', 'error');
    return;
  }
  state.tabId = tab.id;
  state.tabTitle = tab.title || '';

  showLoading();
  try {
    await inject();
  } catch (_) {
    document.body.classList.add('disabled');
    ui.count.textContent = '0';
    message(
      'This page can’t be scanned',
      'Browser pages, extension stores and built-in viewers block extensions. Open a regular web page and try again.',
      'error'
    );
    return;
  }

  const ps = await call('pickerState');
  state.picker = !!(ps && ps.on);
  syncControls();
  await scan();
}

init();
