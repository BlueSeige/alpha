# Stages 5-10: lean combined design (Dashboard, Settings, Services, Earn, Admin v2, Hardening)

Status: written 2026-12-07 under a hard deadline of a few hours. Speed over polish. Tests are deferred to the end of the program; each batch in the plan lists the tests to add then. Umbrella: `2026-12-06-trading-platform-master-design.md`. Where this file is silent, the earlier specs (ledger, admin v1, deposit/withdraw, markets/trade, simulation mode) and `.superpowers/sdd/2026-12-07-markets-trade/conventions.md` bind. Revision 2 adds the owner's reference screenshots (§0.1). Where the screenshots contradict the master design's scope line, the screenshots win.

## 0. Rules for every product

- **Money moves only through the ledger.** Every balance change is a `post(tx, ...)` call (`src/lib/ledger/post.ts`). It runs inside one `db.$transaction` together with the product row, the notification and the audit row.
  - Idempotency keys are deterministic: `<product>:<rowId>:<step>`.
  - Creates take a user-supplied request key, checked by `requireKey` (`src/lib/transfers/request.ts`). A `findReplay` refuses another user's key. Copy the pattern in `src/lib/trades/open.ts`.
  - State transitions use the atomic claim: `updateMany({ where: { id, status: <from> } })`. A `count === 0` result throws a `ValidationError`.
- **No new Bucket values.** Every locked amount moves `AVAILABLE → LOCKED` in its own asset, the same way a trade stake does. Locked amounts include earn principals, copy allocations, real-estate investments and cold storage. The product row or the ledger entry type says why the money is locked.
  - Ruling: `getBalances` (`src/lib/ledger/balances.ts`) assigns every non-AVAILABLE row to "locked", so a third bucket would corrupt totals. `reconcile` and `resetDemoAccount` also assume two buckets.
- **Admin domain functions** call `assertAdmin(db, actorId)` first (`src/lib/ledger/guard.ts`), then validate, then call `writeAudit` (`src/lib/audit.ts`) in the same transaction.
  - Server actions wrap them in `runAdminAction` or `runUserAction` (`src/lib/user-action.ts`).
  - The user id comes from the session and the mode from `getAccountMode()`. Neither is ever taken from a form field.
- **Pages.** Every `/manage/**` and `/view/**` page calls `requireAdmin()`, `loadDetail` or `loadViewSubject` itself (the page-guards test checks this). User pages call `requireUser()`.
- **Platform-set returns gating (ruling).** This applies the standing rule that admin-set P&L is DEMO-only unless Simulation mode is on.
  - Products whose return or "strength" is set by the platform are: Stake, Mining, Real Estate, Copy trading and Signal plans.
  - They are allowed on a DEMO account always.
  - On a REAL account they are allowed only while `isSimulation()` is true. Otherwise they are refused with `This product is only available on demo accounts`.
  - The helper is `assertPlatformProductAllowed(mode)` in `src/lib/earn/rules.ts`.
  - Cold Storage, Cards, Connect wallet, Subscribe, Referrals and Stocks have no platform-set return and work on both accounts.
- **Labels.** Platform-set numbers always carry a muted caption. The constants live in browser-safe `src/lib/earn/labels.ts`:

  | What | Caption |
  |---|---|
  | Rates and ROI | `Fixed return set by the platform. Simulated: no real investment backs it.` |
  | Expert and signal statistics | `Statistics entered by the platform for demonstration. Simulated.` |
  | Cards | `Display only. This card cannot make payments.` |
  | Stocks | `Indicative price. Simulated holding: no real shares are bought.` |

  The Simulation-mode footer notice policy is unchanged.
- **Gating never touches the user's own money.** No plan, KYC state, signal strength or product blocks any of the following: deposits, withdrawals, closing a trade, releasing cold storage, or receiving a matured position.
  - The standing rulings also hold: no fee letters, no admin withdrawal codes, no admin password display or setting, no ledger edits or deletes, no gift cards, no saved payout methods.
- **Migrations are hand-written.** Never run `prisma migrate dev`. Apply with `prisma migrate deploy`, then run `prisma generate`.
  - New values on an existing enum go in their own migration, because Postgres cannot use a new enum value in the transaction that adds it. All of them are added once, in B5.

### 0.1 Reference screenshots (layout only)

The files are `.superpowers/reference/81.png` to `98.png` (gitignored).

| Image | Screen | Our route |
|---|---|---|
| 81 | Dashboard and shell (header globe button, balance pill, bell, avatar, floating chat button) | `/dashboard` |
| 82 | Cold Storage | `/services/cold-storage` |
| 83-84 | Signals | `/services/signals` |
| 85 | Cards panel | `/services/cards` |
| 86-87 | Investing: Stocks tab and the "Select a stock" drawer | `/earn/investing` |
| 88-89 | Copy trading: experts and the expert drawer | `/earn/copy-trading` |
| 90 | Mining pools | `/earn/mining` |
| 91-93 | Real Estate: projects and the project drawer | `/earn/real-estate` (also the Real Estate tab of `/earn/investing`) |
| 94-95 | Stake pools | `/earn/stake` |
| 96 | Referral program panel | `/earn/referrals` |
| 97-98 | Settings menu with its Admin section | `/settings` |

Rulings for using the screenshots:
1. **They are layout references only.** Use our brand and our own seeded content. Do not reuse the reference company's names, logos, expert names or photos, project names or descriptions, signal names, referral copy or amounts.
   - Seed content is generic placeholders, for example "Expert Alpha", "Harbor Logistics Park", "Signal Basic".
   - Images are gradient or initial placeholders. There is no remote-image or stock-photo dependency.
2. **Admin "Add" and "Edit" buttons.** Admin configuration stays in `/manage`. On user pages an admin sees a small `Edit` or `Add` link that deep-links to the matching `/manage` page. Nothing is edited inline.
3. **Cards are masked display only, forever.** The screenshot shows the first six digits; we show `•••• •••• •••• 1234`, `EXPIRY **/**` and `CVV ***`. No card number or CVV exists anywhere.
4. **Drawers.**
   - In-page detail drawers use the existing `Sheet` (`src/components/ui/sheet.tsx`, used by `mobile-nav.tsx`). These are: Select a stock, expert View, real-estate project View and card View details.
   - Screens that the reference opens as a drawer from the sidebar stay routes rendered as a right-panel-styled page, so they are deep-linkable. These are Settings, Referrals and Cards. Ruling: no sidebar change.
5. **Settings menu (97-98) maps to stage 6.**
   - "Levels" is the admin plan configuration.
   - "Subscribe" is the plans page (Starter and Prime, stage 7).
6. **Signals.** See §4. A signal plan is bought from the account's USD balance; the "Signal Balance" card shows that balance.
7. **Investing > Stocks.** See §5. Stocks are bought and sold at the catalog's indicative price through the ledger.

## 1. New ledger entry types (one migration, B5)

| Type | Legs | Used by |
|---|---|---|
| `SUBSCRIPTION` | REAL `USD AVAILABLE −price` | Subscribe |
| `REFERRAL_COMMISSION` | referrer REAL `USD AVAILABLE +amount` | Referral claim |
| `SIGNAL_PURCHASE` | active account `USD AVAILABLE −price` | Signals |
| `VAULT_LOCK` | `X AVAILABLE −a`, `X LOCKED +a` | Cold Storage add |
| `VAULT_UNLOCK` | `X LOCKED −a`, `X AVAILABLE +a` | Cold Storage remove |
| `EARN_OPEN` | `X AVAILABLE −p`, `X LOCKED +p` | Stake, Mining, Real Estate, Copy |
| `EARN_CLOSE` | `X LOCKED −p`, `X AVAILABLE +payout` (leg omitted when payout is 0) | maturity, stop copying, admin early close |

- Stocks reuse the existing `SWAP` type and the `Swap` row: USD to stock asset, or stock asset to USD.
- The same migration adds `PRIME` to the `Plan` enum.
- Activity labels go in `activityLabel` and `VISIBLE` (`src/lib/assets/view.ts`). Each label applies to the AVAILABLE leg; LOCKED legs are hidden.

  | Type | Label |
  |---|---|
  | `SUBSCRIPTION` | Subscription |
  | `REFERRAL_COMMISSION` | Referral reward |
  | `SIGNAL_PURCHASE` | Signal purchase |
  | `VAULT_LOCK` | Moved to cold storage |
  | `VAULT_UNLOCK` | Moved from cold storage |
  | `EARN_OPEN` | Earn subscription |
  | `EARN_CLOSE` | Earn payout |

## 2. Sub-project 5: Dashboard (image 81)

**Routes:** `/dashboard`, and the read-only view-as copy `/view/[userId]/dashboard` (REAL mode).

**Layout.** Left column:
- **Total Balance.** A hide-eye toggle that is client-only and stored in localStorage as `ps_hide_balance`. It also blurs portfolio values on Investing, Real Estate and Mining.
- **Move money** (existing `MoveMoneyMenu`) plus two icon buttons: wallet goes to `/assets`, receipt goes to `/trade`.
- **Top Assets**, the 5 largest holdings. Each row shows an initial-circle icon, name, ticker, USD value and amount, plus a "View all assets" link.

Right column:
- **Categories.** A stacked bar plus legend: Crypto, Stocks, Fiat, Real Estate, with whole percentages.
- **Trading progress.** The win rate of the active account's closed trades as a % bar (0 when there are none).
- **Signal strength.** A 15-segment bar showing the strength of the user's active signal plan (0 % when none).

Below:
- A **Buy / Sell / Convert ticket card** reusing `TradeTicket` (`src/components/trade/trade-ticket.tsx`) and `ConvertForm` (`src/components/trade/convert-form.tsx`), with `getTicketData` and the same `lockedReason` logic as the Trade page.
- The last 5 activity rows.

**Header (all pages, image 81).** A globe icon button before the balance pill links to `/settings/account`.

**Data.** `loadDashboard(db, userId, mode, now?)` in `src/lib/dashboard/load.ts`.
- It builds on `getBalances` (STOCK holdings count as Stocks), a `Trade` aggregate and `loadAssetsView(...).activity`.
- Real Estate value is the sum of ACTIVE `REAL_ESTATE` positions' principal. It is subtracted from Fiat so nothing is counted twice. B8b wires this; until then it is 0.
- Signal strength is wired in B7b.

**Account summary (profile popover).** `loadAccountSummary` (`src/lib/summary.ts`) fills `totalTrades` (count of REAL trades) and `totalProfits` (sum of closed REAL `Trade.pnl`). From B8a it also adds closed REAL earn `pnl`.

## 3. Sub-project 6: Settings and Profile (images 97, 98)

### Routes
- `/settings` is the menu, rendered as a right-panel-style list:
  - A user header with the verified badge.
  - **Payments** ("Deposit and Withdraw", linking to `/deposit`).
  - **Profile:** Verification → `/settings/verification`, Personal → `/settings/personal`, Security ("Email, password and 2FA") → `/settings/security`.
  - **Setup:** Account ("Language, currency and account") → `/settings/account`.
  - **Admin** (only when `isAdmin`), linking into the console:

    | Menu item | Goes to |
    |---|---|
    | General | `/manage/users` |
    | Deposit | `/manage/wallets` |
    | Withdrawal | `/manage/withdrawals` |
    | Copy Experts | `/manage/earn?kind=COPY` |
    | Mining | `/manage/earn?kind=MINING` |
    | Referrals | `/manage/services/plans#referrals` |
    | Cards | `/manage/services/cards` |
    | Levels | `/manage/services/plans` |

    Ruling: the reference's "Add crypto", "Interface" and "Developer" items are not built (no asset-catalog editor, no theming screen, no API keys).
- Sub-pages have a back link to `/settings`.
- `/login/two-factor` is public, under the existing `/login` public prefix.

### Personal
- Editable: first name, last name, phone and country. They use the sign-up validators (`serverFieldValidators` in `src/lib/validation/auth.ts`).
- Read-only: email, currency and referral code.
- `updateOwnProfile(db, { userId, firstName, lastName, country, phone })` also updates `name` and writes audit `user.self_update`.

### Security
- **Email** is read-only. Changes stay an admin action.
- **Password change** is client-side: `authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true })`.

### 2FA
This uses the Better Auth `twoFactor` plugin, which ships with `better-auth@1.7.29` and is imported from `better-auth/plugins`.

**Wiring.**
- **Server:** add `twoFactor({ issuer: brand.name })` before `nextCookies()`, which must stay last.
- **Client:** add `twoFactorClient({ onTwoFactorRedirect })`, which sends the user to `/login/two-factor`.

**Enable.**
1. The user enters their password.
2. `authClient.twoFactor.enable` returns a `totpURI` and backup codes.
3. The page shows the setup key and the URI as text. Ruling: no QR library.
4. The backup codes are shown once.
5. A 6-digit code confirms the setup through `verifyTotp`.

**Disable.** The user enters their password, then `authClient.twoFactor.disable` runs.

**Login.**
- `login-form.tsx` must not call `router.push(next)` when `data.twoFactorRedirect` is true.
- `/login/two-factor` accepts either a TOTP or a backup code.
- Ruling: there is no admin 2FA reset.

**Schema.** These follow the plugin schema:
- `User.twoFactorEnabled Boolean? @default(false)`.
- Model `TwoFactor` with:
  - `id`, `secret`, `backupCodes`;
  - `userId` (FK, cascade);
  - `verified Boolean? @default(true)`;
  - `failedVerificationCount Int? @default(0)`;
  - `lockedUntil DateTime?`;
  - indexes on `secret` and `userId`;
  - `@@map("twoFactor")`.

### Verification (KYC)

**Page.** It shows the status (Unverified, Pending, Verified, or the last rejection reason) and an upload form:
- document type (Passport, ID card, Driving licence);
- front;
- back (not needed for a passport);
- selfie.

**Files.**
- Files are checked with `checkProof` (`src/lib/transfers/proof.ts`).
- Ruling: the files together may be at most 4 MB (`MAX_PROOF_BYTES`), because Vercel caps a request at 4.5 MB.
- The missing-file check runs before `checkProof`, so its "payment proof" wording never shows.

**Schema.**
- Enums: `KycStatus (PENDING, APPROVED, REJECTED)`, `KycDocType (PASSPORT, ID_CARD, DRIVING_LICENCE)`, `KycSide (FRONT, BACK, SELFIE)`.
- `KycSubmission`:
  - columns `id`, `userId`, `docType`, `status`, `rejectReason?`, `decidedBy?`, `decidedAt?`, `createdAt`;
  - a partial unique index allowing one PENDING submission per user;
  - a CHECK that REJECTED rows have a reason.
- `KycDocument`:
  - columns `id`, `submissionId` (FK, cascade), `side`, `name`, `contentType`, `size`, `data Bytes`;
  - unique on `(submissionId, side)`;
  - a CHECK on the 5 MB size cap.

**Submit.** `submitKyc` creates the submission and sets `verificationStatus = PENDING`, with audit `kyc.submit`.

**Admin decisions.**
- `approveKyc`: claim the submission, set the user to VERIFIED, send the notification "Identity verified", audit `kyc.approve`.
- `rejectKyc`: claim the submission, set the user to UNVERIFIED, send the notification "Identity verification declined: <reason>", audit `kyc.reject`.

**Documents.** They are served by `GET /api/kyc/[submissionId]/[side]` to the owner or an admin. Copy the transfer proof route.

**Admin page.** `/manage/kyc`, with a "KYC" tab showing the pending count.

### Account
- **Language:** `User.language` defaults to `"en"`. English is the only option (stored only, no i18n).
- **Currency:** USD, read-only.
- **Account:** the account type (Standard or Admin), member since, and the current plan with a link to Subscribe.
- **Preferences:**
  - `User.popupNotices` (default true). When false, the shell skips `nextPopup`.
  - `User.marketingEmails` (default false). Stored only.
- Saved by `updatePreferences(db, { userId, language, popupNotices, marketingEmails })`.

## 4. Sub-project 7: Services

### Subscribe and Levels (plans)

**Plans.** The `Plan` enum is `STARTER` or `PRIME`. The `SubscriptionPlan` table has `plan @id`, `name`, `priceUsd`, `durationDays`, `features String[]`, `enabled` and `updatedAt`.
- It is seeded with Starter (free) and Prime (49.00 USD for 30 days).
- Admin edits them on `/manage/services/plans` ("Levels") with `updatePlan`, audit `plan.update`.

**What Prime unlocks.** Only following copy-trading experts. Nothing else is gated.

**Buying.**
- `/services/subscribe` shows the plan cards, the current plan and its end date.
- `subscribe(db, { userId, plan, idempotencyKey, now? })` is paid from the **REAL** account's USD AVAILABLE. Ruling: a plan belongs to the person, not to an account.
- It runs in one transaction:
  1. Take the advisory lock `plan:<userId>`.
  2. Create an append-only `Subscription` row (`reference` `SUB-…`, `startsAt`, `endsAt`).
  3. Post `SUBSCRIPTION` with key `subscription:<id>`.
  4. Update the user's `plan` and `planExpiresAt`. A renewal extends the current end date.
  5. Accrue the referral commission (see Referrals).
  6. Notify the user ("Prime activated until <date>").
  7. Write audit `subscription.purchase`.

**Expiry is checked on read.** `effectivePlan` (`src/lib/plans/rules.ts`) returns STARTER once `planExpiresAt <= now`.
- `toSessionUser` applies it.
- `planExpiresAt` is a Better Auth additional field with `input: false`.
- The server-side gate is `assertPlan(db, userId, "PRIME")`.

### Referrals (image 96)

**Schema.**
- `User.referralCode` is unique: 8 characters A-Z0-9, created when first needed by `ensureReferralCode`.
- `User.referredById` is an FK to `user`, set null on delete.
- `ReferralCommission` rows: `id`, `referrerId`, `refereeId`, `subscriptionId` unique, `ratePct`, `amountUsd`, `createdAt`, `claimId?`.
- `ReferralClaim` rows: `id`, `userId`, `amountUsd`, `createdAt`. Append-only.
- `PlatformSetting` rows: `key @id`, `value`, `updatedAt`, `updatedBy`. It is seeded with `referral.commissionPct = "10"`.

**Attribution.**
- The `user.create.after` hook resolves the stored `referredByCode` to `referredById`, case-insensitively. An unknown code is ignored.
- `/register?ref=CODE` pre-fills the referral field.

**Commission (ruling: paid only out of real revenue).**
- When a referred user buys a plan, a `ReferralCommission` row of `floor(price × pct / 100, 2)` accrues in the same transaction. Level 1 only.
- This is the "referral balance". No ledger posting happens yet.

**Claim.** `claimReferralRewards(db, { userId })`:
1. Lock the unclaimed rows with `FOR UPDATE`.
2. Create a `ReferralClaim`.
3. Stamp the rows with its `claimId`.
4. Post `REFERRAL_COMMISSION` to the referrer's REAL USD AVAILABLE with key `referral-claim:<claimId>`.

A balance of 0 is refused with `Nothing to claim`.

**Page `/earn/referrals` (panel layout).**
- Our own program text.
- The referral balance with a **CLAIM** button.
- The code with a **COPY** button (`src/components/transfers/copy-field.tsx`) and the share link.
- Statistics: friends invited and rewards claimed.
- The referrals list with search: masked name, joined date, plan, and how many people they referred (level 2 count).
- The empty state "No referrals yet".

**Admin.** The commission % is set on `/manage/services/plans` with `setReferralRate` (0-50), audit `referral.rate_set`.

### Signals (images 83, 84)

**Schema.**
- `SignalPlan`:
  - columns `id`, `name`, `description`, `priceUsd`, `durationDays`, `enabled`, `sortOrder`;
  - `strength Int` with CHECK 0-100 (admin-entered and labelled).
- `SignalPurchase` (append-only):
  - columns `id`, `reference` `SIG-…`, `userId`, `accountId`, `planId`, `priceUsd`, `strength` (snapshot), `startsAt`, `endsAt`;
  - `idempotencyKey` unique.
- `TradeIdea`:
  - columns `id`, `planId`, `instrumentId`, `direction`, `leverage`, `durationSeconds`, `takeProfit?`, `stopLoss?`, `note`, `status ACTIVE|CLOSED`, `publishedBy`, `publishedAt`, `expiresAt`, `closedAt?`.

**Signal Balance ruling (simplest honest design).** The purchase debits the active account's USD AVAILABLE directly (`SIGNAL_PURCHASE`).
- The "Signal Balance" card shows that available USD. Its **Deposit** button links to `/deposit`.
- Rejected alternative: moving money into a separate signal wallet. It needs a new bucket or asset, and money parked where it cannot be withdrawn is a pattern we avoid.

**Gating.** `assertPlatformProductAllowed(mode)` applies.

**Page tabs.**
- **Signals:** plan cards with name, Signal price, Signal strength % with tick bars, Amount (USD, fixed to the price, read-only), Current balance (available USD) and a **Purchase** button.
- **Your history:** purchases.
- **How it works:** static copy.

**Header cards.**
- Signal Balance, with Deposit.
- Signal strength as a 15-segment bar, plus "Your active signal is: <plan name | –>". The active plan is the newest purchase on this account with `endsAt > now`.

**Purchase effect.**
- A buyer with an active purchase sees the plan's ACTIVE trade ideas (symbol, direction, leverage, duration, TP/SL, note).
- A stake box and **Trade this idea** call the existing `openTrade` with the idea's parameters, through `followIdea(db, feed, { userId, mode, ideaId, stake, idempotencyKey })`.
- If the price has already passed a TP/SL, the user gets `openTrade`'s own message.
- Ruling: strength is a label. It never changes fills, results, or any other permission.

**Admin `/manage/services/signals`.**
- Plans: create, edit, enable, with audit `signal_plan.save`.
- Trade ideas: publish and close, with audit `trade_idea.publish` and `trade_idea.close`.
- There are no notification fan-outs.

### Connect wallet

**Watch-only.** The `ConnectedWallet` table has `id`, `userId`, `label`, `network`, `address` and `createdAt`, unique on `(userId, network, address)`.
- At most 5 per user.
- The address is checked with `NETWORKS[network].validate` (`src/lib/wallets/networks.ts`).

**Safety ruling.** The page never asks for a recovery phrase, private key or signature, and it says so on the page.

**Admin.** The list is read-only on `/manage/users/[id]/wallets`.

### Cold Storage (image 82)

**Page tabs.**
- **Assets:**
  - the "Cold Storage Value" total;
  - a "Your assets" table with **Add asset** (asset and amount);
  - columns Asset, Current Price, In Wallet (the vault amount) and Current Value;
  - a **Move to wallet** row action (amount);
  - the empty state "No cold storage assets found".
- **How it works:** static copy.

**Ruling: no lock term and no separate table.**
- The vault amount per account and asset is derived from the ledger: the sum of LOCKED-leg amounts of types `VAULT_LOCK` and `VAULT_UNLOCK`.
- `addToVault(db, { userId, mode, symbol, amount, idempotencyKey })` posts `VAULT_LOCK` with key `vault:<idempotencyKey>`.
- `removeFromVault(db, { userId, mode, symbol, amount, idempotencyKey })`:
  - takes the advisory lock `vault:<accountId>`;
  - checks the amount against the derived vault total (`More than you hold in cold storage`);
  - posts `VAULT_UNLOCK`.
- It works on both accounts.
- Cold-stored funds cannot be withdrawn or traded until they are moved back.

### Cards (image 85)

**Schema.**
- Enum `CardStatus (REQUESTED, ACTIVE, FROZEN, DECLINED, CANCELLED)`.
- `Card` columns: `id`, `userId`, `holderName`, `status`, `last4?`, `expMonth?`, `expYear?`, `declineReason?`, `requestedAt`, `decidedBy?`, `decidedAt?`, `updatedAt`.
- A partial unique index allows one card per user in REQUESTED, ACTIVE or FROZEN.

**Request.** Only a VERIFIED user can request a card (`Verify your identity before requesting a card`).

**Page (panel layout).**
- The card face: "Regular card", a status badge, `•••• •••• •••• <last4>`, `EXPIRY **/**`, `CVV ***`, and a generic network dot.
- **Card balance** is always `$0`.
- **Add funds** is disabled, with the caption "Card funding is not available: display-only card".
- **View details** opens a `Sheet` with the holder, expiry `MM/YY`, status and requested date.
- **Settings** opens a `Sheet` with Freeze/Unfreeze and Cancel.
- **Transactions** shows "No transactions yet".
- A user without a card sees **Request a card**.

**Approval.** `last4` is generated with `crypto.randomInt` and the expiry is set three years ahead. No number or CVV is generated. There is no fee and no ledger posting.

**Admin `/manage/services/cards`.** Approve, Decline (reason) and Freeze/Unfreeze (reason).
- Every admin action sends a notification.
- Audit actions: `card.approve`, `card.decline`, `card.freeze`, `card.unfreeze`.

## 5. Sub-project 8: Earn

### Investing (images 86, 87)

`/earn/investing` has two tabs, **Stocks** and **Real Estate**. The Real Estate tab renders the same project list as `/earn/real-estate`.

**Stocks ruling.**
- The tab uses the existing catalog STOCK assets (`prisma/data/assets.ts`, for example `AAPL`), which are not tradable on the Trade page.
- Holdings are bought and sold at `Asset.priceUsd`, the indicative catalog price. The trade goes through the ledger as a `SWAP` with a `Swap` row (USD to the stock, or the stock to USD), at the asset's scale.
- The functions are `buyStock` and `sellStock` in `src/lib/investing/stocks.ts`. Minimum $1, available balance only, `assertCanTrade` applies.
- Both accounts are allowed, because the price only moves if an admin sets it.
- The admin can set a stock price only in Simulation mode, through a "Stocks" section on `/manage/prices`. This uses `setStockPrice(db, { actorId, symbol, price, reason })`: `assertAdmin` → `assertSimulation` → the existing `setAssetPrice` path, plus audit `asset.price_set`.

**Stocks screen.**
- Portfolio value (the stock holdings in USD).
- "Positions N" and a **Buy stocks** button.
- A table with Stock, Current Price / ticker, 24h change (from the linked STOCK instrument's `change24h`, or `—`) and In your portfolio (quantity and USD), with a Sell action per row.
- **Buy stocks** opens the "Select a stock" `Sheet`: a search box and a list showing name, price and holding. Picking a stock shows a USD amount input and **Buy**.

### Engine (Stake, Mining, Real Estate, Copy)

**Enums.** `EarnKind (STAKE, MINING, REAL_ESTATE, COPY)`, `EarnCycle (DAILY, WEEKLY, MONTHLY)`, `EarnPositionStatus (ACTIVE, CLOSED)`. The master design's "term plans" kind is replaced by Stocks, per the screenshots.

**`EarnProduct`.**

| Field(s) | Applies to | Notes |
|---|---|---|
| `id`, `kind`, `name`, `description` | all | |
| `assetId` | all | STAKE and MINING: any enabled crypto. REAL_ESTATE and COPY: USD. |
| `roiPct` | all | Total return over the term. CHECK 0-1000. |
| `termDays` | all except COPY | Null for COPY. |
| `cycle` | all | Display label. |
| `minAmount`, `maxAmount?` | all | |
| `enabled`, `sortOrder` | all | |
| `hashrateGhsPerUnit?` | MINING | Display only. |
| `strategy?`, `location?` | REAL_ESTATE | `strategy` is e.g. "Fixed income". |
| `profile Json?` | COPY | `handle`, `followers`, `winRatePct`, `profitSharePct`, `wins`, `losses`, `trades`. |
| `createdAt`, `updatedAt` | all | |

**`EarnPosition`.** `id`, `reference` `ERN-…`, `productId`, `kind`, `userId`, `accountId`, `assetId`, `principal`, the snapshots `roiPct`, `termDays` and `profitSharePct`, `startedAt`, `maturesAt?`, `status`, `closedAt?`, `closedBy?`, `payout?`, `pnl?`, `idempotencyKey` unique.

**`CopyResult`** (append-only): `id`, `productId`, `percent` (CHECK > −100 and ≤ 100), `reason`, `actorId`, `createdAt`. These are shown as the expert's "Trades".

**Open.** `openPosition(db, { userId, mode, productId, amount, idempotencyKey, now? })`:
- calls `assertPlatformProductAllowed(mode)`;
- checks that the product is enabled and the amount is within min/max at the asset's scale;
- for COPY, also calls `assertPlan(PRIME)`;
- posts `EARN_OPEN` with key `earn:<id>:open`.

**Mature (STAKE, MINING, REAL_ESTATE).**
- Yield is `floor(principal × roiPct / 100, scale)`. Payout is principal + yield.
- `settleMatured(db, { userId?, limit, now })` claims each matured position and posts `EARN_CLOSE` with key `earn:<id>:close`. It notifies "Your <product> position matured" with `createdBy: "system"`.
- It runs when needed: `settleEarnLazily(db, userId)` is called on every `/earn/*` page and the dashboard. It also runs from the existing cron route `src/app/api/cron/settle-trades/route.ts`.
- Pages show the accrued amount so far, pro rata by time, for display only.
- Users cannot exit early.

**Copy.**
- The running result is `principal × Σ(percent of results created after startedAt) / 100`, rounded down to cents and clamped at −principal.
- **Cancel**, or stop copying (`stopCopy`), pays `principal + result − max(0, result) × profitSharePct / 100` through `EARN_CLOSE`. The platform keeps the profit share.

**Admin early close.** `closePositionEarly(db, { actorId, positionId, reason })` pays back the principal only, with a notification and audit `earn.close_early`. It is needed because `resetDemoAccount` refuses while anything is LOCKED.

### Screens

| Page | Images | Content |
|---|---|---|
| Stake | 94, 95 | Cards: Total, Active and Closed stakings. Tabs: Pools, Your history, How it works. Pool cards: asset icon (initial circle), name and ticker, Minimum, Maximum, Cycle, ROI and term, and a **Stake** button opening an amount dialog. |
| Mining | 90 | Your total minings (USD value of active principal) with **Calculate ROI** (a client-side dialog: amount × ROI). Cycle, Total hashrate (Σ principal × `hashrateGhsPerUnit`), Active and Closed minings. Tabs: Pools, Your history, How it works. Pool cards: "<ASSET> POOL", name, ROI %, minimum, maximum, **Choose this pool**. |
| Real Estate | 91-93 | Total portfolio value and **Withdraw** (links to `/withdraw`). Tabs: Open (enabled projects), Closed (disabled ones), Your investments, How it works. Project cards: gradient placeholder image, title, description, Minimum, ROI, Strategy, **View project** and **Invest now**. View opens a `Sheet` with the placeholder image, Overview (location, term, cycle, min/max, ROI), and tabs This project and Documents ("No documents"). |
| Copy trading | 88, 89 | Tabs: Top experts (with search), Copying, How it works. Expert cards: initial avatar, name, handle, followers, Win rate, Profit share, Wins, Losses, Trades, Min. startup, **View**, and **Copy** (or **Cancel** when copying). View opens a `Sheet` with the tabs Stats and Trades (the CopyResult list) and the minimum-amount notice. |

On every page, an admin sees `Add`/`Edit` links to `/manage/earn?kind=…`.

**Admin.** `/manage/earn` (product create, edit and enable per kind, copy results) and `/manage/earn/positions`.

## 6. Sub-project 9: Admin v2

- Product configuration screens ship with each product.
- **`/manage/analytics`** (`loadAnalytics`) shows stat tiles:
  - users, and new users in the last 7 days;
  - verified users and pending KYC;
  - REAL deposits and withdrawals;
  - open trades;
  - active earn principal by kind;
  - Prime subscribers and active cards;
  - signal purchases;
  - cold-storage USD.
- **Live chat.** The floating chat button in image 81 is the provider widget. `ChatSlot` loads Crisp or Tawk.to with `next/script` when `NEXT_PUBLIC_CHAT_PROVIDER` and `NEXT_PUBLIC_CHAT_ID` are set; otherwise it renders nothing. Ruling: no dummy chat button. It is not loaded in `/manage` or `/view`.
- **View-as** gains `/view/[userId]/earn`, showing positions, cold storage, card, plan, signal purchases and stocks.
- **Manage tabs** (final order): Users, Payments, Withdrawals, Trades, KYC, Services, Earn, Wallets, Bank details, Prices (simulation), Analytics, Audit.

## 7. Sub-project 10: Hardening (lean)

- **Rate limits.**
  - Better Auth `rateLimit` with database storage (model `RateLimit`, `@@map("rateLimit")`). Custom rules for `/sign-in/email` and `/two-factor/*` allow 3 requests per 10 s, in production only.
  - Server actions: `assertRateLimit(db, key, max, windowSeconds)` (`src/lib/rate-limit.ts`, `ActionRateLimit` table) runs in `runUserAction` at 60 per minute per user.
- **Admin 2FA enforcement.** When `ADMIN_REQUIRE_2FA=true`, `requireAdmin()` redirects an admin without 2FA to `/settings/security?required=1`. It is off by default.
- **Security headers** in `next.config.ts`: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **Deployment.**
  - `vercel.json` cron becomes `0 3 * * *`, per the final markets review ruling. The file still says every minute.
  - Add `GET /api/health` and make it a public path.
  - Update the README and `.env.example`.
- **PWA (ruling).** No service worker.
- **Tests.** The deferred backlog listed per batch in the plan is the program's final step.
