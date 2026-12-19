/* ==========================================================================
   Stockwise — js/main.js
   Entry point: starts the app once the page is ready.
   ========================================================================== */
import { state } from './state.js';
import { dom } from './dom.js';
import { render } from './render.js';
import { updateScanButton } from './inventory.js';
import { injectPrintStyles } from './cart.js';
import { remindBackup } from './backup.js';
import { bindEvents } from './events.js';
import { bindPwa } from './pwa.js';

/* ------------------------------------------------------------------------
   Init
   ------------------------------------------------------------------------ */
function init() {
  injectPrintStyles();
  dom.taxRate.value = String(state.meta.taxRate || 0);
  if (dom.toast) {
    dom.toast.setAttribute('aria-live', 'polite');
    dom.toast.setAttribute('aria-atomic', 'true');
  }
  bindEvents();
  bindPwa();
  updateScanButton();
  render();
  remindBackup();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
