# Club points are a payment method, paid from the store's club cost

Members of the customer club (باشگاه مشتریان) earn points on what they buy and spend them at the register. Spending points is a payment method (`points`), like cash or card, not a discount: the receipt keeps its prices, **VAT** and total, and the part paid with points is posted, at shift close, to the expense account «هزینه باشگاه مشتریان» (role `loyalty`). The sales module calls the club module inside the receipt's transaction (spend, earn, return); the club never calls sales.

Points live in an append-only ledger, `club_points`, one row per movement: earn, redeem, refund and reverse (a return), expire, adjust, welcome and birthday. A member's balance is the sum. A receipt earns and spends at most once (unique per sale and kind), so a receipt resent by the register's offline outbox never doubles them. Two registers spending one member's points at once take turns on a per-member lock.

## Considered Options

- **Points as a discount on the receipt**: would change the price the pricing code agreed on at the register (ADR 0005) and the **VAT** owed on the sale; a store's marketing cost is not a lower sale price.
- **A balance column on the member**: fast to read, but a lost update or a retried receipt silently changes it; a ledger shows every point's reason and can be checked.

## Consequences

Earning is on the receipt total less what points paid, so points do not earn points. A return takes off the points its share of the receipt earned and gives back the points it was paid with, as points; the money refund is the rest. Expiry is first in, first out in the member's favour: points granted up to a date expire only by what was not used since; a daily run writes the expiries and birthday gifts due, and is safe to repeat. Club rules are in settings (open to every screen); the SMS panel's key is in its own table, never sent to a browser. Advertising texts end with the regulator's opt-out word «لغو۱۱».
