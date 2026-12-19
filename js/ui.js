/* ==========================================================================
   Stockwise — js/ui.js
   Toast messages and modal open/close behaviour.
   ========================================================================== */
import { state } from './state.js';
import { dom } from './dom.js';
import { stopScanner } from './scanner.js';

/* ------------------------------------------------------------------------
   Toast
   ------------------------------------------------------------------------ */
let toastTimer = null;
export function toast(message, type = 'info', duration = 3200) {
  const t = dom.toast;
  if (!t) return;
  t.textContent = message;
  const cls = type === 'error' ? 'danger' : type;   // styles2.css names it toast-danger
  t.className = `toast toast-${cls}`; // removes .hidden
  t.setAttribute('role', type === 'error' ? 'alert' : 'status');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), duration);
}

/* ------------------------------------------------------------------------
   Modals
   ------------------------------------------------------------------------ */
let lastFocus = null;

export function openModal(overlay) {
  if (!overlay) return;
  lastFocus = document.activeElement;
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

export function closeModal(overlay) {
  if (!overlay || overlay.classList.contains('hidden')) return;
  overlay.classList.add('hidden');
  overlay.setAttribute('aria-hidden', 'true');
  if (overlay === dom.scannerModal) stopScanner();
  if (overlay === dom.previewModal) state.importRows = [];
  if (!document.querySelector('.modal-overlay:not(.hidden)')) {
    document.body.style.overflow = '';
  }
  if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
}

export function bindModalChrome() {
  // Any ".btn-close-modal" closes its own overlay
  document.querySelectorAll('.btn-close-modal').forEach((btn) => {
    if (!btn.getAttribute('aria-label')) btn.setAttribute('aria-label', 'Close');
    btn.addEventListener('click', () => closeModal(btn.closest('.modal-overlay')));
  });

  // Click on the dimmed backdrop closes the modal
  document.querySelectorAll('.modal-overlay').forEach((overlay) => {
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) closeModal(overlay);
    });
  });

  // Escape closes the top-most open modal
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = [...document.querySelectorAll('.modal-overlay:not(.hidden)')];
    if (open.length) closeModal(open[open.length - 1]);
  });
}
