# Development, step by step

For a developer new to the project. The rules the code depends on are in [AGENTS.md](../AGENTS.md); the words of the domain in [GLOSSARY.md](../GLOSSARY.md); why things are as they are in [adr/](adr/).

## 1. Run it

1. Install Node.js 24 or newer (and, only for the desktop app, Rust through rustup).
2. `npm ci`
3. `SEED_DEMO=true npm run dev`: the server on port 3000 and the web app (Vite, live reload) on http://localhost:5173 over a demo store. Staff sign in with password `demo1234` (`cashier`, `manager`, `accountant`, `warehouse`, `purchaser`, `visitor`, `auditor`), the administrator as `admin` / `admin1234`.
4. The database is embedded (PGlite) in `data/`; delete that folder for a fresh store. `DATABASE_URL=postgres://…` uses a PostgreSQL server instead ([operations.md](operations.md)).

## 2. Find your way

| Where                              | What                                                                                                                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/packages/<module>/index.ts`   | One module per area (catalog, sales, accounting…): its whole interface. Import it as `#<module>/index.ts`, never its `lib/`.                                   |
| `src/packages/contracts/`          | The zod schemas both server and browser validate with; their messages are the Persian ones users see.                                                          |
| `src/packages/db/schema.ts`        | The tables. Change it, then `npm run db:generate` for a migration. Read [database.md](database.md) first.                                                      |
| `src/server/routes/`               | The HTTP API: one file per area, each route naming its permission.                                                                                             |
| `src/packages/ui/`                 | The design system: buttons, fields, `Select`, tables, dialogs, money and dates. Use its components and colour tokens ([README](../src/packages/ui/README.md)). |
| `src/web/pages/`                   | The back-office screens; `src/web/app.tsx` lists every address; `src/web/lib/nav.ts` the menu.                                                                 |
| `src/web/pos/`, `src/web/visitor/` | The register and the visitor's phone app.                                                                                                                      |
| `desktop/`                         | The desktop app (Tauri): `src-tauri/src/lib.rs` runs the server, finds it on the network, prints and updates; `setup/index.html` is the first-start page.      |

## 3. Make a change

1. A term or rule of the business changes: update `GLOSSARY.md` (and an ADR when it is a decision).
2. Write the test first ([testing.md](testing.md)): a module test in `src/packages/<module>/tests/` against a real in-memory database (`createTestSystem()`), a route test in `src/server/tests/api.test.ts`, a component test in `src/packages/ui/tests/`, a screen in `e2e/`.
3. Change the module, then its route, then the screen.
4. Every message a user can see is Persian: `ensure(…, 'پیام')` / `rule('…')` in modules, zod messages in contracts.
5. Money is integer Rial and quantities integer thousandths below the screen; read them with `MoneyInput` / `QtyInput`, show them with `Amount` / `Qty`.

Adding a screen: a component in `src/web/pages/`, a route in `src/web/app.tsx`, a menu entry with its permission in `src/web/lib/nav.ts`, the address in the page list of `e2e/back-office.spec.ts`, its «راهنما» entry in `src/web/lib/help.ts` (two to four short points and the guide heading it links to; `help.test.ts` fails until every route has one and every heading exists), and a section in the user guide (`docs/user-guide.fa.md`, which is also the in-app guide and the site's guide page).

A barcode box on a screen gets `<CameraScanButton onCode={…} />` (`src/web/components/camera-scan.tsx`) beside it: shown on touch screens only, it returns what the code did (`{ ok, text }`) so the scanner can say so. `e2e/camera.spec.ts` feeds Chrome a video of a barcode as its camera (`--use-file-for-fake-video-capture`), with and without the browser's own detector.

## 4. Check it

```sh
npm run check        # both typechecks, Biome, module boundaries, all unit and integration tests
npm run test:e2e     # the screens, in the installed Google Chrome
npm run bench        # after a change to pricing, search or checkout: the speed budgets
```

`npm run format` fixes formatting. All three must be green before a push.

## 5. Release

1. Raise `version` in `package.json` and add its `## <version>` section, in Persian for the store's staff, to `CHANGELOG.md`.
2. After a visible change to a screen, `npm run site:shots` retakes the guide's screenshots.
3. Commit and push to `main`. GitHub Actions checks everything, builds the Windows and macOS installers, signs the update bundles and publishes the release; installed apps see it under **بررسی به‌روزرسانی**. Details: [operations.md](operations.md#releases-and-the-download-site).
