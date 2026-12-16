# Accounting model

Double-entry books in the Iranian layout: a three-level chart (group, general, subsidiary), detail accounts as a second dimension, vouchers numbered gaplessly per fiscal year, Jalali fiscal years from Farvardin to Esfand.

## Chart and posting roles

The default chart (`src/packages/accounting/lib/chart.ts`) follows common Iranian practice: 1 current assets, 2 non-current assets, 3 current liabilities, 4 non-current liabilities, 5 equity, 6 revenue, 7 cost of sales, 8 expenses, 9 memo accounts. Group codes have 1 digit, general 3, subsidiary 5 (`10101` cash, `10201` receivables, `60101` sales …).

Modules never name account codes. They post **entries** by role (`cash`, `bank`, `receivable`, `sales`, `vatOut`, `inventory`, `cogs` …; the full list is `ACCOUNT_ROLES` in `src/packages/accounting/lib/chart.ts`) with the detail account they concern; the books resolve each role to an account. A store may remap a role to another account in settings. Entries are netted per account and detail before the voucher is written, and an all-zero voucher is not written at all.

Entries go to subsidiary accounts only. An account that requires a detail account (receivables, payables, cash, bank) refuses an entry without one.

## What each event posts

| Event                             | Debit                                                                                                   | Credit                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Shift close (checkout)            | cash box, bank (card and transfer), receivable (credit sales), sales returns; cost of sales; cash short | sales, VAT on sales; inventory; cash over           |
| Back-office invoice               | receivables (customer)                                                                                  | sales, VAT payable                                  |
| Purchase                          | inventory, VAT receivable                                                                               | payables (supplier)                                 |
| Receipt of payment                | cash box / bank / cheques in hand                                                                       | customer or the chosen account                      |
| Payment                           | supplier or the chosen account                                                                          | cash box / bank / cheques payable / endorsed cheque |
| Cheque cleared, bounced, returned | follows the cheque's state machine                                                                      |                                                     |
| Stock adjustment, stocktake       | inventory or shortage expense                                                                           | the other side                                      |
| Visitor commission                | commission expense                                                                                      | visitor                                             |
| Year-end closing                  | temporary accounts into retained earnings; permanent balances reopened next year                        |                                                     |

Returns post the mirror image of their sale or purchase at the original cost.

## Vouchers

A manual voucher starts as a draft (editable, deletable) and is posted once confirmed. A posted voucher is corrected only by a **reversal**, a new voucher with debits and credits swapped. Vouchers can be renumbered in date order within an open year.

## Inventory cost

Moving average cost per product and warehouse ([ADR 0006](adr/0006-moving-average-cost.md)); a sale costs its lines at the average at the moment of sale, so gross profit per receipt is known immediately.

## VAT

The default rate is 10% (set in settings; products may be exempt or carry their own rate). Checkout prices include VAT; invoices and purchases add it on top. Electronic invoices to سامانه مؤدیان truncate VAT per line, as the tax administration requires; the books keep the VAT the receipt charged, so the two can differ by under one Rial per line. The VAT report gives the output tax of sales, the input tax of purchases and their difference for the quarterly return.

## Year-end closing

Closing a fiscal year requires every draft voucher to be posted or deleted and every register shift closed. It posts the closing of temporary accounts into retained earnings, the closing voucher of the year and the opening voucher of the next. A closed year accepts no voucher.
