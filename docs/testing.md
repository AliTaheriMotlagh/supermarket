# Testing

| Kind               | Where                                                                         | Run                | What it proves                                                                                                                                                       |
| ------------------ | ----------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit               | `src/packages/{iran,barcode,pricing,contracts}/tests`, `src/web/**/*.test.ts` | `npm test`         | Money and Jalali arithmetic, digit handling, amount in words, validators (national code, Sheba, card), barcodes, pricing, the register's cart and search, CSV export |
| Property           | `pricing/tests`, `sales/tests/pos-agreement.test.ts`                          | `npm test`         | fast-check carts: totals always reconcile; the register and the server price every random cart identically                                                           |
| Module integration | `src/packages/*/tests`                                                        | `npm test`         | Each module against a real migrated PGlite database: postings balance, stock and cost, cheques, closing, permissions                                                 |
| API                | `src/server/tests`                                                            | `npm test`         | The HTTP surface: auth, sessions, CSRF, security headers, validation messages, checkout end to end, config, backups                                                  |
| Component          | `src/packages/ui/tests`                                                       | `npm test`         | Design-system behaviour in jsdom: amounts, money/quantity/percent/date inputs, tables, dialogs                                                                       |
| End to end         | `e2e/`                                                                        | `npm run test:e2e` | The built app in Chrome on a fresh demo store: every back-office page renders without errors, a cashier's full shift, a visitor's order invoiced by a manager        |
| Performance        | `bench/`                                                                      | `npm run bench`    | Budgets: 50,000-product index, scan, search, cart pricing, and a receipt on the embedded database                                                                    |
| Static             |                                                                               | `npm run check`    | Typecheck (server and web), Biome lint and format, module boundaries, then all of the above except e2e and bench                                                     |

## Writing tests

- Test through a module's entry point with `createTestSystem()` from `#system/testing.ts`: a fresh in-memory database with the chart of accounts and an admin actor. Tests never reach into `lib/`.
- Assert on business outcomes (a balance, a voucher's lines, stock on hand, a Persian message), not on calls.
- A bug fix starts with a failing test that shows the bug.
- Component tests (`*.test.tsx`) run in jsdom; everything else in Node.

## End to end

`playwright.config.ts` builds the web app, starts the server on port 3199 with a fresh database in `.e2e/` and the demo store, and drives the installed Google Chrome (`PW_CHANNEL=chromium` uses Playwright's own browser where it can be downloaded). Tests fail on any uncaught page error, console error, or `5xx` API response.
