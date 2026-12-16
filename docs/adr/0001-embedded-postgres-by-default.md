# Embedded PostgreSQL (PGlite) by default, a PostgreSQL server as an option

A store runs one machine in the back office, often without an IT person, so the server ships with PostgreSQL compiled to WebAssembly (PGlite) living in a data folder: nothing to install, backed up by copying one compressed file. The same schema and SQL run on a real PostgreSQL server when `DATABASE_URL` is set, for hypermarkets with many registers or a separate database machine.

## Considered Options

- **SQLite**: simplest to embed, but a second SQL dialect for the PostgreSQL deployment, and weaker types and locking for accounting.
- **PostgreSQL only**: one less moving part in code, but an installation and a service to keep alive in every shop.

## Consequences

PGlite has one connection: inside a transaction, code must use the transaction handle, never the module's database (a guard throws when it does). Backups of the embedded database are taken through the database itself (checkpoint, then dump), never by copying the folder while it runs; a PostgreSQL deployment uses `pg_dump`. A lock file stops two servers opening the same folder.
