import { cleanUrl, cleanTitle, markdownLink, isCleanable } from './cleaner.js';

const ext = globalThis.browser ?? globalThis.chrome;

const SETTINGS_DEFAULTS = { stripTitleSuffix: true };

const els = {
  badge: document.getElementById('badge'),
  original: document.getElementById('original'),
  clean: document.getElementById('clean'),
  unsupported: document.getElementById('unsupported'),
  chips: document.getElementById('chips'),
  title: document.getElementById('title'),
  stripTitle: document.getElementById('stripTitle'),
  copyClean: document.getElementById('copyClean'),
  copyMd: document.getElementById('copyMd'),
  copyTabsMd: document.getElementById('copyTabsMd'),
  copyTabsUrls: document.getElementById('copyTabsUrls'),
  status: document.getElementById('status')
};

const state = {
  tab: null,
  result: null,
  stripTitleSuffix: SETTINGS_DEFAULTS.stripTitleSuffix
};

let statusTimer = 0;

function tabUrl(tab) {
  return (tab && (tab.url || tab.pendingUrl)) || '';
}

function setStatus(message, ok) {
  els.status.textContent = message;
  els.status.classList.toggle('ok', Boolean(ok));
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    els.status.textContent = '';
    els.status.classList.remove('ok');
  }, 2600);
}

function flashButton(button) {
  const label = button.dataset.label || button.textContent;
  button.dataset.label = label;
  button.textContent = 'Copied ✓';
  button.classList.add('is-done');
  setTimeout(() => {
    button.textContent = label;
    button.classList.remove('is-done');
  }, 1200);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

function currentTitle() {
  const tab = state.tab;
  if (!tab) return '';
  return cleanTitle(tab.title || '', tabUrl(tab), state.stripTitleSuffix);
}

function renderBadge(result) {
  const count = result ? result.removed.length : 0;
  if (!result || !result.supported) {
    els.badge.textContent = 'n/a';
    els.badge.className = 'badge badge-muted';
  } else if (count === 0) {
    els.badge.textContent = 'Clean';
    els.badge.className = 'badge badge-muted';
  } else {
    els.badge.textContent = `${count} stripped`;
    els.badge.className = 'badge badge-accent';
  }
}

function renderChips(result) {
  const chips = (result ? result.removed : []).map((key) => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = key;
    return chip;
  });
  els.chips.replaceChildren(...chips);
}

function render() {
  const result = state.result;
  const original = result ? result.original : '';
  const clean = result ? result.clean : '';

  els.original.textContent = original || '—';
  els.original.title = original;
  els.clean.textContent = clean || '—';
  els.clean.title = clean;
  els.unsupported.hidden = !result || result.supported || original === '';

  renderBadge(result);
  renderChips(result);

  const title = currentTitle();
  els.title.textContent = title || '—';
  els.title.title = title;

  const hasUrl = clean !== '';
  els.copyClean.disabled = !hasUrl;
  els.copyMd.disabled = !hasUrl;
}

async function windowTabs() {
  const tabs = await ext.tabs.query({ currentWindow: true });
  return tabs.filter((t) => isCleanable(tabUrl(t)));
}

async function handleCopyClean() {
  if (!state.result) return;
  const ok = await copyText(state.result.clean);
  if (ok) {
    flashButton(els.copyClean);
    const n = state.result.removed.length;
    setStatus(n > 0 ? `Copied · ${n} param${n === 1 ? '' : 's'} stripped` : 'Copied clean URL', true);
  } else {
    setStatus('Clipboard unavailable', false);
  }
}

async function handleCopyMd() {
  if (!state.result) return;
  const md = markdownLink(currentTitle(), state.result.clean);
  const ok = await copyText(md);
  if (ok) {
    flashButton(els.copyMd);
    setStatus('Copied Markdown link', true);
  } else {
    setStatus('Clipboard unavailable', false);
  }
}

async function handleCopyTabsMd() {
  try {
    const tabs = await windowTabs();
    if (tabs.length === 0) {
      setStatus('No web pages in this window', false);
      return;
    }
    let stripped = 0;
    const lines = tabs.map((t) => {
      const url = tabUrl(t);
      const res = cleanUrl(url);
      stripped += res.removed.length;
      const title = cleanTitle(t.title || '', url, state.stripTitleSuffix);
      return `- ${markdownLink(title, res.clean)}`;
    });
    const ok = await copyText(lines.join('\n'));
    if (ok) {
      flashButton(els.copyTabsMd);
      setStatus(`${tabs.length} tab${tabs.length === 1 ? '' : 's'} · ${stripped} params stripped`, true);
    } else {
      setStatus('Clipboard unavailable', false);
    }
  } catch {
    setStatus('Could not read tabs', false);
  }
}

async function handleCopyTabsUrls() {
  try {
    const tabs = await windowTabs();
    if (tabs.length === 0) {
      setStatus('No web pages in this window', false);
      return;
    }
    let stripped = 0;
    const urls = tabs.map((t) => {
      const res = cleanUrl(tabUrl(t));
      stripped += res.removed.length;
      return res.clean;
    });
    const ok = await copyText(urls.join('\n'));
    if (ok) {
      flashButton(els.copyTabsUrls);
      setStatus(`${urls.length} URL${urls.length === 1 ? '' : 's'} · ${stripped} params stripped`, true);
    } else {
      setStatus('Clipboard unavailable', false);
    }
  } catch {
    setStatus('Could not read tabs', false);
  }
}

async function handleToggle() {
  state.stripTitleSuffix = els.stripTitle.checked;
  render();
  try {
    await ext.storage.local.set({ stripTitleSuffix: state.stripTitleSuffix });
  } catch {
    /* non-fatal: setting simply won't persist */
  }
}

async function init() {
  els.copyClean.addEventListener('click', handleCopyClean);
  els.copyMd.addEventListener('click', handleCopyMd);
  els.copyTabsMd.addEventListener('click', handleCopyTabsMd);
  els.copyTabsUrls.addEventListener('click', handleCopyTabsUrls);
  els.stripTitle.addEventListener('change', handleToggle);

  try {
    const stored = await ext.storage.local.get(SETTINGS_DEFAULTS);
    state.stripTitleSuffix = stored.stripTitleSuffix !== false;
  } catch {
    state.stripTitleSuffix = SETTINGS_DEFAULTS.stripTitleSuffix;
  }
  els.stripTitle.checked = state.stripTitleSuffix;

  try {
    const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
    state.tab = tab || null;
    state.result = tab ? cleanUrl(tabUrl(tab)) : null;
  } catch {
    state.tab = null;
    state.result = null;
    setStatus('Could not read the active tab', false);
  }

  render();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
