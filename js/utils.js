/* ==========================================================================
   Stockwise — js/utils.js
   Small pure helpers: DOM builder, ids, parsing, formatting, localStorage read.
   ========================================================================== */

/* ------------------------------------------------------------------------
   Small helpers
   ------------------------------------------------------------------------ */
export const $ = (id) => document.getElementById(id);

/** Create an element. Text is always set via textContent (XSS-safe). */
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'text') node.textContent = value;
    else if (key === 'className') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'style') node.style.cssText = value;
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child == null) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function uid() {
  if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return fallback;
    const parsed = JSON.parse(raw);
    if (Array.isArray(fallback) && !Array.isArray(parsed)) return fallback;
    if (!Array.isArray(fallback) && (typeof parsed !== 'object' || parsed === null)) return fallback;
    return parsed;
  } catch {
    return fallback;
  }
}



export const normName = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Parse "UGX 1,500.50" / 1500 / " 12 " → number; blank → NaN. */
export function parseNumber(value) {
  if (typeof value === 'number') return value;
  const s = String(value ?? '').trim().replace(/^ugx/i, '').replace(/[,\s]/g, '');
  if (s === '') return NaN;
  return /^-?\d*\.?\d+$/.test(s) ? Number(s) : NaN;
}

export const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';

const moneyFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const fmtMoney = (n) => 'UGX ' + moneyFmt.format(Number(n) || 0);
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export function fmtDate(ts, withTime = false) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return withTime
    ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : d.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export const isLow = (item) => !item.archived && item.qty < item.threshold;
export const isArchivedStatus = (v) => /^(archived|inactive|discontinued|disabled|deleted)$/i.test(String(v ?? '').trim());

/** Strip a leading apostrophe we may have added on CSV export. */
export const unescapeCell = (s) => String(s ?? '').replace(/^'(?=[=+\-@\t\r])/, '');
