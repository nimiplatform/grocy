# Grocy — ERP Beyond Your Fridge

Grocy is a local-first household pantry, expiry tracker, shopping list, chore, and battery ERP. Track what is inside your fridge, pantry, and freezer, spot items expiring in the next few days before they go to waste, automatically restock anything below its minimum stock level, and keep recurring household chores and rechargeable batteries on schedule.

## First Steps

1. **Open Stock Overview right away** — Grocy starts immediately offline with realistic household pantry, fridge, and freezer stock, including items expiring in 1–3 days and items below minimum stock. No sign-in is required to browse, edit, purchase, consume, open, or transfer stock.
2. **Track daily stock movements** — Click **Consume (-1)**, **Open**, **Spoil**, **Purchase**, or **Transfer** directly from any product row, or open **Stock Operations** to record batches with Grocy date shorthands (`+7d`, `+1m`, `YYYYMMDD`, or `x` for never overdue).
3. **Keep your Shopping List synced** — Open **Shopping List** to auto-add products that drop below their defined minimum stock amount, add overdue or expired items in one click, or mark purchased items to move them directly into Stock.
4. **Stay on top of Chores, Batteries & Master Data** — Use **Chores & Batteries** for one-click chore execution and battery charge tracking, and **Master Data** to manage products, storage locations, minimum stock thresholds, and JSON backups.

## Optional AI Kitchen & Pantry Assistant (Nimi Runtime)

Open **AI Kitchen** from the top bar whenever you want on-demand AI assistance routed through your connected Nimi PC:

- **Zero-Waste Rescue Meals (`chef` slot)** — Reads your soon-to-expire and overdue fridge/pantry items to suggest practical rescue meals and lets you add any missing ingredients straight to your Shopping List.
- **Receipt to Purchase Parser (`chef` slot + optional `ocr` slot)** — Paste grocery receipt text or upload a receipt photo (when the optional `ocr` document OCR slot is configured) to extract structured Purchase drafts and review them before adding to Stock in one click.
- **Smart Restock Planner (`chef` slot)** — Reviews low-stock, expiring, and recently consumed items to recommend a prioritized restock shopping list.

If Nimi is not connected or a slot is not configured yet, clicking an AI action opens Nimi Center to guide setup while leaving all local pantry data untouched.

## Cross-App Pantry Integration

When connected to Nimi Runtime, Grocy passively registers the local partner service `io.github.nimiplatform.grocy.pantry.v1` (**Grocy · Household Pantry & Stock**) so permitted Nimi Apps (such as meal planners or household assistants) can:

- Read expiring and active household stock (`pantry.list_expiring_stock`)
- Add needed ingredients straight onto your live Grocy Shopping List (`pantry.add_shopping_item`)

Permissions are controlled in Nimi Home, and Grocy unregisters automatically whenever your session disconnects or is revoked.

## Data & Privacy

- All products, stock batches, transaction journal entries, shopping lists, chores, and batteries are stored locally in your browser's `localStorage` on this device.
- Export or restore a complete JSON backup at any time from **Master Data → Backup & Restore**.
- Only the pantry summary, receipt text, or receipt image you explicitly submit inside **AI Kitchen** is sent to your configured Nimi Runtime model.

## Limitations

- This local-first Nimi App runs entirely client-side without requiring a PHP server, SQLite file server, or external cloud database.
- Camera barcode scanning and external Open Food Facts lookups are not included; barcode strings can be stored in Product Master Data and matched manually.

## Help & Upstream Project

- Grocy Nimi adaptation & issue tracker: https://github.com/nimiplatform/grocy/issues
- Upstream Grocy project (MIT): https://github.com/grocy/grocy
- Grocy documentation & community: https://grocy.info
