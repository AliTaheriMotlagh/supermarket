# One process, modules with one entry point each, and "read anything, write your own"

The system is one server process made of modules (catalog, sales, accounting, …), each exposing only its root files and hiding the rest; the composition root wires them. A module may read any table, because reports and documents need joins across the business, but writes only its own tables and asks other modules to change theirs. Dependency rules (`npm run lint:boundaries`) enforce the entry points and layering.

## Considered Options

- **Services over the network**: independent deployment that a single shop does not need, at the cost of distributed transactions for every sale.
- **Strict data ownership, reads through module APIs**: cleaner seams, but reports would assemble data in code that SQL joins in one query.
