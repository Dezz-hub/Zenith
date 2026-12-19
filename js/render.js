/* ==========================================================================
   Stockwise — js/render.js
   Sales velocity, header stats and the inventory table.
   ========================================================================== */
import { DAY_MS, VELOCITY_WINDOW_DAYS } from './constants.js';
import { el, fmtDate, fmtMoney, isLow, normName } from './utils.js';
import { cartQtyFor, state } from './state.js';
import { dom } from './dom.js';
import { renderCart, sanitizeCart } from './cart.js';

/* ------------------------------------------------------------------------
   Velocity (units sold per day)
   ------------------------------------------------------------------------ */
function computeVelocities() {
  const now = Date.now();
  const since = now - VELOCITY_WINDOW_DAYS * DAY_MS;
  const sold = new Map();
  for (const sale of state.sales) {
    if (!sale || sale.voided || sale.date < since) continue;
    for (const line of sale.items || []) {
      sold.set(line.itemId, (sold.get(line.itemId) || 0) + (Number(line.qty) || 0));
    }
  }
  const result = new Map();
  for (const item of state.items) {
    const ageDays = (now - item.createdAt) / DAY_MS;
    const days = Math.min(VELOCITY_WINDOW_DAYS, Math.max(1, ageDays));
    result.set(item.id, (sold.get(item.id) || 0) / days);
  }
  return result;
}

/* ------------------------------------------------------------------------
   Rendering
   ------------------------------------------------------------------------ */
export function render() {
  sanitizeCart();
  renderStats();
  renderInventory();
  renderCart();
}

function renderStats() {
  dom.statTotal.textContent = state.items.length.toLocaleString();
  dom.statLow.textContent = state.items.filter(isLow).length.toLocaleString();
  dom.statUnits.textContent = state.items.reduce((s, i) => s + i.qty, 0).toLocaleString();
  dom.statCart.textContent = state.cart.reduce((s, c) => s + c.qty, 0).toLocaleString();
}

function sortedFilteredItems() {
  const q = normName(dom.search.value);
  const list = q
    ? state.items.filter((i) =>
        normName(i.name).includes(q) ||
        (i.barcode && i.barcode.toLowerCase().includes(q)) ||
        (i.sku && i.sku.toLowerCase().includes(q)) ||
        (i.supplier && normName(i.supplier).includes(q)) ||
        (i.category && normName(i.category).includes(q)))
    : [...state.items];

  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
  const sorters = {
    'name-asc': byName,
    'name-desc': (a, b) => byName(b, a),
    'qty-asc': (a, b) => a.qty - b.qty || byName(a, b),
    'qty-desc': (a, b) => b.qty - a.qty || byName(a, b),
    'date-desc': (a, b) => b.createdAt - a.createdAt,
  };
  const sorter = sorters[dom.sort.value] || byName;
  return list.sort((a, b) => (a.archived - b.archived) || sorter(a, b));
}

export function renderInventory() {
  const items = sortedFilteredItems();
  const velocities = computeVelocities();
  const rows = items.map((item) => {
    const low = isLow(item);
    const available = item.qty - cartQtyFor(item.id);
    const v = velocities.get(item.id) || 0;
    const daysLeft = v > 0 ? Math.floor(item.qty / v) : null;

    const speed = v >= 1 ? 'fast' : v >= 0.3 ? 'medium' : v > 0 ? 'slow' : 'none';

    return el('tr', { className: low ? 'low-stock' : (item.archived ? 'archived-item' : ''), dataset: { id: item.id }, style: item.archived ? 'opacity:.55' : '' }, [
      el('td', { className: 'td-name', 'data-label': 'Item Name' }, [
        item.name,
        item.archived ? el('small', { className: 'item-archived', text: ' · ARCHIVED', style: 'font-weight:700;color:#c0392b' }) : null,
        item.barcode ? el('small', { className: 'item-barcode', text: ` · ${item.barcode}`, style: 'opacity:.6;font-weight:400' }) : null,
      ]),
      el('td', { className: 'td-qty', 'data-label': 'Quantity' }, [
        el('span', {
          className: `qty-badge ${low ? 'is-low' : 'is-ok'}`,
          text: item.qty.toLocaleString(),
          title: low ? `Below threshold of ${item.threshold}` : `Threshold: ${item.threshold}`,
        }),
      ]),
      el('td', { className: 'td-price', 'data-label': 'Unit Price', text: fmtMoney(item.price) }),
      el('td', { className: 'td-velocity', 'data-label': 'Velocity' }, [
        el('span', {
          className: `velocity-badge velocity-${speed}`,
          text: v > 0 ? `${v.toFixed(v < 10 ? 1 : 0)}/day` : 'no sales',
          title: daysLeft !== null ? `≈ ${daysLeft} day(s) of stock left at this rate` : 'No sales in the last 30 days',
        }),
      ]),
      el('td', { className: 'td-date', 'data-label': 'Date Added', text: fmtDate(item.createdAt) }),
      el('td', { className: 'td-date', 'data-label': 'Last Updated', text: fmtDate(item.updatedAt, true) }),
      el('td', { className: 'td-actions', 'data-label': 'Actions' }, [
        el('div', { className: 'td-actions-inner' }, [
          el('button', {
            type: 'button', className: 'btn-icon btn-add-to-cart', text: '+ Cart',
            dataset: { action: 'cart', id: item.id },
            disabled: available <= 0 || item.archived,
            title: item.archived ? 'Archived items cannot be sold' : available <= 0 ? 'No stock available' : 'Add one to the active sale',
          }),
          el('button', {
            type: 'button', className: 'btn-icon', text: 'Edit',
            dataset: { action: 'edit', id: item.id }, 'aria-label': `Edit ${item.name}`,
          }),
          el('button', {
            type: 'button', className: 'btn-icon btn-delete', text: 'Delete',
            dataset: { action: 'delete', id: item.id }, 'aria-label': `Delete ${item.name}`,
          }),
        ]),
      ]),
    ]);
  });

  if (state.items.length > 0 && rows.length === 0) {
    rows.push(el('tr', {}, [
      el('td', { colSpan: 7, className: 'no-results', text: `No items match "${dom.search.value.trim()}".`, style: 'text-align:center;padding:16px;opacity:.7' }),
    ]));
  }

  dom.invBody.replaceChildren(...rows);
  dom.emptyState.classList.toggle('hidden', state.items.length > 0);
  dom.lowBanner.classList.toggle('hidden', !state.items.some(isLow));
}
