/* ==========================================================================
   Stockwise — js/inventory.js
   Add-item form, inventory row actions and the edit modal.
   ========================================================================== */
import { DEFAULT_THRESHOLD, MAX_NAME_LENGTH } from './constants.js';
import { el, isBlank, parseNumber, round2, uid } from './utils.js';
import { findByBarcode, findByName, findItem, save, state } from './state.js';
import { dom } from './dom.js';
import { closeModal, openModal, toast } from './ui.js';
import { render } from './render.js';
import { addToCart } from './cart.js';

/* ------------------------------------------------------------------------
   Add item form
   ------------------------------------------------------------------------ */
export function setError(node, msg) {
  node.textContent = msg || '';
  const input = node.closest('.form-group')?.querySelector('input');
  if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
}

export function updateScanButton() {
  const icon = el('span', { className: 'btn-scan-icon', text: '▣' });
  const label = state.pendingBarcode
    ? ` Barcode: ${state.pendingBarcode} (rescan)`
    : ' Scan Barcode';
  dom.scanTrigger.replaceChildren(icon, document.createTextNode(label));
  dom.scanTrigger.classList.toggle('has-barcode', !!state.pendingBarcode);
}

export function handleAddItem(e) {
  e.preventDefault();
  [dom.errName, dom.errQty, dom.errPrice, dom.errCost].forEach((n) => n && setError(n, ''));

  const name = dom.name.value.trim().replace(/\s+/g, ' ');
  const qty = parseNumber(dom.qty.value);
  const priceRaw = dom.price.value;
  const price = isBlank(priceRaw) ? 0 : parseNumber(priceRaw);
  let threshold = parseNumber(dom.threshold.value);
  const costRaw = dom.cost ? dom.cost.value : '';
  const cost = isBlank(costRaw) ? null : parseNumber(costRaw);
  let ok = true;

  if (!name) { setError(dom.errName, 'Item name is required.'); ok = false; }
  else if (name.length > MAX_NAME_LENGTH) { setError(dom.errName, `Keep it under ${MAX_NAME_LENGTH} characters.`); ok = false; }
  else if (findByName(name)) { setError(dom.errName, 'An item with this name already exists — use Edit instead.'); ok = false; }

  if (!Number.isFinite(qty)) { setError(dom.errQty, 'Quantity is required.'); ok = false; }
  else if (qty < 0 || !Number.isInteger(qty)) { setError(dom.errQty, 'Quantity must be a whole number, 0 or more.'); ok = false; }

  if (!Number.isFinite(price) || price < 0) { setError(dom.errPrice, 'Price must be a number, 0 or more.'); ok = false; }
  if (cost !== null && (!Number.isFinite(cost) || cost < 0)) { setError(dom.errCost, 'Cost price must be a number, 0 or more, or left blank.'); ok = false; }

  if (!Number.isFinite(threshold) || threshold < 1) threshold = DEFAULT_THRESHOLD;
  threshold = Math.trunc(threshold);

  if (!ok) {
    dom.form.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }

  let barcode = state.pendingBarcode || '';
  if (barcode && findByBarcode(barcode)) {
    toast(`Barcode ${barcode} already belongs to "${findByBarcode(barcode).name}" — not attached.`, 'warning');
    barcode = '';
  }

  const now = Date.now();
  state.items.push({
    id: uid(), name, qty, price: round2(price), threshold,
    category: '', barcode, cost: cost === null ? null : round2(cost), createdAt: now, updatedAt: now,
  });
  if (!save()) return render();

  dom.form.reset();
  dom.threshold.value = String(DEFAULT_THRESHOLD);
  state.pendingBarcode = null;
  updateScanButton();
  render();
  dom.name.focus();
  toast(`Added "${name}".`, 'success');
}

/* ------------------------------------------------------------------------
   Inventory row actions
   ------------------------------------------------------------------------ */
export function handleInventoryClick(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const { action, id } = btn.dataset;
  if (action === 'cart') addToCart(id, 1);
  else if (action === 'edit') openEdit(id);
  else if (action === 'delete') deleteItem(id);
}

function deleteItem(id) {
  const item = findItem(id);
  if (!item) return;
  if (!window.confirm(`Delete "${item.name}" from inventory? This cannot be undone.`)) return;
  state.items = state.items.filter((i) => i.id !== id);
  state.cart = state.cart.filter((c) => c.itemId !== id);
  if (!save()) return render();
  render();
  toast(`Deleted "${item.name}".`);
}

/* ------------------------------------------------------------------------
   Edit modal
   ------------------------------------------------------------------------ */
function openEdit(id) {
  const item = findItem(id);
  if (!item) return;
  dom.editId.value = item.id;
  dom.editName.value = item.name;
  dom.editQty.value = String(item.qty);
  dom.editPrice.value = String(item.price);
  if (dom.editCost) dom.editCost.value = item.cost === null || item.cost === undefined ? '' : String(item.cost);
  if (dom.editThreshold) {
    dom.editThreshold.value = String(item.threshold);
    dom.editCategory.value = item.category || '';
    dom.editBarcode.value = item.barcode || '';
    dom.editArchived.checked = !!item.archived;
  }
  openModal(dom.editModal);
  dom.editName.focus();
  dom.editName.select();
}

export function saveEdit() {
  const item = findItem(dom.editId.value);
  if (!item) { closeModal(dom.editModal); return; }

  const name = dom.editName.value.trim().replace(/\s+/g, ' ');
  const qty = parseNumber(dom.editQty.value);
  const price = isBlank(dom.editPrice.value) ? 0 : parseNumber(dom.editPrice.value);

  if (!name) return toast('Item name is required.', 'error');
  if (name.length > MAX_NAME_LENGTH) return toast(`Name must be under ${MAX_NAME_LENGTH} characters.`, 'error');
  if (findByName(name, item.id)) return toast('Another item already has this name.', 'error');
  if (!Number.isInteger(qty) || qty < 0) return toast('Quantity must be a whole number, 0 or more.', 'error');
  if (!Number.isFinite(price) || price < 0) return toast('Price must be a number, 0 or more.', 'error');
  let cost = item.cost ?? null;
  if (dom.editCost) {
    cost = isBlank(dom.editCost.value) ? null : parseNumber(dom.editCost.value);
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) return toast('Cost price must be a number, 0 or more, or left blank.', 'error');
    if (cost !== null) cost = round2(cost);
  }
  let threshold = item.threshold, category = item.category, barcode = item.barcode, archived = item.archived;
  if (dom.editThreshold) {
    threshold = parseNumber(dom.editThreshold.value);
    if (!Number.isInteger(threshold) || threshold < 1) return toast('Low stock threshold must be a whole number, 1 or more.', 'error');
    category = dom.editCategory.value.trim().replace(/\s+/g, ' ').slice(0, 100);
    barcode = dom.editBarcode.value.trim();
    if (barcode.length > 64) return toast('That barcode looks too long.', 'error');
    const owner = findByBarcode(barcode, item.id);
    if (owner) return toast(`Barcode ${barcode} already belongs to "${owner.name}".`, 'error');
    archived = dom.editArchived.checked;
  }

  item.name = name;
  item.threshold = threshold;
  item.category = category;
  item.barcode = barcode;
  item.archived = archived;
  if (archived) state.cart = state.cart.filter((c) => c.itemId !== item.id);
  item.qty = qty;
  item.price = round2(price);
  item.cost = cost;
  item.updatedAt = Date.now();

  // Keep the cart consistent with the new stock level
  const line = state.cart.find((c) => c.itemId === item.id);
  if (line && line.qty > qty) {
    line.qty = qty;
    toast(`Cart quantity for "${name}" reduced to match stock.`, 'warning');
  }

  if (!save()) { closeModal(dom.editModal); return render(); }
  closeModal(dom.editModal);
  render();
  toast(`Updated "${name}".`, 'success');
}
