/* ==========================================================================
   Stockwise — js/backup.js
   Full backup / restore (items + sales + settings as JSON) and the backup reminder.
   ========================================================================== */
import { DAY_MS } from './constants.js';
import { fmtDate } from './utils.js';
import { normalizeItems, normalizeMeta, normalizeSales, save, state } from './state.js';
import { dom } from './dom.js';
import { toast } from './ui.js';
import { render } from './render.js';
import { downloadBlob } from './export.js';

/* ------------------------------------------------------------------------
   Backup / restore (items + sales + settings in one JSON file)
   ------------------------------------------------------------------------ */
const BACKUP_REMINDER_DAYS = 7;

export function downloadBackup() {
  const now = Date.now();
  const data = {
    app: 'stockwise', backupVersion: 1, createdAt: new Date(now).toISOString(),
    items: state.items, sales: state.sales, meta: { ...state.meta, lastBackupAt: now },
  };
  const stamp = new Date(now).toISOString().slice(0, 16).replace(/[:T]/g, '-');
  downloadBlob(JSON.stringify(data, null, 2), `stockwise-backup-${stamp}.json`, 'application/json');
  state.meta.lastBackupAt = now;
  save();
  toast(`Backup saved: ${state.items.length} item(s), ${state.sales.length} sale(s). Keep the file somewhere safe (e.g. Google Drive or email it to yourself).`, 'success', 7000);
}

export async function restoreBackup(file) {
  if (!file) return;
  if (file.size > 20 * 1024 * 1024) return toast('That file is too large to be a Stockwise backup.', 'error');
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast('That file is not a valid backup (could not read JSON).', 'error'); }
  if (!data || data.app !== 'stockwise' || !Array.isArray(data.items) || !Array.isArray(data.sales)) {
    return toast('That file is not a Stockwise backup.', 'error');
  }
  const items = normalizeItems(data.items);
  const sales = normalizeSales(data.sales);
  const meta = normalizeMeta(data.meta);
  meta.invoiceCounter = Math.max(Number(meta.invoiceCounter) || 0, sales.length);
  meta.refundCounter = Math.max(Number(meta.refundCounter) || 0,
    sales.reduce((n, s) => n + (Array.isArray(s.refunds) ? s.refunds.length : 0), 0));
  const when = data.createdAt ? fmtDate(Date.parse(data.createdAt), true) : 'an unknown date';
  if (!window.confirm(`Restore the backup from ${when}?\n\nIt has ${items.length} item(s) and ${sales.length} sale(s).\nThis REPLACES everything currently in Stockwise (${state.items.length} item(s), ${state.sales.length} sale(s)).`)) return;
  state.items = items;
  state.sales = sales;
  state.meta = meta;
  state.cart = [];
  if (!save()) return render();
  dom.taxRate.value = String(state.meta.taxRate || 0);
  render();
  toast(`Backup restored: ${items.length} item(s), ${sales.length} sale(s).`, 'success', 5000);
}

export function remindBackup() {
  if (!state.items.length && !state.sales.length) return;
  const last = Number(state.meta.lastBackupAt) || 0;
  const days = (Date.now() - last) / DAY_MS;
  if (days < BACKUP_REMINDER_DAYS) return;
  const msg = last
    ? `Your last backup was ${Math.floor(days)} days ago. Tap "Backup" to save your items and sales.`
    : 'You have never backed up. Tap "Backup" so your items and sales are safe if this device is lost or cleared.';
  setTimeout(() => toast(msg, 'warning', 9000), 800);
}
