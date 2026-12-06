# Trading Platform — Master Design

Status: scope approved by the user and their team (2026-12-06). Each sub-project below gets its own spec, plan and build cycle. This document is the umbrella: it fixes the core model, the stack, the sub-project order and the boundaries.

## Purpose

A working multi-asset trading and fintech platform (crypto, stocks, fiat, real estate) for a pitch to a company that wants a platform with the same feature set as the reference screenshots. Working product, not a clickable mock: real database, real auth, admin-controlled funding.

Success looks like: a user can register, switch between a demo and a real account, see wallet deposit addresses set by the admin, submit deposits, trade at live prices (simulated fills), use the Services and Earn products, and request withdrawals to their own payout methods. An admin, signed in through the same login, can manage every user and balance and approve every money movement.

## Core model

- **Single app, single login.** An admin signs in through the normal login and sees the normal dashboard and sidebar. Admins also have their own demo and real accounts. A **Manage** entry at the end of the sidebar opens the admin console, inside the same app. Roles: `USER`, `ADMIN`.
- **Server-side authorization.** Every admin route and server action checks the role on the server. Hiding navigation is cosmetic only; a non-admin who opens an admin URL gets a 403.
- **Demo and real accounts.** Each user has two isolated accounts. The header switcher sets the active mode. Every balance, order, wallet and earn position belongs to exactly one account. Demo balances are set by the admin or by a default reset.
- **Ledger.** One append-only ledger records every balance change (credit, debit, trade, fee, yield, referral). Each entry stores actor, reason and reference. Balances are derived from it. Every admin funding action is auditable and cannot be silently edited.
- **Deposit wallets.** The admin sets the deposit address per asset and network, globally or per user, separately for demo and real. Users see the address, send funds, and submit a deposit notice (txid and amount). The admin confirms, which credits the ledger. The admin can also credit directly.
- **Withdrawals.** Users save payout methods (crypto address, bank or other). A request locks the funds, the admin approves or rejects. Approval debits the ledger; rejection releases the lock.
- **Trading.** Orders are simulated. They fill at live public market prices with no real exchange behind them. Convert is a swap at the quote.
- **Earn products.** Admin-configured rates and plans. A scheduled job accrues yield into the ledger.
- **Admin "view as user".** A read-only view of a user's dashboard from their admin page, for support.

## Stack

- Next.js (App Router, server actions) and TypeScript
- Postgres (Neon or Supabase) with Prisma
- Tailwind and shadcn/ui (Lucide icons), Framer Motion for transitions, dark theme
- TradingView Lightweight Charts
- Binance or CoinGecko public feeds for crypto prices; a stocks provider (Finnhub or Twelve Data) chosen in sub-project 4
- Vercel hosting with cron jobs for yield accrual
- Live updates by polling or server-sent events

## Sub-projects, in build order

| # | Sub-project | Scope |
|---|---|---|
| 0 | Foundation | Next.js and TypeScript, Postgres with Prisma, Tailwind and shadcn/ui dark theme, app shell (sidebar, header, account switcher, notifications bell, profile popover, live-chat slot), PWA manifest, email and password auth with sessions, roles, server-side role checks. Admin group in the sidebar only for admins. |
| 1 | Ledger and wallets core | Demo and real accounts per user, assets, append-only ledger, derived balances, deposit-address config per asset and network, audit log. |
| 2 | Admin console v1 | Pages inside the main app: user list and detail, fund or debit a user (demo or real), set wallet addresses, deposit and withdrawal queues, suspend users, audit viewer, read-only "view as user". |
| 3 | Deposit, Withdraw, Assets | Deposit addresses and notices, saved payout methods, withdrawal requests, history, Move money, Assets page. |
| 4 | Markets and Trade | Live price feed, Markets tables and watchlist, candlestick charts with timeframes and indicators, Buy / Sell / Convert ticket with simulated fills, positions and order history. |
| 5 | Dashboard | Total balance, Top Assets, category split (crypto, stocks, fiat, real estate), trading progress, signal strength. Aggregates the other modules. |
| 6 | Settings and Profile | Profile, password, 2FA, KYC document upload and admin review, language, notification preferences. |
| 7 | Services | Subscribe (plans such as Starter and Prime, feature gating), Signals (admin-published, one-click trade), Connect wallet, Cold Storage (locked vault balance), Cards (virtual card request, admin approval, freeze and unfreeze). |
| 8 | Earn | Stake, Investing (term plans), Mining (hash-power contracts), Copy trading (admin-curated master traders), Real Estate (listings and shares), Referrals (codes, tree, commissions). |
| 9 | Admin v2 | Configuration screens for every Services and Earn product, analytics, support tools, live-chat provider wiring. |
| 10 | Hardening | Rate limits, 2FA enforcement, tests, security review, offline behaviour for the PWA, deployment and monitoring. |

## Out of scope for now

- Real exchange execution and real on-chain deposit detection (deposits are confirmed manually by the admin).
- Real card issuing (needs a provider such as Stripe Issuing or Marqeta).
- Custody of private keys.

Each has a clean seam to add later. Taking real customer money brings licensing and KYC obligations; the ledger, audit log and approval flows exist from sub-project 1 for that reason.

## Assumptions confirmed by the user

1. "Manage" in the sidebar is the admin entry; "Starter" and "Prime Hedge" are the user's plan tier and display name.
2. Manual deposit confirmation is acceptable for v1.
3. Simulated order fills are acceptable for the pitch.
4. The project lives in `C:\Users\DELL\trading-platform`.

## Reference notes

- The reference platform is a React single-page app on Firebase (Wappalyzer scan). Our build is Next.js with Postgres; we match features, not implementation.
- We build our own brand, name, logo, copy and assets, because the pitch goes to a different company.
- Video embeds (Vimeo in the reference) are placeholder until the user says where they are used.
