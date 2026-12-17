# Packages

Each folder is a module with a small interface and a deep implementation.

- **Entry points** are the files at the module's root (`index.ts`, and a few like `#pricing/cart.ts` or `#db/testing.ts`). Import a module only through them, with the `#name/file.ts` alias.
- **`lib/`** is private to the module; **`tests/`** exercises the module through its entry points.
- **Read anything, write your own**: a module may read any table but changes only its own, and calls the owning module for the rest ([ADR 0007](../../docs/adr/0007-modular-monolith.md)).

`npm run lint:boundaries` enforces these rules and the layers below.

| Layer                       | Modules                                                                                                                                                                                | May depend on                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Shared (browser and server) | `iran`, `barcode`, `pricing`, `contracts`                                                                                                                                              | each other; no Node built-ins                                             |
| Foundation                  | `db`, `platform`                                                                                                                                                                       | shared                                                                    |
| Business                    | `settings`, `auth`, `accounting`, `parties`, `catalog`, `inventory`, `treasury`, `sales`, `purchasing`, `visitors`, `reports`, `moadian`, `cardreader`, `gateway`, `online`, `loyalty` | foundation, shared, other business modules                                |
| Composition root            | `system`                                                                                                                                                                               | everything server-side; nothing depends on it except the server and tests |
| Browser                     | `ui`                                                                                                                                                                                   | shared                                                                    |

| Module       | Owns                                                                                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `iran`       | Rial/Toman money, thousandths, Persian/Latin digits, search keys, Jalali calendar in Tehran time, amounts in words, national code / Sheba / card / Sayad validators |
| `barcode`    | GTIN validation (EAN-13, EAN-8, UPC-A, GTIN-14), EAN-13 and Code 128 drawing, internal barcodes, scale labels                                                       |
| `pricing`    | Document totals (discounts, VAT shares, cash rounding) and the register's cart                                                                                      |
| `contracts`  | Zod input schemas and response types shared by server and web; Persian validation messages; permissions                                                             |
| `db`         | Schema, migrations, client (PGlite or PostgreSQL), search helpers, test databases                                                                                   |
| `platform`   | Actor, errors (`ensure`, `rule`, `notFound`), audit log                                                                                                             |
| `settings`   | Store settings                                                                                                                                                      |
| `auth`       | Users, roles, sessions, passwords, audit log reading                                                                                                                |
| `accounting` | Chart, detail accounts, vouchers, posting by role, fiscal years and closing, reports                                                                                |
| `parties`    | Customers, suppliers, visitors, credit limits, statements                                                                                                           |
| `catalog`    | Products, units, barcodes, categories, brands, prices and price history, the register catalog                                                                       |
| `inventory`  | Warehouses, stock moves and levels, moving average cost, stock documents, stocktakes, kardex                                                                        |
| `treasury`   | Cash boxes, bank accounts, receipts and payments, transfers, cheques                                                                                                |
| `sales`      | Registers, shifts, receipts, returns, back-office invoices                                                                                                          |
| `purchasing` | Purchases and purchase returns                                                                                                                                      |
| `visitors`   | Orders, commissions                                                                                                                                                 |
| `reports`    | Dashboard and management reports                                                                                                                                    |
| `moadian`    | Electronic invoices to سامانه مؤدیان: tax id, invoice JSON, JWS/JWE client, queue, follow-up                                                                        |
| `cardreader` | Charging a register's card reader through a driver (simulator, bridge); the trail of card requests                                                                  |
| `gateway`    | Payment by QR code through an internet payment gateway (Zarinpal, simulator): start, inquire, verify, claim by a receipt                                            |
| `online`     | The store on the marketplace (docs/adr/0012): connection, published products, sync, online orders into invoices, receipts by link and SMS                           |
| `loyalty`    | باشگاه مشتریان (docs/adr/0013): members, the points ledger, spending and earning at the register, returns, expiry, birthday gifts, segments, SMS to members         |
| `system`     | Builds and wires every module; bootstrap and demo data                                                                                                              |
| `ui`         | Design system ([README](ui/README.md))                                                                                                                              |
