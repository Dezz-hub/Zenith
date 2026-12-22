/* ==========================================================================
   Stockwise — js/profit.js
   Profit report (revenue minus cost of goods) and the Sales/Profit tabs, sales export.
   ========================================================================== */
import { el, fmtDate, fmtMoney, normName, round2 } from './utils.js';
import { findItem, state } from './state.js';
import { dom } from './dom.js';
import { toast } from './ui.js';
import { csvSafe, downloadBlob, manualCsv } from './export.js';
import { returnedQty, saleRefunds } from './refunds.js';

/* ------------------------------------------------------------------------
   Profit: revenue − cost of goods, for completed (not voided) sales
   ------------------------------------------------------------------------ */
/**
 * One sale line's numbers.
 * revenue = price × qty − this line's share of the invoice discount (tax excluded)
 * cost    = unit cost saved on the line at sale time × qty. Sales made before
 *           cost was saved fall back to the item's current cost (estimated).
 * profit  = revenue − cost, or null when the cost is unknown.
 */
function lineProfit(sale, line) {
  const qty = Number(line.qty) || 0;
  const gross = (Number(line.price) || 0) * qty;
  const lines = sale.items || [];
  const subtotal = Number(sale.subtotal) || lines.reduce((n, l) => n + (Number(l.price) || 0) * (Number(l.qty) || 0), 0);
  const discount = Math.min(Number(sale.discount) || 0, subtotal);
  const share = subtotal > 0 ? discount * gross / subtotal : 0;
  const revenue = round2(gross - share);

  let unitCost = null;
  let estimated = false;
  const saved = line.cost;
  if (saved !== null && saved !== undefined && saved !== '' && Number.isFinite(Number(saved))) {
    unitCost = Number(saved);
  } else {
    const item = findItem(line.itemId);
    if (item && item.cost !== null && item.cost !== undefined) { unitCost = Number(item.cost); estimated = true; }
  }
  const cost = unitCost === null ? null : round2(unitCost * qty);
  return { qty, revenue, unitCost, cost, profit: cost === null ? null : round2(revenue - cost), estimated };
}

const dayKey = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const parseDayInput = (v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
};

/** Totals for sales whose date is in [from, to). from/to may be null (open-ended). */
function profitReport(from, to) {
  const blank = () => ({ units: 0, revenue: 0, cost: 0, profit: 0, knownRevenue: 0, unknownRevenue: 0, knownLines: 0, unknownLines: 0, estimated: false, sales: new Set() });
  const add = (b, sale, lp) => {
    b.units += lp.qty;
    b.revenue += lp.revenue;
    b.sales.add(sale.id);
    if (lp.cost === null) { b.unknownRevenue += lp.revenue; b.unknownLines += 1; return; }
    b.cost += lp.cost;
    b.profit += lp.profit;
    b.knownRevenue += lp.revenue;
    b.knownLines += 1;
    if (lp.estimated) b.estimated = true;
  };
  const total = blank();
  const products = new Map();
  const days = new Map();
  for (const sale of state.sales) {
    if (!sale || sale.voided) continue;
    if (from !== null && sale.date < from) continue;
    if (to !== null && sale.date >= to) continue;
    const dk = dayKey(sale.date);
    if (!days.has(dk)) days.set(dk, Object.assign(blank(), { day: dk }));
    (sale.items || []).forEach((line, i) => {
      // Returned units are taken off the sale. Units not put back in stock still cost us, with no revenue.
      const returned = returnedQty(sale, i);
      const writtenOff = returnedQty(sale, i, true);
      const kept = Math.max(0, (Number(line.qty) || 0) - returned);
      if (!kept && !writtenOff) return;
      const lp = lineProfit(sale, { ...line, qty: kept });
      if (writtenOff && lp.cost !== null) {
        lp.cost = round2(lp.cost + lp.unitCost * writtenOff);
        lp.profit = round2(lp.revenue - lp.cost);
      }
      const pk = line.itemId || 'name:' + normName(line.name);
      if (!products.has(pk)) {
        const item = findItem(line.itemId);
        products.set(pk, Object.assign(blank(), { name: item ? item.name : line.name || 'Unknown item' }));
      }
      add(total, sale, lp);
      add(products.get(pk), sale, lp);
      add(days.get(dk), sale, lp);
    });
  }
  const finish = (b) => {
    for (const k of ['revenue', 'cost', 'profit', 'knownRevenue', 'unknownRevenue']) b[k] = round2(b[k]);
    b.allUnknown = b.knownLines === 0 && b.unknownLines > 0;
    b.margin = b.knownRevenue > 0 ? b.profit / b.knownRevenue : null;
    b.saleCount = b.sales.size;
    delete b.sales;
    return b;
  };
  const productList = [...products.values()].map(finish).sort((x, y) =>
    (x.allUnknown - y.allUnknown) || (y.profit - x.profit) || x.name.localeCompare(y.name));
  const dayList = [...days.values()].map(finish).sort((x, y) => (x.day < y.day ? 1 : -1));
  return { total: finish(total), products: productList, days: dayList };
}

const fmtPct = (m) => (m === null ? '—' : (m * 100).toFixed(1) + '%');

/** Money cells for one bucket: [cost, profit, margin] with "cost unknown" / estimate marks. */
function profitCells(b) {
  if (b.allUnknown) {
    return [
      el('td', { className: 'profit-unknown', text: 'cost unknown', title: 'Add a cost price to this item (Edit) to see its profit.' }),
      el('td', { className: 'profit-unknown', text: '—' }),
      el('td', { className: 'profit-unknown', text: '—' }),
    ];
  }
  const marks = [];
  if (b.estimated) marks.push(el('span', { className: 'profit-tag', text: 'est.', title: "Some of these sales were made before cost was saved on sales, so today's cost price is used." }));
  if (b.unknownRevenue > 0) marks.push(el('span', { className: 'profit-tag profit-tag-warn', text: 'partial', title: `${fmtMoney(b.unknownRevenue)} of sales have no cost price and are left out of cost, profit and margin.` }));
  return [
    el('td', { text: fmtMoney(b.cost) }),
    el('td', { className: b.profit < 0 ? 'profit-neg' : 'profit-pos' }, [fmtMoney(b.profit), ...marks]),
    el('td', { text: fmtPct(b.margin) }),
  ];
}

export function setProfitRange(range) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const iso = (d) => dayKey(d.getTime());
  let from = '';
  if (range === 'today') from = iso(today);
  else if (range === '7' || range === '30') { const d = new Date(today); d.setDate(d.getDate() - (Number(range) - 1)); from = iso(d); }
  else if (range === 'month') from = iso(new Date(today.getFullYear(), today.getMonth(), 1));
  dom.profitFrom.value = from;
  dom.profitTo.value = range === 'all' ? '' : iso(today);
  renderProfit();
}

export function renderProfit() {
  if (!dom.profitTotal) return;
  const from = parseDayInput(dom.profitFrom.value);
  let to = parseDayInput(dom.profitTo.value);
  if (to !== null) { const d = new Date(to); d.setDate(d.getDate() + 1); to = d.getTime(); } // "To" day is included
  const r = profitReport(from, to);
  const t = r.total;

  dom.profitRevenue.textContent = fmtMoney(t.revenue);
  dom.profitCost.textContent = t.allUnknown ? 'cost unknown' : fmtMoney(t.cost);
  dom.profitTotal.textContent = t.allUnknown ? '—' : fmtMoney(t.profit);
  dom.profitTotal.classList.toggle('profit-neg', !t.allUnknown && t.profit < 0);
  dom.profitMargin.textContent = fmtPct(t.margin);

  const notes = [];
  if (t.unknownRevenue > 0) notes.push(`${fmtMoney(t.unknownRevenue)} of sales are for items with no cost price, so they're left out of cost, profit and margin. Add a cost price with Edit to include them.`);
  if (t.estimated) notes.push("Some older sales were made before cost was saved on each sale, so they use today's cost price (marked est.).");
  dom.profitNote.textContent = notes.join(' ');
  dom.profitNote.classList.toggle('hidden', !notes.length);

  const num = (v) => el('td', { text: v });
  dom.profitProducts.replaceChildren(...r.products.map((b) => el('tr', {}, [
    el('td', { className: 'profit-name', text: b.name }),
    num(b.units.toLocaleString()),
    num(fmtMoney(b.revenue)),
    ...profitCells(b),
  ])));
  dom.profitDays.replaceChildren(...r.days.map((b) => el('tr', {}, [
    el('td', { className: 'profit-name', text: fmtDate(parseDayInput(b.day)) }),
    num(b.saleCount.toLocaleString()),
    num(fmtMoney(b.revenue)),
    ...profitCells(b),
  ])));
  const empty = r.days.length === 0;
  dom.profitEmpty.classList.toggle('hidden', !empty);
  dom.profitProducts.closest('.profit-table-wrap').classList.toggle('hidden', empty);
  dom.profitDays.closest('.profit-table-wrap').classList.toggle('hidden', empty);
}

export function showSalesTab(tab) {
  if (!dom.salesProfitPanel) return;
  const profit = tab === 'profit';
  dom.salesTabs.forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  dom.salesHistoryPanel.classList.toggle('hidden', profit);
  dom.salesProfitPanel.classList.toggle('hidden', !profit);
  if (profit) renderProfit();
}

export function exportSales() {
  if (!state.sales.length) return toast('No sales to export yet.', 'warning');
  const format = dom.salesExportFormat.value === 'csv' ? 'csv' : 'xlsx';
  const txt = (v) => (format === 'csv' ? csvSafe(v) : v);
  const iso = (ts) => (ts ? new Date(ts).toISOString() : '');
  const blank = {
    'Invoice': '', 'Type': '', 'Date': '', 'Customer': '', 'Item': '', 'Qty': '', 'Unit Price (UGX)': '', 'Line Total (UGX)': '',
    'Line Revenue after Discount (UGX)': '', 'Unit Cost (UGX)': '', 'Line Profit (UGX)': '', 'Cost Source': '',
    'Invoice Subtotal (UGX)': '', 'Invoice Discount (UGX)': '', 'Tax %': '', 'Invoice Tax (UGX)': '', 'Invoice Total (UGX)': '',
    'Returned Qty': '', 'Refund Amount (UGX)': '', 'Refund For': '', 'Refund Method': '', 'Restocked': '',
    'Status': '', 'Voided At': '', 'Reason': '',
  };
  const rows = [];
  for (const x of [...state.sales].sort((a, b) => a.date - b.date)) {
    x.items.forEach((l, i) => {
      const lp = lineProfit(x, l);
      rows.push({
        ...blank,
        'Invoice': x.invoiceNo, 'Type': 'Sale', 'Date': iso(x.date), 'Customer': txt(x.customer || ''),
        'Item': txt(l.name), 'Qty': l.qty, 'Unit Price (UGX)': l.price, 'Line Total (UGX)': round2(l.price * l.qty),
        'Line Revenue after Discount (UGX)': lp.revenue,
        'Unit Cost (UGX)': lp.unitCost === null ? '' : lp.unitCost,
        'Line Profit (UGX)': lp.profit === null ? '' : lp.profit,
        'Cost Source': lp.unitCost === null ? 'Unknown' : lp.estimated ? 'Current cost (estimated)' : 'Saved at sale',
        'Invoice Subtotal (UGX)': x.subtotal, 'Invoice Discount (UGX)': x.discount || 0, 'Tax %': x.taxRate, 'Invoice Tax (UGX)': x.tax, 'Invoice Total (UGX)': x.total,
        'Returned Qty': returnedQty(x, i) || '',
        'Status': x.voided ? 'Voided' : 'Completed', 'Voided At': iso(x.voidedAt), 'Reason': txt(x.voidReason || ''),
      });
    });
    for (const r of saleRefunds(x)) {
      for (const l of r.lines || []) {
        rows.push({
          ...blank,
          'Invoice': r.refundNo, 'Type': 'Refund', 'Date': iso(r.date), 'Customer': txt(x.customer || ''),
          'Item': txt(l.name), 'Qty': -l.qty, 'Unit Price (UGX)': l.price, 'Line Total (UGX)': -round2(l.price * l.qty),
          'Refund Amount (UGX)': -l.amount, 'Refund For': x.invoiceNo, 'Refund Method': r.method, 'Restocked': r.restocked ? 'Yes' : 'No',
          'Status': 'Refunded', 'Reason': txt(r.reason || ''),
        });
      }
    }
  }
  const filename = `stockwise-sales-${new Date().toISOString().slice(0, 10)}.${format}`;
  try {
    if (typeof XLSX === 'undefined') {
      if (format !== 'csv') return toast('Excel export needs the spreadsheet library — try CSV instead.', 'error');
      downloadBlob('﻿' + manualCsv(rows), filename, 'text/csv;charset=utf-8');
    } else {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Sales');
      XLSX.writeFile(wb, filename, { bookType: format });
    }
    toast(`Exported ${rows.length} sale and refund line(s) to ${filename}.`, 'success');
  } catch (err) {
    console.error('Stockwise: sales export failed', err);
    toast('Export failed.', 'error');
  }
}
