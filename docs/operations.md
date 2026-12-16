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

## Configuration

All settings are environment variables (or `.env`); an invalid value stops the server with a message naming the variable.

| Variable         | Default   | Meaning                                                                    |
| ---------------- | --------- | -------------------------------------------------------------------------- |
| `PORT`           | 3000      | HTTP port                                                                  |
| `HOST`           | 0.0.0.0   | Interface to listen on                                                     |
| `DATABASE_URL`   | empty     | `postgres://…` to use a PostgreSQL server instead of the embedded database |
| `DATA_DIR`       | ./data/db | Folder of the embedded database                                            |
| `ADMIN_PASSWORD` | admin1234 | Password of `admin`, set only when the user is first created               |
| `SEED_DEMO`      | false     | Load the demo store into an empty database                                 |
| `BACKUP_DIR`     | ./backups | Daily backups of the embedded database                                     |
| `BACKUP_KEEP`    | 14        | How many daily backups to keep                                             |
| `WEB_ROOT`       | dist/web  | Built web app to serve (ignored if it has no index.html)                   |
| `SECURE_COOKIES` | false     | Set to true behind HTTPS                                                   |

Store details, VAT rate, cash rounding, scale-label format and receipt width are set in the app under **تنظیمات**.

## Hardware

- **Barcode scanners**: any USB scanner in keyboard mode, ending with Enter. Scale labels (prefix 21–29 by default) are decoded per the settings.
- **Receipt printers**: 80 or 58 mm thermal printers installed in the operating system; the register prints through the browser. In Chrome, start the register with `--kiosk-printing` to print without a dialog.
- **Label printers**: barcode stickers (5 per row, A4) and shelf labels (3 per row) from **چاپ برچسب و بارکد**.

## Backups

The embedded database is backed up every day into `BACKUP_DIR` (`backup-YYYY-MM-DD.tar.gz`, newest `BACKUP_KEEP` kept), checkpointed and consistent while the store runs. Copy that folder off the machine.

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
