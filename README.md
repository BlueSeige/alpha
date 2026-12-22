# Primestone Capitals

A multi-asset trading platform (crypto, stocks, fiat, commodities). This repository is built in phases; see
`docs/superpowers/specs/` for the master design and each sub-project spec, and `docs/superpowers/plans/`
for implementation plans.

## Requirements

- Node 20 or newer, pnpm 12
- Docker Desktop (running) for the development database

## First run

    pnpm install
    cp .env.example .env        # then set BETTER_AUTH_SECRET to a random 32+ character string
    pnpm db:up                  # Postgres 17 on localhost:5440
    pnpm db:deploy              # apply the migrations
    pnpm db:seed                # create the first admin from ADMIN_EMAIL / ADMIN_PASSWORD
    pnpm dev                    # http://localhost:3000

Log in at `/login` with the admin from `.env`. Anyone can register at `/register`; new users are
`USER`, unverified, in DEMO mode. There is no way to register as an admin.

## Password-reset emails in development

With no `RESEND_API_KEY`, outgoing mail is written to `.dev-mail/<address>.txt` and printed in the server
console instead of being sent.

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev` / `pnpm build` | Next.js dev server / production build |
| `pnpm test` | Vitest unit tests |
| `pnpm e2e` | Playwright end-to-end tests (needs `pnpm db:up`; use the dev server, because a production build rate-limits sign-in to 3 per 10 seconds). Starts the dev server with `PRICE_FEED=stub` |
| `pnpm e2e:sim` | The Simulation mode end-to-end tests (starts its own server with `SIMULATION_MODE=true`; stop `pnpm dev` first) |
| `pnpm typecheck` / `pnpm lint` | TypeScript and ESLint |
| `pnpm db:up` / `pnpm db:down` | Start / stop the dev database |
| `pnpm db:migrate` / `pnpm db:deploy` | Create-and-apply (dev) / apply-only (CI, production) migrations |
| `pnpm db:seed` | Idempotently create the first admin |
| `pnpm seed:sample` | Create ten flagged sample users with realistic balances (safe to run twice) |
| `pnpm markets:verify` | Check the instrument list against Binance's live exchange information (network; run before editing the list) |
| `pnpm icons` | Regenerate PWA icons from the logo source in `src/config/logo.ts` |

## Notes for contributors

- Never run Better Auth's `auth generate` CLI (it does not run on Node 20); edit `prisma/schema.prisma` by hand.
- Every admin page and server action must call `requireAdmin()` itself; layout checks are defence in depth.
- Production hosting is Vercel plus Neon; the domain is bought at Namecheap and pointed at Vercel.

## Ledger and wallets (sub-project 1)

- `pnpm db:deploy && pnpm db:seed` applies migrations, creates the admin and loads the 168-asset catalog.
- `pnpm test:db` runs the database integration tests against a separate `primestone_test` database (created automatically on the same Postgres server).
- Fund a user before the admin console exists:
  `pnpm ledger:credit --email user@example.com --mode REAL --asset USD --amount 1000 --reason "demo funding"`
  Every credit is an audited `ADMIN_ADJUSTMENT` made by the `ADMIN_EMAIL` user.
- Deposit addresses are not seeded. The admin sets them in the console (Manage, Wallets).

## Admin console (sub-project 2)

Sign in as the admin and open **Manage**. Every page and action checks the admin role itself, and every change is recorded in the audit log.

- **Users**: search and filter, then open a user for Profile, Security, Actions, Balances and Wallets.
- **Balances**: add, remove or set an asset in the real or the demo account (a reason is required), see holdings and history, reset the demo account.
- **Actions**: send a notification, a one-time pop-up or an email; set verification status; suspend a user or lock their withdrawals or trading, with a reason the user sees.
- **Wallets**: global deposit addresses per asset and network, and per-user overrides that win over them.
- **Audit**: filterable log of every admin action.
- **View as user**: a read-only copy of the user's app (opens from the user's Actions page). It cannot change anything and each view is audited.
- `pnpm seed:sample` creates ten sample users (flagged as sample data, no password, so they cannot sign in) with balances in both accounts, one of them suspended. Run it twice and nothing is duplicated. `pnpm ledger:credit` still works.

Rules the console keeps: passwords are never shown and staff cannot set them (send a reset email instead); ledger records are never edited or deleted (corrections are new entries); administrators cannot be suspended or locked from the console; roles change only through the seed or the database.

## Deposits, withdrawals and assets

- **Deposit:** `/deposit`. Methods: crypto (token and network, the address comes from `/manage/wallets`), bank transfer (details come from `/manage/bank-details`, by country) and buy crypto (shows Changelly or Paybis steps with the user's address). The user copies the destination, sends the money, enters the amount and uploads a payment proof (PNG, JPEG, WebP or PDF, up to 4 MB: Vercel rejects request bodies above 4.5 MB, so the application limit is 4 MB; the database CHECK stays at 5 MB as a backstop), and a pending transfer is created. Nothing is credited until an admin confirms the amount actually received in `/manage/payments`.
- **Withdraw:** `/withdraw`, crypto or bank transfer. A request locks the funds immediately. An admin approves (the funds leave) or declines with a reason (the funds return) in `/manage/withdrawals`. Suspended users and users with withdrawals locked cannot request.
- **Real account only.** Deposits and withdrawals use the real account; the demo account is funded by admins.
- **Limits:** deposits from $10 to $500,000, withdrawals from $10, no fees. Change them in `src/lib/transfers/labels.ts`.
- **Assets:** `/assets` shows the balance, the crypto and fiat split, recent ledger activity and every enabled fiat and crypto asset.
- Payment proofs are stored in Postgres (`TransferProof`) and served only to their owner and to admins through `/api/transfers/<id>/proof`.

## Markets and trade

- **Markets:** `/markets`. Tabs Crypto, Stock, Forex, Commodities, search and a star watchlist. Crypto, gold and the Binance-listed forex pairs are priced from Binance public market data (USDT pairs shown as USD), polled every few seconds through `GET /api/prices`; the remaining instruments — stocks, further forex pairs and further commodities — are quoted by the platform's own deterministic market generator near a base price.
- **Trade:** `/trade`. TradingView chart (the only third-party script, loaded only here), a Buy, Sell and Convert ticket, and My trades (All and Swaps; Open with live P&L and a countdown, and Closed). Trades are timed (2 minutes to 1 day), leveraged 1x to 100x, paid in USD from the active account (demo or real), with an optional take-profit and stop-loss. A loss is capped at the stake. Every fill uses the server's own price, which must be at most 15 seconds old.
- **Settlement:** expiry, take-profit and stop-loss are settled from Binance candles; a trade whose price history cannot be read stays open and is retried, never settled on a guess. Settlement runs whenever the user's trades or prices are read and from `GET /api/cron/settle-trades`, which `vercel.json` schedules once a day (`0 3 * * *`, the most the free Hobby plan allows; on a Pro plan change the schedule to `* * * * *` for minute cadence) and which needs `CRON_SECRET` (16 or more random characters; Vercel sends it as `Authorization: Bearer ...`; without it the route refuses everything). Between cron runs, trades settle whenever anyone opens the Trade page, the price poll or the admin trades page.
- **Admin:** `/manage/trades` lists open trades first, with the open-trade count on the Trades tab. Any open trade can have a profit added to it while it keeps running, or be closed at the live price, at a price the admin enters, or with a result the admin enters, on any account; the user is notified. `/view/<userId>/trades` shows a user's trades read-only.
- **Instruments:** `prisma/data/instruments.ts`, loaded by `pnpm db:seed`. Before changing the list run `pnpm markets:verify` (the only command that calls Binance) and record what it reports.
- **Offline development and tests:** `PRICE_FEED=stub` selects a deterministic price feed (ignored in production). `pnpm e2e` starts the dev server with it; a dev server you start yourself for e2e needs it too.
- **Migrations:** apply schema changes with hand-written migrations and `pnpm db:deploy`, then `pnpm db:generate`. Do not use `pnpm db:migrate` (`prisma migrate dev`) on an existing database: it wants to drop the raw-SQL trigram indexes `user_name_trgm` and `user_email_trgm`.

## Simulation mode

Set `SIMULATION_MODE=true` in the deployment environment (any other value, or unset, is off; it is read at runtime, never from the UI) to run the platform as a student project with no real money.

- **What changes:** the Trade page shows a simulated price instead of the TradingView chart (so the script never loads); users trade at prices an admin sets in **Manage, Prices** (set one by hand or load current Binance prices once, which is the only network call; setting a price closes open trades whose take-profit or stop-loss it crosses); admins may add a profit to a running trade, or close any trade at the current price, at a price they enter, or with a result they enter, on real accounts as well as demo; deposit and withdraw show example details only.
- **Labels cannot be hidden:** a notice ("Student project: all prices, balances and results are simulated. No real money.") shows on every page, including login and view-as.
- **Off (default):** nothing above applies. The Trade page shows the live chart, prices come from the market feed, and the Prices tab says Simulation mode is off.
- **Tests:** `pnpm e2e:sim` runs `e2e/simulation.spec.ts` against a server started with `SIMULATION_MODE=true` and `PRICE_FEED=stub`.

## Dashboard (stage 5)

`/dashboard` shows the active account's balances and positions, a trade ticket and shortcuts into the other areas. Amounts can be hidden with the eye button (a per-device choice, never sent to the server). `/view/<userId>/dashboard` is the read-only copy for admins.

## Settings, verification and security (stage 6)

- **Settings:** `/settings` is a menu of Payments, Verification, Personal, Security and Account. Administrators also see shortcuts into the console.
- **Verification (KYC):** `/settings/verification`. A user uploads an identity document (passport, ID card or driving licence) and a selfie; an admin approves or declines in `/manage/kyc`, and the user is notified. Documents are stored in Postgres and served only to their owner and to admins.
- **Security:** change the password (other devices are signed out) and turn two-factor authentication on or off with an authenticator app. Never run Better Auth's `auth generate`: the `twoFactor` table in `prisma/schema.prisma` must match exactly or sign-in breaks.
- Administrators can be required to use two-factor with `ADMIN_REQUIRE_2FA=true` (see below).

## Services (stage 7)

- **Subscribe (Levels):** `/services/subscribe`. Starter is free; Prime is bought from the real USD balance for a period. Plans and prices are edited in `/manage/services/plans`, which also sets the referral commission.
- **Referrals:** `/earn/referrals`. Each user has a code; a referrer earns a commission when someone they referred buys a plan.
- **Signals:** `/services/signals`. Buy a signal plan (strength and period); admins publish and close trade ideas in `/manage/services/signals`.
- **Connect wallet:** `/services/connect-wallet`. Records a wallet address for the user (nothing is connected to a blockchain).
- **Cold Storage:** `/services/cold-storage`. Move an asset into a vault and back; vaulted funds cannot be withdrawn or traded.
- **Cards:** `/services/cards`. A verified user requests a display-only card (last four digits and expiry only; there is no card number, CVV or PIN); admins approve, decline or freeze in `/manage/services/cards`.
- **Investing (stocks):** `/earn/investing`. Buy and sell stocks at the asset's indicative price. In Simulation mode an admin can move that price in `/manage/prices`.

## Earn (stage 8)

- **Stake, Mining, Real Estate and Copy trading** share one engine (`EarnProduct` and `EarnPosition`). A position locks the principal; at maturity the principal and return are paid, and positions cannot be closed early by the user. Maturity is settled lazily when a user opens the page and by the daily cron.
- Real Estate is sold in share units (one unit costs the project's minimum) so a project cannot be oversold. Copy trading needs a Prime plan, and the admin enters each expert's results in `/manage/earn`.
- Stake, Mining, Real Estate and Copy trading are **demo-only** unless Simulation mode is on (`assertPlatformProductAllowed`).
- Admin: `/manage/earn` (products per kind, copy results) and `/manage/earn/positions` (every position; an admin may close one early). Run `pnpm seed:sample` for sample products.

## Admin v2 and hardening (stages 9 and 10)

- **Analytics:** `/manage/analytics` shows users, verification, completed deposits and withdrawals, open trades, active earn positions by kind, Prime subscribers, cards, signal purchases and cold storage. Every figure is read from the database on each load; money figures count REAL accounts.
- **Live chat:** set `NEXT_PUBLIC_CHAT_PROVIDER` (`crisp`, `tawk` or `smartsupp`) and `NEXT_PUBLIC_CHAT_ID` and the provider's own floating chat button appears for signed-in users. It never loads in `/manage` or `/view`. With nothing set the built-in support chat (below) takes the slot instead, so there is always a way to reach support. With Smartsupp, the dashboard shows visitors online in real time and the Smartsupp mobile app sends a push notification whenever a visitor starts a chat (enable it in the app's notification settings).
- **View as user:** `/view/<userId>/earn` adds the user's earn positions, plan, card, cold storage, stocks and signal purchases (read-only).
- **Rate limits:** sign-in and two-factor requests are limited to 3 per 10 seconds per client in production (Better Auth, stored in the `rateLimit` table). Every user action is limited to 60 per minute per user (`ActionRateLimit`, `src/lib/rate-limit.ts`); the 61st is refused with a polite message. If the counter itself fails, requests are allowed.
- **Admin two-factor:** with `ADMIN_REQUIRE_2FA=true`, an administrator without two-factor is redirected to `/settings/security?required=1` from every console page.
- **Security headers** (`next.config.ts`): `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production, and a deliberately narrow Content-Security-Policy (`frame-ancestors`, `base-uri`, `form-action`, `object-src`). There is no `script-src`: the Trade page embeds TradingView and the chat widget is a third-party script, so a strict script policy needs per-request nonces and a browser test of each widget.
- **Health:** `GET /api/health` returns `200 {"status":"ok"}` when the database answers (503 otherwise). It is public and reveals nothing else.
- **No service worker.** The app is installable through its manifest only.

## Customer support and extended admin actions

- **Support chat:** a floating chat button sits on every signed-in user page (it never loads in `/manage` or `/view`). The first message opens a thread (`SupportThread` / `SupportMessage`); a user never accumulates threads while the old one is open. Replies from the console arrive in the same widget; a closed thread tells the user the conversation ended and the next message starts a fresh one. Messages go through `/api/support` (`src/lib/support.ts`), which keeps one thread open per user.
- **Support inbox:** `/manage/support` lists conversations newest activity first, with a "Waiting for reply" badge count on the console tab; a thread page shows the whole conversation with a reply box and open/close buttons.
- **More user actions** (`/manage/users/<id>/actions`): record a deposit by hand (`addDeposit`), reset both accounts' available balances (`resetUserBalances`, locked trade funds are kept), generate a plausible backdated transaction history (`generateHistory`), correct the result of one of the user's trades (`fixTrade` — an open trade takes the value as its running result; a closed trade row is immutable, so the correction is posted as a ledger adjustment), extend the service term by days (`serviceAdjust`), put the account on a plan (`upgradeAccount`), verify it in one step (`verifyAccount`) and set the dashboard trading-progress percentage (`setTradingProgress`).
- **Billing documents and PDFs:** "Send billing document" attaches a formatted document (insurance policy, OFAC declaration, staking agreement, account statement, deposit receipt — `src/lib/admin/billing.ts`) to a notification; "Generate PDF" turns free text into a one-page PDF (`src/lib/admin/pdf.ts`, a dependency-free PDF 1.4 writer). Attachments are stored on the notification and downloaded from `/api/notifications/<id>/attachment`.
- **Trading progress:** the dashboard shows an admin-set progress bar (`User.tradingProgress`, 0–100) above the win-rate line.

## Environment variables

| Variable | Needed | What it does |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string (Neon in production) |
| `BETTER_AUTH_SECRET` | yes | 32 or more random characters |
| `BETTER_AUTH_URL` | yes | The site's public URL |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | for `pnpm db:seed` | The first administrator |
| `RESEND_API_KEY`, `EMAIL_FROM` | production | Outgoing email (printed to the console when unset) |
| `CRON_SECRET` | production | 16 or more random characters; the cron route refuses everything without it |
| `SIMULATION_MODE` | optional | `true` turns on Simulation mode (read at runtime) |
| `PRICE_FEED` | dev and e2e | `stub` for deterministic offline prices (ignored in production) |
| `ADMIN_REQUIRE_2FA` | optional | `true` makes administrators turn on two-factor first |
| `NEXT_PUBLIC_CHAT_PROVIDER` | optional | `crisp`, `tawk` or `smartsupp`; inlined at build time |
| `NEXT_PUBLIC_CHAT_ID` | optional | Crisp website id, Tawk.to `<property id>/<widget id>` or Smartsupp chat code; inlined at build time |
