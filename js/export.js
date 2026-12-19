/* ==========================================================================
   Stockwise — js/export.js
   Export products to XLSX / CSV.
   ========================================================================== */
import { el } from './utils.js';
import { state } from './state.js';
import { dom } from './dom.js';
import { closeModal, toast } from './ui.js';

/* ------------------------------------------------------------------------
   Export (XLSX / CSV)
   ------------------------------------------------------------------------ */
/** Neutralise spreadsheet formula injection for CSV output. */
export const csvSafe = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

function buildExportRows(forCsv) {
  const txt = (v) => (forCsv ? csvSafe(v) : v);
  const hasSku = state.items.some((i) => i.sku);
  const hasCost = state.items.some((i) => i.cost !== null && i.cost !== undefined);
  const hasSupplier = state.items.some((i) => i.supplier);
  return [...state.items]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
    .map((i) => {
      const row = { 'Item Name': txt(i.name), 'Quantity': i.qty };
      if (dom.chkPrices.checked) row['Unit Price (UGX)'] = i.price;
      if (dom.chkCategories.checked) row['Category'] = txt(i.category || '');
      if (dom.chkThresholds.checked) row['Low Stock Threshold'] = i.threshold;
      if (dom.chkDates.checked) {
        row['Date Added'] = new Date(i.createdAt).toLocaleString();
        row['Last Updated'] = new Date(i.updatedAt).toLocaleString();
      }
      if (dom.chkBarcode.checked) row['Barcode'] = txt(i.barcode || '');
      if (hasSku) row['SKU'] = txt(i.sku || '');
      if (hasCost) row['Cost Price (UGX)'] = i.cost ?? '';
      if (hasSupplier) row['Supplier'] = txt(i.supplier || '');
      row['Status'] = i.archived ? 'Archived' : 'Active';
      return row;
    });
}

export function downloadBlob(content, filename, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function manualCsv(rows) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\r\n');
}

export function confirmExport() {
  if (!state.items.length) return toast('Nothing to export.', 'warning');
  const format = dom.exportFormat.value === 'csv' ? 'csv' : 'xlsx';
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `stockwise-inventory-${stamp}.${format}`;
  const rows = buildExportRows(format === 'csv');

  try {
    if (format === 'csv' && typeof XLSX === 'undefined') {
      downloadBlob('﻿' + manualCsv(rows), filename, 'text/csv;charset=utf-8');
    } else {
      if (typeof XLSX === 'undefined') {
        return toast('Excel export needs the spreadsheet library — try CSV instead.', 'error');
      }
      const ws = XLSX.utils.json_to_sheet(rows);
      ws['!cols'] = Object.keys(rows[0]).map((h) => ({
        wch: Math.min(40, Math.max(h.length, ...rows.map((r) => String(r[h] ?? '').length)) + 2),
      }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Inventory');
      XLSX.writeFile(wb, filename, { bookType: format });
    }
    closeModal(dom.exportModal);
    toast(`Exported ${rows.length} item(s) to ${filename}.`, 'success');
  } catch (err) {
    console.error('Stockwise: export failed', err);
    toast('Export failed.', 'error');
  }
}
