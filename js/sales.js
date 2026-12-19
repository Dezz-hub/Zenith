/* ==========================================================================
   Stockwise — js/sales.js
   Sales history: view, reprint, void.
   ========================================================================== */
import { el, fmtDate, fmtMoney, normName, round2 } from './utils.js';
import { findItem, save, state } from './state.js';
import { dom } from './dom.js';
import { openModal, toast } from './ui.js';
import { render } from './render.js';
import { showInvoice } from './cart.js';
import { renderProfit, setProfitRange, showSalesTab } from './profit.js';

/* ------------------------------------------------------------------------
   Sales history: view, reprint, void, export
   ------------------------------------------------------------------------ */
const saleUnits = (sale) => (sale.items || []).reduce((n, l) => n + (Number(l.qty) || 0), 0);

const pad2 = (n) => String(n).padStart(2, '0');

/** All the text a sale can be found by, lower-cased: invoice, customer, cashier,
    product names/barcodes/SKUs, the date in common formats, amounts and status. */
function saleSearchText(sale) {
  const parts = [sale.invoiceNo, sale.customer, sale.cashier, sale.total, saleStatus(sale)];
  for (const line of sale.items || []) {
    const item = findItem(line.itemId);
    parts.push(line.name, line.barcode, line.sku, item && item.name, item && item.barcode, item && item.sku);
  }
  const d = new Date(sale.date);
  if (!Number.isNaN(d.getTime())) {
    const y = d.getFullYear(), m = pad2(d.getMonth() + 1), day = pad2(d.getDate());
    parts.push(
      fmtDate(sale.date, true),                                   // e.g. "19 Dec 2026, 18:40"
      `${y}-${m}-${day}`, `${day}/${m}/${y}`, `${m}/${day}/${y}`, // 2026-12-19, 19/12/2026, 12/19/2026
      d.toLocaleDateString(undefined, { month: 'long' }),         // "December"
      d.toLocaleDateString(undefined, { weekday: 'long' }),       // "Saturday"
    );
  }
  return normName(parts.filter((v) => v !== undefined && v !== null && v !== '').join(' | '));
}

const saleStatus = (sale) => (sale.voided ? 'voided void' : 'completed');
const matchesAll = (text, words) => words.every((w) => text.includes(w));

export function renderSales() {
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
  const live = state.sales.filter((x) => !x.voided);
  const today = live.filter((x) => x.date >= startOfToday.getTime());
  dom.salesTodayTotal.textContent = fmtMoney(round2(today.reduce((n, x) => n + (Number(x.total) || 0), 0)));
  dom.salesTodayCount.textContent = today.length.toLocaleString();
  dom.salesAllTotal.textContent = fmtMoney(round2(live.reduce((n, x) => n + (Number(x.total) || 0), 0)));

  // Every word typed must appear somewhere in the sale (invoice, customer, product, date, status…)
  const words = normName(dom.salesSearch.value).split(' ').filter(Boolean);
  const list = [...state.sales]
    .filter((x) => !words.length || matchesAll(saleSearchText(x), words))
    .sort((a, b) => b.date - a.date);
  const cell = 'padding:8px 10px;border-bottom:1px solid #e0d6c4;';
  const rows = list.map((x) => el('tr', { style: x.voided ? 'opacity:.55;text-decoration:line-through' : '' }, [
    el('td', { style: cell, text: x.invoiceNo + (x.voided ? ' (void)' : '') }),
    el('td', { style: cell, text: fmtDate(x.date, true) }),
    el('td', { style: cell, text: x.customer || '' }),
    el('td', { style: cell + 'text-align:right', text: saleUnits(x).toLocaleString() }),
    el('td', { style: cell + 'text-align:right', text: fmtMoney(x.total) }),
    el('td', { style: cell + 'text-align:right;white-space:nowrap;text-decoration:none' }, [
      el('button', { type: 'button', className: 'btn-icon', text: 'Receipt', dataset: { action: 'reprint', id: x.id }, 'aria-label': `Show receipt ${x.invoiceNo}` }),
      x.voided ? null : el('button', { type: 'button', className: 'btn-icon btn-delete', text: 'Void', dataset: { action: 'void', id: x.id }, 'aria-label': `Void sale ${x.invoiceNo}` }),
    ]),
  ]));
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

function voidSale(id) {
  const sale = state.sales.find((x) => x.id === id);
  if (!sale || sale.voided) return;
  const missing = sale.items.filter((l) => !findItem(l.itemId)).map((l) => l.name);
  const msg = `Void ${sale.invoiceNo} (${fmtMoney(sale.total)})? The items go back into stock.` +
    (missing.length ? `\n\nThese items were deleted and cannot be restocked: ${missing.join(', ')}` : '');
  if (!window.confirm(msg)) return;
  const now = Date.now();
  for (const line of sale.items) {
    const item = findItem(line.itemId);
    if (item) { item.qty += Number(line.qty) || 0; item.updatedAt = now; }
  }
  sale.voided = true;
  sale.voidedAt = now;
  if (!save()) { renderSales(); return render(); }
  render();
  renderSales();
  renderProfit();
  toast(`${sale.invoiceNo} voided and stock restored.`, 'success');
}

export function handleSalesClick(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const sale = state.sales.find((x) => x.id === btn.dataset.id);
  if (!sale) return;
  if (btn.dataset.action === 'reprint') showInvoice(sale);
  else if (btn.dataset.action === 'void') voidSale(sale.id);
}
