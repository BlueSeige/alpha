# Primestone Capitals

A multi-asset trading platform (crypto, stocks, fiat, real estate). This repository is built in phases; see
`docs/superpowers/specs/` for the master design and each sub-project spec, and `docs/superpowers/plans/`
for implementation plans.

## Requirements

- Node 20 or newer, pnpm 12
- Docker Desktop (running) for the development database

## First run

    pnpm install
    cp .env.example .env        # then set BETTER_AUTH_SECRET to a random 32+ character string
    pnpm db:up                  # Postgres 17 on localhost:5440
    pnpm db:migrate             # apply the schema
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
| `pnpm e2e` | Playwright end-to-end tests (needs `pnpm db:up`; use the dev server, because a production build rate-limits sign-in to 3 per 10 seconds) |
| `pnpm typecheck` / `pnpm lint` | TypeScript and ESLint |
| `pnpm db:up` / `pnpm db:down` | Start / stop the dev database |
| `pnpm db:migrate` / `pnpm db:deploy` | Create-and-apply (dev) / apply-only (CI, production) migrations |
| `pnpm db:seed` | Idempotently create the first admin |
| `pnpm seed:sample` | Create ten flagged sample users with realistic balances (safe to run twice) |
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
