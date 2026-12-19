/* ==========================================================================
   Stockwise — js/import.js
   Import products from CSV / XLSX with a validation preview.
   ========================================================================== */
import {
  DEFAULT_THRESHOLD, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, MAX_NAME_LENGTH, MAX_PREVIEW_ROWS,
} from './constants.js';
import {
  el, fmtMoney, isArchivedStatus, isBlank, normName, parseNumber, round2, uid, unescapeCell,
} from './utils.js';
import { findByBarcode, findByName, findItem, save, state } from './state.js';
import { dom } from './dom.js';
import { closeModal, openModal, toast } from './ui.js';
import { render } from './render.js';

/* ------------------------------------------------------------------------
   Import (CSV / XLSX)
   ------------------------------------------------------------------------ */
// Header names are compared lower-case with everything but letters removed,
// and a trailing currency code (UGX, KES, TZS, USD) dropped, so
// "selling_price_UGX" and "Selling Price (UGX)" both become "sellingprice".
const HEADER_ALIASES = {
  name: ['itemname', 'name', 'item', 'product', 'productname', 'description', 'itemdescription'],
  qty: ['quantity', 'qty', 'stock', 'currentstock', 'stockonhand', 'stockqty', 'stocklevel', 'units', 'instock', 'onhand', 'quantityonhand'],
  price: ['unitprice', 'price', 'sellingprice', 'saleprice', 'retailprice', 'sellprice'],
  threshold: ['lowstockthreshold', 'reorderthreshold', 'threshold', 'reorderlevel', 'reorderpoint', 'minstock', 'minimumstock'],
  category: ['category', 'type', 'group', 'department'],
  barcode: ['barcode', 'upc', 'ean', 'gtin', 'code'],
  sku: ['sku', 'itemcode', 'productcode', 'productid', 'itemid'],
  cost: ['costprice', 'cost', 'unitcost', 'buyingprice', 'purchaseprice'],
  supplier: ['supplier', 'suppliername', 'vendor', 'vendorname'],
  status: ['status', 'productstatus', 'itemstatus'],
};
const normHeader = (k) => String(k).toLowerCase().replace(/[^a-z]/g, '').replace(/(ugx|kes|tzs|usd)$/, '');
const headerHas = (keys, field) => HEADER_ALIASES[field].some((a) => keys.includes(a));

function mapRow(raw) {
  const norm = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = normHeader(k);
    if (!(key in norm)) norm[key] = v;
  }
  const pick = (field) => {
    for (const alias of HEADER_ALIASES[field]) if (alias in norm) return norm[alias];
    return '';
  };
  const out = {};
  for (const field of Object.keys(HEADER_ALIASES)) out[field] = pick(field);
  return out;
}

/**
 * Text fields (name, category, barcode) must keep exactly what the user
 * typed. Spreadsheets often store codes like "0123456789012" as numbers,
 * which drops leading zeros and rounds anything over 15 digits, so prefer
 * the cell's displayed text when it is a plain digit string.
 * Returns { value, rounded } — rounded is true when digits were lost.
 */
function textCell(rawValue, displayed) {
  if (typeof rawValue !== 'number') return { value: String(rawValue ?? ''), rounded: false };
  const shown = String(displayed ?? '').trim();
  if (/^\d+$/.test(shown)) return { value: shown, rounded: false };
  if (Number.isSafeInteger(rawValue)) return { value: String(rawValue), rounded: false };
  return { value: shown || String(rawValue), rounded: true };
}

function validateRows(rawRows, textRows = [], columns = {}) {
  const seen = new Set();
  const seenCodes = new Map(); // barcode -> first row name in this file
  const out = [];
  rawRows.forEach((raw, index) => {
    const r = mapRow(raw);
    const t = mapRow(textRows[index] || {});
    if (Object.values(r).every(isBlank)) return; // skip blank lines
    const nameCell = textCell(r.name, t.name);
    const categoryCell = textCell(r.category, t.category);
    const barcodeCell = textCell(r.barcode, t.barcode);
    const skuCell = textCell(r.sku, t.sku);
    const supplierCell = textCell(r.supplier, t.supplier);

    const issues = [];
    const name = unescapeCell(nameCell.value).trim().replace(/\s+/g, ' ');
    const qty = parseNumber(r.qty);
    const price = isBlank(r.price) ? 0 : parseNumber(r.price);
    const cost = isBlank(r.cost) ? null : parseNumber(r.cost);
    const thresholdIn = isBlank(r.threshold) ? NaN : parseNumber(r.threshold);

    if (!name) issues.push('Missing name');
    else if (name.length > MAX_NAME_LENGTH) issues.push('Name too long');
    if (isBlank(r.qty)) issues.push('Missing quantity');
    else if (!Number.isInteger(qty) || qty < 0) issues.push('Quantity must be a whole number ≥ 0');
    if (!Number.isFinite(price) || price < 0) issues.push('Invalid price');
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) issues.push('Invalid cost price');

    const row = {
      name,
      qty: Number.isFinite(qty) ? qty : r.qty,
      price: Number.isFinite(price) ? round2(price) : r.price,
      threshold: Number.isInteger(thresholdIn) && thresholdIn >= 1 ? thresholdIn : null,
      category: unescapeCell(categoryCell.value).trim(),
      barcode: barcodeCell.rounded ? '' : unescapeCell(barcodeCell.value).trim().slice(0, 64),
      sku: unescapeCell(skuCell.value).trim().slice(0, 64),
      supplier: unescapeCell(supplierCell.value).trim().slice(0, 100),
      cost: Number.isFinite(cost) ? round2(cost) : null,
      archived: isArchivedStatus(r.status),
      hasPrice: !!columns.price && !isBlank(r.price),
      status: 'valid',
      note: '',
      warnings: [],
    };

    if (issues.length) {
      row.status = 'invalid';
      row.note = issues.join('; ');
    } else if (seen.has(normName(name))) {
      row.status = 'duplicate';
      row.note = 'Duplicate name in file — skipped';
    } else {
      seen.add(normName(name));
      const existing = findByName(name);
      row.existingId = existing ? existing.id : null;
      row.note = existing ? 'Valid · updates existing item' : 'Valid · new item';
      const w = row.warnings;
      if (!isBlank(r.threshold) && row.threshold === null) w.push('bad threshold ignored');
      if (barcodeCell.rounded) w.push('barcode was saved as a rounded number in the file and was skipped; format that column as Text');
      else if (typeof r.barcode === 'number' && row.barcode && row.barcode.length < 13) {
        w.push(`barcode ${row.barcode} is stored as a number in the file and is shorter than usual, so leading zeros may be lost; check it`);
      }
      if (typeof r.barcode === 'number') row.numericBarcode = true;
      if (row.barcode) {
        const owner = findByBarcode(row.barcode, existing ? existing.id : undefined);
        if (seenCodes.has(row.barcode)) {
          w.push(`barcode ${row.barcode} is also used by "${seenCodes.get(row.barcode)}" in this file, so it won't be attached`);
          row.barcode = '';
        } else if (owner) {
          w.push(`barcode ${row.barcode} already belongs to "${owner.name}", so it won't be attached`);
          seenCodes.set(row.barcode, name);
          row.fileBarcode = row.barcode; // usable if "Replace" removes that item
          row.barcode = '';
        } else {
          seenCodes.set(row.barcode, name);
        }
      }
      if (row.archived) w.push('archived, so it will not be sellable');
      if (!row.hasPrice) {
        if (existing) w.push(columns.price ? 'no price given, current price kept' : 'no price column, current price kept');
        else w.push(columns.price ? 'no price given, price set to UGX 0' : 'no price column found, price set to UGX 0');
      }
    }
    out.push(row);
  });
  return out;
}

export async function handleImportFile(file) {
  if (!file) return;
  if (typeof XLSX === 'undefined') {
    return toast('Spreadsheet library failed to load — check your connection.', 'error');
  }
  if (!/\.(csv|xlsx|xls)$/i.test(file.name)) {
    return toast('Please choose a .csv, .xlsx or .xls file.', 'error');
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return toast('File is too large (max 5 MB).', 'error');
  }

  try {
    // CSV: read every cell as text (raw: true) so barcodes like
    // "0123456789012" keep their leading zeros and long codes are not rounded.
    const isCsv = /\.csv$/i.test(file.name);
    const wb = isCsv
      ? XLSX.read(await file.text(), { type: 'string', raw: true })
      : XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
    if (!wb.SheetNames.length) return toast('The file has no sheets.', 'error');
    // Use the first sheet whose header row has an item-name column, so a
    // workbook with a cover or notes sheet in front still imports.
    const headerKeys = (sheet) => {
      const first = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: false })[0] || [];
      return first.map(normHeader);
    };
    const sheetName = wb.SheetNames.find((n) => headerHas(headerKeys(wb.Sheets[n]), 'name'));
    if (!sheetName) {
      return toast('Could not find an "Item Name" (or "product_name") column on any sheet in the file.', 'error');
    }
    const ws = wb.Sheets[sheetName];
    const rawRows = XLSX.utils.sheet_to_json(ws, { defval: '', raw: true });
    // Same rows as displayed text, used for name / category / barcode
    const textRows = XLSX.utils.sheet_to_json(ws, { defval: '', raw: false });

    if (!rawRows.length) return toast('No data rows found in the file.', 'warning');
    if (rawRows.length > MAX_IMPORT_ROWS) {
      return toast(`Too many rows (${rawRows.length}). Max is ${MAX_IMPORT_ROWS}.`, 'error');
    }

    const keys = headerKeys(ws);
    const columns = {};
    for (const field of Object.keys(HEADER_ALIASES)) columns[field] = headerHas(keys, field);
    if (!columns.qty) {
      return toast(`Sheet "${sheetName}" has no quantity column (e.g. "Quantity", "Stock" or "current_stock").`, 'error');
    }

    state.importRows = validateRows(rawRows, textRows, columns);
    state.importInfo = { sheetName, sheetCount: wb.SheetNames.length, columns };
    renderPreview();
    openModal(dom.previewModal);
  } catch (err) {
    console.error('Stockwise: import failed', err);
    toast('Could not read that file. Is it a valid spreadsheet?', 'error');
  }
}

export function renderPreview() {
  const rows = state.importRows;
  const count = (s) => rows.filter((r) => r.status === s).length;
  const valid = count('valid');
  dom.statImportTotal.textContent = rows.length.toLocaleString();
  dom.statValid.textContent = valid.toLocaleString();
  dom.statDuplicate.textContent = count('duplicate').toLocaleString();
  dom.statInvalid.textContent = count('invalid').toLocaleString();

  const bg = { valid: '', duplicate: '#fff3cd', invalid: '#f8d7da' };
  const color = { valid: '#2e7d32', duplicate: '#d4782a', invalid: '#c0392b' };
  const cell = 'padding:8px 10px;border-bottom:1px solid #e0d6c4;';

  const mode = importMode();
  const info = state.importInfo;
  if (dom.importSheetInfo) {
    dom.importSheetInfo.textContent = info
      ? `Reading sheet "${info.sheetName}"${info.sheetCount > 1 ? ` (other sheets in the file are ignored)` : ''}.` +
        (info.columns.price ? '' : ' No price column was found: new items get UGX 0 and existing prices are kept.') +
        (rows.some((r) => r.numericBarcode) ? ' Barcodes in this file are stored as numbers, so any leading zeros were lost before StockWise read it. Format the barcode column as Text in Excel to keep them.' : '')
      : '';
    dom.importSheetInfo.style.color = info && (!info.columns.price || rows.some((r) => r.numericBarcode)) ? '#c0392b' : '';
  }
  const changeNote = (r) => {
    if (r.status !== 'valid' || !r.existingId || mode === 'replace') return '';
    const prev = findItem(r.existingId);
    if (!prev) return '';
    const newQty = mode === 'add' ? prev.qty + r.qty : r.qty;
    const parts = [newQty === prev.qty ? `stock stays ${prev.qty}` : `stock ${prev.qty} → ${newQty}`];
    if (r.hasPrice && r.price !== prev.price) parts.push(`price ${fmtMoney(prev.price)} → ${fmtMoney(r.price)}`);
    return ` (${parts.join(', ')})`;
  };
  const trs = rows.slice(0, MAX_PREVIEW_ROWS).map((r) => {
    const warn = r.warnings && r.warnings.length;
    const note = r.note + changeNote(r) + (warn ? ' ⚠ ' + r.warnings.join('; ') : '');
    return el('tr', { className: `preview-${r.status}`, style: bg[r.status] ? `background:${bg[r.status]}` : (warn ? 'background:#fff8e6' : '') }, [
      el('td', { style: cell, text: (r.name || '(blank)') + (r.archived ? ' (archived)' : '') }),
      el('td', { style: cell + 'text-align:right', text: (mode === 'add' && r.existingId && r.status === 'valid' ? '+' : '') + String(r.qty ?? '') }),
      el('td', { style: cell + 'text-align:right', text: typeof r.price === 'number' ? (r.hasPrice === false ? '—' : fmtMoney(r.price)) : String(r.price ?? '') }),
      el('td', { style: cell + `color:${warn && r.status === 'valid' ? '#a35a00' : color[r.status]}`, text: note }),
    ]);
  });
  if (rows.length > MAX_PREVIEW_ROWS) {
    trs.push(el('tr', {}, [el('td', {
      colSpan: 4, style: cell + 'text-align:center;opacity:.7',
      text: `…and ${rows.length - MAX_PREVIEW_ROWS} more row(s) not shown.`,
    })]));
  }
  dom.previewBody.replaceChildren(...trs);
  dom.btnConfirmImport.disabled = valid === 0;
  dom.btnConfirmImport.textContent = valid ? `Confirm & Import (${valid})` : 'Nothing to import';
}

const importMode = () => document.querySelector('input[name="import-mode"]:checked')?.value || 'merge';

/** Copy the optional fields an import row carries onto an item. */
function applyImportExtras(target, r) {
  const cols = state.importInfo?.columns || {};
  if (r.category) target.category = r.category;
  if (r.sku) target.sku = r.sku;
  if (r.supplier) target.supplier = r.supplier;
  if (r.cost !== null && r.cost !== undefined) target.cost = r.cost;
  if (cols.status) target.archived = !!r.archived;
}

export function confirmImport() {
  const valid = state.importRows.filter((r) => r.status === 'valid');
  if (!valid.length) return;
  const mode = importMode();
  const now = Date.now();

  if (mode === 'replace') {
    if (!window.confirm(`Replace your entire inventory (${state.items.length} items) with ${valid.length} imported items?`)) return;
    const usedCodes = new Set();
    const usedIds = new Set();
    state.items = valid.map((r) => {
      const code = r.barcode || r.fileBarcode || '';
      const barcode = code && !usedCodes.has(code) ? code : '';
      if (barcode) usedCodes.add(barcode);
      // Keep the identity of items that already exist (same name, else same
      // barcode) so sales history, velocity and "Date Added" stay linked.
      let prev = findByName(r.name) || (code ? findByBarcode(code) : undefined);
      if (prev && usedIds.has(prev.id)) prev = undefined;
      if (prev) usedIds.add(prev.id);
      const item = {
        id: prev ? prev.id : uid(), name: r.name, qty: r.qty,
        price: r.hasPrice || !prev ? r.price : prev.price,
        threshold: r.threshold ?? (prev ? prev.threshold : DEFAULT_THRESHOLD),
        category: prev ? prev.category : '', barcode,
        sku: prev ? prev.sku : '', supplier: prev ? prev.supplier : '', cost: prev ? prev.cost : null,
        archived: prev ? !!prev.archived : false,
        createdAt: prev ? prev.createdAt : now, updatedAt: now,
      };
      applyImportExtras(item, r);
      return item;
    });
    state.cart = [];
    if (!save()) { closeModal(dom.previewModal); return render(); }
    closeModal(dom.previewModal);
    render();
    return toast(`Inventory replaced with ${valid.length} item(s).`, 'success');
  }

  let added = 0, updated = 0;
  for (const r of valid) {
    const existing = findByName(r.name);
    if (existing) {
      existing.qty = mode === 'add' ? existing.qty + r.qty : r.qty;
      if (r.hasPrice) existing.price = r.price;
      if (r.threshold !== null) existing.threshold = r.threshold;
      if (r.barcode && !findByBarcode(r.barcode, existing.id)) existing.barcode = r.barcode;
      applyImportExtras(existing, r);
      existing.updatedAt = now;
      updated++;
    } else {
      const item = {
        id: uid(), name: r.name, qty: r.qty, price: r.price,
        threshold: r.threshold ?? DEFAULT_THRESHOLD,
        category: '', sku: '', supplier: '', cost: null, archived: false,
        barcode: r.barcode && !findByBarcode(r.barcode) ? r.barcode : '',
        createdAt: now, updatedAt: now,
      };
      applyImportExtras(item, r);
      state.items.push(item);
      added++;
    }
  }
  if (!save()) { closeModal(dom.previewModal); return render(); }
  closeModal(dom.previewModal);
  render();
  toast(`Import complete: ${added} added, ${updated} ${mode === 'add' ? 'restocked' : 'updated'}.`, 'success');
}
