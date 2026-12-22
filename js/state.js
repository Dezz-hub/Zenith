/* ==========================================================================
   Stockwise — js/state.js
   In-memory state, loading/normalising stored data, the all-or-nothing save(), lookups.
   ========================================================================== */
import { DEFAULT_THRESHOLD, STORAGE_KEYS } from './constants.js';
import { load, normName, uid } from './utils.js';
import { toast } from './ui.js';

/* ------------------------------------------------------------------------
   State
   ------------------------------------------------------------------------ */
export const state = {
  items: load(STORAGE_KEYS.items, []),
  sales: load(STORAGE_KEYS.sales, []),
  meta: Object.assign({ invoiceCounter: 0, refundCounter: 0, taxRate: 0 }, load(STORAGE_KEYS.meta, {})),
  cart: [],              // [{ itemId, qty }]
  pendingBarcode: null,  // barcode scanned for an item not yet in inventory
  importRows: [],        // parsed + validated rows awaiting confirmation
  importInfo: null,      // { sheetName, sheetCount, columns } of the file being imported
};

// Defensive clean-up of anything malformed in storage (also used by restore / other tabs)
export function normalizeItems(list) {
  return (Array.isArray(list) ? list : [])
  .filter((i) => i && typeof i.name === 'string' && i.id)
  .map((i) => ({
    id: String(i.id),
    name: i.name,
    qty: Math.max(0, Math.trunc(Number(i.qty) || 0)),
    price: Math.max(0, Number(i.price) || 0),
    threshold: Math.max(1, Math.trunc(Number(i.threshold) || DEFAULT_THRESHOLD)),
    category: i.category ? String(i.category) : '',
    barcode: i.barcode ? String(i.barcode) : '',
    sku: i.sku ? String(i.sku) : '',
    supplier: i.supplier ? String(i.supplier) : '',
    cost: Number.isFinite(Number(i.cost)) && i.cost !== '' && i.cost != null ? Math.max(0, Number(i.cost)) : null,
    archived: !!i.archived,
    createdAt: Number(i.createdAt) || Date.now(),
    updatedAt: Number(i.updatedAt) || Number(i.createdAt) || Date.now(),
  }));
}

export function normalizeSales(list) {
  return (Array.isArray(list) ? list : [])
    .filter((x) => x && typeof x === 'object' && Array.isArray(x.items) && Number(x.date))
    .map((x) => ({ ...x, id: String(x.id || uid()), date: Number(x.date) }));
}

export function normalizeMeta(meta) {
  return Object.assign({ invoiceCounter: 0, refundCounter: 0, taxRate: 0, lastBackupAt: 0 }, meta && typeof meta === 'object' ? meta : {});
}

export function reloadFromStorage() {
  state.items = normalizeItems(load(STORAGE_KEYS.items, []));
  state.sales = normalizeSales(load(STORAGE_KEYS.sales, []));
  state.meta = normalizeMeta(load(STORAGE_KEYS.meta, {}));
}

state.items = normalizeItems(state.items);
state.sales = normalizeSales(state.sales);
state.meta = normalizeMeta(state.meta);

export const findItem = (id) => state.items.find((i) => i.id === id);
export const findByName = (name, exceptId) =>
  state.items.find((i) => normName(i.name) === normName(name) && i.id !== exceptId);
export const findByBarcode = (code, exceptId) =>
  code ? state.items.find((i) => i.barcode === code && i.id !== exceptId) : undefined;
export const cartQtyFor = (id) => state.cart.find((c) => c.itemId === id)?.qty || 0;


/**
 * Save items, sales and meta as one all-or-nothing step.
 * If any key fails to write (usually storage full), every key is put back to
 * what it was before, the in-memory state is reloaded from those values, and
 * false is returned so the caller can stop (e.g. not show an invoice).
 */
export function save() {
  const keys = [STORAGE_KEYS.sales, STORAGE_KEYS.meta, STORAGE_KEYS.items];
  let previous = {};
  try {
    for (const k of keys) previous[k] = localStorage.getItem(k);
    localStorage.setItem(STORAGE_KEYS.sales, JSON.stringify(state.sales));
    localStorage.setItem(STORAGE_KEYS.meta, JSON.stringify(state.meta));
    localStorage.setItem(STORAGE_KEYS.items, JSON.stringify(state.items));
    return true;
  } catch (err) {
    console.error('Stockwise: failed to save', err);
    try {
      for (const k of keys) {
        if (previous[k] == null) localStorage.removeItem(k);
        else localStorage.setItem(k, previous[k]);
      }
    } catch (restoreErr) {
      console.error('Stockwise: could not restore previous data', restoreErr);
    }
    reloadFromStorage();
    toast('Could not save. Browser storage is full or disabled, so that change was undone. Make a backup, then free up space.', 'error', 8000);
    return false;
  }
}
