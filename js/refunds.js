/* ==========================================================================
   Stockwise — js/refunds.js
   Returns and refunds. A refund is its own record (RF-0001…) saved on the
   original sale under sale.refunds, so the sale itself is never changed or erased.

   refund = {
     id, refundNo, date, reason, method, restocked,
     lines: [{ lineIndex, itemId, name, qty, price, amount }],
     amount,               // money given back, incl. the line's share of discount and tax
   }
   ========================================================================== */
import { el, fmtDate, fmtMoney, parseNumber, round2, uid } from './utils.js';
import { findItem, save, state } from './state.js';
import { dom } from './dom.js';
import { closeModal, openModal, toast } from './ui.js';
import { render } from './render.js';
import { showRefundReceipt } from './cart.js';

export const REFUND_METHODS = ['Cash', 'Mobile Money', 'Card'];

export const saleRefunds = (sale) => (Array.isArray(sale && sale.refunds) ? sale.refunds : []);

/** Units of one sale line already returned. writtenOffOnly: only those not put back in stock. */
export function returnedQty(sale, lineIndex, writtenOffOnly = false) {
  let n = 0;
  for (const r of saleRefunds(sale)) {
    if (writtenOffOnly && r.restocked) continue;
    for (const l of r.lines || []) if (l.lineIndex === lineIndex) n += Number(l.qty) || 0;
  }
  return n;
}

export const refundedTotal = (sale) => round2(saleRefunds(sale).reduce((n, r) => n + (Number(r.amount) || 0), 0));

const remainingQty = (sale, i) => Math.max(0, (Number(sale.items[i].qty) || 0) - returnedQty(sale, i));
export const canReturn = (sale) => !sale.voided && (sale.items || []).some((_, i) => remainingQty(sale, i) > 0);

/** 'voided' | 'refunded' | 'part refunded' | 'completed' */
export function saleStatus(sale) {
  if (sale.voided) return 'voided';
  if (!saleRefunds(sale).length) return 'completed';
  return canReturn(sale) ? 'part refunded' : 'refunded';
}

/** Money back for `qty` units of a line: its share of the sale total (so discount and tax are included). */
function lineRefund(sale, line, qty) {
  const subtotal = (sale.items || []).reduce((n, l) => n + (Number(l.price) || 0) * (Number(l.qty) || 0), 0);
  if (subtotal <= 0) return 0;
  return round2((Number(sale.total) || 0) * (Number(line.price) || 0) * qty / subtotal);
}

/* ------------------------------------------------------------------------
   Return modal
   ------------------------------------------------------------------------ */
let current = null;   // the sale being returned
let onDone = null;

export function openReturn(sale, done) {
  if (!canReturn(sale)) return toast(`Everything on ${sale.invoiceNo} has already been returned.`, 'warning');
  current = sale;
  onDone = done;
  dom.returnInfo.textContent = `${sale.invoiceNo} · ${fmtDate(sale.date, true)} · ${sale.customer || 'Walk-in Customer'} · paid ${fmtMoney(sale.total)}` +
    (saleRefunds(sale).length ? ` · already refunded ${fmtMoney(refundedTotal(sale))}` : '');
  dom.returnReason.value = '';
  dom.returnMethod.value = REFUND_METHODS[0];
  dom.returnRestock.checked = true;
  dom.returnError.textContent = '';
  dom.returnBody.replaceChildren(...sale.items.map((line, i) => {
    const left = remainingQty(sale, i);
    return el('tr', {}, [
      el('td', { text: line.name }),
      el('td', { className: 'num', text: String(line.qty) }),
      el('td', { className: 'num', text: String(returnedQty(sale, i)) }),
      el('td', { className: 'num' }, [
        el('input', {
          type: 'number', className: 'cart-qty-input return-qty', min: '0', max: String(left), step: '1', value: '0',
          disabled: left === 0, dataset: { index: String(i) }, 'aria-label': `Units of ${line.name} to return`,
        }),
      ]),
      el('td', { className: 'num return-line-amount', dataset: { index: String(i) }, text: fmtMoney(0) }),
    ]);
  }));
  updateReturnTotal();
  openModal(dom.returnModal);
}

/** Quantities typed in the modal, clamped to what can still be returned. */
function chosenLines() {
  const lines = [];
  dom.returnBody.querySelectorAll('.return-qty').forEach((input) => {
    const i = Number(input.dataset.index);
    let qty = Math.trunc(parseNumber(input.value));
    if (!Number.isFinite(qty) || qty < 0) qty = 0;
    qty = Math.min(qty, remainingQty(current, i));
    lines.push({ i, qty });
  });
  return lines;
}

/** Refund amounts per line. When this return empties the sale, the last line absorbs rounding so totals match exactly. */
function refundLines(sale, chosen) {
  const lines = chosen.filter((c) => c.qty > 0).map((c) => {
    const line = sale.items[c.i];
    return { lineIndex: c.i, itemId: line.itemId, name: line.name, qty: c.qty, price: Number(line.price) || 0, amount: lineRefund(sale, line, c.qty) };
  });
  const emptiesSale = sale.items.every((_, i) => remainingQty(sale, i) === (chosen.find((c) => c.i === i)?.qty || 0));
  if (emptiesSale && lines.length) {
    const rest = round2((Number(sale.total) || 0) - refundedTotal(sale));
    const others = lines.slice(0, -1).reduce((n, l) => n + l.amount, 0);
    lines[lines.length - 1].amount = round2(rest - others);
  }
  return lines;
}

export function updateReturnTotal() {
  if (!current) return;
  const lines = refundLines(current, chosenLines());
  dom.returnBody.querySelectorAll('.return-line-amount').forEach((td) => {
    const l = lines.find((x) => x.lineIndex === Number(td.dataset.index));
    td.textContent = fmtMoney(l ? l.amount : 0);
  });
  dom.returnTotal.textContent = fmtMoney(round2(lines.reduce((n, l) => n + l.amount, 0)));
  dom.returnError.textContent = '';
}

export function confirmReturn() {
  const sale = current;
  if (!sale) return;
  const lines = refundLines(sale, chosenLines());
  if (!lines.length) { dom.returnError.textContent = 'Enter how many of at least one item are being returned.'; return; }
  const reason = dom.returnReason.value.trim();
  if (!reason) { dom.returnError.textContent = 'Add a reason for the return.'; dom.returnReason.focus(); return; }

  const now = Date.now();
  const restocked = dom.returnRestock.checked;
  state.meta.refundCounter = (Number(state.meta.refundCounter) || 0) + 1;
  const refund = {
    id: uid(),
    refundNo: 'RF-' + String(state.meta.refundCounter).padStart(4, '0'),
    date: now,
    reason,
    method: REFUND_METHODS.includes(dom.returnMethod.value) ? dom.returnMethod.value : REFUND_METHODS[0],
    restocked,
    lines,
    amount: round2(lines.reduce((n, l) => n + l.amount, 0)),
  };
  const missing = [];
  if (restocked) {
    for (const l of lines) {
      const item = findItem(l.itemId);
      if (item) { item.qty += l.qty; item.updatedAt = now; } else missing.push(l.name);
    }
  }
  sale.refunds = [...saleRefunds(sale), refund];

  if (!save()) { closeModal(dom.returnModal); current = null; if (onDone) onDone(); return render(); }
  closeModal(dom.returnModal);
  current = null;
  render();
  if (onDone) onDone();
  showRefundReceipt(sale, refund);
  toast(`${refund.refundNo} saved: ${fmtMoney(refund.amount)} refunded for ${sale.invoiceNo}.` +
    (missing.length ? ` Not restocked (item deleted): ${missing.join(', ')}.` : ''), missing.length ? 'warning' : 'success', 5000);
}
