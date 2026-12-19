# Operations

## Install

Requirements: Node.js 24 or newer. Nothing else for the embedded database.

```sh
npm ci
npm run build          # the web app, into dist/web
cp .env.example .env   # then edit it
npm start              # migrates, creates the admin user on first run, serves on PORT
```

Open `http://<server-ip>:3000` from any PC, register or phone on the store network. The server prints its LAN addresses on start-up. Log in as `admin` with `ADMIN_PASSWORD` and change the password.

With Docker: `docker compose up -d` runs the server with its data in a volume; `docker compose --profile postgres up -d` adds a PostgreSQL server (see `docker-compose.yml`).

## Desktop app (Windows and macOS)

One installer for every computer in the store; on first start it asks what the computer is:

- **سرور فروشگاه** (the store server): the app runs the server and keeps the database in the user's application data (`%APPDATA%\com.supermarket.pos` on Windows, `~/Library/Application Support/com.supermarket.pos` on macOS), with daily backups in `backups/` there. Only one computer is the server; it must stay on during business hours. Registers find its address in **تنظیمات → نشانی این سرور در شبکه فروشگاه**.
- **صندوق یا رایانه دفتر**: the app opens the server's address. Nothing is stored on that computer.

The mode can be changed later from the account menu (**حالت این رایانه**). After the first start the window shows only the app's mark until the store opens, and the setup page appears only when the store did not open. Closing the app on the server stops the server cleanly; its log is `server.log` in the app's log folder (`~/Library/Logs/com.supermarket.pos`, `%LOCALAPPDATA%\com.supermarket.pos\logs`).

Printing: on Windows, receipts and shift reports go straight to the **default printer** without a dialog (set the receipt printer as the default on registers); other documents, and everything on macOS, open the print dialog.

Everything works on the store network alone, without the internet (the internet is needed only for سامانه مؤدیان and for updates):

- **Windows installer**: installs for all users (it asks for administrator rights once) and adds a Windows Firewall rule, "Supermarket store server", letting the bundled `node.exe` accept connections from the local subnet only, on every network profile (shops' networks are often marked Public). The uninstaller removes it.
- **Finding the server**: the register's setup page searches the computer's private networks (each /24 around its own addresses) for `GET /api/health` answering `"app": "supermarket"` and lists the stores found. A register remembers the store's name; when its saved address stops answering (the router gave the server a new address), it searches again and follows the same store.
- **Always on**: the app starts at login (both modes), and the server computer does not sleep while the app runs (the screen may).
- **Backups**: on the server, **تنظیمات → پشتیبان روی این رایانه** sets a second folder (`BACKUP_COPY_DIR`) on another drive or a flash disk and restores a backup; a fresh install restores from the setup page («بازگردانی از فایل پشتیبان»), which makes the computer the server. Restoring keeps the replaced data beside the data folder (`db.before-restore-<time>`).
- **Help**: the user guide is served by the store server at `/help/` (the «راهنما» button in the top bar), built from `docs/user-guide.fa.md` by `npm run build`.
- **WebView2** (Windows): present on Windows 11 and updated Windows 10; otherwise the installer downloads it from Microsoft. For PCs without internet, the download site offers Microsoft's offline installer (`/files/webview2/…`, uploaded by the release workflow).

The app is built with Tauri: the system's own webview (WebView2 on Windows, installed automatically when missing) and the official Node.js runtime for the server, checked against its published SHA-256.

```sh
npm run desktop:build          # on a Mac: Supermarket.app and a .dmg; on Windows: an .exe installer
npm run desktop:dev            # the app against the current code
```

Building needs Rust (rustup) and, on Windows, the WebView2 runtime and Visual Studio Build Tools. A local `tauri build` also needs the update-signing key (below) in `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, because it produces the signed update bundles.

The installers have no Apple or Microsoft code signature (the Mac app is ad-hoc signed, without the hardened runtime, which Node's JIT would need entitlements for). So the first start warns once: on Windows, SmartScreen's "More info → Run anyway"; on macOS, "Done", then **System Settings → Privacy & Security → Open Anyway**. The download site shows these steps to users.

Updates happen only when someone asks: the account menu's **بررسی به‌روزرسانی** (also at the foot of the setup page) reads `https://github.com/AliTaheriMotlagh/supermarket/releases/latest/download/latest.json` (commands `update_check`, `update_install`, `update_progress` in `desktop/src-tauri/src/lib.rs`). Installing downloads the bundle with a progress bar while the store keeps working, then stops the store server and the demo store cleanly (nothing may hold the app's files, which Windows' installer needs), installs and restarts. It installs only a bundle signed by the update key (public key in `tauri.conf.json`). The data folder is untouched. Without internet the check says so and offers the download site. Apps of version 0.3.0 and older check on a timer instead and are best updated once by hand.

## Releases and the download site

Everything is published on GitHub; the app needs no other service. Each version is a GitHub release `v<version>` holding the Windows installer, both macOS installers, their signed update bundles, `latest.json` (the apps' update manifest) and `release.json` (version, date, notes, and each file's size and SHA-256, for the download page). The release `webview2` holds Microsoft's WebView2 offline installer, for Windows PCs that lack it.

The download and user-guide site, **https://alitaherimotlagh.github.io/supermarket/**, is GitHub Pages built from `site/` by `npm run site:build` (the guide page is rendered from `docs/user-guide.fa.md`, so edit the guide there). The page reads `release.json` of the latest release, built into the site, and links each download button to that release's file.

To release a version, raise `version` in `package.json` (the desktop app takes its version from there), add a `## <version>` section to `CHANGELOG.md` (it becomes the release notes), and push to `main`. Pushes that leave the version alone release nothing.

`.github/workflows/release.yml` sees that `v<version>` has no tag yet, runs `npm run check` and the e2e tests, and builds the Windows installer and both macOS installers with their signed update bundles. Then `scripts/release-github.ts` creates the release as a draft, uploads the files, checks their sizes, and only then publishes it as the latest release, so apps never see a manifest whose files are missing. Last it rebuilds the site (`site.yml`). Installed apps get it when someone asks for an update; the updater only moves to a higher version, so a bad release is fixed by releasing a higher one. Run by hand from the Actions tab, the workflow checks and builds without publishing (the installers are the run's artifacts).

`ci.yml` runs `npm run check`, the e2e tests and a Windows compile of the desktop app on every push and pull request. `site.yml` redeploys the site when the site or the guide changes on `main`. Its deploy step retries once after a minute, because GitHub's artifact service sometimes fails for a moment. If a deploy still fails, start a fresh run (`gh workflow run site.yml`, or «Run workflow» in the Actions tab) rather than re-running the failed one.

Both macOS installers are built in one job on GitHub's arm64 macOS runner (the Intel one cross-compiled), because these runners are scarce and a queued job can be cancelled. If the macOS job still fails, a Mac can build them (`node scripts/desktop-prepare.ts --target <aarch64|x86_64>-apple-darwin && npx tauri build --target …` with the signing key in the environment), put them beside the CI's Windows installer from the run's artifacts, and publish with `node scripts/release-github.ts <folder>` (`--dry-run` shows what it would upload).

GitHub secrets the workflows use: `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, the update-signing key. **Keep a backup** (the maintainer's copy is `~/.tauri/supermarket-updater.key` and `.password`): if it is lost, installed apps can no longer be updated and must be reinstalled by hand with a build that has a new public key.

`npm run site:shots` retakes the screenshots of the demo store the site and the guide use.

## Configuration

All settings are environment variables (or `.env`); an invalid value stops the server with a message naming the variable.

| Variable                   | Default                         | Meaning                                                                    |
| -------------------------- | ------------------------------- | -------------------------------------------------------------------------- |
| `PORT`                     | 3000                            | HTTP port                                                                  |
| `HOST`                     | 0.0.0.0                         | Interface to listen on                                                     |
| `DATABASE_URL`             | empty                           | `postgres://…` to use a PostgreSQL server instead of the embedded database |
| `DATA_DIR`                 | ./data/db                       | Folder of the embedded database                                            |
| `HTTPS_PORT`               | 3443                            | HTTPS with the server's own certificate, for phones' cameras; 0 = off      |
| `TLS_DIR`                  | beside `DATA_DIR` (`…/tls`)     | Where that certificate and its key are kept                                |
| `ADMIN_PASSWORD`           | admin1234                       | Password of `admin`, set only when the user is first created               |
| `SEED_DEMO`                | false                           | Load the demo store into an empty database                                 |
| `BACKUP_DIR`               | ./backups                       | Daily backups of the embedded database                                     |
| `BACKUP_KEEP`              | 14                              | How many daily backups to keep                                             |
| `BACKUP_COPY_DIR`          | (none)                          | A second folder that receives a copy of each daily backup                  |
| `WEB_ROOT`                 | dist/web                        | Built web app to serve (ignored if it has no index.html)                   |
| `SECURE_COOKIES`           | false                           | Set to true behind HTTPS                                                   |
| `MOADIAN_PRIVATE_KEY_FILE` |                                 | سامانه مؤدیان signing key (PEM), a file on the server                      |
| `MOADIAN_CERTIFICATE_FILE` |                                 | The matching signature certificate (PEM)                                   |
| `MOADIAN_URL`              | the tax administration's v2 API | Only to point at another endpoint                                          |

Store details, VAT rate, cash rounding, scale-label format and receipt width are set in the app under **تنظیمات**.

## Hardware

- **Barcode scanners**: any USB scanner in keyboard mode, ending with Enter. Scale labels (prefix 21–29 by default) are decoded per the settings.
- **Phone and tablet cameras**: on touch screens a camera button sits beside every barcode box (register, visitor app, product search and form, invoice lines, stocktake). Browsers give the live camera only to secure pages, so the server also listens on `HTTPS_PORT` (3443) with a self-signed certificate it makes itself (ECDSA P-256, naming `localhost` and the computer's LAN addresses, valid 800 days, made again when an address changes; `src/server/tls.ts`). The phone opens `https://<server-ip>:3443` and accepts the browser's warning once. On the plain-HTTP address the camera button takes a photo of the barcode instead, which works everywhere. Codes are read by the browser's `BarcodeDetector` where it has one (Chrome on Android), otherwise by ZXing compiled to WebAssembly, served by the app itself (no internet); the Content-Security-Policy allows `'wasm-unsafe-eval'` for it and nothing more. The Windows firewall rule covers the HTTPS port too (it is per program).
- **Receipt printers**: 80 or 58 mm thermal printers installed in the operating system; the register prints through the browser. In Chrome, start the register with `--kiosk-printing` to print without a dialog.
- **Label printers**: barcode stickers (5 per row, A4) and shelf labels (3 per row) from **چاپ برچسب و بارکد**.

## سامانه مؤدیان

Every sale and return from a start date becomes an electronic invoice, sent in the background every minute and followed until the tax administration accepts or rejects it. Sales never wait for it.

1. Get the memory id (شناسه یکتای حافظه مالیاتی) from the taxpayer's portal, and the signing key and certificate registered there.
2. Put the key and certificate on the server, in `secrets/` (ignored by git) or outside the project folder, and name them in `MOADIAN_PRIVATE_KEY_FILE` and `MOADIAN_CERTIFICATE_FILE`. They never go into the database or the browser.
3. In **تنظیمات**: the store's economic code, then under سامانه مؤدیان the memory id, the start date, and "ارسال خودکار". **بررسی اتصال** asks the tax administration about the memory and proves the key works.
4. Give every product its 13-digit goods/service id (شناسه کالا، from stuffid.tax.gov.ir) on its page, and units their measurement code in **برندها و واحدها**.

**حسابداری → سامانه مؤدیان** shows the counts, the last error (network, rejected token…), and every invoice with the tax administration's messages. A rejected invoice is rebuilt from the current data and sent again with **ساخت دوباره و ارسال**, for example after a product's id is fixed.

What is sent: a checkout receipt as type 2 (buyer optional); a wholesale invoice to a buyer with an economic code (or national id and postal code) as type 1 on credit; a partial return as "return from sale" carrying what remains of the original, and a return of everything as a cancellation, each referring to the latest accepted invoice of that sale. VAT is truncated per line as the tax administration requires, so an invoice's VAT can differ from the books by under one Rial per line.

## Card readers

A register can charge its card reader (کارتخوان) directly: the cashier presses **ارسال به کارتخوان** in the payment dialog, the customer taps the card, and the sale is saved with the approval's reference number (RRN). Every request, approved or not, is kept; at shift close the register lists approved charges no receipt refers to.

PSPs (به‌پرداخت، سامان کیش، ایران کیش …) each have their own PC-POS protocol, mostly as a Windows library, so the server talks to a **bridge**: a small service beside the terminal that wraps the PSP's library and answers one HTTP call (the contract is in `src/packages/cardreader/drivers.ts`):

```
POST {url}/pay   {"amount": <Rial>, "reference": "<unique id>", "terminalId": "<optional>"}
200              {"approved": true, "rrn": "...", "trace": "...", "pan": "603799******1234", "terminalId": "...", "message": "..."}
200              {"approved": false, "message": "موجودی کافی نیست", "code": "51"}
```

A repeated `reference` must return the first answer without charging again. Set it up per register in **صندوق‌های فروش**: "کارتخوان متصل" = bridge, its address, the terminal number and how long the customer has. Before the PSP's connector is installed, `node scripts/card-bridge-simulator.ts` runs a stand-in bridge on port 8085, and the "شبیه‌ساز" driver approves without any network, for training. Without a connected reader the card amount is keyed in by hand as before, and the cashier can always choose "ثبت دستی" when the reader is out of order.

## Marketplace

The marketplace (بازار اینترنتی, [ADR 0012](adr/0012-the-marketplace-is-a-separate-server-stores-call.md)) is a separate program, run once by whoever operates it, on a host with a public address and HTTPS. Stores never accept connections from it: each store's server calls the marketplace.

```sh
npm ci
MARKET_URL=https://bazar.example.ir MARKET_ADMIN_PASSWORD=… npm run market
```

| Variable                                  | Meaning                                                                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `MARKET_URL`                              | The public address; used in links, the sitemap and payment returns                                                                         |
| `MARKET_NAME`                             | The name customers see (default «بازارچه»)                                                                                                 |
| `MARKET_ADMIN_PASSWORD`                   | The operator's password for `/admin`; without it there are no operator pages                                                               |
| `MARKET_PORT`, `MARKET_HOST`              | Where it listens (default 3400 on all interfaces)                                                                                          |
| `MARKET_DATABASE_URL`                     | PostgreSQL; otherwise the embedded database in `MARKET_DATA_DIR` (default `data/market`)                                                   |
| `KAVENEGAR_API_KEY`, `KAVENEGAR_TEMPLATE` | Customers' login codes by SMS through a Kavenegar «verify lookup» template with `%token%`; without them codes are printed in the log       |
| `MARKET_DEMO_LOGIN=phone:code`            | One phone number that always gets this login code, with no SMS, for demos before SMS is connected; it is registered as a customer at start |
| `MARKET_TRUST_PROXY=true`                 | Behind nginx: visitors' addresses come from `X-Forwarded-For` (login rate limits need them)                                                |
| `MARKET_DEMO=true`                        | Fills an empty marketplace with demo shops, for training                                                                                   |

Behind nginx, proxy the subdomain to the port. Stores wait for orders on a 20-second long-poll, well within nginx's read timeout:

```nginx
server {
  server_name bazar.example.ir;
  location / {
    proxy_pass http://127.0.0.1:3400;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

**Adding a store**: sign in at `/admin`, register the store by name and hand its owner the one-time connect code. The owner opens **فروشگاه اینترنتی → راه‌اندازی فروشگاه اینترنتی** in the store program, enters the marketplace address and the code, and from then on the store keeps its page, products, prices and stock there current by itself. A lost code is replaced from the same page; the old one stops working.

Customers pay each store's own gateway or at the door; the marketplace holds no money. Back up its database like the store's (`pg_dump`, or a copy of `MARKET_DATA_DIR` while it is stopped).

## Customer club SMS

The club's texts (campaigns and «پیامک امتیاز پس از خرید») go through the store's own Kavenegar account, set in **باشگاه مشتریان → قواعد باشگاه → پنل پیامک** (API key and sending line). The key stays on the store server and is never sent to a browser. Advertising texts end with «لغو۱۱», as the regulator requires; mark a member who asked to stop with **پیامک تبلیغاتی نفرستید**. Points expire and birthday gifts are given by a run at server start and every three hours.

## Backups

The embedded database is backed up every day into `BACKUP_DIR` (`backup-YYYY-MM-DD.tar.gz`, newest `BACKUP_KEEP` kept), checkpointed and consistent while the store runs. Set `BACKUP_COPY_DIR` (another drive, a flash disk or a network share) to keep a copy of each daily backup off the data disk; a failure there is logged and does not stop the main backup.

```sh
npm run db:backup                         # now, into BACKUP_DIR (server must be stopped)
npm run cli -- restore backups/backup-2026-12-16.tar.gz --force   # keeps the old folder beside it
```

An administrator can also download a backup while the server runs from **تنظیمات → دریافت نسخه پشتیبان**. With `DATABASE_URL`, use PostgreSQL's own tools: `pg_dump -Fc "$DATABASE_URL" > store.dump`, restored with `pg_restore`.

## Recovery

- **Forgotten password or locked user**: stop the server, then `npm run cli -- reset-password <user> <new-password>`.
- **"Database in use"**: another server process holds `DATA_DIR`; stop it. A lock left by a crashed process is taken over automatically.
- **Registers offline**: they keep selling; their sales show as «در صف ارسال» and are sent when the server is back. A shift cannot be closed until its queue is empty.

## Scale

One embedded database serves a supermarket with several registers (about 200 receipts per second on a laptop; see `npm run bench`). For a hypermarket with dozens of registers, run PostgreSQL on its own machine and set `DATABASE_URL`.
