# Sub-project 0 — Foundation

Parent: [master design](2026-12-06-trading-platform-master-design.md). Status: design approved in conversation 2026-12-06; this written spec awaits user review.

## Goal

Deliver the skeleton every later sub-project builds on: a running Next.js app with a Postgres database, working email and password auth, role-based access (`USER`, `ADMIN`), and the full dark app shell (sidebar, header, profile popover) with a placeholder page for every route. No money logic yet.

## Decisions

| Topic | Decision |
|---|---|
| Brand | **Primestone Capitals**, domain primestonecapitals.com. Dark theme only, blue accent. Brand values live in `src/config/brand.ts`. |
| Logo | **Concept B2**, the cut-stone P in two blues. Reference: `docs/brand/logo-b-refined.html` (symbol `b2`). Exported as SVG mark, lockup, favicon and PWA icons. |
| Dev database | Postgres in Docker via `docker-compose.yml` in the repo. |
| Production | Vercel (app and cron) plus Neon (Postgres). Domain bought at Namecheap, DNS pointed at Vercel. No Namecheap hosting. Deployment itself is sub-project 10; Foundation stays host-agnostic. |
| Tooling | Node 20, pnpm. Package versions are taken as the latest stable at implementation time and checked then. |
| Sign-up | A new user signs in immediately. Admin verification is a separate status that gates withdrawals only (enforced from sub-project 3). |
| Verification status | `UNVERIFIED`, `PENDING`, `VERIFIED`. Changed only by an admin, with an audit entry once the audit log exists (sub-project 1). Until sub-project 6 adds KYC uploads, an admin sets it by hand. |
| Default account mode | New users start in **DEMO**. |

## Architecture

- Next.js App Router, TypeScript strict, server actions for mutations.
- Route groups:
  - `src/app/(auth)/` — `/login`, `/register`, `/reset-password`, `/reset-password/confirm?token=…` (Better Auth redirects the emailed link to the configured `redirectTo` with the token as a query parameter)
  - `src/app/(app)/` — shell layout and every user page
  - `src/app/(app)/manage/` — admin pages; its layout calls `requireAdmin()`
- Code layout: `src/lib/` (auth, db, roles), `src/components/ui/` (shadcn), `src/components/shell/`, `src/config/brand.ts`, `prisma/schema.prisma`, `prisma/seed.ts`.
- Styling: Tailwind and shadcn/ui, Lucide icons, Framer Motion for transitions, Inter via `next/font`.
- Theme tokens: background `#070a0e`, panel `#0d1218`, border `#1b2430`, text `#eef3f8`, muted `#7f8da0`, accent blue `#2f9bff`. The exact scale is finalised during implementation against the reference screenshots.

## Authentication

- Library: **Better Auth** with the Prisma adapter, email and password, database-backed sessions, built-in rate limiting. The 2FA plugin is added in sub-project 6.
- Registration fields: first name, last name, email, country, phone (dial code and number), password (min 8) with repeat, account currency (default USD), optional referral code. Country list and dial codes come from a maintained library, not a hand-written list. The referral code is stored on the user; commission logic is sub-project 8.
- Registration creates the user as `USER` with `UNVERIFIED`, a `DEMO` default mode, plan `STARTER`, then signs in and redirects to `/dashboard`.
- Login: email, password with show/hide, links to Register and Reset. Logout ends the session.
- Password reset: email through Resend. In development the link is printed to the server console, so no email account is required to build or test.
- First admin: created by `prisma/seed.ts` from `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables. There is no way to register as an admin.
- Authorization:
  - `requireUser()` and `requireAdmin()` are server helpers. `requireAdmin()` returns 403 for a signed-in non-admin and redirects to login when signed out.
  - `/manage` layout and every admin server action call `requireAdmin()`.
  - Middleware only redirects unauthenticated visitors to `/login`. It is not the security boundary.

## Data model (Foundation only)

- `User`: id, firstName, lastName, email (unique), emailVerified, country, phone, accountCurrency, role (`USER` | `ADMIN`), verificationStatus, plan (default `STARTER`), referredByCode (nullable), createdAt, suspendedAt (nullable).
- Better Auth tables: `Session`, `Account`, `Verification`, as its Prisma schema requires.
- Account mode (`DEMO` | `REAL`) is stored in a cookie, not the database, until sub-project 1 introduces real accounts.
- Wallets, balances and the ledger are out of scope (sub-project 1).

## App shell

- Sidebar, in order: Dashboard, Deposit, Withdraw, Assets, Settings; collapsible **Services** (Cold Storage, Cards, Subscribe, Signals, Connect wallet), **Earn** (Investing, Copy trading, Mining, Real Estate, Stake, Referrals), **Trade** (Markets, Trade); then **Manage**, visible only when role is `ADMIN`. The user card (avatar, name, account label) is pinned at the bottom. An admin's label reads "Admin account" in orange with a crown; a normal user's label reads "Standard account".
- Avatar shows a diamond badge only when `verificationStatus` is `VERIFIED`.
- Header: page title, language globe (inert until sub-project 6), balance with the REAL / DEMO switcher, notification bell with a count badge (empty list until notifications exist), avatar.
- Account switcher: the header trigger shows the active account's balance, the mode in blue ("$0.00 DEMO") and a caret. It opens a dropdown of two stacked cards, "Real account" and "Demo account", each showing that account's own balance. Each card has an icon button on the right (card icon for real, clock icon for demo); the active account's icon is filled blue and the other is greyed. Selecting a card switches mode, persists it in the cookie, and refreshes the page data. Both balances read $0.00 until sub-project 1 supplies real figures.
- Profile popover: name and account label, plan row (plan name and an Upgrade button linking to Subscribe; the percentage shown in the reference is omitted until sub-project 7 defines it), Account Summary (Total Deposits, Total Withdrawals, Total Profits, Total trades — all shown as zero until later sub-projects), and a menu with Add funds, Withdraw, Settings, Notifications, Log out.
- Every sidebar route has a "coming soon" placeholder page.
- Live-chat slot: an empty fixed-position container at bottom right, filled in sub-project 9.
- PWA: web manifest and icons, installable. Offline behaviour is sub-project 10.
- Responsive: below the tablet breakpoint the sidebar becomes a drawer.

## Testing

- Vitest: `requireUser`, `requireAdmin`, mode-cookie parsing, registration validation schema.
- Playwright end to end, against the Docker database:
  1. Register, land on the dashboard, session persists on reload.
  2. Log out, log back in.
  3. Wrong password is rejected.
  4. A normal user opening `/manage` gets a 403.
  5. The seeded admin sees **Manage** and can open it; a normal user does not see it.
  6. The REAL / DEMO switch persists across reloads.
  7. Password-reset link from the dev console sets a new password.

## Out of scope

Ledger, balances, wallets, deposits, withdrawals, market data, trading, KYC upload, 2FA, notifications content, live-chat provider, real email sending in production (Resend is wired, credentials come at deployment), and deployment.

## Definition of done

`docker compose up -d` then `pnpm dev` starts a working app. A visitor can register and is signed in. The seeded admin sees Manage and a normal user gets a 403 on `/manage`. Every sidebar link resolves. The shell matches the reference screenshots in structure and uses the Primestone brand. Vitest and Playwright suites pass.
