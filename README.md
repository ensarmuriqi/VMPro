# VMPro
VMPRO – Personalized Football Shin Pads

## Try the store with Docker Desktop

Start Docker Desktop. From the repository folder, run:

```sh
VMPRO_DB_PORT=55432 docker compose --profile demo up --build -d
```

On Windows PowerShell, set the variable first:

```powershell
$env:VMPRO_DB_PORT = "55432"; docker compose --profile demo up --build -d
```

Open <http://localhost:3000/shop#customize>. Pick a size, upload a photo for each pad, confirm the pair and add it to the cart. The app, database migrations and sample data all run in Docker. The database uses host port 55432 to avoid a conflict with a PostgreSQL installation on port 5432. Use `VMPRO_APP_PORT=3001` alongside `VMPRO_DB_PORT=55432` if you need the website on port 3001.

Open <http://localhost:3000/admin> and sign in with `demo-admin@example.test` and `vmpro-demo-only-2026` to inspect your test orders and download both original photos. Use sample customer information and images. The demo uses fake bank details and ships no orders.

See startup progress with `VMPRO_DB_PORT=55432 docker compose --profile demo logs -f app`. To stop the containers while keeping the demo database and uploads, run `VMPRO_DB_PORT=55432 docker compose --profile demo down`.

## Run the store with Node.js

Use Node.js 24, npm, and Docker Compose (or a PostgreSQL 17 instance).

```sh
npm ci
cp .env.example .env
docker compose up -d
npx prisma migrate deploy
npx prisma generate
npm run seed
npm run dev
```

Before running the seed, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`. Use a unique password with at least 14 characters. The seed creates the four initial sizes, leaves their prices unset, and creates the administrator if the account does not exist. Re-running it preserves existing products and credentials. Open <http://localhost:3000> for the store and <http://localhost:3000/admin> for administration.

In the admin dashboard, set product prices in EUR, create the worldwide default shipping rate and any country overrides, and enter the bank transfer details. A disabled country override takes precedence over the worldwide rate. Free-shipping thresholds apply to the product subtotal. Set delivery estimates only where you have them. Update the contact and policy pages and upload the product photos in the dashboard. Publish gallery images only after recording explicit permission for the photo and description.

## Customer and production workflow

1. The customer selects a size and uploads one JPG, PNG or WEBP photograph per pad, up to 10 MB and 40 megapixels per image. Each pad has its own zoom, rotation, crop and placement controls. Touch users can drag and pinch. Cart selections stay in the active browser tab while navigating the store.
2. Checkout checks prices and availability in PostgreSQL, calculates shipping from the configured destination, and saves the order with immutable prices and bank instructions. The confirmation page shows the customer's order, amount, reference and receipt upload.
3. A receipt moves the order to Payment Verification. An administrator checks the transfer against the amount and reference, then approves the payment or rejects the receipt. A rejection allows the customer to submit a replacement. Orders progress through production, shipping and delivery in the dashboard.
4. Each pad keeps the exact original file bytes, the transformation settings, a WebP preview and a transparent 1200 × 1800 PNG export. The admin dashboard labels the left and right files separately. Orders placed with the original editor show their shared design. The four in-repository printable outlines are original illustrations. Compare their shape and placement with the physical production templates before using an export for manufacturing.

The confirmation email gives the customer a private order link that can restore access on another device. Order URLs without the private link or matching browser session reveal no order details. Customer photos, receipts, and production files stay outside `public/`. Admin access is required to download the original and production files or a receipt.

## Runtime configuration

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. |
| `APP_ORIGIN` | Exact store origin, including the scheme and port if applicable. Use HTTPS for production. |
| `PRIVATE_STORAGE_DIR` | Persistent private directory for uploads. Use an absolute path in production, outside all web roots. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Initial account creation only. Remove the seed password from the runtime environment after setup. |
| `SMTP_URL` | SMTP relay, using `smtps://` or `smtp://` with STARTTLS. URL-encode credentials. |
| `MAIL_FROM` | Sender address accepted by the SMTP relay. |
| `ORDER_ALERT_EMAIL` | Owner inbox for new-order alerts. |

Use `npm run build` and `npm start` on a Node.js host with access to PostgreSQL and a persistent private filesystem. At the HTTPS reverse proxy, set the last `X-Forwarded-For` entry to the actual client IP and permit checkout uploads of up to 101 MiB. Back up PostgreSQL and the private file directory together. Label and manage access to those backups as customer data. The storage interface in `lib/storage.ts` allows replacing the filesystem with a private object store.

Email is queued in the same database transaction as the order or status change and attempted after the response. Configure the relay before accepting orders. The dashboard's **Retry queued emails** action can retry pending messages. The queue uses a claim timeout and SMTP delivery can be duplicated if a message is accepted before its delivery can be recorded.

## Verification

```sh
npm test
npm run build
```

Run browser tests against a **dedicated test database**. They create orders, upload test files, and update store settings. For the Compose database, create it with `docker compose exec db createdb -U vmpro vmpro_test`. Then run:

```sh
export TEST_DATABASE_URL=postgresql://vmpro:vmpro@127.0.0.1:5432/vmpro_test
export TEST_PRIVATE_STORAGE_DIR="$(mktemp -d)"
export TEST_ADMIN_EMAIL=admin@example.test
export TEST_ADMIN_PASSWORD=local-test-password-2026
DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy
DATABASE_URL="$TEST_DATABASE_URL" ADMIN_EMAIL="$TEST_ADMIN_EMAIL" ADMIN_PASSWORD="$TEST_ADMIN_PASSWORD" npm run seed
npx playwright install chromium
npm run test:e2e
```

Set `CHROMIUM_PATH` to use a system Chromium. The browser suite uses a local SMTP sink on port 2526 and the built app on port 3100.
