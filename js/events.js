/* ==========================================================================
   Stockwise — js/events.js
   Wires every button, input and form to its handler.
   ========================================================================== */
import { STORAGE_KEYS } from './constants.js';
import { reloadFromStorage, save, state } from './state.js';
import { dom } from './dom.js';
import { bindModalChrome, closeModal, openModal, toast } from './ui.js';
import { render, renderInventory } from './render.js';
import { handleAddItem, handleInventoryClick, saveEdit, setError } from './inventory.js';
import {
  cartTotals, clearCart, confirmSale, handleCartClick, handleCartInput, printInvoice, renderCart,
} from './cart.js';
import { handleBarcode, openScanner, toggleTorch } from './scanner.js';
import { confirmImport, handleImportFile, renderPreview } from './import.js';
import { confirmExport } from './export.js';
import { handleSalesClick, openSales, renderSales } from './sales.js';
import { exportSales, renderProfit, setProfitRange, showSalesTab } from './profit.js';
import { downloadBackup, restoreBackup } from './backup.js';
import { confirmReturn, updateReturnTotal } from './refunds.js';

/* ------------------------------------------------------------------------
   Event wiring
   ------------------------------------------------------------------------ */
export function bindEvents() {
  bindModalChrome();

  // Add form
  dom.form.addEventListener('submit', handleAddItem);
  dom.scanTrigger.addEventListener('click', openScanner);
  [dom.name, dom.qty, dom.price].forEach((input, idx) =>
    input.addEventListener('input', () => setError([dom.errName, dom.errQty, dom.errPrice][idx], '')));

  // Inventory
  dom.invBody.addEventListener('click', handleInventoryClick);
  let searchTimer;
  dom.search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderInventory, 120);
  });
  dom.sort.addEventListener('change', renderInventory);

  // Cart
  dom.cartBody.addEventListener('change', handleCartInput);
  dom.cartBody.addEventListener('click', handleCartClick);
  dom.cartClear.addEventListener('click', clearCart);
  dom.cartConfirm.addEventListener('click', confirmSale);
  if (dom.discount) dom.discount.addEventListener('input', renderCart);
  dom.taxRate.addEventListener('input', () => {
    renderCart();
    state.meta.taxRate = cartTotals().rate;
    save();
  });

  // Edit modal
  dom.editSave.addEventListener('click', saveEdit);
  dom.editCancel.addEventListener('click', () => closeModal(dom.editModal));
  [dom.editName, dom.editQty, dom.editPrice, dom.editCost].filter(Boolean).forEach((input) =>
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveEdit(); }));

  // Scanner
  dom.scannerClose.addEventListener('click', () => closeModal(dom.scannerModal));
  dom.torchBtn.addEventListener('click', toggleTorch);
  dom.manualSubmit.addEventListener('click', () => handleBarcode(dom.manualInput.value));
  dom.manualInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); handleBarcode(dom.manualInput.value); }
  });

  // Invoice
  dom.invClose.addEventListener('click', () => closeModal(dom.invoiceModal));
  dom.invPrint.addEventListener('click', printInvoice);

  // Import
  dom.btnImport.addEventListener('click', () => dom.fileInput.click());
  dom.fileInput.addEventListener('change', () => {
    const file = dom.fileInput.files && dom.fileInput.files[0];
    dom.fileInput.value = ''; // allow re-selecting the same file
    handleImportFile(file);
  });
  dom.btnConfirmImport.addEventListener('click', confirmImport);
  document.querySelectorAll('input[name="import-mode"]').forEach((r) =>
    r.addEventListener('change', () => { if (state.importRows.length) renderPreview(); }));

  // Export
  dom.btnExport.addEventListener('click', () => {
    if (!state.items.length) return toast('Add some items before exporting.', 'warning');
    openModal(dom.exportModal);
  });
  dom.btnConfirmExport.addEventListener('click', confirmExport);

  // Sales history
  dom.btnSales.addEventListener('click', openSales);
  dom.salesBody.addEventListener('click', handleSalesClick);
  dom.salesSearch.addEventListener('input', renderSales);
  dom.btnExportSales.addEventListener('click', exportSales);
  // Returns / refunds
  dom.returnBody.addEventListener('input', updateReturnTotal);
  dom.returnCancel.addEventListener('click', () => closeModal(dom.returnModal));
  dom.returnConfirm.addEventListener('click', confirmReturn);
  // Profit tab
  dom.salesTabs.forEach((b) => b.addEventListener('click', () => showSalesTab(b.dataset.tab)));
  if (dom.profitFrom) {
    dom.profitFrom.addEventListener('change', renderProfit);
    dom.profitTo.addEventListener('change', renderProfit);
    dom.profitQuick.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-range]');
      if (btn) setProfitRange(btn.dataset.range);
    });
  }

  // Backup / restore
  dom.btnBackup.addEventListener('click', downloadBackup);
  dom.btnRestore.addEventListener('click', () => dom.restoreInput.click());
  dom.restoreInput.addEventListener('change', () => {
    const file = dom.restoreInput.files && dom.restoreInput.files[0];
    dom.restoreInput.value = '';
    restoreBackup(file);
  });

  // Stop the camera if the tab is hidden
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !dom.scannerModal.classList.contains('hidden')) closeModal(dom.scannerModal);
  });

  // Keep tabs in sync if Stockwise is open in more than one window
  window.addEventListener('storage', (e) => {
    if (!Object.values(STORAGE_KEYS).includes(e.key)) return;
    reloadFromStorage();
    render();
    if (!dom.salesModal.classList.contains('hidden')) { renderSales(); renderProfit(); }
  });
}
