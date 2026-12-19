/* ==========================================================================
   Stockwise — js/constants.js
   Storage keys and app-wide limits.
   ========================================================================== */

/* ------------------------------------------------------------------------
   Constants
   ------------------------------------------------------------------------ */
export const STORAGE_KEYS = {
  items: 'stockwise.items',
  sales: 'stockwise.sales',
  meta: 'stockwise.meta',
};
export const DAY_MS = 24 * 60 * 60 * 1000;
export const VELOCITY_WINDOW_DAYS = 30;
export const DEFAULT_THRESHOLD = 5;
export const MAX_NAME_LENGTH = 100;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_ROWS = 5000;
export const MAX_PREVIEW_ROWS = 500;
export const SCAN_INTERVAL_MS = 250;
