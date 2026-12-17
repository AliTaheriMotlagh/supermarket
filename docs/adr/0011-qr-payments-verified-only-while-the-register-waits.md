# QR payments are verified only while the register waits, against the store's own gateway

A customer pays a receipt by scanning a QR code: the server opens a payment on the store's own payment gateway (Zarinpal first; a simulator for training and tests) and the code is the gateway's pay page. The server learns the outcome by asking the gateway (inquiry), not from the payer's return to a callback page, because the store server sits on a shop LAN that a payer's browser, back from the bank, usually cannot reach, and gateways accept callbacks only on the merchant's registered domain. Money is kept only by verifying, and a payment is verified only while the register still waits for it; one the cashier cancelled or that expired is never verified, and the gateway returns it to the payer. A receipt then claims the verified payment once, in its own transaction, for the same amount and shift.

## Considered Options

- **Callback-driven verification** (the usual web shop flow): needs the store server reachable from the internet on the registered domain; most stores have neither.
- **The marketplace's gateway collects for every store** (one merchant): Shaparak forbids collecting for others without a payment facilitator licence; each store keeps its own merchant code and its money goes straight to its account.
- **Verify everything that was paid, refund what no sale took**: refunds need extra gateway permissions and a human; leaving unwanted payments unverified lets the gateway return them on its own.

## Consequences

A paid payment no receipt took (the register closed at the wrong moment) is listed at shift close, like an approved card charge, for the manager to ring up or refund. Online money is posted with the shift's voucher into the bank account recorded on each payment when it started, so changing the gateway's account later does not move old money. The callback page is informational only.
