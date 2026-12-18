'use strict';

const ext = globalThis.browser ?? globalThis.chrome;

const $ = (id) => document.getElementById(id);

const PLATFORM_COLORS = {
  chatgpt: '#10A37F',
  claude: '#D97757',
  gemini: '#8AB4F8',
  perplexity: '#20B8CD',
  generic: '#A1A1AA'
};

const FORMATS = {
  md: { ext: 'md', mime: 'text/markdown', label: 'Markdown' },
  obsidian: { ext: 'md', mime: 'text/markdown', label: 'Obsidian' },
  json: { ext: 'json', mime: 'application/json', label: 'JSON' }
};

const PREVIEW_LIMIT = 12000;

const state = {
  data: null,
  format: 'md',
  assistantOnly: false,
  output: '',
  busy: false
};

/* ---------- utilities ---------- */

function setStatus(msg, kind) {
  const el = $('status');
  el.textContent = msg || '';
  el.classList.toggle('error', kind === 'error');
  el.classList.toggle('ok', kind === 'ok');
}

function compact(n) {
  if (n < 1000) return String(n);
  if (n < 100000) return `${(n / 1000).toFixed(1)}k`;
  return `${Math.round(n / 1000)}k`;
}

function bytesLabel(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function estimateTokens(messages) {
  let chars = 0;
  let words = 0;
  for (const m of messages) {
    chars += m.content.length;
    const w = m.content.trim().split(/\s+/);
    words += w[0] ? w.length : 0;
  }
  return Math.round((chars / 4 + words * 1.33) / 2);
}

function slugify(s) {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}

function yamlStr(s) {
  return JSON.stringify(String(s ?? ''));
}

function safeUrl(u) {
  return String(u || '').replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/ /g, '%20');
}

function fmtDate(iso) {
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  } catch (_) {
    return iso;
  }
}

function roleName(role) {
  return role === 'user' ? 'User' : 'Assistant';
}

function filteredMessages() {
  if (!state.data) return [];
  const msgs = state.data.messages || [];
  return state.assistantOnly ? msgs.filter((m) => m.role === 'assistant') : msgs;
}

function filename() {
  const d = state.data;
  const base = slugify(d?.title) || `${slugify(d?.platformLabel) || 'ai'}-chat`;
  const date = (d?.extractedAt || new Date().toISOString()).slice(0, 10);
  return `${base}-${date}.${FORMATS[state.format].ext}`;
}

/* ---------- exporters ---------- */

function buildMarkdown(d, msgs) {
  const head = [
    `# ${d.title}`,
    '',
    `> **Source:** [${d.platformLabel}](${safeUrl(d.url)})  `,
    `> **Exported:** ${fmtDate(d.extractedAt)} · **Turns:** ${msgs.length}${state.assistantOnly ? ' (assistant only)' : ''}`,
    '',
    '---',
    ''
  ].join('\n');
  const body = msgs.map((m) => `## ${roleName(m.role)}\n\n${m.content}`).join('\n\n---\n\n');
  return `${head}\n${body}\n`;
}

function buildObsidian(d, msgs) {
  const platformTag = slugify(d.platformLabel) || 'web';
  const fm = [
    '---',
    `title: ${yamlStr(d.title)}`,
    `source: ${yamlStr(d.url)}`,
    `platform: ${yamlStr(d.platformLabel)}`,
    `created: ${d.extractedAt}`,
    `turns: ${msgs.length}`,
    `assistant_only: ${state.assistantOnly}`,
    'tags:',
    '  - ai-chat',
    `  - ${platformTag}`,
    '---',
    '',
    `# ${d.title}`,
    ''
  ].join('\n');
  const body = msgs.map((m) => {
    if (m.role === 'user') {
      const quoted = m.content.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
      return `> [!question] User\n${quoted}`;
    }
    return `## Assistant\n\n${m.content}`;
  }).join('\n\n');
  return `${fm}\n${body}\n`;
}

function buildJson(d, msgs) {
  return `${JSON.stringify({
    title: d.title,
    platform: d.platformLabel,
    platformId: d.platform,
    url: d.url,
    exportedAt: d.extractedAt,
    assistantOnly: state.assistantOnly,
    turnCount: msgs.length,
    messages: msgs.map((m, i) => ({ index: i + 1, role: m.role, content: m.content }))
  }, null, 2)}\n`;
}

function buildOutput() {
  const d = state.data;
  const msgs = filteredMessages();
  if (!d || !msgs.length) return '';
  if (state.format === 'json') return buildJson(d, msgs);
  if (state.format === 'obsidian') return buildObsidian(d, msgs);
  return buildMarkdown(d, msgs);
}

/* ---------- rendering ---------- */

function renderBadge() {
  const d = state.data;
  const badge = $('badge');
  const key = d?.platform || 'generic';
  badge.style.setProperty('--badge', PLATFORM_COLORS[key] || PLATFORM_COLORS.generic);
  $('badgeText').textContent = d ? (d.fallback ? `${d.platformLabel} · generic` : d.platformLabel) : 'No page';
}

function render() {
  renderBadge();
  const all = state.data?.messages || [];
  const msgs = filteredMessages();
  state.output = buildOutput();

  const users = all.filter((m) => m.role === 'user').length;
  const bots = all.length - users;
  $('statTurns').textContent = state.data ? String(msgs.length) : '—';
  $('statSplit').textContent = state.data ? `${users} you · ${bots} AI` : '\u00a0';
  $('statTokens').textContent = state.data ? `~${compact(estimateTokens(msgs))}` : '—';

  const size = new Blob([state.output]).size;
  $('statSize').textContent = state.output ? bytesLabel(size) : '—';
  $('statFile').textContent = state.output ? `.${FORMATS[state.format].ext}` : '\u00a0';

  const preview = $('preview');
  if (state.output.length > PREVIEW_LIMIT) {
    preview.textContent = `${state.output.slice(0, PREVIEW_LIMIT)}\n\n… preview truncated — full content is exported.`;
  } else {
    preview.textContent = state.output;
  }
  $('previewMeta').textContent = state.output ? `${state.output.split('\n').length} lines` : '';

  const disabled = state.busy || !state.output;
  $('copyBtn').disabled = disabled;
  $('downloadBtn').disabled = disabled;
}

function flash(btn, text) {
  const original = btn.dataset.label || btn.textContent;
  btn.dataset.label = original;
  btn.textContent = text;
  btn.classList.add('done');
  clearTimeout(Number(btn.dataset.timer || 0));
  btn.dataset.timer = String(setTimeout(() => {
    btn.textContent = original;
    btn.classList.remove('done');
  }, 1400));
}

/* ---------- actions ---------- */

async function scan() {
  state.busy = true;
  state.data = null;
  render();
  $('badgeText').textContent = 'Scanning…';
  setStatus('Scanning conversation…');
  try {
    const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
    if (!tab || typeof tab.id !== 'number') throw new Error('No active tab found.');
    if (tab.url && !/^https?:/i.test(tab.url)) {
      throw new Error('Open a ChatGPT, Claude, Gemini or Perplexity chat to export.');
    }
    await ext.scripting.executeScript({ target: { tabId: tab.id }, files: ['parsers.js'] });
    const results = await ext.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => (globalThis.__aiChatVault ? globalThis.__aiChatVault.extract() : null)
    });
    const data = results && results[0] ? results[0].result : null;
    if (!data || !data.ok) throw new Error('Could not read this page.');
    state.data = data;
    state.busy = false;
    render();
    if (!data.messages.length) {
      setStatus('No chat messages found on this page.', 'error');
    } else if (data.fallback) {
      setStatus('Layout not recognized — used generic extraction.');
    } else {
      setStatus(`Ready · ${data.messages.length} turns captured locally.`, 'ok');
    }
  } catch (err) {
    state.busy = false;
    state.data = null;
    render();
    const msg = String(err && err.message ? err.message : err);
    const friendly = /cannot|permission|access|scripting|extensions gallery|privileged/i.test(msg)
      ? 'This page is protected by the browser and can’t be read.'
      : msg;
    setStatus(friendly, 'error');
  }
}

function legacyCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch (_) {
    ok = false;
  }
  ta.remove();
  return ok;
}

async function copyExport() {
  if (!state.output) return;
  let ok = false;
  try {
    await navigator.clipboard.writeText(state.output);
    ok = true;
  } catch (_) {
    ok = legacyCopy(state.output);
  }
  if (ok) {
    flash($('copyBtn'), 'Copied ✓');
    setStatus(`Copied ${FORMATS[state.format].label} export to clipboard.`, 'ok');
  } else {
    setStatus('Clipboard unavailable — use Download File instead.', 'error');
  }
}

function downloadExport() {
  if (!state.output) return;
  const fmt = FORMATS[state.format];
  const blob = new Blob([state.output], { type: `${fmt.mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename();
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
  flash($('downloadBtn'), 'Saved ✓');
  setStatus(`Saved ${a.download}`, 'ok');
}

async function savePrefs() {
  try {
    await ext.storage.local.set({ format: state.format, assistantOnly: state.assistantOnly });
  } catch (_) {
    /* storage optional */
  }
}

async function loadPrefs() {
  try {
    const saved = await ext.storage.local.get(['format', 'assistantOnly']);
    if (saved && FORMATS[saved.format]) state.format = saved.format;
    if (saved && typeof saved.assistantOnly === 'boolean') state.assistantOnly = saved.assistantOnly;
  } catch (_) {
    /* defaults */
  }
}

async function init() {
  await loadPrefs();

  for (const radio of document.querySelectorAll('input[name="format"]')) {
    radio.checked = radio.value === state.format;
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      state.format = radio.value;
      savePrefs();
      render();
    });
  }

  const only = $('assistantOnly');
  only.checked = state.assistantOnly;
  only.addEventListener('change', () => {
    state.assistantOnly = only.checked;
    savePrefs();
    render();
  });

  $('copyBtn').addEventListener('click', copyExport);
  $('downloadBtn').addEventListener('click', downloadExport);
  $('rescanBtn').addEventListener('click', scan);

  await scan();
}

document.addEventListener('DOMContentLoaded', init);
