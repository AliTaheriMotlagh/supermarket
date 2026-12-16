# Architecture

One server process per store. It owns the database, serves the JSON API under `/api`, and serves the built web app. Registers, back-office PCs and visitors' phones are browsers on the store network.

```
 browsers (back office · register · visitor phone · print views)
        │  HTTPS/HTTP, JSON, session cookie
        ▼
 src/server      Hono app: security headers, CSRF, auth, routes, static web app, maintenance timer
        │
 src/packages/system   composition root: builds every module and wires their dependencies
        │
 business modules      settings · auth · accounting · parties · catalog · inventory · treasury ·
        │              sales · purchasing · visitors · reports · moadian · cardreader
 foundation            db (schema, migrations, client) · platform (errors, audit, actor)
 shared (browser too)  contracts (zod API shapes) · iran (money, Jalali, digits, words, validators)
                       barcode (EAN/Code 128, scale labels) · pricing (documents and carts)
 browser only          ui (design system) · src/web (pages, register, visitor app, print views)
```

The layering and entry points are enforced by `npm run lint:boundaries` (`.dependency-cruiser.cjs`); the reasons are in [ADR 0007](adr/0007-modular-monolith.md).

## A module

A module is a factory, `createSales({ db, catalog, accounting, … })`, returning an object of async functions. Its root files are its interface; `lib/` holds the implementation and `tests/` its tests. Every function that writes:

1. parses its input with the zod contract from `#contracts` (Persian messages);
2. checks permissions and business rules (`ensure`, `rule`), which become `422` responses with a Persian message;
3. runs in one database transaction, posting the voucher and stock moves in the same transaction as the document;
4. writes an audit entry.

## Request flow

`src/server/app.ts` mounts the routes. `authenticate` reads the session cookie or a Bearer token into an **actor** (user, role, permissions); `perm('sales.write')` guards a route; `body(c)` reads JSON. Errors map to `{ error: { code, message, details } }` with status 400 (validation), 401, 403, 404, 409 or 422 (business rule).

## The register

The checkout screen (`src/web/pos`) keeps the whole catalog in memory and in IndexedDB, syncs it by version delta every minute (an ETag makes an unchanged catalog a `304`), and prices carts with `#pricing`, the same code the server runs ([ADR 0005](adr/0005-terminal-prices-locally.md)). A sale carries a client-generated `clientUuid`; when the server cannot be reached the sale waits in an outbox and is sent later, and the server records each id once. The server posts the shift's receipts as one voucher at shift close ([ADR 0004](adr/0004-one-voucher-per-shift.md)).

## Integrations

- **سامانه مؤدیان** (`#moadian`): a queue of electronic invoices (`tax_invoices`), filled from sales and returns and drained every minute by the server: build, sign (JWS RS256), encrypt (JWE RSA-OAEP-256 + A256GCM), send, then ask for the outcome. The invoice and tax id follow INTA's documents and are tested against their official examples ([ADR 0008](adr/0008-tax-invoices-from-a-queue.md)).
- **Card readers** (`#cardreader`): the register asks the server to charge; the server calls the register's reader through a driver, a simulator or a bridge service per PSP ([ADR 0009](adr/0009-card-readers-through-a-bridge.md)).
- **Speed** comes from the database and the bytes on the wire, not the language: the server stays in TypeScript ([ADR 0010](adr/0010-stay-on-node-measure-before-rewriting.md)); `npm run bench` holds the budgets.

## The web app

`src/web/app.tsx` declares every route; pages load lazily per area. Data comes through TanStack Query (`useApi`), changes through `useAction`, which refreshes every query and shows a Persian toast. The session provider shows the login page when there is no session and hides menu items the role cannot use; the server enforces the same permissions.
