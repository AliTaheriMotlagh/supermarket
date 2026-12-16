# Electronic invoices go to سامانه مؤدیان from a queue, never inside the sale

A sale is never held up by the tax administration: its electronic invoice is recorded in a queue (`tax_invoices`) and sent by the server in the background, then followed until it is accepted or rejected. A register keeps selling while the tax service, the internet or the certificate is down, and a rejected invoice is fixed and resent later. The tax id is assigned when the invoice is queued, so the receipt printed seconds after the sale already carries it.

## Considered Options

- **Send during the sale**: the receipt would carry an accepted invoice, but every outage of the tax service or the shop's internet would stop the lanes.
- **Through a trusted provider (شرکت معتمد)**: no key management in the store, at a per-invoice cost and a dependency on a third party; the queue can feed one later.

## Consequences

Returns are chained: each refers to the latest accepted invoice of its sale and waits until that one is accepted, sending what remains (or a cancellation when everything came back). The signing key and certificate are files on the server named by environment variables, never stored in the database.
