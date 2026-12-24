# Grocy — ERP Beyond Your Fridge

Grocy is the full upstream PHP + SQLite household ERP for tracking groceries, expiry dates, shopping lists, recipes, meal plans, chores, tasks, batteries, and household equipment locally on your PC. Everything runs against a real local SQLite database (`grocy.db`) owned by your Nimi Desktop profile — no cloud server or external account required.

## First Steps

1. **Open Stock Overview right away** — Grocy starts locally with single-user desktop mode enabled (`DISABLE_AUTH=true`) and automatically initializes its SQLite database through upstream Grocy migrations.
2. **Define your household master data** — Open **Manage master data** in the sidebar to create **Products**, **Locations** (Fridge, Freezer, Pantry), **Quantity units**, **Stores**, **Chores**, and **Batteries**, including barcodes and minimum stock thresholds.
3. **Track daily stock movements** — Use **Purchase**, **Consume**, **Transfer**, and **Inventory** in the sidebar to log stock batches with best-before dates, prices, and locations, or scan/test barcodes via **Barcode scanner testing**.
4. **Automate Shopping Lists, Recipes, Chores & Batteries** — Add below-minimum or expired items to your **Shopping list** in one click, plan weekly meals in **Recipes** and **Meal plan**, and track recurring **Chores**, **Tasks**, and **Batteries**.

## Optional AI Kitchen Assistant (Nimi Runtime)

Click the floating **AI Kitchen** button (or press `Alt+K`) whenever you want on-demand AI assistance routed through your connected Nimi PC:

- **Zero-Waste Rescue Recipes (`kitchen_assistant` slot)** — Reads your live due-soon, overdue, expired, and active stock directly from Grocy's local SQLite REST API to recommend recipes that use expiring items first.
- **One-Click Shopping List Additions** — Add any suggested missing ingredients directly to your real Grocy shopping list.
- **Optional Mealie Handoff** — When Mealie is connected and permitted in Nimi Home, send a generated recipe straight into Mealie via `kitchen.import`.

If Nimi is not connected or the `kitchen_assistant` slot is not configured yet, requesting AI generation opens Nimi Center to guide setup while leaving all local Grocy data untouched.

## Cross-App Pantry Integration

When connected to Nimi Runtime, Grocy registers the local integration provider `io.github.nimiplatform.grocy.pantry.v1` (**Grocy pantry on this PC**) backed directly by Grocy's local REST API and SQLite database. Permitted Nimi Apps can invoke:

- `pantry.list_stock` — Read active stock items, quantities, and best-before dates
- `pantry.list_expiring_stock` — Read due-soon, overdue, expired, and below-minimum stock
- `pantry.add_shopping_item` — Add a note or product entry onto your live Grocy shopping list
- `pantry.consume_stock` — Record stock consumption for a product

Each operation is granted individually in Nimi Home, write operations are never replayed automatically, and Grocy unregisters automatically whenever your session disconnects or is revoked.

## Data & Privacy

- All products, stock batches, transaction logs, shopping lists, recipes, meal plans, chores, batteries, and attachments are stored locally inside your Nimi Host profile under `grocy-data/grocy.db` and `grocy-data/storage/`.
- Grocy's embedded PHP server binds exclusively to `127.0.0.1` and requires a per-process host secret header from the supervising Electron host.
- Only the live stock summary and prompt you explicitly submit inside **AI Kitchen** are sent to your configured Nimi Runtime model.

## Limitations

- Grocy runs as a native desktop Nimi App with an embedded PHP 8.5 + SQLite runtime and is not published as a browser-only hosted Web app.
- External barcode lookup plugins and label-printer webhooks are disabled by default unless explicitly configured in `grocy-data/config.php`.

## Help & Upstream Project

- [Nimi fork](https://github.com/nimiplatform/grocy) · [Report an issue](https://github.com/nimiplatform/nimi/issues)
- Upstream Grocy project (MIT): https://github.com/grocy/grocy
- Grocy documentation & community: https://grocy.info
