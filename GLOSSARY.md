# Supermarket

The trading and bookkeeping language of one Iranian store, from the checkout lane to the year-end closing: what is sold, who it is sold to, where the money goes, and how each event lands in the books.

## Money and tax

**Toman**:
The unit every amount is shown and typed in; ten **Rial**.
_Avoid_: currency, price unit

**Rial**:
The legal unit every amount is stored and calculated in; one tenth of a **Toman**.

**VAT**:
Value added tax (مالیات بر ارزش افزوده): a percentage of a **Sale** or **Purchase** collected for the tax office. Checkout prices include it; **Invoices** and **Purchases** add it on top.
_Avoid_: tax, duty

**Consumer price**:
The highest price the manufacturer prints on a product (قیمت مصرف‌کننده); the store may sell below it.
_Avoid_: MSRP, list price

**Savings**:
What the customer saved against the **Consumer price** on a **Receipt** (سود شما از این خرید).

**Cash rounding**:
The adjustment that makes a **Receipt** total payable in notes, by a step set in the store's settings.

## Products

**Product**:
Anything the store sells or keeps in stock, with one **Base unit**, a code and its prices.
_Avoid_: item, SKU, article

**Base unit**:
The unit a **Product**'s stock is counted in (عدد، کیلوگرم، لیتر).

**Pack unit**:
A larger unit a **Product** is also bought or sold in (کارتن، بسته), as a fixed number of **Base units**.
_Avoid_: case, sub-unit

**Weighed product**:
A **Product** sold by weight whose quantity comes from a **Scale label**.

**Scale label**:
A barcode printed by the store's scale that carries a **Weighed product**'s code and its weight or price.

**Category**:
A node in the store's product tree; its code prefixes the codes of the **Products** under it.
_Avoid_: group, department, family

**Moving average cost**:
The cost of one **Base unit** of a **Product**: total stock value divided by quantity on hand, recalculated on every receipt of goods.
_Avoid_: FIFO cost, last cost

## People

**Party**:
Anyone the store trades with, as **Customer**, **Supplier**, **Visitor**, or several at once.
_Avoid_: contact, person, account

**Customer**:
A **Party** the store sells to on credit or by name; a checkout sale without one is to the **Walk-in customer**.

**Walk-in customer**:
The anonymous buyer at the register (مشتری عمومی).
_Avoid_: guest, cash customer

**Supplier**:
A **Party** the store buys from.
_Avoid_: vendor

**Visitor**:
A field sales representative (ویزیتور) who visits **Customers**, takes **Orders** on a phone, and earns **Commission** on their net sales.
_Avoid_: salesman, rep, agent

**Credit limit**:
The most a **Customer** may owe before further credit sales are refused.

**User**:
A member of staff who signs in; holds one **Role**. A **Visitor**'s user is linked to their **Party**.

**Role**:
A named set of permissions given to **Users** (صندوقدار، حسابدار، انباردار …).

## Selling

**Register**:
A checkout lane: it sells from one **Warehouse**, keeps notes in one **Cash box**, and settles card payments into one **Bank account**.
_Avoid_: till, terminal, POS (for the place)

**Shift**:
One cashier's session at a **Register**, from opening cash to the counted cash at closing.
_Avoid_: session, day

**Z report**:
The closing summary of a **Shift**: sales, returns, takings by payment method, expected and counted cash, and the variance.

**Sale**:
A recorded sale of goods: either a **Receipt** or an **Invoice**.

**Receipt**:
A **Sale** made at a **Register** during a **Shift**, at retail prices with **VAT** included.
_Avoid_: ticket, bill

**Invoice**:
A **Sale** made in the back office to a named **Customer** at wholesale prices, **VAT** added on top, owed on the customer's account.
_Avoid_: bill, factor (فاکتور) in code and docs

**Return**:
Goods brought back against a specific earlier **Sale**, refunded in cash, to a card, or as credit on the account.
_Avoid_: refund (for the goods), reversal

**Held cart**:
An unfinished **Receipt** set aside at the **Register** to serve the next customer.

**Order**:
A **Visitor**'s request for goods on behalf of a **Customer**; once approved it becomes an **Invoice**. The store's own offer of prices is a **Quote**.
_Avoid_: pre-invoice, quote

**Quote**:
Wholesale prices the store offers a named **Customer** (پیش‌فاکتور), priced as the **Invoice** it would become and valid until a stated day. It moves no stock and owes nothing until the customer accepts and it becomes that **Invoice**.
_Avoid_: estimate, pro forma, price inquiry

**Commission**:
A **Visitor**'s share of the net sales (excluding **VAT**, after **Returns**) of their **Customers** over a period.

## Buying and stock

**Purchase**:
Goods received from a **Supplier** with their invoice, increasing stock at cost and the debt to the supplier.

**Warehouse**:
A place stock is kept and counted in.
_Avoid_: store (the store is the whole business), depot

**Stock document**:
A movement of stock that is neither a **Sale** nor a **Purchase**: opening stock, adjustment in or out, transfer between **Warehouses**, or a **Stocktake**.

**Stocktake**:
A count of a **Warehouse** (انبارگردانی); on finishing, the differences from the books become adjustments.
_Avoid_: inventory count, audit

**Kardex**:
The movement history of one **Product** in one **Warehouse**, with running quantity and value.

## Money movements

**Cash box**:
A place cash is kept (صندوق): a **Register**'s drawer or the office safe.

**Bank account**:
An account of the store at a bank, identified by its Sheba (IBAN).

**Receipt of payment**:
Money received from a **Party** or for an account (دریافت), in cash, by bank transfer, or by **Cheque**.
_Avoid_: collection

**Payment**:
Money paid to a **Party** or for an expense (پرداخت), in cash, by bank transfer, by issuing a **Cheque**, or by passing on a received one.

**Transfer**:
Money moved between the store's own **Cash boxes** and **Bank accounts**.

**Cheque**:
A Sayad cheque (چک صیادی), received from or issued to a **Party**, followed from receipt to clearing, bouncing, return or cancellation.

**Endorsement**:
Paying a **Supplier** with a **Customer**'s cheque instead of depositing it (خرج چک).

**Recurring expense**:
A **Payment** the store makes on a schedule (هزینه تکراری): rent, bills or salaries, from one **Cash box** or **Bank account** to one expense **Account**, due on the same day of the Jalali month every one or more months.
_Avoid_: subscription, standing order, scheduled transaction

**Bank statement**:
The bank's own list of a **Bank account**'s movements up to a day, ending in its closing balance (صورت‌حساب بانک).
_Avoid_: bank report, extract

**Bank reconciliation**:
Matching a **Bank statement** against the **Ledger** of its **Bank account** (مغایرت‌گیری بانکی): every book entry the statement shows is marked once, until what is marked comes to the statement's closing balance.
_Avoid_: bank matching, settlement

**In transit**:
A **Bank account**'s book entries that no **Bank statement** has shown yet (در راه): deposits the bank has not credited and payments it has not paid out. They explain the difference between the book balance and the statement.
_Avoid_: outstanding, pending

## Tax administration

**Electronic invoice**:
The tax administration's copy of a **Sale** or a **Return** (صورتحساب الکترونیکی), sent to سامانه مؤدیان and accepted or rejected there.
_Avoid_: e-invoice, tax receipt

**Tax id**:
The 22-character number that identifies an **Electronic invoice** nationally (شماره منحصربه‌فرد مالیاتی), printed on the receipt or invoice.
_Avoid_: tax number, invoice id

**Memory id**:
The store's six-character identity at the tax administration (شناسه یکتای حافظه مالیاتی); every **Tax id** begins with it.
_Avoid_: fiscal id, client id

**Goods id**:
The 13-digit national identifier of a **Product** for tax purposes (شناسه کالا/خدمت).
_Avoid_: tax code, SSTID

## Card payments

**Card reader**:
The bank terminal at a **Register** that charges a customer's card (کارتخوان).
_Avoid_: POS (for the terminal), PIN pad

**Bridge**:
The small service beside a **Card reader** that translates the store's charge request into its PSP's own protocol.
_Avoid_: driver, middleware

**Reference number**:
The number a **Card reader** returns for an approved charge (شماره مرجع، RRN), recorded on the **Receipt**'s card payment.
_Avoid_: tracking code, transaction id

## QR payments

**Payment gateway**:
A bank's internet payment page (درگاه پرداخت، IPG) the store opens a payment on; the customer pays there on their own phone, and the money settles into the store's **Bank account** for the gateway.
_Avoid_: IPG (in screens), PSP (that is the company behind it)

**QR payment**:
Paying a whole **Receipt** by scanning the code the **Register** shows (پرداخت با QR): the code opens the **Payment gateway**'s page for that amount.
_Avoid_: online payment, mobile payment

**Verify**:
The step that keeps a **QR payment**'s money: the store confirms it with the **Payment gateway**. A payment never verified goes back to the payer, so the store verifies only while the **Register** still waits for it.
_Avoid_: confirm, settle

**Tracking number**:
The number the **Payment gateway** gives a verified **QR payment** (شماره پیگیری), recorded on the **Receipt**'s payment.

## Online shop

**Marketplace**:
The separate website (بازار اینترنتی) where customers order from the stores that chose to sell online; run by an operator, never by a store (ADR 0012).
_Avoid_: website, app (for the marketplace)

**Online shop**:
A store on the **Marketplace** (فروشگاه اینترنتی): its delivery **Areas**, hours, payment choices and the **Products** it publishes, kept current from the store's own prices and stock.

**Online order**:
A **Customer**'s order on the **Marketplace** to one store, delivered to their address. Accepted with a delivery time or rejected with a reason; once delivered it becomes an **Invoice** at retail prices with its payment.
_Avoid_: **Order** (that is a **Visitor**'s), web order

**Online receipt**:
A **Sale** handed to its buyer as a private link on the **Marketplace** (فاکتور آنلاین), optionally by SMS; readable on a phone for a year.

## Customer club

**Club member**:
A **Customer** who joined the store's club (باشگاه مشتریان) with their mobile; they earn **Points** on **Receipts** and spend them at the **Register**.
_Avoid_: loyalty customer, subscriber

**Points**:
What a **Club member** earns on the part of a **Receipt** not paid with points, and spends as a payment method. A point is worth money only when spent; the store pays that part of the receipt from its club cost, and the receipt's prices and **VAT** stay as they are.
_Avoid_: credit, discount, cashback (for points)

**Tier**:
A **Club member**'s level (سطح), set by what they spent in the last 12 months; a higher tier earns more **Points** for the same spend.
_Avoid_: rank, grade

**Segment**:
A group of **Club members** by how they buy (new, loyal, slipping, asleep, birthday this month, top tier), for texts and follow-up.

## Books

**Account**:
A line of the chart of accounts, at one of three levels: group (گروه), general (کل) and subsidiary (معین). Entries post to subsidiary accounts only.
_Avoid_: ledger (for the account itself)

**Detail account**:
A second dimension of an entry (تفصیلی): the **Party**, **Cash box**, **Bank account** or cost center it concerns.
_Avoid_: sub-account, analytic account

**Voucher**:
A balanced journal entry (سند حسابداری), draft or posted; a posted voucher is never edited, only reversed.
_Avoid_: journal, transaction, document (alone)

**Reversal**:
A **Voucher** that is the mirror image of a posted one, cancelling its effect.

**Fiscal year**:
The accounting year, from 1 Farvardin to the end of Esfand.

**Closing**:
Ending a **Fiscal year**: temporary accounts close into retained earnings, and permanent balances open the next year.

**Trial balance**:
The six-column list of **Account** balances: opening, period debits and credits, and closing.

**Ledger**:
The entries of one **Account** or **Detail account** over a period, with a running balance.
