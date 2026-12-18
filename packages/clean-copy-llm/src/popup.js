/* Clean Copy for LLMs — Pure DOM-to-Markdown extractor (zero innerHTML, zero dependencies) */
(function () {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : chrome;
  const PREFS_KEY = "clean_copy_llm_prefs_v1";

  const elTitle = document.getElementById("pageTitle");
  const elStats = document.getElementById("statsLine");
  const elTokens = document.getElementById("tokenBadge");
  const elPreview = document.getElementById("preview");
  const elStatus = document.getElementById("status");

  const optFrontmatter = document.getElementById("optFrontmatter");
  const optLinks = document.getElementById("optLinks");
  const optImages = document.getElementById("optImages");
  const optSelection = document.getElementById("optSelection");

  let lastPayload = null;

  function setStatus(msg, isErr) {
    elStatus.textContent = msg || "";
    elStatus.classList.toggle("err", Boolean(isErr));
  }

  function estimateTokens(text) {
    if (!text) return 0;
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    const byChars = Math.ceil(text.length / 4);
    const byWords = Math.ceil(words * 1.33);
    return Math.max(1, Math.round((byChars + byWords) / 2));
  }

  function loadPrefs() {
    return new Promise((resolve) => {
      if (!api || !api.storage || !api.storage.local) {
        resolve({});
        return;
      }
      api.storage.local.get(PREFS_KEY, (res) => {
        resolve((res && res[PREFS_KEY]) || {});
      });
    });
  }

  function savePrefs() {
    if (!api || !api.storage || !api.storage.local) return;
    const prefs = {
      frontmatter: optFrontmatter.checked,
      links: optLinks.checked,
      images: optImages.checked,
      selection: optSelection.checked,
    };
    api.storage.local.set({ [PREFS_KEY]: prefs });
  }

  /* Injected into the active tab via chrome.scripting.executeScript */
  function extractPageInTab(options) {
    const SKIP_TAGS = new Set([
      "SCRIPT", "STYLE", "NOSCRIPT", "SVG", "CANVAS", "IFRAME",
      "TEMPLATE", "HEAD", "AUDIO", "VIDEO", "BUTTON", "INPUT",
      "SELECT", "TEXTAREA", "FORM"
    ]);
    const CHROME_SELECTOR = [
      "nav", "header", "footer", "aside",
      "[role='navigation']", "[role='banner']", "[role='contentinfo']",
      "[aria-hidden='true']", ".sidebar", ".comments", "#comments",
      ".cookie-banner", ".newsletter-signup"
    ].join(",");

    function isHidden(el) {
      if (!el || el.nodeType !== 1) return false;
      if (el.hidden || el.getAttribute("aria-hidden") === "true") return true;
      const st = window.getComputedStyle(el);
      return st && (st.display === "none" || st.visibility === "hidden");
    }

    function cleanText(s) {
      return (s || "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ");
    }

    function absUrl(href) {
      if (!href) return "";
      try {
        const u = new URL(href, document.baseURI);
        if (u.protocol !== "http:" && u.protocol !== "https:") return "";
        return u.href;
      } catch (_e) {
        return "";
      }
    }

    function tableToMd(table) {
      const rows = Array.from(table.querySelectorAll("tr"));
      if (!rows.length) return "";
      const grid = rows.map((tr) =>
        Array.from(tr.children).map((cell) =>
          cleanText(cell.textContent).trim().replace(/\|/g, "\\|").replace(/\n+/g, " ")
        )
      ).filter((r) => r.length > 0);
      if (!grid.length) return "";
      const cols = Math.max.apply(null, grid.map((r) => r.length));
      const pad = (r) => {
        const copy = r.slice();
        while (copy.length < cols) copy.push("");
        return "| " + copy.join(" | ") + " |";
      };
      const sep = "| " + new Array(cols).fill("---").join(" | ") + " |";
      return "\n\n" + pad(grid[0]) + "\n" + sep + "\n" + grid.slice(1).map(pad).join("\n") + "\n\n";
    }

    function nodeToMd(node, listDepth) {
      if (!node) return "";
      if (node.nodeType === 3) {
        return cleanText(node.nodeValue);
      }
      if (node.nodeType !== 1) return "";
      const tag = node.tagName;
      if (SKIP_TAGS.has(tag) || isHidden(node)) return "";

      if (tag === "BR") return "  \n";
      if (tag === "HR") return "\n\n---\n\n";

      if (tag === "IMG") {
        if (!options.images) return "";
        const src = absUrl(node.getAttribute("src") || "");
        const alt = cleanText(node.getAttribute("alt") || "").trim();
        return src ? `![${alt}](${src})` : "";
      }

      if (tag === "PRE") {
        const codeEl = node.querySelector("code");
        const raw = (codeEl ? codeEl.textContent : node.textContent) || "";
        const cls = (codeEl && codeEl.className) || node.className || "";
        const langMatch = cls.match(/language-([a-z0-9_+-]+)/i);
        const lang = langMatch ? langMatch[1] : "";
        return "\n\n```" + lang + "\n" + raw.replace(/\n$/, "") + "\n```\n\n";
      }

      if (tag === "CODE") {
        const txt = (node.textContent || "").trim();
        return txt ? "`" + txt.replace(/`/g, "\\`") + "`" : "";
      }

      if (tag === "TABLE") {
        return tableToMd(node);
      }

      const childMd = () =>
        Array.from(node.childNodes)
          .map((c) => nodeToMd(c, listDepth))
          .join("");

      if (/^H[1-6]$/.test(tag)) {
        const lvl = Number(tag.slice(1));
        const txt = childMd().trim();
        return txt ? "\n\n" + "#".repeat(lvl) + " " + txt + "\n\n" : "";
      }

      if (tag === "P") {
        const txt = childMd().trim();
        return txt ? "\n\n" + txt + "\n\n" : "";
      }

      if (tag === "BLOCKQUOTE") {
        const txt = childMd().trim();
        if (!txt) return "";
        return "\n\n" + txt.split("\n").map((l) => "> " + l).join("\n") + "\n\n";
      }

      if (tag === "STRONG" || tag === "B") {
        const txt = childMd().trim();
        return txt ? "**" + txt + "**" : "";
      }

      if (tag === "EM" || tag === "I") {
        const txt = childMd().trim();
        return txt ? "*" + txt + "*" : "";
      }

      if (tag === "A") {
        const txt = childMd().trim();
        if (!txt) return "";
        if (!options.links) return txt;
        const href = absUrl(node.getAttribute("href") || "");
        return href ? `[${txt}](${href})` : txt;
      }

      if (tag === "UL" || tag === "OL") {
        const items = Array.from(node.children).filter((c) => c.tagName === "LI");
        const indent = "  ".repeat(listDepth);
        const lines = items.map((li, idx) => {
          const prefix = tag === "OL" ? `${idx + 1}. ` : "- ";
          const body = Array.from(li.childNodes)
            .map((c) => nodeToMd(c, listDepth + 1))
            .join("")
            .trim()
            .replace(/\n{2,}/g, "\n" + indent + "  ");
          return indent + prefix + body;
        }).filter(Boolean);
        return lines.length ? "\n\n" + lines.join("\n") + "\n\n" : "";
      }

      return childMd();
    }

    function pickRoot() {
      if (options.selection) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
          const wrap = document.createElement("div");
          for (let i = 0; i < sel.rangeCount; i++) {
            wrap.appendChild(sel.getRangeAt(i).cloneContents());
          }
          return { node: wrap, usedSelection: true };
        }
      }
      const candidates = [
        document.querySelector("article"),
        document.querySelector("main"),
        document.querySelector("[role='main']"),
        document.body
      ].filter(Boolean);

      let best = document.body;
      let bestScore = 0;
      for (const el of candidates) {
        const textLen = (el.innerText || "").trim().length;
        if (textLen > 240 && (el.tagName === "ARTICLE" || el.tagName === "MAIN" || textLen > bestScore)) {
          best = el;
          bestScore = textLen;
          if (el.tagName === "ARTICLE" || el.tagName === "MAIN") break;
        }
      }

      const clone = best.cloneNode(true);
      if (best === document.body) {
        clone.querySelectorAll(CHROME_SELECTOR).forEach((el) => el.remove());
      }
      return { node: clone, usedSelection: false };
    }

    const picked = pickRoot();
    let body = nodeToMd(picked.node, 0)
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    const title = (document.title || "Untitled").trim();
    const url = location.href;
    const authorMeta = document.querySelector("meta[name='author'], meta[property='article:author']");
    const author = authorMeta ? (authorMeta.getAttribute("content") || "").trim() : "";

    let output = body;
    if (options.frontmatter) {
      const safeTitle = title.replace(/"/g, '\\"');
      const fmLines = [
        "---",
        `title: "${safeTitle}"`,
        `source: ${url}`,
        `captured: ${new Date().toISOString().slice(0, 10)}`
      ];
      if (author) fmLines.push(`author: "${author.replace(/"/g, '\\"')}"`);
      fmLines.push("---", "");
      output = fmLines.join("\n") + "\n" + body;
    }

    return { title, url, markdown: output, usedSelection: picked.usedSelection };
  }

  async function refresh() {
    setStatus("");
    if (!api || !api.tabs || !api.scripting) {
      elTitle.textContent = "Clean Copy for LLMs (Preview Mode)";
      const sample = "---\ntitle: \"Sample Page\"\nsource: https://www.hans.ee\n---\n\n# Clean Copy for LLMs\n\nOpen this popup on any webpage to extract clean Markdown.";
      elPreview.value = sample;
      elTokens.textContent = `~${estimateTokens(sample)} tokens`;
      elStats.textContent = "18 words · 128 chars";
      return;
    }

    try {
      const tabs = await api.tabs.query({ active: true, currentWindow: true });
      const tab = tabs && tabs[0];
      if (!tab || !tab.id || /^(chrome|about|moz-extension|chrome-extension):/i.test(tab.url || "")) {
        elTitle.textContent = "Cannot read browser internal page";
        elPreview.value = "";
        setStatus("Open a regular http(s) webpage to extract Markdown.", true);
        return;
      }

      const options = {
        frontmatter: optFrontmatter.checked,
        links: optLinks.checked,
        images: optImages.checked,
        selection: optSelection.checked,
      };

      const results = await api.scripting.executeScript({
        target: { tabId: tab.id },
        func: extractPageInTab,
        args: [options],
      });

      const data = results && results[0] && results[0].result;
      if (!data) throw new Error("Empty extraction result");

      lastPayload = data;
      elTitle.textContent = data.usedSelection ? `[Selection] ${data.title}` : data.title;
      elPreview.value = data.markdown;
      const words = data.markdown.trim().split(/\s+/).filter(Boolean).length;
      const tokens = estimateTokens(data.markdown);
      elTokens.textContent = `~${tokens.toLocaleString()} tokens`;
      elStats.textContent = `${words.toLocaleString()} words · ${data.markdown.length.toLocaleString()} chars`;
    } catch (err) {
      setStatus("Could not extract this page: " + (err && err.message ? err.message : String(err)), true);
    }
  }

  async function copyText(txt, label) {
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      setStatus(label);
      setTimeout(() => setStatus(""), 2200);
    } catch (_e) {
      elPreview.select();
      document.execCommand("copy");
      setStatus(label);
    }
  }

  document.getElementById("btnCopy").addEventListener("click", () => {
    copyText(elPreview.value, "Copied Markdown to clipboard!");
  });

  document.getElementById("btnCopyXml").addEventListener("click", () => {
    if (!lastPayload) return;
    const xml = `<document title="${lastPayload.title.replace(/"/g, "&quot;")}" url="${lastPayload.url}">\n${elPreview.value}\n</document>`;
    copyText(xml, "Copied XML-wrapped <document> for Claude/LLMs!");
  });

  document.getElementById("btnDownload").addEventListener("click", () => {
    if (!elPreview.value) return;
    const base = ((lastPayload && lastPayload.title) || "page")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "page";
    const blob = new Blob([elPreview.value], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${base}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`Downloaded ${base}.md`);
  });

  [optFrontmatter, optLinks, optImages, optSelection].forEach((el) => {
    el.addEventListener("change", () => {
      savePrefs();
      refresh();
    });
  });

  loadPrefs().then((prefs) => {
    if (typeof prefs.frontmatter === "boolean") optFrontmatter.checked = prefs.frontmatter;
    if (typeof prefs.links === "boolean") optLinks.checked = prefs.links;
    if (typeof prefs.images === "boolean") optImages.checked = prefs.images;
    if (typeof prefs.selection === "boolean") optSelection.checked = prefs.selection;
    refresh();
  });
})();
