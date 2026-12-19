# Zenith — StockWise (latest working code)

This folder holds only the current, working StockWise app.
Raw code, backups and documentation live in `Desktop\YOUR FATHER'S BABE`.

## How to open it

The app code is now ES modules, and browsers do not load modules from a
double-clicked file (`file://`). Open it through a local web address instead:

- **VS Code:** right-click `index.html` → *Open with Live Server*, or
- **Python:** in this folder run `python -m http.server 8080`, then go to
  http://localhost:8080
- **Node:** `npx serve .`

`http://localhost` also turns on the camera scanner, install button and offline mode.

## Files

| File | What it is |
|---|---|
| `index.html` | The page. Loads `js/main.js` as a module. |
| `styles2.css` | All styles. |
| `sw.js` | Service worker (offline + install). Cache `stockwise-v9`. |
| `manifest.webmanifest`, `icons/` | Install details and app icons. |

## JavaScript modules (`js/`)

| Module | Responsibility |
|---|---|
| `main.js` | Entry point: starts the app. |
| `constants.js` | Storage keys and limits. |
| `utils.js` | Pure helpers: element builder, ids, parsing, money/date formatting, localStorage read. |
| `state.js` | In-memory state, data clean-up, all-or-nothing `save()`, item lookups. |
| `dom.js` | References to page elements. |
| `ui.js` | Toasts and modals. |
| `render.js` | Header stats, inventory table, sales velocity. |
| `inventory.js` | Add item, edit, delete. |
| `cart.js` | Active sale (POS): discount, tax, totals, confirm sale, receipt/invoice printing. |
| `scanner.js` | Barcode scanner and manual barcode entry. |
| `import.js` | CSV / Excel import with preview. |
| `export.js` | CSV / Excel export of products. |
| `sales.js` | Sales history, search, reprint, return, void (with a reason). |
| `refunds.js` | Returns and refunds: refund records (RF-0001…) linked to the original sale, the Return screen. |
| `profit.js` | Profit tab and sales export. |
| `backup.js` | Backup / restore and backup reminder. |
| `events.js` | Connects buttons and inputs to their handlers. |
| `pwa.js` | Service worker registration, install button, update banner, offline notice. |

When you add or rename a module, add it to `CORE_FILES` in `sw.js` and bump
`CACHE_VERSION`.
