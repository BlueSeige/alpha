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
| `pnpm e2e` | Playwright end-to-end tests (needs `pnpm db:up`; starts the dev server itself) |
| `pnpm typecheck` / `pnpm lint` | TypeScript and ESLint |
| `pnpm db:up` / `pnpm db:down` | Start / stop the dev database |
| `pnpm db:migrate` / `pnpm db:deploy` | Create-and-apply (dev) / apply-only (CI, production) migrations |
| `pnpm db:seed` | Idempotently create the first admin |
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
- Deposit addresses are not seeded. The admin sets them (admin console arrives in sub-project 2; the functions are in `src/lib/wallets/deposit-address.ts`).
