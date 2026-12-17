# Database

PostgreSQL 16 semantics, embedded (PGlite) or a server ([ADR 0001](adr/0001-embedded-postgres-by-default.md)). The schema is `src/packages/db/schema.ts` (Drizzle, snake_case columns); migrations are generated into `src/packages/db/migrations/` by `npm run db:generate` and applied on start-up and by `npm run db:migrate`.

## Conventions

- Amounts are `bigint` integer Rial, quantities `bigint` thousandths, read back as JS numbers ([ADR 0002](adr/0002-integer-rial-and-thousandths.md)).
- Business dates are `date` (Gregorian; the business day is reckoned in Tehran), instants `timestamptz` ([ADR 0003](adr/0003-gregorian-storage-jalali-display.md)).
- Document numbers come from `doc_sequences`: a counter row locked until the transaction ends, so numbers are gapless and never reused.
- Names searched in Persian have a `search_key` (normalised letters and digits) with a trigram index, so `LIKE '%…%'` stays fast on hundreds of thousands of rows.

## Tables by owner

| Module     | Tables                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------- |
| settings   | `settings`                                                                                   |
| auth       | `roles`, `users`, `sessions`, `audit_log` (platform writes it for everyone)                  |
| accounting | `fiscal_years`, `accounts`, `detail_accounts`, `vouchers`, `voucher_lines`, `doc_sequences`  |
| parties    | `parties`                                                                                    |
| catalog    | `units`, `brands`, `categories`, `products`, `product_units`, `barcodes`, `price_changes`    |
| inventory  | `warehouses`, `stock_moves`, `stock_levels`, `stock_docs`, `stock_doc_lines`                 |
| treasury   | `cash_boxes`, `bank_accounts`, `treasury_docs`, `treasury_items`, `cheques`, `cheque_events` |
| sales      | `registers`, `shifts`, `sales`, `sale_lines`, `sale_payments`                                |
| purchasing | `purchases`, `purchase_lines`                                                                |
| visitors   | `sales_orders`, `sales_order_lines`, `commission_runs`                                       |

## Invariants the database enforces

`0001_db_logic.sql` makes the rules hold even against a bug or a manual SQL session:

- **Posted vouchers** balance (checked at commit, so lines can be inserted one by one), cannot be edited or deleted, and stay in their fiscal year; a closed fiscal year accepts no voucher.
- **Stock moves, the audit log and club points** (`club_points`) are append-only: corrections are new rows.
- **Stock levels** (quantity and value per warehouse and product) are maintained by a trigger on `stock_moves` and nowhere else.
- **Catalog version**: every product change that a register cares about takes the next value of `catalog_version_seq`; registers ask for changes since the version they hold.

## Changing the schema

1. Edit `schema.ts`.
2. `npm run db:generate` writes the next migration; review its SQL.
3. Hand-written SQL (functions, triggers, indexes Drizzle cannot express) goes in a new migration created the same way and edited, never in an applied one.
4. `npm test` runs every module test on a fresh migrated database.
