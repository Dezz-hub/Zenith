# Zenith: StockWise

StockWise is an inventory and sales app for a small shop. It runs in the
browser, keeps working with no internet, and can be installed like a phone or
desktop app.

This repository holds the current working version only. Older versions,
backups and planning notes are kept outside the repo.

## What it does

- **Inventory:** add, edit and delete items with price, cost, quantity and a
  low-stock threshold. Low-stock items are flagged, and sales speed is shown
  over the last 30 days.
- **Sales (point of sale):** build a sale in the cart, apply a discount and
  tax, confirm it, then print a receipt or invoice.
- **Barcodes:** scan with the device camera, or type a barcode by hand.
- **Sales history:** search past sales by invoice, customer, product or date,
  reprint a receipt, or void a sale (a reason is required).
- **Returns and refunds:** return some or all of a sale. Each refund is saved
  as its own record (RF-0001, RF-0002…) linked to the original sale, which is
  never changed. You choose whether returned items go back into stock, and a
  refund receipt is printed.
- **Profit:** see profit for a date range, with returns taken off, and export
  sales.
- **Import and export:** bring products in from CSV or Excel (with a preview
  before anything is saved) and export them back out.
- **Backup and restore:** save everything (items, sales and settings) to a
  JSON file. The app reminds you if your last backup is over 7 days old.

All data is stored in the browser's `localStorage` on the device in use.
Nothing is sent to a server, so take regular backups.

## How to run it

The code is split into ES modules, and browsers will not load modules from a
double-clicked file (`file://`). Serve the folder from a local web address
instead, using any one of these:

- **VS Code:** right-click `index.html` and choose *Open with Live Server*.
- **Python:** in this folder run `python -m http.server 8080`, then open
  <http://localhost:8080>.
- **Node:** run `npx serve .` and open the address it prints.

Running on `http://localhost` (or any `https://` address) also turns on the
camera scanner, the install button and offline mode.

There is no build step and nothing to install. The only outside library is
[SheetJS](https://sheetjs.com/), loaded from its CDN for Excel import and
export. The service worker saves a copy on the first online visit so Excel
import and export also work offline after that.

## Project layout

| Path | What it is |
|---|---|
| `index.html` | The page. Loads SheetJS, then `js/main.js` as a module. |
| `styles2.css` | All styles. |
<<<<<<< HEAD
| `js/` | The app code, one ES module per area (see below). |
| `sw.js` | Service worker for offline use and installing. |
| `manifest.webmanifest` | App name, colours and icons used when installing. |
| `icons/` | App icons and favicon. |
=======
| `sw.js` | Service worker (offline + install). Cache `stockwise-v9`. |
| `manifest.webmanifest`, `icons/` | Install details and app icons. |
>>>>>>> origin/main

### JavaScript modules (`js/`)

| Module | Responsibility |
|---|---|
| `main.js` | Entry point. Starts the app once the page is ready. |
| `constants.js` | Storage keys and app-wide limits. |
| `utils.js` | Small helpers: element builder, ids, parsing, money and date formatting, reading `localStorage`. |
| `state.js` | In-memory data, data clean-up, all-or-nothing `save()`, item lookups. |
| `dom.js` | References to page elements. |
<<<<<<< HEAD
| `ui.js` | Toast messages and modals. |
| `render.js` | Header stats, inventory table, sales speed. |
| `inventory.js` | Add, edit and delete items. |
| `cart.js` | The active sale: discount, tax, totals, confirming a sale, printing a receipt or invoice. |
| `scanner.js` | Camera barcode scanner and manual barcode entry. |
| `import.js` | CSV and Excel import with a preview. |
| `export.js` | CSV and Excel export of products. |
| `sales.js` | Sales history, search, reprint, return, void (with a reason). |
| `refunds.js` | Returns and refunds: refund records linked to the original sale, and the Return screen. |
=======
| `ui.js` | Toasts and modals. |
| `render.js` | Header stats, inventory table, sales velocity. |
| `inventory.js` | Add item, edit, delete. |
| `cart.js` | Active sale (POS): discount, tax, totals, confirm sale, receipt/invoice printing. |
| `scanner.js` | Barcode scanner and manual barcode entry. |
| `import.js` | CSV / Excel import with preview. |
| `export.js` | CSV / Excel export of products. |
| `sales.js` | Sales history, search, reprint, return, void (with a reason). |
| `refunds.js` | Returns and refunds: refund records (RF-0001…) linked to the original sale, the Return screen. |
>>>>>>> origin/main
| `profit.js` | Profit tab and sales export. |
| `backup.js` | Backup, restore and the backup reminder. |
| `events.js` | Connects buttons and inputs to their handlers. |
| `pwa.js` | Service worker registration, install button, update banner, offline notice. |

## Making changes

- **Adding or renaming a module:** add it to `CORE_FILES` in `sw.js`, or the
  app will fail to install and run offline.
- **Changing `sw.js` itself:** bump `CACHE_VERSION` (currently
  `stockwise-v9`). Open copies of the app then show a "New version
  available" banner with a Reload button.
- **Changing other app files:** no version bump needed. The service worker
  serves the cached copy first, refreshes it in the background, and the edit
  shows up on the next launch.
