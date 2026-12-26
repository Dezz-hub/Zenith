/* ==========================================================================
   Stockwise — js/cart.js
   Active sale (POS): discount, totals, cart table, confirming a sale, invoice/receipt.
   ========================================================================== */
import { el, fmtDate, fmtMoney, isLow, parseNumber, round2, uid } from './utils.js';
import { findItem, reloadFromStorage, save, state } from './state.js';
import { dom } from './dom.js';
import { openModal, toast } from './ui.js';
import { render } from './render.js';

/**
 * Read the discount box: "1500" / "UGX 1,500" is an amount, "10%" a percentage
 * of the subtotal. Always between 0 and the subtotal, so the total can't go negative.
 */
function parseDiscount(value, subtotal) {
  const raw = String(value ?? '').trim();
  if (!raw) return { amount: 0, label: '', invalid: false };
  const pct = /%$/.test(raw);
  let n = parseNumber(raw.replace(/%$/, ''));
  if (!Number.isFinite(n) || n < 0) return { amount: 0, label: '', invalid: true };
  let amount = pct ? subtotal * Math.min(n, 100) / 100 : n;
  const capped = amount > subtotal;
  amount = round2(Math.min(amount, subtotal));
  return { amount, label: pct ? `${Math.min(n, 100)}%` : '', invalid: false, capped };
}

export function cartTotals() {
  const subtotal = round2(state.cart.reduce((s, c) => {
    const item = findItem(c.itemId);
    return s + (item ? item.price * c.qty : 0);
  }, 0));
  let rate = parseNumber(dom.taxRate.value);
  if (!Number.isFinite(rate) || rate < 0) rate = 0;
  if (rate > 100) rate = 100;
  const discount = parseDiscount(dom.discount ? dom.discount.value : '', subtotal);
  const taxable = round2(subtotal - discount.amount);
  const tax = round2(taxable * rate / 100);
  return { subtotal, discount: discount.amount, discountLabel: discount.label, rate, tax, total: round2(taxable + tax) };
}

function stockProblem(item, qty) {
  if (item.archived) return "Archived, can't be sold";
  if (item.qty <= 0) return 'Out of stock';
  if (item.qty < qty) return `Only ${item.qty} in stock`;
  return '';
}

export function renderCart() {
  const rows = state.cart.map((line) => {
    const item = findItem(line.itemId);
    const problem = stockProblem(item, line.qty);
    return el('tr', { dataset: { id: item.id } }, [
      el('td', { className: 'cart-td-name' }, [
        item.name,
        problem ? el('small', { className: 'cart-stock-warning', text: problem }) : null,
      ]),
      el('td', {}, [
        el('input', {
          type: 'number', className: 'cart-qty-input', min: '1', max: String(item.qty), step: '1',
          value: String(line.qty), dataset: { id: item.id }, 'aria-label': `Quantity of ${item.name}`,
        }),
      ]),
      el('td', { className: 'cart-td-price', text: fmtMoney(item.price) }),
      el('td', { className: 'cart-td-line', text: fmtMoney(round2(item.price * line.qty)) }),
      el('td', {}, [
        el('button', {
          type: 'button', className: 'btn-icon cart-remove-btn', text: '✕',
          dataset: { action: 'remove', id: item.id }, 'aria-label': `Remove ${item.name} from cart`,
        }),
      ]),
    ]);
  });
  dom.cartBody.replaceChildren(...rows);

  const empty = state.cart.length === 0;
  dom.cartEmpty.classList.toggle('hidden', !empty);
  dom.cartEmpty.style.display = empty ? '' : 'none';
  dom.cartTable.style.display = empty ? 'none' : '';
  dom.cartConfirm.disabled = empty;
  dom.cartClear.disabled = empty;

  const t = cartTotals();
  dom.cartSubtotal.textContent = fmtMoney(t.subtotal);
  dom.cartTax.textContent = fmtMoney(t.tax);
  if (dom.cartDiscount) dom.cartDiscount.textContent = t.discount ? '− ' + fmtMoney(t.discount) : fmtMoney(0);
  dom.cartTotal.textContent = fmtMoney(t.total);
}


/* ------------------------------------------------------------------------
   Cart
   ------------------------------------------------------------------------ */
export function sanitizeCart() {
  const before = state.cart.length;
  state.cart = state.cart.filter((c) => findItem(c.itemId));
  if (state.cart.length < before) {
    toast('An item in this sale was deleted from the inventory, so it was taken off the sale.', 'warning', 6000);
  }
}

export function addToCart(id, qty = 1) {
  const item = findItem(id);
  if (!item) return false;
  if (item.archived) {
    toast(`"${item.name}" is archived and can't be sold. Edit it to make it active again.`, 'warning');
    return false;
  }
  const line = state.cart.find((c) => c.itemId === id);
  const inCart = line ? line.qty : 0;
  if (inCart + qty > item.qty) {
    toast(`Only ${item.qty} of "${item.name}" in stock.`, 'warning');
    return false;
  }
  if (line) line.qty += qty;
  else state.cart.push({ itemId: id, qty });
  render();
  return true;
}

export function handleCartInput(e) {
  const input = e.target.closest('.cart-qty-input');
  if (!input) return;
  const line = state.cart.find((c) => c.itemId === input.dataset.id);
  const item = findItem(input.dataset.id);
  if (!line || !item) return;
  let qty = parseNumber(input.value);
  if (!Number.isFinite(qty) || qty < 1) qty = 1;
  qty = Math.trunc(qty);
  if (qty > item.qty) {
    qty = Math.max(1, item.qty);
    toast(`Only ${item.qty} of "${item.name}" in stock.`, 'warning');
  }
  line.qty = qty;
  render();
}

export function handleCartClick(e) {
  const btn = e.target.closest('button[data-action="remove"]');
  if (!btn) return;
  state.cart = state.cart.filter((c) => c.itemId !== btn.dataset.id);
  render();
}

export function clearCart() {
  if (!state.cart.length) return;
  if (!window.confirm('Remove all items from the active sale?')) return;
  state.cart = [];
  render();
}

export function confirmSale() {
  if (navigator.locks) return navigator.locks.request('stockwise-sale', recordSale);
  return recordSale();
}

function recordSale() {
  if (!state.cart.length) return toast('The cart is empty.', 'warning');

  const totalOnScreen = cartTotals().total;
  reloadFromStorage();
  if (cartTotals().total !== totalOnScreen) {
    render();
    return toast('An item in this sale was changed in another tab. Check the new total, then confirm again.', 'warning', 6000);
  }

  // Final stock check
  for (const line of state.cart) {
    const item = findItem(line.itemId);
    const problem = item ? stockProblem(item, line.qty) : 'No longer in the inventory';
    if (problem) {
      render();
      return toast(`Sale not recorded. "${item ? item.name : 'An item'}": ${problem}. Change the quantity or remove it, then confirm again.`, 'error', 6000);
    }
  }

  const d = parseDiscount(dom.discount ? dom.discount.value : '', cartTotals().subtotal);
  if (d.invalid) return toast('The discount must be an amount (e.g. 1500) or a percentage (e.g. 10%).', 'error');
  if (d.capped && !window.confirm(`The discount is more than the subtotal. Give the whole sale free (total UGX 0)?`)) return;

  const totals = cartTotals();
  const now = Date.now();
  state.meta.invoiceCounter = (Number(state.meta.invoiceCounter) || 0) + 1;

  const sale = {
    id: uid(),
    invoiceNo: 'INV-' + String(state.meta.invoiceCounter).padStart(4, '0'),
    date: now,
    customer: dom.customer.value.trim() || 'Walk-in Customer',
    items: state.cart.map((line) => {
      const item = findItem(line.itemId);
      // cost is saved with the sale so later cost-price edits don't rewrite past profit
      const cost = item.cost === null || item.cost === undefined ? null : item.cost;
      return { itemId: item.id, name: item.name, qty: line.qty, price: item.price, cost };
    }),
    subtotal: totals.subtotal,
    discount: totals.discount,
    discountLabel: totals.discountLabel,
    taxRate: totals.rate,
    tax: totals.tax,
    total: totals.total,
  };

  for (const line of sale.items) {
    const item = findItem(line.itemId);
    item.qty -= line.qty;
    item.updatedAt = now;
  }

  state.sales.push(sale);
  const cartBefore = state.cart;
  state.cart = [];
  if (!save()) {
    // Nothing was stored: stock, sales and the invoice number are back as they were.
    state.cart = cartBefore;
    render();
    return;
  }
  dom.customer.value = '';
  if (dom.discount) dom.discount.value = '';
  render();
  showInvoice(sale);

  const nowLow = sale.items.map((l) => findItem(l.itemId)).filter((i) => i && isLow(i));
  if (nowLow.length) {
    toast(`Sale recorded. Low stock: ${nowLow.map((i) => i.name).join(', ')}`, 'warning');
  } else {
    toast(`Sale ${sale.invoiceNo} recorded.`, 'success');
  }
}

/* ------------------------------------------------------------------------
   Invoice
   ------------------------------------------------------------------------ */
/** Receipt labels and the note under the totals (refunds / void details). */
function setReceiptMode(refund, note) {
  dom.invNumberLabel.textContent = refund ? 'Refund no.' : 'Invoice no.';
  dom.invBilledLabel.textContent = refund ? 'Refunded to' : 'Billed to';
  dom.invTotalLabel.textContent = refund ? 'Total refunded' : 'Total due';
  dom.invRefundNote.textContent = note || '';
  dom.invRefundNote.classList.toggle('hidden', !note);
}

export function showInvoice(sale) {
  const refunds = Array.isArray(sale.refunds) ? sale.refunds : [];
  const notes = [];
  if (sale.voided) notes.push(`VOIDED ${fmtDate(sale.voidedAt, true)}${sale.voidReason ? ` — ${sale.voidReason}` : ''}.`);
  for (const r of refunds) notes.push(`Refund ${r.refundNo} on ${fmtDate(r.date, true)}: ${fmtMoney(r.amount)} (${r.reason}).`);
  setReceiptMode(false, notes.join(' '));
  dom.invNumber.textContent = sale.voided ? `${sale.invoiceNo} (VOID)` : sale.invoiceNo;
  dom.invDate.textContent = fmtDate(sale.date, true);
  dom.invCustomer.textContent = sale.customer;
  dom.invItems.replaceChildren(...sale.items.map((l) =>
    el('tr', {}, [
      el('td', { text: l.name }),
      el('td', { className: 'text-right', text: l.qty.toLocaleString() }),
      el('td', { className: 'text-right', text: fmtMoney(l.price) }),
      el('td', { className: 'text-right', text: fmtMoney(round2(l.price * l.qty)) }),
    ])));
  dom.invSubtotal.textContent = fmtMoney(sale.subtotal);
  if (dom.invDiscountLine) {
    dom.invDiscountLine.classList.toggle('hidden', !sale.discount);
    dom.invDiscountAmount.textContent = '− ' + fmtMoney(sale.discount || 0) + (sale.discountLabel ? ` (${sale.discountLabel})` : '');
  }
  dom.invTaxRate.textContent = String(sale.taxRate);
  dom.invTaxAmount.textContent = fmtMoney(sale.tax);
  dom.invTaxLine.classList.toggle('hidden', !sale.taxRate);
  dom.invTotal.textContent = fmtMoney(sale.total);
  openModal(dom.invoiceModal);
  dom.invPrint.focus();
}

/** Refund receipt: the returned lines and the money given back, pointing to the original invoice. */
export function showRefundReceipt(sale, refund) {
  setReceiptMode(true, `Refund for invoice ${sale.invoiceNo} (${fmtDate(sale.date, true)}). Reason: ${refund.reason}. Paid back by ${refund.method}.` +
    (refund.restocked ? ' Items returned to stock.' : ' Items not returned to stock.'));
  dom.invNumber.textContent = refund.refundNo;
  dom.invDate.textContent = fmtDate(refund.date, true);
  dom.invCustomer.textContent = sale.customer;
  dom.invItems.replaceChildren(...refund.lines.map((l) =>
    el('tr', {}, [
      el('td', { text: l.name }),
      el('td', { className: 'text-right', text: l.qty.toLocaleString() }),
      el('td', { className: 'text-right', text: fmtMoney(l.price) }),
      el('td', { className: 'text-right', text: fmtMoney(l.amount) }),
    ])));
  dom.invSubtotal.textContent = fmtMoney(refund.amount);
  if (dom.invDiscountLine) dom.invDiscountLine.classList.add('hidden');
  dom.invTaxLine.classList.add('hidden');
  dom.invTotal.textContent = fmtMoney(refund.amount);
  openModal(dom.invoiceModal);
  dom.invPrint.focus();
}

export function printInvoice() {
  document.body.classList.add('printing-invoice');
  const cleanup = () => {
    document.body.classList.remove('printing-invoice');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 1000); // fallback for browsers without afterprint
}

/** Print rules so only the receipt prints (in case styles2.css lacks them). */
export function injectPrintStyles() {
  const css = `
    @media print {
      body.printing-invoice > *:not(#invoice-modal) { display: none !important; }
      body.printing-invoice #invoice-modal {
        position: static !important; display: block !important;
        background: none !important; padding: 0 !important;
      }
      body.printing-invoice #invoice-modal .modal {
        box-shadow: none !important; max-height: none !important;
        max-width: 100% !important; overflow: visible !important; margin: 0 !important;
      }
      body.printing-invoice .no-print { display: none !important; }
    }`;
  document.head.append(el('style', { id: 'stockwise-print-css', text: css }));
}
