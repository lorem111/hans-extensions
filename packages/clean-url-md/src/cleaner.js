/**
 * clean-url-md — pure, dependency-free URL & title cleaning helpers.
 * No network access, no DOM access. Safe to unit-test in isolation.
 */

/** Query keys removed on every site (compared lower-case). */
const GLOBAL_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'si',
  'ref_src',
  'ref_url',
  'feature',
  'pp',
  'spm',
  'yclid',
  '_hsenc',
  '_hsmi',
  'mkt_tok'
]);

/** Keys removed only on X / Twitter (they are meaningful elsewhere, e.g. YouTube `t`). */
const X_ONLY_PARAMS = new Set(['s', 't']);

const X_HOST_RE = /(^|\.)(x\.com|twitter\.com)$/i;
const AMAZON_HOST_RE = /(^|\.)amazon\.(com|ca|com\.mx|com\.br|co\.uk|de|fr|it|es|nl|se|pl|com\.be|com\.tr|ae|sa|eg|in|co\.jp|sg|com\.au|cn)$/i;
const AMAZON_REF_RE = /\/ref=[^/]*/gi;

/** Known site title suffixes. */
const KNOWN_SUFFIXES = [
  /\s+[|\-\u2013\u2014]\s+LinkedIn$/i,
  /\s+[|\-\u2013\u2014]\s+YouTube$/i,
  /\s+\/\s+X$/,
  /\s+on\s+X$/,
  /\s+\/\s+Twitter$/i,
  /\s+on\s+Twitter$/i,
  /\s+[|\-\u2013\u2014]\s+Facebook$/i,
  /\s+[|\u2022\-\u2013\u2014]\s+Instagram(\s+photos\s+and\s+videos)?$/i,
  /\s+[|\-\u2013\u2014]\s+Wikipedia$/i,
  /\s+[|\-\u2013\u2014]\s+Medium$/i,
  /\s+[|\-\u2013\u2014]\s+Stack\s+Overflow$/i,
  /\s+[|\-\u2013\u2014]\s+Reddit$/i,
  /\s+[|\-\u2013\u2014]\s+Amazon\.[a-z.]+$/i,
  /\s+[|\-\u2013\u2014]\s+GitHub$/i,
  /\s+[|\-\u2013\u2014]\s+Spotify$/i
];

/** Generic "Title <sep> Site" matcher; greedy head finds the LAST separator. */
const GENERIC_SUFFIX_RE = /^(.+)\s+[|\u2013\u2014\u00B7\u2022-]\s+([^|\u2013\u2014\u00B7\u2022]{1,40})$/;

function safeDecode(value) {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

function isTrackingKey(key, isX) {
  if (key.startsWith('utm_')) return true;
  if (GLOBAL_PARAMS.has(key)) return true;
  return isX && X_ONLY_PARAMS.has(key);
}

/**
 * Returns true when the URL is an http(s) URL we can clean.
 * @param {string} input
 */
export function isCleanable(input) {
  try {
    const u = new URL(input);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Strip tracking params from a URL while preserving the original encoding
 * of every kept parameter and the fragment.
 * @param {string} input
 * @returns {{original: string, clean: string, removed: string[], supported: boolean}}
 */
export function cleanUrl(input) {
  const original = typeof input === 'string' ? input : '';
  const result = { original, clean: original, removed: [], supported: false };

  let url;
  try {
    url = new URL(original);
  } catch {
    return result;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return result;
  result.supported = true;

  const host = url.hostname.toLowerCase();
  const isX = X_HOST_RE.test(host);
  const removed = [];

  if (url.search.length > 1) {
    const kept = [];
    for (const part of url.search.slice(1).split('&')) {
      if (part === '') continue;
      const rawKey = part.split('=')[0];
      const decodedKey = safeDecode(rawKey);
      if (isTrackingKey(decodedKey.toLowerCase(), isX)) {
        removed.push(decodedKey);
      } else {
        kept.push(part);
      }
    }
    if (removed.length > 0) {
      url.search = kept.length > 0 ? '?' + kept.join('&') : '';
    }
  }

  if (AMAZON_HOST_RE.test(host)) {
    const path = url.pathname;
    const newPath = path.replace(AMAZON_REF_RE, '');
    if (newPath !== path) {
      removed.push('/ref=');
      url.pathname = newPath === '' ? '/' : newPath;
    }
  }

  result.removed = removed;
  result.clean = removed.length > 0 ? url.href : original;
  return result;
}

function brandOf(pageUrl) {
  try {
    const labels = new URL(pageUrl).hostname.toLowerCase().replace(/^www\./, '').split('.');
    if (labels.length >= 3) {
      const last = labels[labels.length - 1];
      const second = labels[labels.length - 2];
      if (last.length === 2 && second.length <= 3) return labels[labels.length - 3];
    }
    return labels.length >= 2 ? labels[labels.length - 2] : labels[0] || '';
  } catch {
    return '';
  }
}

function normalize(text) {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Collapse whitespace and optionally strip site-name suffixes
 * such as " | LinkedIn" or " - YouTube" and notification counters like "(3) ".
 * @param {string} title
 * @param {string} pageUrl
 * @param {boolean} stripSuffix
 */
export function cleanTitle(title, pageUrl, stripSuffix) {
  let t = String(title ?? '').replace(/\s+/g, ' ').trim();
  if (!stripSuffix || t === '') return t;

  t = t.replace(/^\(\d+\+?\)\s+/, '');

  for (const re of KNOWN_SUFFIXES) {
    const next = t.replace(re, '').trim();
    if (next !== t && next !== '') return next;
  }

  const match = t.match(GENERIC_SUFFIX_RE);
  if (match) {
    const head = match[1].trim();
    const suffix = normalize(match[2]);
    const brand = normalize(brandOf(pageUrl));
    if (
      head !== '' &&
      brand.length >= 3 &&
      suffix.length >= 3 &&
      (suffix.includes(brand) || brand.includes(suffix))
    ) {
      return head;
    }
  }
  return t;
}

/** Escape characters that would break Markdown link text. */
export function escapeMarkdownText(text) {
  return String(text).replace(/([\\[\]])/g, '\\$1');
}

/** Make a URL safe inside Markdown link parentheses. */
export function escapeMarkdownUrl(url) {
  return String(url)
    .replace(/ /g, '%20')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29');
}

/**
 * Build a Markdown link.
 * @param {string} title
 * @param {string} url
 */
export function markdownLink(title, url) {
  const text = title && title.trim() !== '' ? title : url;
  return `[${escapeMarkdownText(text)}](${escapeMarkdownUrl(url)})`;
}
