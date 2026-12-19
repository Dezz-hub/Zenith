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

export function renderSales() {
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
  const live = state.sales.filter((x) => !x.voided);
  const today = live.filter((x) => x.date >= startOfToday.getTime());
  dom.salesTodayTotal.textContent = fmtMoney(round2(today.reduce((n, x) => n + (Number(x.total) || 0), 0)));
  dom.salesTodayCount.textContent = today.length.toLocaleString();
  dom.salesAllTotal.textContent = fmtMoney(round2(live.reduce((n, x) => n + (Number(x.total) || 0), 0)));

  const q = normName(dom.salesSearch.value);
  const list = [...state.sales]
    .filter((x) => !q || normName(x.invoiceNo).includes(q) || normName(x.customer).includes(q))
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
  dom.salesEmpty.classList.toggle('hidden', state.sales.length > 0);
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
