# Grocy for Nimi

Local-first React + TypeScript + Vite + Tailwind CSS v4 adaptation of [Grocy](https://github.com/grocy/grocy) ("ERP Beyond Your Fridge", MIT License, upstream baseline `v4.8.0`) for Nimi (`managed-web` + `web`).

## What Is Included

- **Stock Overview**: Best-before / expiration status badges (Expired, Overdue, Due Soon, Below Min. Stock), location & product group filters, batch inspection, stock journal, and 1-click Consume (FEFO), Open, Spoil, Purchase, and Transfer actions.
- **Stock Operations**: Purchase, Consume, and Transfer workflows with authentic Grocy date shorthands (`+7d`, `+1m`, `MMDD`, `YYYYMMDD`, `x` for never overdue).
- **Shopping List**: Automatic and one-click addition of products below minimum stock, overdue/expired restock, and one-click "Purchase checked -> Stock".
- **Chores & Batteries**: Quick recurring household chore execution and battery charge cycle tracking with Overdue / Due Today / Due Soon filters.
- **Master Data**: Products, Locations (including Freezer flag), and full local JSON backup/restore.
- **On-Demand Nimi AI Kitchen (`chef` + optional `ocr`)**: Zero-waste rescue meal plans, receipt text/photo OCR to Purchase draft parser, and smart restock recommendations.
- **Cross-App Integration (`io.github.nimiplatform.grocy.pantry.v1`)**: Exposes `pantry.list_expiring_stock` (read) and `pantry.add_shopping_item` (write) passively over `integration.provide`.

## Development & Verification

```bash
pnpm install
pnpm run sync
pnpm run test:app
pnpm run build
pnpm run build:web
pnpm run check
pnpm run pack
```

## License

MIT License — see `LICENSE.md`. Original Grocy project by Bernd Bestel (<https://berrnd.de>).
