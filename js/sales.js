/* ==========================================================================
   Stockwise — js/sales.js
   Sales history: view, search, reprint, return/refund, void.
   ========================================================================== */
import { el, fmtDate, fmtMoney, normName, round2 } from './utils.js';
import { findItem, save, state } from './state.js';
import { dom } from './dom.js';
import { openModal, toast } from './ui.js';
import { render } from './render.js';
import { showInvoice, showRefundReceipt } from './cart.js';
import { renderProfit, setProfitRange, showSalesTab } from './profit.js';
import { canReturn, openReturn, returnedQty, saleRefunds, saleStatus } from './refunds.js';

/* ------------------------------------------------------------------------
   Sales history: view, reprint, return, void
   ------------------------------------------------------------------------ */
const saleUnits = (sale) => (sale.items || []).reduce((n, l) => n + (Number(l.qty) || 0), 0);

const pad2 = (n) => String(n).padStart(2, '0');

/** A date in the formats people type: "19 Dec 2026, 18:40", 2026-12-19, 19/12/2026, 12/19/2026, month and weekday. */
function dateSearchText(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear(), m = pad2(d.getMonth() + 1), day = pad2(d.getDate());
  return [
    fmtDate(ts, true),
    `${y}-${m}-${day}`, `${day}/${m}/${y}`, `${m}/${day}/${y}`,
    d.toLocaleDateString(undefined, { month: 'long' }),
    d.toLocaleDateString(undefined, { weekday: 'long' }),
  ].join(' | ');
}

/** All the text a sale can be found by, lower-cased: invoice, customer, cashier,
    product names/barcodes/SKUs, the date, amounts, status, refunds and reasons. */
function saleSearchText(sale) {
  const status = saleStatus(sale);
  const parts = [sale.invoiceNo, sale.customer, sale.cashier, sale.total, status, sale.voided ? 'void' : '', sale.voidReason, dateSearchText(sale.date)];
  for (const line of sale.items || []) {
    const item = findItem(line.itemId);
    parts.push(line.name, line.barcode, line.sku, item && item.name, item && item.barcode, item && item.sku);
  }
  for (const r of saleRefunds(sale)) parts.push('refund return', r.refundNo, r.reason, r.method, r.amount, dateSearchText(r.date));
  return normName(parts.filter((v) => v !== undefined && v !== null && v !== '').join(' | '));
}

const matchesAll = (text, words) => words.every((w) => text.includes(w));

/** Money that actually came in, per the day it happened: sales on their day, refunds on theirs. Voided sales count for nothing. */
function takings(from) {
  let n = 0;
  for (const s of state.sales) {
    if (s.voided) continue;
    if (s.date >= from) n += Number(s.total) || 0;
    for (const r of saleRefunds(s)) if (r.date >= from) n -= Number(r.amount) || 0;
  }
  return round2(n);
}

const STATUS_LABEL = { voided: ' (void)', refunded: ' (refunded)', 'part refunded': ' (part refunded)', completed: '' };

export function renderSales() {
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
  const live = state.sales.filter((x) => !x.voided);
  dom.salesTodayTotal.textContent = fmtMoney(takings(startOfToday.getTime()));
  dom.salesTodayCount.textContent = live.filter((x) => x.date >= startOfToday.getTime()).length.toLocaleString();
  dom.salesAllTotal.textContent = fmtMoney(takings(-Infinity));

  // Every word typed must appear somewhere in the sale (invoice, customer, product, date, status, refund…)
  const words = normName(dom.salesSearch.value).split(' ').filter(Boolean);
  const list = [...state.sales]
    .filter((x) => !words.length || matchesAll(saleSearchText(x), words))
    .sort((a, b) => b.date - a.date);
  const cell = 'padding:8px 10px;border-bottom:1px solid #e0d6c4;';
  const rows = [];
  for (const x of list) {
    const status = saleStatus(x);
    const faded = status === 'voided' ? 'opacity:.55;text-decoration:line-through' : status === 'refunded' ? 'opacity:.7' : '';
    rows.push(el('tr', { style: faded }, [
      el('td', { style: cell, text: x.invoiceNo + STATUS_LABEL[status] }),
      el('td', { style: cell, text: fmtDate(x.date, true) }),
      el('td', { style: cell, text: x.customer || '' }),
      el('td', { style: cell + 'text-align:right', text: saleUnits(x).toLocaleString() }),
      el('td', { style: cell + 'text-align:right', text: fmtMoney(x.total) }),
      el('td', { style: cell + 'text-align:right;white-space:nowrap;text-decoration:none' }, [
        el('button', { type: 'button', className: 'btn-icon', text: 'Receipt', dataset: { action: 'reprint', id: x.id }, 'aria-label': `Show receipt ${x.invoiceNo}` }),
        canReturn(x) ? el('button', { type: 'button', className: 'btn-icon', text: 'Return', dataset: { action: 'return', id: x.id }, 'aria-label': `Return items from ${x.invoiceNo}` }) : null,
        x.voided || saleRefunds(x).length ? null : el('button', { type: 'button', className: 'btn-icon btn-delete', text: 'Void', dataset: { action: 'void', id: x.id }, 'aria-label': `Void sale ${x.invoiceNo}` }),
      ]),
    ]));
    // Each refund is its own line under the sale it belongs to
    for (const r of saleRefunds(x)) {
      const units = (r.lines || []).reduce((n, l) => n + (Number(l.qty) || 0), 0);
      rows.push(el('tr', { className: 'refund-row' }, [
        el('td', { style: cell, text: `↳ ${r.refundNo}` }),
        el('td', { style: cell, text: fmtDate(r.date, true) }),
        el('td', { style: cell, text: `${r.reason} · ${r.method}${r.restocked ? '' : ' · not restocked'}` }),
        el('td', { style: cell + 'text-align:right', text: '−' + units.toLocaleString() }),
        el('td', { style: cell + 'text-align:right', text: '− ' + fmtMoney(r.amount) }),
        el('td', { style: cell + 'text-align:right;white-space:nowrap' }, [
          el('button', { type: 'button', className: 'btn-icon', text: 'Receipt', dataset: { action: 'refund-receipt', id: x.id, refund: r.id }, 'aria-label': `Show refund receipt ${r.refundNo}` }),
        ]),
      ]));
    }
  }
  dom.salesBody.replaceChildren(...rows);
  dom.salesEmpty.textContent = state.sales.length
    ? `No sales match "${dom.salesSearch.value.trim()}".`
    : 'No sales recorded yet.';
  dom.salesEmpty.classList.toggle('hidden', list.length > 0);
}

export function openSales() {
  dom.salesSearch.value = '';
  if (dom.profitFrom && !dom.profitFrom.value && !dom.profitTo.value) setProfitRange('30');
  showSalesTab('history');
  renderSales();
  openModal(dom.salesModal);
}

/** Void cancels a whole sale entered by mistake. The sale stays in history, marked void, with the reason. */
function voidSale(id) {
  const sale = state.sales.find((x) => x.id === id);
  if (!sale || sale.voided) return;
  if (saleRefunds(sale).length) {
    return toast(`${sale.invoiceNo} already has a refund. Use Return for the remaining items instead of Void.`, 'warning', 5000);
  }
  const missing = sale.items.filter((l) => !findItem(l.itemId)).map((l) => l.name);
  const msg = `Void ${sale.invoiceNo} (${fmtMoney(sale.total)})? The items go back into stock.` +
    (missing.length ? `\n\nThese items were deleted and cannot be restocked: ${missing.join(', ')}` : '') +
    '\n\nType the reason for voiding:';
  const reason = window.prompt(msg, '');
  if (reason === null) return;
  if (!reason.trim()) return toast('A reason is needed to void a sale.', 'warning');
  const now = Date.now();
  sale.items.forEach((line, i) => {
    const item = findItem(line.itemId);
    const back = (Number(line.qty) || 0) - returnedQty(sale, i);
    if (item && back > 0) { item.qty += back; item.updatedAt = now; }
  });
  sale.voided = true;
  sale.voidedAt = now;
  sale.voidReason = reason.trim();
  if (!save()) { renderSales(); return render(); }
  render();
  renderSales();
  renderProfit();
  toast(`${sale.invoiceNo} voided and stock restored.`, 'success');
}

function afterReturn() {
  renderSales();
  renderProfit();
}

export function handleSalesClick(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const sale = state.sales.find((x) => x.id === btn.dataset.id);
  if (!sale) return;
  const action = btn.dataset.action;
  if (action === 'reprint') showInvoice(sale);
  else if (action === 'void') voidSale(sale.id);
  else if (action === 'return') openReturn(sale, afterReturn);
  else if (action === 'refund-receipt') {
    const refund = saleRefunds(sale).find((r) => r.id === btn.dataset.refund);
    if (refund) showRefundReceipt(sale, refund);
  }
}
