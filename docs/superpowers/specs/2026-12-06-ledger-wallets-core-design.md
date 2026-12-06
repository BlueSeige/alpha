# Sub-project 1: Ledger and Wallets Core — Design

Parent: [master design](2026-12-06-trading-platform-master-design.md). Builds on [Foundation](2026-12-06-foundation-design.md) (merged at b12090a).

## 1. Purpose and success criteria

Give every user two isolated money accounts (DEMO and REAL), an asset catalog, an append-only ledger that is the single record of every balance change, derived balances, admin-configurable crypto deposit addresses, and an audit log. This is the money core that sub-projects 2 to 8 call into. It has almost no UI of its own.

Success looks like:

1. Every user (existing and new) has a DEMO and a REAL account. Both start at zero.
2. The header balance and the account switcher show the real USD value of the active account, computed from the ledger.
3. An admin-only domain function can credit, debit, set, and reset balances for any user, account and asset. Every call writes ledger entries and an audit row in one transaction.
4. Balances can never go negative. This holds under concurrent calls, enforced by the database and not only by application code.
5. Ledger and audit rows cannot be updated or deleted, even by application code with full DB rights.
6. The admin can set a deposit address per asset, network and mode, globally or for one user. Users resolve to the most specific address.
7. A developer can fund a user from the command line to demonstrate the product before the admin console exists (sub-project 2).

## 2. What the reference platform told us

Taken from the screenshots and the asset lists you supplied.

- **Holdings per asset.** The REAL account holds USD 40,495.6203, XRP 555, GBP 531.8028, AAPL 0.3069, BTC 0.1831 and values them at live prices: total $49,996.70. DEMO shows the same catalog, all at zero.
- **Catalog.** 168 assets of three kinds: Fiat, Crypto, Stocks. Prices are quoted in USD. Real estate is not in the list. It is an Earn product, and the reference's own balance note says the total "does not account for real estate, subscriptions, referral, signal or other balances".
- **Admin funding is not a deposit.** The REAL account holds $40k, yet the Deposits page reads "You have not made any deposits yet". So admin credits are a separate ledger type from user deposits.
- **Admin "Edit Balance"** (user detail, Balances tab): Account type (Live or Demo), amount with asset picker, the current balance of that asset, an action (Add to balance and others), and a list of the user's live assets.
- **Crypto deposit.** Token (ETH, BTC, USDT, USDC), then network (for example Erc20), then a copyable address.
- **Crypto withdrawal** is limited to Bitcoin and Ethereum (your instruction). Withdrawal shows "Available Balance", which is the unlocked part.
- **Deposit history** shows Total (USD) per row, so each ledger entry needs a USD value at the time it was posted.

Everything the screenshots show beyond this core is recorded in the parking lot (section 10) so nothing is lost.

## 3. Scope

**In scope**

- Prisma models and migration: `Asset`, `TradingAccount`, `LedgerEntry`, `Balance`, `DepositAddress`, `AuditLog`.
- Database-level guarantees: non-negative balances, append-only ledger and audit tables, partial unique indexes.
- Catalog seed: the full reference list with its current prices as seed prices.
- Domain library `src/lib/ledger/*` and `src/lib/wallets/*` (behaviour in section 5, file layout in section 6).
- Automatic creation of both accounts at sign-up, plus a backfill for existing users.
- Replacing the bodies of `getAccountBalances` and `getAccountSummary` (signatures unchanged).
- CLI `scripts/ledger-credit.ts` to fund a user as an admin.
- Tests: unit, database integration (including concurrency), one e2e.

**Out of scope (later sub-projects)**

- Any admin UI (2). The functions it will call exist here.
- Deposit notices and approval, saved payout methods, withdrawal requests and codes, bank, gift-card and buy-crypto deposit config, the Assets page (3).
- Live price feed, trades, leverage, TP/SL, Convert/Swap (4).
- Dashboard categories, activity panel, trading progress (5).
- Display in the user's own currency. All values are shown in USD in v1.
- Earn, Cold Storage, Cards, Subscriptions, Real Estate balances (7 and 8). They add ledger types and buckets later by migration.

## 4. Data model

All money columns are Postgres `numeric(38,18)` and are handled in TypeScript as `Prisma.Decimal`, never as `number`. The only `number` conversion is at the UI edge, for display.

```prisma
enum AssetKind { FIAT CRYPTO STOCK }
enum AccountMode { DEMO REAL }
enum Bucket { AVAILABLE LOCKED }
enum LedgerEntryType { DEPOSIT WITHDRAWAL ADMIN_ADJUSTMENT DEMO_RESET HOLD RELEASE }

model Asset {
  id           String    @id @default(cuid())
  symbol       String    @unique          // "BTC", "USD", "AAPL"
  name         String
  kind         AssetKind
  scale        Int                         // max decimal places accepted: crypto 8, fiat 4, stock 6
  priceUsd     Decimal   @db.Decimal(38, 18)
  priceSource  String    @default("SEED")  // SEED | MANUAL | FEED
  priceUpdatedAt DateTime @default(now())
  enabled      Boolean   @default(true)
  sortOrder    Int       @default(0)
}

model TradingAccount {
  id     String      @id @default(cuid())
  userId String
  mode   AccountMode
  user   User        @relation(fields: [userId], references: [id], onDelete: Restrict)
  createdAt DateTime @default(now())
  @@unique([userId, mode])
}

model LedgerEntry {              // append-only
  id            String   @id @default(cuid())
  accountId     String
  assetId       String
  bucket        Bucket
  amount        Decimal  @db.Decimal(38, 18)   // signed, never zero
  usdPrice      Decimal  @db.Decimal(38, 18)   // asset price at posting time
  type          LedgerEntryType
  groupId       String                          // legs of one operation share it
  idempotencyKey String?
  legIndex      Int      @default(0)
  actorId       String?                         // user who caused it; null = system
  reason        String?                         // human-readable, shown in history
  reference     String?                         // e.g. "deposit:<id>", set by later sub-projects
  createdAt     DateTime @default(now())
  @@unique([idempotencyKey, legIndex])
  @@index([accountId, createdAt(sort: Desc)])
  @@index([groupId])
}

model Balance {                  // cache, rebuildable from the ledger
  accountId String
  assetId   String
  bucket    Bucket
  amount    Decimal @db.Decimal(38, 18)        // CHECK (amount >= 0)
  @@id([accountId, assetId, bucket])
}

model DepositAddress {
  id        String      @id @default(cuid())
  assetId   String
  network   String                              // from the NETWORKS catalog in code
  mode      AccountMode
  userId    String?                             // null = global
  address   String
  enabled   Boolean     @default(true)
  updatedAt DateTime    @updatedAt
}                                                // partial unique indexes: see below

model AuditLog {                 // append-only
  id         String   @id @default(cuid())
  actorId    String?
  action     String                             // "balance.credit", "deposit_address.set", ...
  targetType String
  targetId   String
  userId     String?                            // the user affected, when there is one
  meta       Json?                              // before/after, amounts, reason
  createdAt  DateTime @default(now())
  @@index([userId, createdAt(sort: Desc)])
  @@index([actorId, createdAt(sort: Desc)])
}
```

Notes:

- The name `Account` is taken by Better Auth, so the money account is `TradingAccount`.
- A hold is a pair of entries in one group: AVAILABLE `-x` and LOCKED `+x`. Releasing is the reverse pair. Settling a withdrawal is a single LOCKED `-x`. Available balance is the sum of AVAILABLE, locked is the sum of LOCKED, and the account's value is both.
- `usdPrice` is snapshotted so the history can show "Total (USD)" and the summary can total deposits without re-pricing history.
- Real estate is not an `AssetKind`. It arrives with Earn (8).

### Database guarantees (written as raw SQL in the migration)

1. `CHECK (amount >= 0)` on `Balance`. Overdraft is rejected by Postgres.
2. Triggers raise an exception on `UPDATE` and `DELETE` of `LedgerEntry` and `AuditLog`. (`TRUNCATE` stays available for the test database only.)
3. `CHECK (amount <> 0)` on `LedgerEntry`.
4. `DepositAddress` uniqueness with two partial unique indexes: `(assetId, network, mode) WHERE userId IS NULL` and `(assetId, network, mode, userId) WHERE userId IS NOT NULL`.
5. Backfill: `INSERT` a DEMO and a REAL `TradingAccount` for every existing user.

## 5. Behaviour

### Accounts
- A Better Auth `databaseHooks.user.create.after` creates both accounts. `ensureTradingAccounts(db, userId)` is idempotent and also used by `seed-admin` and as a lazy fallback.
- New users and new accounts start at zero in both modes.

### Posting (the one write path)
`post(tx, { legs, type, actorId, reason, reference, idempotencyKey })` runs inside one DB transaction:

1. Validate: legs non-empty, amounts non-zero, decimals within the asset's `scale`, asset enabled.
2. If `idempotencyKey` is given and entries for it exist, return the original group unchanged. A concurrent duplicate that hits the unique index is caught and resolved the same way.
3. Sort legs by `(accountId, assetId, bucket)` so concurrent transactions lock in a fixed order and cannot deadlock.
4. Insert the `LedgerEntry` rows with the current `priceUsd` snapshot.
5. Upsert each `Balance` row by increment. A negative result trips the CHECK, and the error maps to `InsufficientFundsError` with the asset, bucket and requested amount.

Nothing else writes `LedgerEntry` or `Balance`.

### Admin operations (all require an ADMIN actor and run in one transaction with an `AuditLog` row)
- `adminCredit` and `adminDebit` (type `ADMIN_ADJUSTMENT`, reason required).
- `adminSet(target)`: computes the delta from the current AVAILABLE balance and posts it.
- `resetDemoAccount`: zeroes every AVAILABLE balance of a DEMO account with one `DEMO_RESET` group. It refuses a REAL account and refuses if anything is LOCKED.
- The domain checks `actor.role === "ADMIN"` itself. The server actions of sub-project 2 will also call `requireAdmin()`.

### Holds (used by sub-project 3, tested here)
`holdFunds`, `releaseHold`, `settleHold` over the AVAILABLE and LOCKED buckets, so a withdrawal request can lock funds before the admin decides.

### Reads
- `getBalances(accountId)` returns `{ asset, available, locked, valueUsd }[]`, valued at current prices.
- `getAccountBalances(userId)` (existing seam) returns `{ DEMO, REAL }` as USD totals of available plus locked.
- `getAccountSummary(userId)` (existing seam) is computed for the REAL account only: `totalDeposits` is the USD sum of `DEPOSIT` entries, `totalWithdrawals` the USD sum of `WITHDRAWAL` entries. Admin adjustments are not deposits. `totalProfits` and `totalTrades` stay 0 until sub-project 4.
- `listEntries(accountId, { limit, cursor, types? })` gives paged history for the history tables.
- `reconcile(accountId)` recomputes balances from the ledger and reports any difference from the `Balance` cache. A test asserts it is always empty.

### Deposit addresses
- `NETWORKS` catalog in code with an address-format validator per network: ERC20 and BEP20 (`0x` plus 40 hex), TRC20, BITCOIN. Allowed asset and network pairs: ETH on ERC20; BTC on BITCOIN; USDT on ERC20, TRC20, BEP20; USDC on ERC20, BEP20. More pairs are added in code later.
- `setDepositAddress` (admin only, audited) upserts a global or per-user address for an asset, network and mode, after validating the format.
- `resolveDepositAddress({ userId, mode, symbol, network })` returns the per-user address if one exists, else the global one, else nothing.
- `listDepositOptions({ userId, mode })` returns the asset and network pairs that have an enabled address. The Deposit flow (3) renders exactly this.
- **No addresses are seeded.** A placeholder real-mode address could receive real funds. The admin sets every address.

### Catalog and prices
- `prisma/seed.ts` upserts the full reference catalog from `prisma/data/assets.ts` with the prices from your lists as seed prices (`priceSource = SEED`). Scale defaults: crypto 8, fiat 4, stock 6.
- `setAssetPrice` (admin only, audited) sets a manual price. The live feed is sub-project 4 behind the same `priceSource` field.
- Tickers are copied exactly as in the reference (including legacy ones such as FB and TWTR). Renaming is a one-line data change if you want it.

### CLI
`pnpm ledger:credit --email <user> --mode REAL --asset USD --amount 1000 --reason "..."` runs `adminCredit` as the `ADMIN_EMAIL` user. It exists so the product can be demonstrated and tested before the admin console.

## 6. Module layout

```
src/lib/ledger/
  post.ts         the single write path, idempotency, errors
  admin.ts        adminCredit, adminDebit, adminSet, resetDemoAccount
  holds.ts        holdFunds, releaseHold, settleHold
  balances.ts     getBalances, valuation helpers
  history.ts      listEntries
  reconcile.ts    reconcile
  errors.ts       InsufficientFundsError, ValidationError, NotAdminError
src/lib/wallets/
  networks.ts     NETWORKS catalog and validators
  deposit-address.ts  setDepositAddress, resolveDepositAddress, listDepositOptions
src/lib/accounts.ts       ensureTradingAccounts, getAccountId
src/lib/catalog.ts        asset lookups, setAssetPrice
src/lib/audit.ts          writeAudit(tx, ...)
prisma/data/assets.ts     reference catalog
scripts/ledger-credit.ts
```

`src/lib/balances.ts` and `src/lib/summary.ts` keep their exports and delegate to the above.

## 7. Error handling

- Domain errors are typed (`InsufficientFundsError`, `ValidationError`, `NotAdminError`, `NotFoundError`) so the UI in later sub-projects can show a specific message.
- A failed `post` leaves no partial entries, balances or audit rows (single transaction).
- The seams fail soft for the header: if the balance query throws, the shell logs it and shows `$0.00` and does not crash the page.

## 8. Testing

- **Unit (Vitest):** scale and sign validation, network validators, address resolution order, price valuation, error mapping.
- **Database integration (Vitest, real Postgres):** a separate `primestone_test` database, `pnpm test:db`, run serially. Covers:
  - credit then debit gives the right balance and entries;
  - debit past zero fails and writes nothing;
  - **concurrency:** 20 parallel debits against a balance that covers 10 give exactly 10 successes and a final balance of exactly 0, never negative;
  - idempotency key replays return the original group, including two concurrent replays;
  - `UPDATE` and `DELETE` on `LedgerEntry` and `AuditLog` are rejected by the triggers;
  - hold, release and settle keep available plus locked consistent;
  - demo reset zeroes a DEMO account and refuses REAL or locked accounts;
  - `reconcile` is empty after a mixed sequence of operations;
  - a non-admin actor is rejected by every admin function;
  - the backfill is verified against the dev database's existing users (every user has two accounts after the migration).
- **E2E (Playwright):** fund a REAL account through the CLI, sign in, and see the header balance and the switcher reflect it; switching to DEMO shows `$0.00`.
- The existing 94 unit and 25 e2e tests stay green.

## 9. Decisions made on your behalf (correct me if wrong)

1. Admin credits are `ADMIN_ADJUSTMENT`, not deposits, matching the reference's empty Deposits page.
2. The header and summary values use **USD** only in v1.
3. `getAccountSummary` covers the REAL account only. Demo money is not a deposit. Trading totals join in sub-project 4.
4. Crypto deposit networks cover ETH, BTC, USDT and USDC only (as in the reference). Crypto withdrawals are BTC and ETH only (your instruction), enforced in sub-project 3.
5. Demo and real accounts follow identical ledger rules.
6. No deposit address is seeded.
7. Prices are static seed values, admin-editable, until the live feed in sub-project 4.
8. Real estate is not a ledger asset (it belongs to Earn).

## 10. Parking lot — reference observations for later sub-projects

So nothing from the screenshots is lost.

- **Deposit (3):** history table (Date, Reference, Method, Type, Amount, Total USD, Status) with search and a status filter. "Make a deposit" has four methods: Crypto, Bank transfer, Buy crypto, Gift card. Crypto uses token, network, address (step 4 is a confirmation). Bank transfer has a country selector, bank details (recipient name and address, account number, routing number, bank name) with copy buttons and a PDF download, set per country by the admin. Buy crypto offers Changelly or Paybis, token choice, the user's address and five instruction steps. Gift card asks for card type (for example Steam), claim code, PIN, amount and a slip upload. Confirmation shows current balance, minimum deposit $10, maximum $500,000, a transaction-slip upload, total value and "I have made this deposit", which creates a pending notice.
- **Withdraw (3):** methods are Crypto and Bank transfer. Crypto: asset (Bitcoin, Ethereum), address, a "Has network?" option, amount, available balance and a **withdrawal code** field. Bank: free-text bank details, amount with currency, withdrawal code. Decided: the withdrawal code is a code the admin assigns to each user (a per-user field the admin sets and the user must enter to withdraw; built in sub-projects 2 and 3).
- **Assets (3):** total balance with a hide toggle, a Crypto or Fiat percentage bar, a panel (your red box) for recent activity such as "your EURUSD trade ended with a profit of X" and other user events, and the table (asset, type, price, wallet balance with USD value, Deposit and Withdraw actions) with search and an All assets filter. Ledger `type`, `reason` and `reference` are the data source for the activity feed, together with trade results from sub-project 4.
- **Admin console (2 and 9):** tabs Users, Payments, Verifications, Withdrawals, Experts, Trades, Signals, Card Requests, Cards, Subscriptions, Copy Trading, Investments, Stakings. Users table: user, ID (copyable), currency, last login, registered, verification, status, with search and a filter. User detail tabs: Profile, Payments, Trades, Verifications, Withdrawals, Signals, Subscriptions, Copy Trading, Investments, Stakings, with a side menu of Profile, Security, Actions, Balances, Referrals. Profile includes a photo upload. "Last login" needs login tracking, which does not exist yet.
- **Trade (4):** Buy, Sell and Convert; trade type; amount with asset; leverage up to 100x; TP/SL with "Set with AI"; duration (for example 2 minutes); My trades All, Swaps, Auto with Open and Closed lists; admin can edit a trade; "Auto" trades from named bots such as CRYPTO PRO BOT. The chart is a TradingView-style widget.
- **Dashboard (5):** categories bar (Crypto, Stocks, Fiat, Real Estate), Top Assets, trading progress, signal strength, Move money, and a trades panel.

## 11. Risks

- A mistake in `post` is a money bug. The concurrency, idempotency and reconcile tests exist for that reason, and the constraints sit in the database so a bug in application code still cannot create negative balances or rewrite history.
- Seed prices go stale. Until sub-project 4 the admin owns them, and the header value is only as current as those prices.
