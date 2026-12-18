/*
 * AI Chat Vault: page-side extractor.
 * Injected on demand via scripting.executeScript (activeTab). Runs fully locally.
 * Exposes globalThis.__aiChatVault.extract(): returns a plain serializable object.
 */
(() => {
  'use strict';

  const PH_OPEN = '\uE000';
  const PH_CLOSE = '\uE001';
  const PH_RE = /\uE000(\d+)\uE001/g;

  const LABELS = {
    chatgpt: 'ChatGPT',
    claude: 'Claude',
    gemini: 'Gemini',
    perplexity: 'Perplexity',
    generic: 'Web Page'
  };

  const SKIP_TAGS = new Set([
    'button', 'svg', 'style', 'script', 'noscript', 'template', 'input', 'textarea',
    'select', 'option', 'iframe', 'canvas', 'video', 'audio', 'object', 'embed',
    'form', 'mat-icon', 'link', 'meta'
  ]);
  const GENERIC_SKIP_TAGS = new Set(['nav', 'header', 'footer', 'aside']);
  const HIDDEN_CLASSES = ['sr-only', 'visually-hidden', 'cdk-visually-hidden'];
  const BLOCK_TAGS = new Set([
    'div', 'section', 'article', 'main', 'figure', 'figcaption', 'details', 'summary',
    'header', 'footer', 'aside', 'nav', 'dl', 'dt', 'dd', 'address', 'center'
  ]);

  /* ---------- helpers ---------- */

  function makeCtx(opts) {
    return { store: [], generic: Boolean(opts && opts.generic), wsCache: new WeakMap() };
  }

  function preservesWhitespace(el, ctx) {
    if (!el || el.nodeType !== 1) return false;
    if (ctx.wsCache.has(el)) return ctx.wsCache.get(el);
    let keep = false;
    try {
      const ws = getComputedStyle(el).whiteSpace;
      keep = ws === 'pre' || ws === 'pre-wrap' || ws === 'pre-line' || ws === 'break-spaces';
    } catch (_) {
      keep = false;
    }
    ctx.wsCache.set(el, keep);
    return keep;
  }

  function normalize(s) {
    return String(s)
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/, '').replace(/^ (?=\S)/, ''))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function oneLine(s) {
    return String(s).replace(/\s+/g, ' ').trim();
  }

  function outermost(els) {
    return els.filter((el) => !els.some((other) => other !== el && other.contains(el)));
  }

  function longestRun(text, ch) {
    let max = 0;
    let cur = 0;
    for (const c of text) {
      if (c === ch) {
        cur += 1;
        if (cur > max) max = cur;
      } else {
        cur = 0;
      }
    }
    return max;
  }

  function inlineCode(text) {
    const t = String(text).replace(/\n+/g, ' ');
    if (!t.trim()) return '';
    const fence = '`'.repeat(longestRun(t, '`') + 1);
    const pad = t.startsWith('`') || t.endsWith('`') ? ' ' : '';
    return `${fence}${pad}${t}${pad}${fence}`;
  }

  function wrapInline(inner, marker) {
    const t = inner.trim();
    if (!t) return inner;
    const lead = inner.match(/^\s*/)[0] ? ' ' : '';
    const trail = inner.match(/\s*$/)[0] ? ' ' : '';
    return `${lead}${marker}${t}${marker}${trail}`;
  }

  /* Prefix every line; also re-indent stored code blocks referenced on those lines. */
  function prefixLines(text, first, rest, ctx) {
    return text
      .split('\n')
      .map((line, i) => {
        PH_RE.lastIndex = 0;
        let m;
        while ((m = PH_RE.exec(line)) !== null) {
          const idx = Number(m[1]);
          const stored = ctx.store[idx];
          if (typeof stored === 'string') {
            ctx.store[idx] = stored
              .split('\n')
              .map((l, j) => (j === 0 ? l : rest + l))
              .join('\n');
          }
        }
        return (i === 0 ? first : rest) + line;
      })
      .join('\n');
  }

  function texOf(el) {
    const ann = el.querySelector('annotation[encoding="application/x-tex"]');
    return ann ? ann.textContent.trim() : '';
  }

  function mathOf(el) {
    const cl = el.classList;
    if (!cl) return null;
    const dm = el.getAttribute('data-math');
    if (dm !== null && (cl.contains('math-block') || cl.contains('math-inline'))) {
      return cl.contains('math-block') ? `\n\n$$\n${dm.trim()}\n$$\n\n` : `$${dm.trim()}$`;
    }
    if (cl.contains('katex-display')) {
      const tex = texOf(el);
      if (tex) return `\n\n$$\n${tex}\n$$\n\n`;
    }
    if (cl.contains('katex')) {
      const tex = texOf(el);
      if (tex) return `$${tex}$`;
    }
    return null;
  }

  function isHidden(el) {
    if (el.hidden) return true;
    if (el.getAttribute('aria-hidden') === 'true') return true;
    const cl = el.classList;
    return HIDDEN_CLASSES.some((c) => cl.contains(c));
  }

  /* ---------- code blocks ---------- */

  function normLang(raw) {
    let l = String(raw || '').trim().toLowerCase();
    if (!l) return '';
    const map = { 'c++': 'cpp', 'c#': 'csharp', 'f#': 'fsharp', 'objective-c': 'objectivec', 'shell': 'bash', 'plain text': 'text', 'plaintext': 'text' };
    if (map[l]) return map[l];
    l = l.replace(/\s+/g, '-');
    return /^[\w#+.-]{1,24}$/.test(l) ? l : '';
  }

  function directText(node) {
    let t = '';
    for (const c of node.childNodes) {
      if (c.nodeType === 3) t += c.nodeValue;
    }
    return t.trim();
  }

  const LANG_BLACKLIST = new Set(['copy', 'code', 'copy code', 'copied', 'edit', 'run', 'preview', 'download', 'wrap']);

  function detectLang(el, codeEl) {
    const nodes = [codeEl, el, codeEl && codeEl.parentElement].filter(Boolean);
    for (const n of nodes) {
      for (const c of Array.from(n.classList || [])) {
        const m = c.match(/^(?:language|lang)-([\w#+.-]+)$/i);
        if (m) return normLang(m[1]);
      }
    }
    const dl = el.getAttribute('data-language') || (codeEl && codeEl.getAttribute('data-language'));
    if (dl) return normLang(dl);

    let scope = el.closest('code-block');
    if (!scope) {
      const parent = el.parentElement;
      scope = parent && parent.children.length <= 3 ? parent : el;
    }
    const target = codeEl || el;
    const candidates = Array.from(
      scope.querySelectorAll('[class*="code-block-decoration"], [class*="code-block-decoration"] span, div, span')
    ).slice(0, 30);
    for (const c of candidates) {
      if (c === target || c.contains(target) || target.contains(c)) continue;
      // label must appear before the code in document order
      if (!(c.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      const t = directText(c);
      if (t && t.length <= 24 && /^[A-Za-z][\w#+. -]{0,23}$/.test(t) && !LANG_BLACKLIST.has(t.toLowerCase())) {
        const n = normLang(t);
        if (n) return n;
      }
    }
    return '';
  }

  function codeBlock(el, ctx) {
    const codeEl = el.localName === 'code' ? el : el.querySelector('code');
    const lang = detectLang(el, codeEl);
    let text;
    const cmLines = el.querySelectorAll('.cm-content .cm-line');
    if (cmLines.length) {
      text = Array.from(cmLines).map((l) => l.textContent).join('\n');
    } else if (codeEl) {
      text = codeEl.textContent;
    } else {
      const clone = el.cloneNode(true);
      clone.querySelectorAll('button, [class*="code-block-decoration"], [aria-hidden="true"]').forEach((n) => n.remove());
      text = clone.textContent;
    }
    text = String(text || '')
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .replace(/^(?:[ \t]*\n)+/, '')
      .replace(/\s+$/, '');
    if (!text) return '';
    const fence = '`'.repeat(Math.max(3, longestRun(text, '`') + 1));
    const idx = ctx.store.push(`${fence}${lang}\n${text}\n${fence}`) - 1;
    return `\n\n${PH_OPEN}${idx}${PH_CLOSE}\n\n`;
  }

  /* ---------- structural converters ---------- */

  function link(el, ctx) {
    const inner = kids(el, ctx);
    const text = oneLine(inner);
    if (!text) return '';
    const href = el.getAttribute('href');
    if (!href || href.startsWith('#') || /^(javascript|data|blob):/i.test(href)) return inner;
    let abs;
    try {
      abs = new URL(href, location.href).href;
    } catch (_) {
      return inner;
    }
    if (text === abs) return `<${abs}>`;
    const safeText = text.replace(/([[\]])/g, '\\$1');
    const safeUrl = abs.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/ /g, '%20');
    return `[${safeText}](${safeUrl})`;
  }

  function image(el) {
    const alt = oneLine(el.getAttribute('alt') || '');
    const src = el.getAttribute('src') || '';
    if (!/^https?:/i.test(src)) return alt ? `[image: ${alt}]` : '';
    return `![${alt.replace(/([[\]])/g, '\\$1')}](${src.replace(/\)/g, '%29').replace(/ /g, '%20')})`;
  }

  function listItem(li, marker, ctx) {
    let task = '';
    const cb = li.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]');
    if (cb) task = cb.checked ? '[x] ' : '[ ] ';
    const body = normalize(kids(li, ctx)).replace(/\n{2,}/g, '\n');
    const indent = ' '.repeat(marker.length + 1);
    return prefixLines(`${marker} ${task}${body}`, '', indent, ctx);
  }

  function list(el, ctx) {
    const ordered = el.localName === 'ol';
    let n = parseInt(el.getAttribute('start') || '1', 10);
    if (!Number.isFinite(n)) n = 1;
    const items = [];
    for (const child of el.children) {
      if (child.localName !== 'li') {
        const extra = normalize(walk(child, ctx));
        if (extra) items.push(extra);
        continue;
      }
      const marker = ordered ? `${n}.` : '-';
      n += 1;
      items.push(listItem(child, marker, ctx));
    }
    return items.length ? `\n\n${items.join('\n')}\n\n` : '';
  }

  function blockquote(el, ctx) {
    const body = normalize(kids(el, ctx));
    if (!body) return '';
    return `\n\n${prefixLines(body, '> ', '> ', ctx)}\n\n`;
  }

  function tableCell(cell, ctx) {
    let t = normalize(kids(cell, ctx));
    t = t.replace(PH_RE, (_, i) => {
      const s = ctx.store[Number(i)] || '';
      return inlineCode(s.split('\n').slice(1, -1).map((l) => l.trim()).join(' '));
    });
    return t.replace(/\n+/g, '<br>').replace(/\|/g, '\\|');
  }

  function table(el, ctx) {
    const rows = Array.from(el.rows && el.rows.length ? el.rows : el.querySelectorAll('tr'));
    if (!rows.length) return '';
    const matrix = rows.map((r) => Array.from(r.cells || r.children).map((c) => tableCell(c, ctx)));
    const cols = Math.max(0, ...matrix.map((r) => r.length));
    if (!cols) return '';
    const pad = (r) => {
      const out = r.slice();
      while (out.length < cols) out.push('');
      return out;
    };
    const line = (r) => `| ${pad(r).join(' | ')} |`;
    const out = [line(matrix[0]), line(new Array(cols).fill('---')), ...matrix.slice(1).map(line)];
    return `\n\n${out.join('\n')}\n\n`;
  }

  /* ---------- walker ---------- */

  function textOf(node, ctx) {
    const raw = node.nodeValue;
    if (!raw) return '';
    const t = raw.replace(/[\u200B\uFEFF]/g, '');
    if (preservesWhitespace(node.parentElement, ctx)) return t.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
    return t.replace(/\s+/g, ' ');
  }

  function kids(el, ctx) {
    let out = '';
    for (const c of el.childNodes) out += walk(c, ctx);
    return out;
  }

  function walk(node, ctx) {
    if (node.nodeType === 3) return textOf(node, ctx);
    if (node.nodeType !== 1) return '';
    const el = node;
    const tag = el.localName;
    if (SKIP_TAGS.has(tag)) return '';
    if (ctx.generic && GENERIC_SKIP_TAGS.has(tag)) return '';

    const math = mathOf(el);
    if (math !== null) return math;
    if (isHidden(el)) return '';

    switch (tag) {
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
        const t = oneLine(kids(el, ctx));
        return t ? `\n\n${'#'.repeat(Number(tag[1]))} ${t}\n\n` : '';
      }
      case 'p': {
        const t = kids(el, ctx).trim();
        return t ? `\n\n${t}\n\n` : '';
      }
      case 'br':
        return '\n';
      case 'hr':
        return '\n\n---\n\n';
      case 'strong': case 'b':
        return wrapInline(kids(el, ctx), '**');
      case 'em': case 'i': case 'cite':
        return wrapInline(kids(el, ctx), '*');
      case 'del': case 's': case 'strike':
        return wrapInline(kids(el, ctx), '~~');
      case 'code':
        return el.closest('pre') ? codeBlock(el, ctx) : inlineCode(el.textContent);
      case 'pre':
      case 'code-block':
        return codeBlock(el, ctx);
      case 'a':
        return link(el, ctx);
      case 'img':
        return image(el);
      case 'ul': case 'ol':
        return list(el, ctx);
      case 'li':
        return `\n${listItem(el, '-', ctx)}\n`;
      case 'blockquote':
        return blockquote(el, ctx);
      case 'table':
        return table(el, ctx);
      default:
        if (BLOCK_TAGS.has(tag)) return `\n\n${kids(el, ctx)}\n\n`;
        return kids(el, ctx);
    }
  }

  function toMarkdown(el, ctx) {
    const md = normalize(walk(el, ctx));
    return md.replace(PH_RE, (_, i) => ctx.store[Number(i)] || '').trim();
  }

  /* ---------- platform parsers: return [{ role, nodes }] ---------- */

  const PARSERS = {
    chatgpt() {
      const out = [];
      for (const el of document.querySelectorAll('[data-message-author-role]')) {
        const role = el.getAttribute('data-message-author-role');
        if (role !== 'user' && role !== 'assistant') continue;
        let nodes;
        if (role === 'assistant') {
          nodes = outermost(Array.from(el.querySelectorAll('.markdown')));
        } else {
          const u = el.querySelector('.whitespace-pre-wrap');
          nodes = u ? [u] : [];
        }
        out.push({ role, nodes: nodes.length ? nodes : [el] });
      }
      return out;
    },

    claude() {
      const sel = '[data-testid="user-message"], .font-claude-response, .font-claude-message, [data-testid="assistant-message"]';
      return outermost(Array.from(document.querySelectorAll(sel))).map((el) => ({
        role: el.matches('[data-testid="user-message"]') ? 'user' : 'assistant',
        nodes: [el]
      }));
    },

    gemini() {
      return Array.from(document.querySelectorAll('user-query, model-response')).map((el) => {
        if (el.localName === 'user-query') {
          return { role: 'user', nodes: [el.querySelector('.query-text') || el] };
        }
        const c = el.querySelector('message-content .markdown')
          || el.querySelector('message-content')
          || el.querySelector('.model-response-text')
          || el;
        return { role: 'assistant', nodes: [c] };
      });
    },

    perplexity() {
      const answerSel = '[id^="markdown-content-"], .prose';
      let els = outermost(Array.from(document.querySelectorAll('[class*="group/query"], [id^="markdown-content-"]')));
      if (!els.some((e) => e.matches(answerSel))) {
        const root = document.querySelector('main') || document.body;
        els = outermost(Array.from(root.querySelectorAll('h1, .prose')));
      }
      return els.map((el) => ({ role: el.matches(answerSel) ? 'assistant' : 'user', nodes: [el] }));
    },

    generic() {
      const roleFromAttr = (el) => {
        const v = [
          el.getAttribute('data-message-author-role'),
          el.getAttribute('data-role'),
          el.getAttribute('data-author')
        ].filter(Boolean).join(' ').toLowerCase();
        if (/user|human/.test(v)) return 'user';
        if (/assistant|bot|model|ai/.test(v)) return 'assistant';
        return null;
      };

      const attrEls = outermost(Array.from(document.querySelectorAll(
        '[data-message-author-role], [data-role="user"], [data-role="assistant"], [data-author="user"], [data-author="assistant"]'
      )));
      const fromAttr = attrEls.map((el) => ({ role: roleFromAttr(el), nodes: [el] })).filter((x) => x.role);
      if (fromAttr.length) return fromAttr;

      const arts = outermost(Array.from(document.querySelectorAll('article, [role="article"], [data-testid*="message"]')));
      if (arts.length >= 2) {
        let prev = 'assistant';
        return arts.map((el) => {
          const hint = [el.getAttribute('class'), el.id, el.getAttribute('aria-label'), el.getAttribute('data-testid')]
            .filter(Boolean).join(' ');
          let role;
          if (/user|human|\byou\b|prompt|query|question/i.test(hint)) role = 'user';
          else if (/assistant|\bbot\b|\bai\b|model|response|answer|gpt|claude|gemini/i.test(hint)) role = 'assistant';
          else role = prev === 'user' ? 'assistant' : 'user';
          prev = role;
          return { role, nodes: [el] };
        });
      }

      const root = document.querySelector('main, [role="main"]') || document.querySelector('article') || document.body;
      return root ? [{ role: 'assistant', nodes: [root] }] : [];
    }
  };

  function detectPlatform(host) {
    if (host === 'chatgpt.com' || host.endsWith('.chatgpt.com') || host === 'chat.openai.com') return 'chatgpt';
    if (host === 'claude.ai' || host.endsWith('.claude.ai')) return 'claude';
    if (host === 'gemini.google.com') return 'gemini';
    if (host === 'perplexity.ai' || host.endsWith('.perplexity.ai')) return 'perplexity';
    return 'generic';
  }

  function cleanTitle(platform, messages) {
    let t = (document.title || '').trim();
    t = t.replace(/\s*[-–—|·]\s*(ChatGPT|Claude|Google Gemini|Gemini|Perplexity)\s*$/i, '').trim();
    if (!t || /^(chatgpt|claude|gemini|google gemini|perplexity|new chat)$/i.test(t)) {
      const first = messages.find((m) => m.role === 'user');
      if (first) {
        const s = first.content.replace(/[`#>*_[\]]/g, '').replace(/\s+/g, ' ').trim();
        t = s.length > 80 ? `${s.slice(0, 79).trim()}…` : s;
      }
    }
    return t || `${LABELS[platform]} chat`;
  }

  function extract() {
    const host = location.hostname.replace(/^www\./, '').toLowerCase();
    const platform = detectPlatform(host);
    let raw = [];
    try {
      raw = PARSERS[platform]();
    } catch (_) {
      raw = [];
    }
    let fallback = false;
    if (!raw.length && platform !== 'generic') {
      raw = PARSERS.generic();
      fallback = true;
    }
    const genericMode = platform === 'generic' || fallback;

    const messages = [];
    for (const item of raw) {
      const ctx = makeCtx({ generic: genericMode });
      const parts = item.nodes.map((n) => toMarkdown(n, ctx)).filter(Boolean);
      const content = parts.join('\n\n').trim();
      if (!content) continue;
      const last = messages[messages.length - 1];
      if (last && last.role === item.role) last.content += `\n\n${content}`;
      else messages.push({ role: item.role, content });
    }

    return {
      ok: true,
      platform,
      platformLabel: LABELS[platform],
      fallback,
      title: cleanTitle(platform, messages),
      url: location.href,
      extractedAt: new Date().toISOString(),
      messages
    };
  }

  globalThis.__aiChatVault = { version: 1, extract };
})();
