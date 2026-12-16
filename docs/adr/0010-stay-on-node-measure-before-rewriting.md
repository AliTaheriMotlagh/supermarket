# Stay on Node and TypeScript; make the database the fast part

Asked whether to rewrite the server in Rust for speed, we measured first (demo store, 50 concurrent clients, one Mac): the HTTP layer answered `/api/health` at ~8,900 req/s, while database-backed reads answered at 500–700 req/s. Every request that matters waits on the database (one embedded PostgreSQL connection, ADR 0001), not on Node; a Rust HTTP layer would speed up the part that is already idle. A store's peak load is a few dozen registers and visitors, far below either figure.

So the server stays in TypeScript, where the pricing code is shared with the register and proven equal by a property test, and the tax invoice code holds INTA's test vectors. Speed work goes where the time is: queries (an `EXISTS` inside an `OR` forced a scan of every product; rewritten so each branch uses its index, 17 → 6.5 ms on 50,000 products, `bench/search.bench.ts`), and bytes on the wire (the web build is gzipped once at build time and served precompressed, 434 → 137 kB for the entry script). The desktop shell is already Rust (Tauri).

## Considered Options

- **Rewrite the server in Rust** (axum + sqlx): faster request handling, but no gain while requests wait on the database; the register's pricing would need a second implementation or WebAssembly, and every invariant, test and tax vector would be rewritten and re-proven.
- **Rust only for hot paths** (WebAssembly or a native addon): the hot paths are SQL, so there is nothing to move.

## Consequences

`npm run bench` holds budgets for checkout, register search and back-office search on 50,000 products; a regression fails it. If a store outgrows the embedded database, the answer is the PostgreSQL server mode (`DATABASE_URL`), not another language. Revisit only when a benchmark shows time spent in Node itself.
