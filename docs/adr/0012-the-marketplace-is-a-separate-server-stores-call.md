# The marketplace is a separate server that stores call, with server-rendered pages

The marketplace (بازار اینترنتی) is where customers order from the stores that chose to sell online. It is its own program (`src/market`, `npm run market`) with its own database, run once by whoever operates the marketplace on a host with a public address. The store's server stays what it is, a program on the shop's network. Stores connect to the marketplace; the marketplace never connects to a store:

- **Connecting.** The operator registers a store and gets a one-time connect code. The store owner pastes it into «فروشگاه اینترنتی», and the store exchanges it for a long-lived key.
- **Publishing.** The store pushes its profile (areas, fees, hours, payment), its chosen products (price, stock, photo) and its discount codes whenever they change.
- **Orders.** The store waits for orders on a long-poll and answers each with accept, reject, sent or delivered. Every message is defined once, in `#contracts/market.ts`, and both sides validate it.

Customers pay the store, never the marketplace. Payment goes either to the store's own gateway, through the same drivers as QR payment (ADR 0011), or at the door. Discount codes are the store's own price.

The customer site is plain HTML rendered by the server, with progressive enhancement. Every page is a real address with its title, description, canonical link, Open Graph tags and JSON-LD, listed in `sitemap.xml`. Adding to the cart and checking out are ordinary forms that work without JavaScript; a small script makes them instant. The site does not load the store app's React bundle.

## Considered Options

- **The marketplace calls each store**: stores sit behind shop routers without a fixed address, so it would need port forwarding, dynamic DNS and certificates at every shop. Outbound HTTPS from the store needs none of them.
- **One program for store and marketplace**: the store's single-tenant database, its permissions and its offline-first operation do not fit a public multi-store site. It would also put the shop's books on an internet-facing host.
- **A single-page React app for customers**: search engines and link previews see an empty page until the script runs, and a slow mobile connection waits for a large bundle before showing anything.
- **The marketplace collects the money and settles with stores**: this needs a payment facilitator licence (ADR 0011). With the store's own merchant code, the money goes straight to the store.

## Consequences

The marketplace keeps a copy of what stores published, so the stores are its source of truth. A store that goes offline stops taking orders: the marketplace marks a store that has not called for two minutes as unavailable, so a customer never orders from a shop nobody is watching.

An order becomes an invoice in the store's books only when it is delivered. The payment is recorded there too: into the gateway's bank account, or into the chosen cash box when the customer paid at the door. A rejected order that was paid online shows the store the card to refund.
