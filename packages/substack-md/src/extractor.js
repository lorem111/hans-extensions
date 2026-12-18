/*
 * substack-md extractor
 * Injected on demand via scripting.executeScript (activeTab).
 * Pure DOM reading — never mutates the page, never fetches anything.
 * The IIFE's return value is the script's completion value (sent to the popup).
 */
(() => {
  "use strict";

  try {
    const doc = document;
    const loc = location;

    /* ---------------- helpers ---------------- */

    const norm = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();

    const meta = (sel) => {
      const el = doc.querySelector(sel);
      return el ? norm(el.getAttribute("content")) : "";
    };

    const textOf = (sel, scope = doc) => {
      try {
        const el = scope.querySelector(sel);
        return el ? norm(el.textContent) : "";
      } catch (_) {
        return "";
      }
    };

    const abs = (u) => {
      try {
        return new URL(u, loc.href).href;
      } catch (_) {
        return u || "";
      }
    };

    const mdUrl = (u) =>
      String(u).replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");

    const parseAttrs = (el) => {
      try {
        const raw = el.getAttribute("data-attrs");
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    };

    const longestRun = (s, ch) => {
      let max = 0;
      let cur = 0;
      for (const c of s) {
        if (c === ch) {
          cur += 1;
          if (cur > max) max = cur;
        } else {
          cur = 0;
        }
      }
      return max;
    };

    const WORD = /[\p{L}\p{N}]/u;

    function esc(s) {
      return s
        .replace(/[\\`*[\]$]/g, "\\$&")
        .replace(/~~/g, "\\~\\~")
        .replace(/<(?=[A-Za-z/!?])/g, "\\<")
        .replace(/_/g, (m, i, str) =>
          WORD.test(str[i - 1] || "") && WORD.test(str[i + 1] || "") ? "_" : "\\_"
        );
    }

    const block = (s) => {
      const t = String(s).trim();
      return t ? "\n\n" + t + "\n\n" : "";
    };

    const wrap = (s, mark) => {
      const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/);
      if (!m || !m[2]) return s;
      return m[1] + mark + m[2] + mark + m[3];
    };

    /* ---------------- JSON-LD ---------------- */

    const ldItems = [];
    const collect = (n) => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) {
        n.forEach(collect);
        return;
      }
      if (n["@graph"]) collect(n["@graph"]);
      ldItems.push(n);
    };
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        collect(JSON.parse(s.textContent));
      } catch (_) {
        /* ignore malformed JSON-LD */
      }
    }
    const ARTICLE_TYPES = /Article|BlogPosting|Posting|Report/i;
    const ld =
      ldItems.find((n) =>
        [].concat(n["@type"] || []).some((t) => ARTICLE_TYPES.test(String(t)))
      ) || {};
    const ldNames = (v) => {
      if (!v) return [];
      if (typeof v === "string") return [v];
      if (Array.isArray(v)) return v.flatMap(ldNames);
      if (typeof v === "object" && v.name) return [String(v.name)];
      return [];
    };

    /* ---------------- platform ---------------- */

    const host = loc.hostname;
    const generator = meta('meta[name="generator"]');
    let platform = "web";
    if (
      /(^|\.)substack\.com$/.test(host) ||
      doc.querySelector(
        '.available-content, .body.markup, link[href*="substackcdn.com"], script[src*="substackcdn.com"]'
      )
    ) {
      platform = "substack";
    } else if (/^ghost/i.test(generator) || doc.querySelector(".gh-content, .kg-card")) {
      platform = "ghost";
    } else if (
      /(^|\.)medium\.com$/.test(host) ||
      meta('meta[property="al:android:app_name"]').toLowerCase() === "medium" ||
      meta('meta[name="twitter:app:name:iphone"]').toLowerCase() === "medium"
    ) {
      platform = "medium";
    }

    /* ---------------- metadata ---------------- */

    const title = norm(
      textOf("h1.post-title") ||
        textOf('[data-testid="storyTitle"]') ||
        textOf(".gh-article-title") ||
        meta('meta[property="og:title"]') ||
        (typeof ld.headline === "string" ? ld.headline : "") ||
        meta('meta[name="twitter:title"]') ||
        textOf("article h1") ||
        textOf("h1") ||
        doc.title
    );

    const subtitle = norm(
      textOf("h3.subtitle") ||
        textOf(".post-header .subtitle") ||
        textOf(".pw-subtitle-paragraph") ||
        textOf(".gh-article-excerpt") ||
        textOf(".article-excerpt") ||
        textOf(".post-full-custom-excerpt") ||
        meta('meta[property="og:description"]') ||
        (typeof ld.description === "string" ? ld.description : "") ||
        meta('meta[name="description"]')
    );

    let authors = [...new Set(ldNames(ld.author).map(norm).filter(Boolean))];
    if (!authors.length) {
      const a =
        meta('meta[name="author"]') ||
        textOf('[data-testid="authorName"]') ||
        textOf(".gh-article-author-name") ||
        textOf('[rel="author"]') ||
        textOf(".byline .author") ||
        textOf(".author-name");
      const fromMeta = meta('meta[property="article:author"]');
      if (a) authors = [a];
      else if (fromMeta && !/^https?:/i.test(fromMeta)) authors = [fromMeta];
    }

    const publication = norm(
      meta('meta[property="og:site_name"]') ||
        ldNames(ld.publisher)[0] ||
        host.replace(/^www\./, "")
    );

    const timeEl = doc.querySelector("article time[datetime], time[datetime]");
    const published =
      meta('meta[property="article:published_time"]') ||
      (typeof ld.datePublished === "string" ? ld.datePublished : "") ||
      (timeEl ? timeEl.getAttribute("datetime") : "") ||
      meta('meta[name="date"]') ||
      meta('meta[name="pubdate"]') ||
      "";

    const modified =
      meta('meta[property="article:modified_time"]') ||
      (typeof ld.dateModified === "string" ? ld.dateModified : "") ||
      "";

    const canonEl = doc.querySelector('link[rel="canonical"]');
    const canonical = abs(
      (canonEl && canonEl.getAttribute("href")) || meta('meta[property="og:url"]') || loc.href
    );

    const image = meta('meta[property="og:image"]') ? abs(meta('meta[property="og:image"]')) : "";

    let tags = [...doc.querySelectorAll('meta[property="article:tag"]')]
      .map((m) => norm(m.getAttribute("content")))
      .filter(Boolean);
    if (!tags.length && ld.keywords) {
      tags = (Array.isArray(ld.keywords) ? ld.keywords : String(ld.keywords).split(","))
        .map(norm)
        .filter(Boolean);
    }
    tags = [...new Set(tags)].slice(0, 20);

    const lang = norm(doc.documentElement.getAttribute("lang") || "");

    const paywalled = !!doc.querySelector(
      '.paywall, [data-testid="paywall"], .paywall-title, .gh-post-upgrade-cta, .post-upgrade-cta, [data-testid="meter"]'
    );

    /* ---------------- root selection ---------------- */

    const ROOTS = {
      substack: [
        ".available-content .body.markup",
        ".body.markup",
        ".available-content",
        "article .post-content"
      ],
      ghost: [".gh-content", ".post-content", ".post-full-content", ".article-content", "article .content"],
      medium: ["article"],
      web: [
        '[itemprop="articleBody"]',
        "article .entry-content",
        ".entry-content",
        ".post-content",
        ".article-content",
        ".article-body",
        ".post-body",
        "article",
        '[role="main"] article'
      ]
    };

    const pick = (sels) => {
      for (const s of sels) {
        try {
          const el = doc.querySelector(s);
          if (el && norm(el.textContent).length > 80) return el;
        } catch (_) {
          /* skip invalid selector */
        }
      }
      return null;
    };

    function scoreRoot() {
      const scores = new Map();
      for (const p of doc.querySelectorAll("p, pre, blockquote")) {
        const len = norm(p.textContent).length;
        if (len < 40) continue;
        let el = p.parentElement;
        let w = 1;
        for (let i = 0; i < 3 && el && el !== doc.documentElement; i += 1) {
          scores.set(el, (scores.get(el) || 0) + len * w);
          w /= 2;
          el = el.parentElement;
        }
      }
      let best = null;
      let bestScore = 0;
      for (const [el, s] of scores) {
        let linkLen = 0;
        for (const a of el.querySelectorAll("a")) linkLen += a.textContent.length;
        const total = el.textContent.length || 1;
        const adj = s * (1 - Math.min(linkLen / total, 0.9));
        if (adj > bestScore) {
          bestScore = adj;
          best = el;
        }
      }
      return best || doc.querySelector("main") || doc.body;
    }

    const root = pick(ROOTS[platform]) || pick(ROOTS.web) || scoreRoot();
    const clone = root.cloneNode(true);

    /* ---------------- cleaning ---------------- */

    const JUNK = [
      "script", "style", "noscript", "template", "link", "meta", "object", "embed", "canvas", "svg",
      "button", "select", "textarea", "form", "dialog", 'input:not([type="checkbox"])',
      "[hidden]", '[style*="display:none"]', '[style*="display: none"]',
      ".sr-only", ".visually-hidden", ".screen-reader-text",
      /* Substack */
      ".subscription-widget-wrap", ".subscription-widget-wrap-editor", ".subscription-widget",
      ".subscribe-widget", '[data-component-name="SubscribeWidgetToDOM"]',
      '[data-component-name="SubscribeWidget"]', '[data-component-name="ButtonCreateButton"]',
      ".paywall", ".paywall-jump", ".paywall-title", ".button-wrapper", ".captioned-button-wrap",
      ".share-dialog", ".post-ufi", ".post-footer", ".post-header", ".publication-footer",
      ".image-link-expand", ".community-chat", ".comments-section",
      /* Ghost */
      ".kg-signup-card", ".gh-post-upgrade-cta", ".post-upgrade-cta", ".kg-cta-card", ".gh-subscribe",
      ".footer-cta",
      /* Medium */
      ".speechify-ignore", '[data-testid="headerSocialShare"]', '[data-testid="audioPlayButton"]',
      '[aria-label="responses"]',
      /* Generic long-form */
      "nav", "aside", "header", "footer", ".sharedaddy", ".share", ".shares", ".social-share",
      ".share-buttons", ".related-posts", ".jp-relatedposts", ".newsletter-signup",
      ".advert", ".advertisement", ".ad", ".ads", "#comments", ".comments"
    ];
    for (const sel of JUNK) {
      try {
        clone.querySelectorAll(sel).forEach((el) => el.remove());
      } catch (_) {
        /* skip invalid selector */
      }
    }

    const JUNK_TEXT =
      /^(subscribe( now)?|share( this post)?|share|leave a comment|upgrade to paid|give a gift subscription|get \d+% off.*|start writing|discussion about this post|ready for more\?|type your email…?|continue reading|sign up|read more|listen to this (post|article))$/i;
    const JUNK_START =
      /^(thanks for reading\b.*\bsubscribe|this post is for paid subscribers|keep reading with a \d+-day free trial|subscribe to .{1,80} to (keep reading|unlock)|you're currently a free subscriber)/i;
    for (const el of clone.querySelectorAll("p, div, li, h4, h5, h6, span")) {
      if (!el.isConnected && !clone.contains(el)) continue;
      if (el.querySelector("img, pre, table")) continue;
      const t = norm(el.textContent);
      if (t && t.length < 260 && (JUNK_TEXT.test(t) || JUNK_START.test(t))) el.remove();
    }

    // Remove duplicated title / subtitle from body
    const tn = title.toLowerCase();
    if (tn) {
      for (const h of clone.querySelectorAll("h1, h2")) {
        if (norm(h.textContent).toLowerCase() === tn) {
          h.remove();
          break;
        }
      }
    }
    const sn = subtitle.toLowerCase();
    if (sn) {
      const early = [...clone.querySelectorAll("h2, h3, h4, p, .pw-subtitle-paragraph")].slice(0, 4);
      for (const el of early) {
        if (norm(el.textContent).toLowerCase() === sn) {
          el.remove();
          break;
        }
      }
    }

    /* ---------------- footnotes ---------------- */

    const fnMap = new Map(); // element id -> label
    const fnDefs = []; // { label, el }
    const seenDefs = new Set();
    const cleanLabel = (s, i) => norm(s).replace(/[\s[\]^]+/g, "-") || String(i + 1);

    // Substack
    clone.querySelectorAll("div.footnote").forEach((el, i) => {
      const num = el.querySelector(".footnote-number");
      const label = cleanLabel(num ? num.textContent : "", i);
      if (el.id) fnMap.set(el.id, label);
      if (num && num.id) fnMap.set(num.id, label);
      fnMap.set("footnote-" + label, label);
      if (num) num.remove();
      fnDefs.push({ label, el: el.querySelector(".footnote-content") || el });
      seenDefs.add(el);
    });

    // Ghost / generic (markdown-it, kramdown, WordPress, Pandoc)
    let generic = [];
    try {
      generic = [
        ...clone.querySelectorAll(
          '.footnotes li[id], .footnote-list li[id], [role="doc-endnotes"] li[id], ol.footnotes li[id], li[id^="fn"]'
        )
      ];
    } catch (_) {
      generic = [];
    }
    generic.forEach((el, i) => {
      if (seenDefs.has(el)) return;
      seenDefs.add(el);
      const m = el.id.match(/(?:fn|footnote|note)[-:_]?([\w-]+)$/i);
      const label = cleanLabel(m ? m[1] : "", i);
      fnMap.set(el.id, label);
      fnDefs.push({ label, el });
    });

    for (const d of fnDefs) {
      try {
        d.el
          .querySelectorAll(
            'a.footnote-backref, a[href^="#fnref"], a[role="doc-backlink"], a[rev="footnote"], a.footnote-number'
          )
          .forEach((a) => a.remove());
      } catch (_) {
        /* noop */
      }
      d.el.querySelectorAll("a").forEach((a) => {
        if (/^\s*↩\uFE0E?\s*$/.test(a.textContent)) a.remove();
      });
    }
    try {
      clone
        .querySelectorAll('div.footnote, .footnotes, [role="doc-endnotes"], .footnote-list, hr.footnotes-sep')
        .forEach((el) => el.remove());
    } catch (_) {
      /* noop */
    }
    for (const d of fnDefs) if (d.el.parentNode && clone.contains(d.el)) d.el.remove();

    /* ---------------- converter ---------------- */

    const SKIP = new Set([
      "script", "style", "noscript", "template", "svg", "canvas", "button", "select", "textarea",
      "head", "meta", "link", "object", "embed", "dialog"
    ]);
    const BLOCK_TAGS = new Set([
      "address", "article", "aside", "div", "section", "main", "header", "footer", "nav", "fieldset",
      "form", "center", "hgroup", "details", "dl", "dd", "body"
    ]);
    const IMG_URL =
      /\.(png|jpe?g|gif|webp|avif|svg)(\?|#|$)|substackcdn\.com\/image|\/image\/fetch\//i;

    function convert(node, ctx) {
      let out = "";
      for (const child of node.childNodes) out += convNode(child, ctx);
      return out;
    }

    function parseSrcset(ss) {
      if (!ss) return "";
      let best = "";
      let bestW = -1;
      for (const part of ss.split(/,\s+/)) {
        const bits = part.trim().split(/\s+/);
        if (!bits[0]) continue;
        const d = bits[1] || "1x";
        const n = parseFloat(d) * (/x$/i.test(d) ? 1000 : 1);
        if (n > bestW) {
          bestW = n;
          best = bits[0];
        }
      }
      return best;
    }

    function bestSrc(img) {
      const w = parseInt(img.getAttribute("width"), 10);
      const h = parseInt(img.getAttribute("height"), 10);
      if (w === 1 || h === 1) return "";
      const candidates = [
        parseSrcset(img.getAttribute("srcset") || img.getAttribute("data-srcset")),
        img.getAttribute("data-src"),
        img.getAttribute("data-original"),
        img.getAttribute("data-lazy-src"),
        img.getAttribute("src")
      ];
      const pic = img.parentElement && img.parentElement.localName === "picture" ? img.parentElement : null;
      if (pic) {
        for (const s of pic.querySelectorAll("source")) {
          candidates.push(parseSrcset(s.getAttribute("srcset") || s.getAttribute("data-srcset")));
        }
      }
      for (const c of candidates) {
        if (c && !/^data:/i.test(c)) return abs(c);
      }
      return "";
    }

    function preText(node) {
      let s = "";
      for (const c of node.childNodes) {
        if (c.nodeType === 3) {
          s += c.data;
        } else if (c.nodeType === 1) {
          const t = c.localName;
          if (t === "br") {
            s += "\n";
          } else if (!SKIP.has(t)) {
            s += preText(c);
            if (/^(div|p|li|tr)$/.test(t) && !s.endsWith("\n")) s += "\n";
          }
        }
      }
      return s;
    }

    const detectLang = (el) => {
      if (!el) return "";
      const dl = el.getAttribute("data-language") || el.getAttribute("data-lang");
      if (dl) return dl.trim().split(/\s+/)[0];
      const m = (el.getAttribute("class") || "").match(/(?:language|lang|highlight)-([\w+#.-]+)/i);
      return m ? m[1] : "";
    };

    function quote(inner) {
      const t = inner.replace(/\n{3,}/g, "\n\n").trim();
      if (!t) return "";
      return block(t.split("\n").map((l) => (l ? "> " + l : ">")).join("\n"));
    }

    function embedLink(src) {
      const u = abs(src);
      if (!/^https?:/i.test(u)) return "";
      const yt = u.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]+)/i);
      if (yt) return block(`[YouTube video](https://www.youtube.com/watch?v=${yt[1]})`);
      const vimeo = u.match(/player\.vimeo\.com\/video\/(\d+)/i);
      if (vimeo) return block(`[Vimeo video](https://vimeo.com/${vimeo[1]})`);
      let label = "Embedded content";
      try {
        label = "Embed: " + new URL(u).hostname.replace(/^www\./, "");
      } catch (_) {
        /* noop */
      }
      return block(`[${esc(label)}](${mdUrl(u)})`);
    }

    function specialBlock(n, ctx) {
      const cl = n.classList;
      if (!cl || !cl.length) return null;

      if (cl.contains("youtube-wrap")) {
        const a = parseAttrs(n);
        if (a && a.videoId) return block(`[YouTube video](https://www.youtube.com/watch?v=${encodeURIComponent(a.videoId)})`);
        return null;
      }
      if (cl.contains("latex-rendered")) {
        const a = parseAttrs(n);
        const expr = a && (a.persistentExpression || a.expression);
        if (expr) return block("$$\n" + String(expr).trim() + "\n$$");
        return null;
      }
      if (cl.contains("tweet")) {
        const a = parseAttrs(n);
        if (a && (a.full_text || a.url)) {
          const lines = [];
          if (a.full_text) lines.push(esc(norm(a.full_text)));
          const who = [a.name, a.username ? "@" + a.username : ""].filter(Boolean).join(" ");
          const link = a.url ? ` [source](${mdUrl(a.url)})` : "";
          lines.push("", "— " + esc(who) + link);
          return quote(lines.join("\n"));
        }
        return null;
      }
      if (cl.contains("embedded-post-wrap") || cl.contains("embedded-publication-wrap")) {
        const a = parseAttrs(n) || {};
        const link = n.querySelector("a[href]");
        const url = a.url || (link ? link.href : "");
        const t = norm(a.title || textOf(".embedded-post-title", n) || (link ? link.textContent : ""));
        if (url) return block(`[${esc(t || url)}](${mdUrl(abs(url))})`);
        return null;
      }
      if (cl.contains("pullquote")) return quote(convert(n, ctx));
      if (cl.contains("kg-bookmark-card")) {
        const link = n.querySelector("a.kg-bookmark-container, a[href]");
        if (!link) return null;
        const t = textOf(".kg-bookmark-title", n) || norm(link.textContent) || link.href;
        return block(`[${esc(t)}](${mdUrl(link.href)})`);
      }
      if (cl.contains("kg-callout-card")) {
        const inner = n.querySelector(".kg-callout-text") || n;
        return quote(convert(inner, ctx));
      }
      return null;
    }

    function listMd(n, ctx) {
      const ordered = n.localName === "ol";
      let i = ordered ? parseInt(n.getAttribute("start"), 10) || 1 : 0;
      const items = [];
      for (const li of n.children) {
        if (li.localName !== "li") {
          const s = convNode(li, ctx).trim();
          if (s) items.push(s);
          continue;
        }
        const marker = ordered ? `${i++}. ` : "- ";
        const pad = " ".repeat(marker.length);
        let body = convert(li, ctx)
          .replace(/\n{3,}/g, "\n\n")
          .trim()
          .replace(/\n{2,}(?=[ ]*(?:[-*+]|\d+\.) )/g, "\n");
        if (!body) continue;
        body = body
          .split("\n")
          .map((l, k) => (k === 0 ? marker + l : l ? pad + l : ""))
          .join("\n");
        items.push(body);
      }
      const loose = items.some((s) => s.includes("\n\n"));
      return block(items.join(loose ? "\n\n" : "\n"));
    }

    function tableMd(t, ctx) {
      const rows = Array.from(t.rows || []);
      if (!rows.length) return "";
      const cap = t.caption ? norm(t.caption.textContent) : "";
      const maxCells = Math.max(...rows.map((r) => r.cells.length));
      if (maxCells <= 1) {
        // layout table: render cells as plain blocks
        return block(
          rows
            .map((r) => (r.cells[0] ? convert(r.cells[0], ctx).trim() : ""))
            .filter(Boolean)
            .join("\n\n")
        );
      }
      const grid = rows.map((r) => {
        const cells = [];
        for (const c of r.cells) {
          const v = convert(c, ctx)
            .replace(/\s*\n+\s*/g, " <br> ")
            .replace(/^(?:\s*<br>\s*)+|(?:\s*<br>\s*)+$/g, "")
            .replace(/\|/g, "\\|")
            .trim();
          cells.push(v);
          const span = Math.min(parseInt(c.getAttribute("colspan"), 10) || 1, 20);
          for (let k = 1; k < span; k += 1) cells.push("");
        }
        return cells;
      });
      const cols = Math.max(...grid.map((r) => r.length));
      const line = (r) => {
        const cells = r.slice();
        while (cells.length < cols) cells.push("");
        return "| " + cells.join(" | ") + " |";
      };
      const out = [line(grid[0]), "| " + Array(cols).fill("---").join(" | ") + " |", ...grid.slice(1).map(line)];
      return block((cap ? "*" + esc(cap) + "*\n\n" : "") + out.join("\n"));
    }

    function convNode(n, ctx) {
      if (n.nodeType === 3) {
        if (ctx.pre) return n.data;
        return esc(n.data.replace(/\s+/g, " "));
      }
      if (n.nodeType !== 1) return "";
      const tag = n.localName;
      if (SKIP.has(tag)) return "";

      const special = specialBlock(n, ctx);
      if (special !== null) return special;

      switch (tag) {
        case "h1":
        case "h2":
        case "h3":
        case "h4":
        case "h5":
        case "h6": {
          const t = convert(n, ctx).replace(/\s+/g, " ").trim();
          return t ? block("#".repeat(Number(tag[1])) + " " + t) : "";
        }
        case "p": {
          let t = convert(n, ctx).trim();
          if (!t) return "";
          if (/^(#{1,6}\s|>|[-+]\s)/.test(t)) t = "\\" + t;
          t = t.replace(/^(\d+)([.)])(\s)/, "$1\\$2$3");
          return block(t);
        }
        case "br":
          return "  \n";
        case "hr":
          return block("---");
        case "strong":
        case "b":
          return wrap(convert(n, ctx), "**");
        case "em":
        case "i":
        case "cite":
          return wrap(convert(n, ctx), "*");
        case "s":
        case "del":
        case "strike":
          return wrap(convert(n, ctx), "~~");
        case "mark":
          return wrap(convert(n, ctx), "==");
        case "q":
          return "“" + convert(n, ctx) + "”";
        case "sup":
        case "sub": {
          const inner = convert(n, ctx);
          if (/^\s*\[\^[^\]]+\]\s*$/.test(inner)) return inner.trim();
          const t = inner.trim();
          return t ? `<${tag}>${t}</${tag}>` : "";
        }
        case "code":
        case "kbd":
        case "samp": {
          const t = n.textContent.replace(/\s+/g, " ");
          if (!t.trim()) return t;
          const f = "`".repeat(longestRun(t, "`") + 1);
          const pad = t.startsWith("`") || t.endsWith("`") ? " " : "";
          return f + pad + t + pad + f;
        }
        case "pre": {
          const codeEl = n.querySelector("code");
          const lang = detectLang(n) || detectLang(codeEl);
          const code = preText(n).replace(/^\n+/, "").replace(/\s+$/, "");
          if (!code) return "";
          const fence = "`".repeat(Math.max(3, longestRun(code, "`") + 1));
          return "\n\n" + fence + lang + "\n" + code + "\n" + fence + "\n\n";
        }
        case "blockquote":
          return quote(convert(n, ctx));
        case "ul":
        case "ol":
          return listMd(n, ctx);
        case "li": {
          const t = convert(n, ctx).trim();
          return t ? block("- " + t) : "";
        }
        case "dt": {
          const t = convert(n, ctx).replace(/\s+/g, " ").trim();
          return t ? block("**" + t + "**") : "";
        }
        case "summary": {
          const t = convert(n, ctx).replace(/\s+/g, " ").trim();
          return t ? block("**" + t + "**") : "";
        }
        case "input":
          return n.getAttribute("type") === "checkbox"
            ? n.hasAttribute("checked") || n.checked
              ? "[x] "
              : "[ ] "
            : "";
        case "a": {
          const raw = (n.getAttribute("href") || "").trim();
          if (raw.startsWith("#")) {
            let id = raw.slice(1);
            try {
              id = decodeURIComponent(id);
            } catch (_) {
              /* keep raw */
            }
            if (ctx.fn.has(id)) return `[^${ctx.fn.get(id)}]`;
          }
          const inner = convert(n, ctx);
          const hasImg = /!\[[^\]]*\]\(/.test(inner);
          const text = hasImg ? inner.trim() : inner.replace(/\s*\n+\s*/g, " ").trim();
          if (!text) return "";
          if (!raw || /^(javascript:|#)/i.test(raw)) return inner;
          const href = abs(raw);
          if (hasImg && !norm(n.textContent) && (n.classList.contains("image-link") || IMG_URL.test(href))) {
            return inner;
          }
          const lead = inner.match(/^\s*/)[0] ? " " : "";
          const trail = inner.match(/\s*$/)[0] ? " " : "";
          if (!hasImg && (text === esc(href) || text === esc(raw))) return lead + "<" + href + ">" + trail;
          return lead + "[" + text + "](" + mdUrl(href) + ")" + trail;
        }
        case "img": {
          if (!ctx.images) return "";
          const src = bestSrc(n);
          if (!src) return "";
          const alt = norm(n.getAttribute("alt") || n.getAttribute("title") || "").replace(/[[\]\\]/g, "\\$&");
          return "![" + alt + "](" + mdUrl(src) + ")";
        }
        case "picture": {
          const img = n.querySelector("img");
          return img ? convNode(img, ctx) : "";
        }
        case "figure": {
          const cap = n.querySelector("figcaption");
          const capText = cap ? convert(cap, ctx).replace(/\s*\n+\s*/g, " ").trim() : "";
          const body = convert(n, ctx).trim();
          if (!body) return "";
          return block(body + (capText ? "\n\n*" + capText.replace(/^\*+|\*+$/g, "") + "*" : ""));
        }
        case "figcaption": {
          if (n.closest("figure")) return "";
          const t = convert(n, ctx).replace(/\s+/g, " ").trim();
          return t ? block("*" + t + "*") : "";
        }
        case "table":
          return tableMd(n, ctx);
        case "iframe": {
          const src = n.getAttribute("src") || n.getAttribute("data-src");
          return src && !/^about:/i.test(src) ? embedLink(src) : "";
        }
        case "video":
        case "audio": {
          const s = n.getAttribute("src") || (n.querySelector("source[src]") || { getAttribute: () => "" }).getAttribute("src");
          if (!s) return "";
          return block(`[${tag === "video" ? "Video" : "Audio"}](${mdUrl(abs(s))})`);
        }
        default:
          return BLOCK_TAGS.has(tag) ? block(convert(n, ctx)) : convert(n, ctx);
      }
    }

    function tidy(md) {
      const lines = String(md).replace(/\r/g, "").split("\n");
      const out = [];
      let fence = null;
      let blank = 0;
      for (let line of lines) {
        if (fence) {
          out.push(line);
          const t = line.trim();
          const close = t.match(/^(`{3,}|~{3,})$/);
          if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
          continue;
        }
        const open = line.match(/^\s*(`{3,}|~{3,})/);
        if (open) {
          fence = open[1];
          blank = 0;
          out.push(line.replace(/\s+$/, ""));
          continue;
        }
        const hard = / {2}$/.test(line) && line.trim();
        line = line.replace(/(\S) {2,}(?=\S)/g, "$1 ").replace(/\s+$/, "");
        if (!line.trim()) {
          blank += 1;
          if (blank > 1) continue;
          out.push("");
          continue;
        }
        if (hard) line += "  ";
        blank = 0;
        out.push(line);
      }
      return out.join("\n").replace(/ {2}\n(?=\n|$)/g, "\n").trim();
    }

    function render(images) {
      const ctx = { images, fn: fnMap, pre: false };
      const body = convert(clone, ctx);
      const notes = fnDefs
        .map((d) => {
          let c = tidy(convert(d.el, ctx));
          if (!c) return "";
          c = c
            .split("\n")
            .map((l, i) => (i === 0 ? l : l ? "    " + l : ""))
            .join("\n");
          return `[^${d.label}]: ${c}`;
        })
        .filter(Boolean);
      return tidy(body + (notes.length ? "\n\n" + notes.join("\n\n") : ""));
    }

    return {
      ok: true,
      extractor: "substack-md",
      platform,
      title: title || "Untitled",
      subtitle: subtitle && subtitle.toLowerCase() !== tn ? subtitle : "",
      authors,
      publication,
      published,
      modified,
      canonical,
      url: loc.href,
      image,
      tags,
      lang,
      paywalled,
      footnotes: fnDefs.length,
      imageCount: clone.querySelectorAll("img").length,
      markdown: render(true),
      markdownNoImages: render(false)
    };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
})();
