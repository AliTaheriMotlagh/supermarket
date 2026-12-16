# Agent guide

A standalone POS and double-entry accounting system for Iranian supermarkets: one Node server (Hono) over embedded PostgreSQL (PGlite) or a PostgreSQL server, serving a React web app (back office, checkout register, visitor phone app, print views). Speak the domain in the words of [GLOSSARY.md](GLOSSARY.md); the reasons behind the architecture are in [docs/adr/](docs/adr/).

## Done means

`npm run check` is green (both typechecks, Biome, module boundaries, all unit and integration tests). After a change to a screen, `npm run test:e2e` is green too. After a change to pricing, search or checkout, `npm run bench` holds its budgets.

## Rules the code depends on

- **Entry points.** Each folder in `src/packages` is a module; import it through `#name/<root file>.ts` only, never its `lib/` or `tests/`. The boundary check fails otherwise ([src/packages/README.md](src/packages/README.md)).
- **Read anything, write your own.** A module may query any table and writes only its own; it asks the owning module to change the rest.
- **`tx` inside transactions.** Inside `db.transaction(async (tx) => …)` every query uses `tx`. PGlite has one connection: using the module's `db` there deadlocks, and a guard throws «use the `tx`».
- **Integer Rial, thousandths.** Amounts are integer Rial and quantities integer thousandths everywhere below the screen. Divide by ten only to show Toman (`Amount`, `formatMoney`); read input with `MoneyInput`/`QtyInput`.
- **Gregorian in, Jalali out.** Store ISO dates; the store's "today" is `todayIso()` (Tehran); show dates with `JDate`.
- **Persian messages.** Every message a user can see is Persian: business rule failures through `ensure`/`rule` from `#platform/errors.ts`, validation through the zod contracts in `#contracts`.
- **One pricing code.** Checkout prices live in `#pricing`; the register and the server both run it, and `src/packages/sales/tests/pos-agreement.test.ts` proves they agree on random carts. Change pricing there, never in one side only.
- **Tax invoices.** `src/packages/moadian/invoice.ts` follows INTA's documents; its tests hold the official tax-id vectors and example invoice, so change it only with them green.
- **Database invariants.** Posted vouchers balance and never change, stock moves and the audit log are append-only, stock levels are maintained by a trigger: see [docs/database.md](docs/database.md) before touching vouchers, stock or migrations. Change the schema in `src/packages/db/schema.ts`, then `npm run db:generate`.
- **Design tokens.** Screens use the components and colour tokens of `#ui` ([src/packages/ui/README.md](src/packages/ui/README.md)). Text on a `*-soft` background uses the matching `*-soft-ink`.

## Running it

`npm run dev` starts the server (port 3000) and Vite (5173) together. `SEED_DEMO=true` fills an empty database with a demo store; staff log in with password `demo1234` (`cashier`, `manager`, `accountant`, `warehouse`, `purchaser`, `visitor`, `auditor`), the administrator with `admin` and `ADMIN_PASSWORD`. Configuration and operations: [docs/operations.md](docs/operations.md).

Releases: raise `version` in `package.json`, add its `CHANGELOG.md` section, push to `main`; GitHub Actions checks, builds the installers and publishes them as a GitHub release; the download site is GitHub Pages https://alitaherimotlagh.github.io/supermarket/ (`site/`). `docs/user-guide.fa.md` is also the site's guide page; after a visible change to a screen, `npm run site:shots` retakes its screenshots.

The e2e tests drive the installed Google Chrome, because Playwright's browser download is blocked from Iran; set `PW_CHANNEL=chromium` where Playwright's own browser is installed.

## Agent skills

Project skills live in `.claude/skills/`. Reach for:

- `domain-modeling` when a term or business rule changes (updates GLOSSARY.md and ADRs);
- `codebase-design` when changing a module's interface or adding a module;
- `tdd` for a feature or a bug fix, `diagnosing-bugs` for a failure you cannot yet explain;
- `writing-for-agents` when editing this file or a skill.

Charts follow the bundled `dataviz` skill: validated palette tokens (`--series-*`), a table view beside every chart, time running right to left.
