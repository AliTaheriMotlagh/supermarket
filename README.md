# سوپرمارکت — صندوق فروش و حسابداری فروشگاه

سامانه کامل و مستقل فروش و حسابداری دوطرفه برای سوپرمارکت‌ها، هایپرمارکت‌ها و هر فروشگاهی با کالای زیاد: روی یک رایانه در فروشگاه نصب می‌شود و صندوق‌ها، دفتر و گوشی ویزیتورها از مرورگر به آن وصل می‌شوند. مبالغ به تومان با جداکننده سه‌رقمی، تاریخ‌ها شمسی، مالیات بر ارزش افزوده، چک صیادی، شبا، بارکد و چاپ رسید و برچسب.

راهنمای کاربران: [docs/user-guide.fa.md](docs/user-guide.fa.md)

## Features

- **Checkout register**: scanner- and keyboard-first; 50,000+ products in memory; scale labels (weight or price); packs and cartons; multiplier (`3*`); split payment (cash with change, card reader, card-to-card, credit to a customer); held carts; returns against a receipt; offline selling with an outbox; 58/80 mm receipts with "سود شما از این خرید"; Z report at shift close.
- **Catalog**: import from Excel (xlsx) or CSV of any program, in any Persian encoding (UTF-8, UTF-16, Windows-1256), checked before it is written; product coding by category tree, multiple barcodes per product and per pack, internal EAN-13 generation, retail/wholesale/consumer prices with history, bulk price change, barcode stickers and shelf labels.
- **Inventory**: multiple warehouses, moving average cost, opening stock, adjustments, transfers, stocktake by scanning, kardex, low-stock alerts, stock valuation.
- **Purchasing and sales**: purchase invoices and returns, wholesale invoices and returns on customer accounts with credit limits, official A4 invoice layout.
- **Visitors**: phone app for field sales reps (their customers with balances, orders at wholesale price, saved drafts), order approval into invoices, commission by period.
- **Treasury**: cash boxes and bank accounts (Sheba, card), receipts and payments, transfers, Sayad cheques with their full life cycle and endorsement.
- **Accounting**: three-level chart with detail accounts, automatic vouchers for every event, manual vouchers, reversals, six-column trial balance, ledgers, income statement, balance sheet, year-end closing, renumbering.
- **سامانه مؤدیان**: every sale and return becomes a signed, encrypted electronic invoice, sent in the background and followed to acceptance; the tax id prints on receipts and invoices; rejections show the tax administration's messages, with one-click resend.
- **Card readers**: the register charges its card reader and saves the reference number; a bridge contract for any PSP, a simulator for training, and a warning for approved charges without a receipt.
- **Reports**: live dashboard, sales by product/day/category/cashier/hour, VAT return figures, Excel export.
- **Administration**: roles with fine-grained permissions, users, audit log, settings, daily backups, CLI for restore and password reset.

## Quick start

```sh
npm ci
npm run build
SEED_DEMO=true npm start      # http://localhost:3000 — admin / admin1234, staff / demo1234
```

Development: `npm run dev`. Docker: `docker compose up -d`. Desktop app for Windows and macOS (store server or register): download it from **https://alitaherimotlagh.github.io/supermarket/**, or build it with `npm run desktop:build`; releases and the site: see [docs/operations.md](docs/operations.md).

## Documentation

|                                              |                                                          |
| -------------------------------------------- | -------------------------------------------------------- |
| [docs/development.md](docs/development.md)   | Step by step: run, find your way, change, check, release |
| [docs/operations.md](docs/operations.md)     | Install, configure, hardware, backups, recovery          |
| [docs/architecture.md](docs/architecture.md) | How the system is built                                  |
| [docs/accounting.md](docs/accounting.md)     | The accounting model and what each event posts           |
| [docs/database.md](docs/database.md)         | Schema, conventions, invariants enforced by the database |
| [docs/testing.md](docs/testing.md)           | The kinds of tests and how to run them                   |
| [docs/adr/](docs/adr/)                       | Decisions and why                                        |
| [GLOSSARY.md](GLOSSARY.md)                   | The domain's words                                       |
| [AGENTS.md](AGENTS.md)                       | Guide for coding agents                                  |

## Stack

Node.js 24 (TypeScript run natively), Hono, Drizzle ORM, PGlite or PostgreSQL, zod, React 19, React Router, TanStack Query, Tailwind CSS 4, Vazirmatn; Vitest, fast-check, Testing Library, Playwright, Biome, dependency-cruiser.
