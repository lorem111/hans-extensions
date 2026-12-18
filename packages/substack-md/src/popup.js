"use strict";

const ext = globalThis.browser ?? globalThis.chrome;

const $ = (id) => document.getElementById(id);

const PLATFORM_LABEL = { substack: "Substack", ghost: "Ghost", medium: "Medium", web: "Web" };
const DEFAULT_OPTS = { frontmatter: true, images: true };
const RESTRICTED =
  /^(chrome|edge|brave|opera|vivaldi|about|moz-extension|chrome-extension|view-source|devtools|resource|file):|^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore|addons\.mozilla\.org|microsoftedge\.microsoft\.com\/addons)/i;

const state = {
  data: null,
  opts: { ...DEFAULT_OPTS },
  stats: { words: 0, minutes: 0 },
  output: ""
};

let toastTimer = 0;

/* ---------------- utils ---------------- */

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1600);
}

function fmtNum(n) {
  if (n >= 10000) return Math.round(n / 1000) + "k";
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  return String(n);
}

function isoDate(s) {
  if (!s) return "";
  const m = String(s).match(/^\d{4}-\d{2}-\d{2}/);
  if (m) return m[0];
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

function prettyDate(s) {
  if (!s) return "";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return String(s);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function escInline(s) {
  return String(s).replace(/[\\`*_[\]$]/g, "\\$&");
}

function yq(v) {
  return JSON.stringify(String(v));
}

function slugify(s) {
  return (
    String(s || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80)
      .replace(/-+$/g, "") || "article"
  );
}

function countWords(md) {
  const plain = md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/<https?:[^>]+>/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[#>*_`~[\]|\\]+/g, " ");
  const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g;
  const cjk = (plain.match(CJK) || []).length;
  const words = (plain.replace(CJK, " ").match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu) || []).length;
  return words + Math.round(cjk / 2);
}

/* ---------------- markdown assembly ---------------- */

function frontmatter(d) {
  const lines = ["---", `title: ${yq(d.title)}`];
  if (d.subtitle) lines.push(`subtitle: ${yq(d.subtitle)}`);
  if (d.authors && d.authors.length) {
    lines.push("author:");
    d.authors.forEach((a) => lines.push(`  - ${yq(a)}`));
  }
  if (d.publication) lines.push(`publication: ${yq(d.publication)}`);
  const pub = isoDate(d.published);
  if (pub) lines.push(`published: ${pub}`);
  const mod = isoDate(d.modified);
  if (mod && mod !== pub) lines.push(`updated: ${mod}`);
  lines.push(`source: ${yq(d.canonical || d.url)}`);
  lines.push(`platform: ${d.platform}`);
  if (d.lang) lines.push(`lang: ${yq(d.lang)}`);
  if (d.tags && d.tags.length) {
    lines.push("tags:");
    d.tags.forEach((t) => lines.push(`  - ${yq(t)}`));
  }
  if (d.paywalled) lines.push("paywalled: true");
  lines.push(`clipped: ${new Date().toISOString().slice(0, 10)}`);
  lines.push(`words: ${state.stats.words}`);
  lines.push(`read_time_min: ${state.stats.minutes}`);
  lines.push("---");
  return lines.join("\n");
}

function buildMarkdown() {
  const d = state.data;
  const body = state.opts.images ? d.markdown : d.markdownNoImages;
  const parts = [];
  if (state.opts.frontmatter) parts.push(frontmatter(d));
  parts.push("# " + escInline(d.title));
  if (d.subtitle) parts.push("*" + escInline(d.subtitle) + "*");
  if (!state.opts.frontmatter) {
    const by = [
      d.authors && d.authors.length ? "**" + escInline(d.authors.join(", ")) + "**" : "",
      d.publication ? escInline(d.publication) : "",
      isoDate(d.published)
    ].filter(Boolean);
    if (by.length) parts.push(by.join(" · "));
    parts.push("Source: <" + (d.canonical || d.url) + ">");
    parts.push("---");
  }
  if (body) parts.push(body);
  return parts.join("\n\n").trim() + "\n";
}

/* ---------------- rendering ---------------- */

function showState(which) {
  $("state-loading").hidden = which !== "loading";
  $("state-error").hidden = which !== "error";
  $("content").hidden = which !== "content";
}

function showError(title, detail) {
  $("error-title").textContent = title;
  $("error-detail").textContent = detail || "";
  showState("error");
}

function renderMeta() {
  const d = state.data;

  const pill = $("platform");
  pill.textContent = PLATFORM_LABEL[d.platform] || "Web";
  pill.hidden = false;

  const parts = [d.publication, prettyDate(d.published)].filter(Boolean);
  const nodes = [];
  parts.forEach((p, i) => {
    if (i) {
      const sep = document.createElement("span");
      sep.className = "sep";
      sep.textContent = "·";
      nodes.push(sep);
    }
    const s = document.createElement("span");
    s.textContent = p;
    nodes.push(s);
  });
  $("m-eyebrow").replaceChildren(...nodes);

  $("m-title").textContent = d.title;

  const sub = $("m-subtitle");
  sub.textContent = d.subtitle || "";
  sub.hidden = !d.subtitle;

  const author = $("m-author");
  const names = (d.authors || []).join(", ");
  author.textContent = names ? "by " + names : "";
  author.hidden = !names;

  const link = $("m-url");
  const href = d.canonical || d.url || "";
  if (/^https?:\/\//i.test(href)) {
    link.href = href;
    link.textContent = href.replace(/^https?:\/\/(www\.)?/i, "");
    link.hidden = false;
  } else {
    link.hidden = true;
  }

  $("paywall").hidden = !d.paywalled;
  $("thin").hidden = (d.markdownNoImages || "").length >= 200;

  const n = d.imageCount || 0;
  $("img-hint").textContent = n ? `${n} image${n === 1 ? "" : "s"} · ![alt](url)` : "No images detected";
}

function renderOutput() {
  state.output = buildMarkdown();
  $("s-words").textContent = fmtNum(state.stats.words);
  $("s-read").textContent = state.stats.minutes + "m";
  $("s-tokens").textContent = fmtNum(Math.ceil(state.output.length / 4));
  const preview = state.output.length > 2400 ? state.output.slice(0, 2400) + "\n…" : state.output;
  $("preview").textContent = preview;
}

/* ---------------- actions ---------------- */

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function baseName() {
  const d = state.data;
  const date = isoDate(d.published);
  return (date ? date + "-" : "") + slugify(d.title);
}

function buildJson() {
  const d = state.data;
  return JSON.stringify(
    {
      schema: "substack-md/1",
      extracted_at: new Date().toISOString(),
      source: { url: d.url, canonical: d.canonical, platform: d.platform },
      metadata: {
        title: d.title,
        subtitle: d.subtitle || null,
        authors: d.authors || [],
        publication: d.publication || null,
        published: d.published || null,
        modified: d.modified || null,
        lang: d.lang || null,
        tags: d.tags || [],
        image: d.image || null,
        paywalled: !!d.paywalled
      },
      stats: {
        words: state.stats.words,
        read_minutes: state.stats.minutes,
        token_estimate: Math.ceil(state.output.length / 4),
        images: d.imageCount || 0,
        footnotes: d.footnotes || 0
      },
      options: { ...state.opts },
      markdown: state.output
    },
    null,
    2
  );
}

function wireActions() {
  $("copy").addEventListener("click", async () => {
    if (!state.data) return;
    const ok = await copyText(state.output);
    const btn = $("copy");
    const label = $("copy-label");
    if (ok) {
      btn.classList.add("done");
      label.textContent = "Copied ✓";
      setTimeout(() => {
        btn.classList.remove("done");
        label.textContent = "Copy Markdown";
      }, 1400);
    } else {
      toast("Clipboard unavailable");
    }
  });

  $("dl-md").addEventListener("click", () => {
    if (!state.data) return;
    download(baseName() + ".md", state.output, "text/markdown;charset=utf-8");
    toast("Saved .md");
  });

  $("dl-json").addEventListener("click", () => {
    if (!state.data) return;
    download(baseName() + ".json", buildJson(), "application/json;charset=utf-8");
    toast("Saved .json");
  });

  const bind = (id, key) => {
    const el = $(id);
    el.checked = !!state.opts[key];
    el.addEventListener("change", () => {
      state.opts[key] = el.checked;
      ext.storage.local.set({ opts: state.opts }).catch(() => {});
      if (state.data) renderOutput();
    });
  };
  bind("opt-frontmatter", "frontmatter");
  bind("opt-images", "images");
}

/* ---------------- init ---------------- */

async function loadOpts() {
  try {
    const got = await ext.storage.local.get("opts");
    if (got && got.opts && typeof got.opts === "object") {
      state.opts = { ...DEFAULT_OPTS, ...got.opts };
    }
  } catch (_) {
    state.opts = { ...DEFAULT_OPTS };
  }
}

async function extract() {
  const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
  if (!tab || tab.id == null) {
    showError("No active tab", "Open an article and try again.");
    return;
  }
  if (tab.url && RESTRICTED.test(tab.url)) {
    showError("This page can't be read", "Browser pages, extension stores and local files are protected. Open a web article instead.");
    return;
  }

  let results;
  try {
    results = await ext.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["extractor.js"]
    });
  } catch (err) {
    showError("This page can't be read", String((err && err.message) || err));
    return;
  }

  const data = results && results[0] && results[0].result;
  if (!data || !data.ok) {
    showError("Extraction failed", (data && data.error) || "No article content was found on this page.");
    return;
  }

  state.data = data;
  const words = countWords(data.markdownNoImages || "");
  state.stats = { words, minutes: Math.max(1, Math.round(words / 238)) };

  renderMeta();
  renderOutput();
  showState("content");
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    $("version").textContent = "v" + ext.runtime.getManifest().version;
  } catch (_) {
    /* noop */
  }
  showState("loading");
  await loadOpts();
  wireActions();
  try {
    await extract();
  } catch (err) {
    showError("Something went wrong", String((err && err.message) || err));
  }
});
