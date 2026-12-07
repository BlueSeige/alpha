# Deposit, Withdraw and Assets: design

Sub-project 3 of the Primestone Capitals build. It builds on the ledger and wallets core (sub-project 1) and the admin console (sub-project 2).

## Goal

A user can deposit and withdraw real-account funds through flows that follow the reference platform, an admin processes both in queues, and the Assets page shows holdings and recent activity. Everything is backed by the real ledger: no fabricated rows, balances or results.

## Where this fits

- Uses: `holdFunds`, `releaseHold`, `settleHold` (`src/lib/ledger/holds.ts`), `post`/`runInTx`, `resolveDepositAddress`, `NETWORKS`/`ASSET_NETWORKS`, `assertCanWithdraw`, `runAdminAction`, `sendNotification`, `writeAudit`, the page-guard test, `RestrictionBanner`.
- Replaces the ComingSoon placeholders at `/deposit`, `/withdraw` and `/assets`, and the Move money entry on the dashboard.
- Adds the Payments and Withdrawals admin queues deferred from sub-project 2.

## Decisions (agreed with the user)

1. Follow the reference screens and flow, except the rulings below.
2. One `Transfer` table for both directions (approach A). Deposit and withdrawal share one status flow.
3. Deposits and withdrawals work on the REAL account only. In DEMO the buttons are disabled with "Switch to your real account".
4. USD is the display currency. Fiat holdings can exist in any of the 11 catalog fiat assets; every total, limit and header figure is shown in USD.
5. The bank-withdrawal dialog has a currency picker listing the enabled FIAT assets.
6. The payment proof is a file upload ("Click here to upload payment proof"), as in the reference, and is required to submit a deposit.
7. In the deposit dialog, Continue stays disabled until the user has copied the place to send the money to (see "Copy gate").
8. Limits: deposit $10 minimum and $500,000 maximum, withdrawal $10 minimum, both measured as USD value. No fees. Constants live in one file.

## Out of scope (rulings)

- Gift-card deposits: gift card codes are unrecoverable once spent and a common fraud payment route.
- Withdrawal code: no admin-controlled code. A user-set code may be added later.
- Saved payout methods: every withdrawal enters the destination again, as in the reference.
- Integration with Changelly or Paybis: "Buy crypto" shows their steps and the user's deposit address only.
- User cancelling a pending withdrawal, fees, automatic chain detection, STOCK assets on the Assets page (sub-project 4).
- Trade, profit-and-loss and mining rows in recent activity: they appear when sub-projects 4 and 8 post them.

## Data

### `Transfer`

| Field | Notes |
|---|---|
| id | cuid |
| userId | owner, from the session |
| kind | `DEPOSIT` or `WITHDRAWAL` |
| method | `CRYPTO`, `BANK`, `BUY_CRYPTO` |
| provider | `CHANGELLY` or `PAYBIS`, only for `BUY_CRYPTO` |
| assetId | the asset moved (a crypto asset, or a fiat asset for bank) |
| network | crypto network code, null for bank |
| address | deposit: the address shown to the user (snapshot). withdrawal: the user's destination |
| bankCountry | bank deposits only |
| bankDetails | bank withdrawals only, free text, length limited |
| proof | the uploaded payment proof (deposits), stored in the `TransferProof` table (below). Required for deposits, absent for withdrawals |
| reference | short human code shown in the Reference column, unique |
| amount | what the user stated, `numeric(38,18)` |
| creditedAmount | deposits: what the admin actually credited, null until decided |
| usdValue | USD value at the time of the latest event (request, then decision) |
| status | `PENDING`, `COMPLETED`, `DECLINED` |
| declineReason | required when declined |
| decidedBy, decidedAt | the admin and time |
| idempotencyKey | unique per request, makes a double click harmless |
| createdAt | |

Status only moves PENDING to COMPLETED or DECLINED. A decided transfer cannot be decided again. Indexes: `(userId, createdAt)`, `(kind, status, createdAt)`.

### `BankDetail`

`id`, `country`, `recipientName`, `recipientAddress`, `accountNumber`, `routingNumber`, `bankName`, `enabled`. The deposit dialog lists countries that have an enabled entry. The admin manages them; the platform ships none, so a fresh install shows "Bank transfer is not available yet".

## Money flows

### Deposit
1. The user picks a method and sees admin-set details: the resolved address for crypto and buy-crypto (per-user override, then global), bank details for bank.
2. They enter the amount (in the asset for crypto, in USD for bank) and upload the payment proof, then press "I have made this deposit". The confirmation step shows the current balance of the asset, the minimum and maximum, and the total deposit value in USD, as in the reference. A PENDING transfer is created, `usdValue` from `priceUsd`, limits checked. Nothing is credited.
3. Admin confirm: enters the amount actually received (prefilled with the claim). In one transaction the status becomes COMPLETED and the ledger credits the user's AVAILABLE balance (`DEPOSIT` entry, `reference` = the transfer reference). Admin decline: a reason is required, no ledger change.
4. The user is notified in both cases.

### Withdrawal
1. Checks, in order: `assertCanWithdraw` (suspension, withdrawals lock), REAL mode, valid network and address (crypto), available balance, the minimum.
2. In one transaction: create a PENDING transfer and `holdFunds` (AVAILABLE to LOCKED).
3. Approve: `settleHold` removes the locked funds, status COMPLETED. Decline: reason required, `releaseHold` returns the funds, status DECLINED.
4. The user is notified in both cases.

The status change and its ledger posting commit together or not at all. Every action carries an idempotency key, so a repeated Approve cannot settle a hold twice.

## User screens

- **/deposit:** history table (Date, Reference, Method, Type, Amount, Total USD, Status), search, status filter, "Deposit now". The dialog is stepped as in the reference: method (Crypto, Bank transfer, Buy crypto), then token and network (or country, or provider and token), then details with copy buttons, then the amount and payment proof, then a submitted confirmation. Bank details include a "Download as PDF" action (a print-styled page).

  **Copy gate.** Continue on the details step is disabled until the user has copied where to send the money: the address for crypto and buy-crypto, or any bank-detail field (or the PDF download) for bank. The gate unlocks only for the selection that was copied: changing the token, network, country or provider to something not yet copied locks it again, while re-selecting the most recently copied value stays unlocked (only the last copy is remembered). A copy counts when the user presses a copy button or copies the text by hand (a `copy` event on the details). If the browser blocks clipboard access, the click still counts and the dialog says "Could not copy automatically, select the text and copy it". This is a usability step, not a security control, and the server does not rely on it.
- **/withdraw:** the same table. The dialog has a method step (Crypto, Bank transfer). Crypto: asset, network (the "Has network?" choice), address, amount, available balance and USD total. Bank: free-text bank details, amount with a currency picker over the enabled fiat assets, available balance in that currency and the USD total. `RestrictionBanner` stays.
- **/assets:** total balance with a hide toggle, a crypto/fiat split bar from USD values (AVAILABLE plus LOCKED), a recent-activity panel (the last 10 user-visible ledger entries, internal hold and release moves excluded), and a searchable table of enabled FIAT and CRYPTO assets with a filter (All, Crypto, Fiat). Each row shows price, the holding with its USD value, and Deposit and Withdraw buttons that open the dialogs preselected for that asset.
- **Dashboard:** the Move money dropdown with Deposit, Withdraw and Trade. Trade points to `/trade`.
- Statuses show as Pending, Completed, Declined, with the decline reason visible on a declined row.

All user pages follow the subject-aware convention: components take `subject: { userId }`, wrappers supply it from the session or, for admins, from `/view/[userId]` (read-only, no dialogs).

## Admin screens

- **/manage/payments:** pending first, then history. Confirm (received amount) and Decline (reason).
- **/manage/withdrawals:** pending first, then history. Approve and Decline (reason).
- **/manage/bank-details:** add, edit, enable or disable bank details by country.
- The Manage navigation shows the pending count for Payments and Withdrawals.
- Every action goes through `runAdminAction`, calls `assertAdmin`, writes the audit log and sends the notification, all in the same transaction as the change.

## Payment proof storage

- The proof is stored in Postgres, in a `TransferProof` table (`transferId`, `name`, `contentType`, `size`, `data` as bytea), created in the same transaction as the transfer. Nothing is stored on disk or served from a public URL, nothing extra needs configuring on Vercel and Neon, and a failed upload cannot leave a transfer without its proof. (Amended during planning from "Vercel Blob". If proofs grow large, moving the bytes to object storage later only touches this table and one read function.)
- Accepted types: PNG, JPEG, WebP and PDF, up to 4 MB in the application (Vercel rejects request bodies above 4.5 MB), with a database CHECK at 5 MB as a backstop. The deposit dialog checks the size and declared type before upload and explains a bad pick inline. The type is decided from the file's leading bytes, not the name or the browser's claim. Anything else is refused with a friendly message. The stored file name is sanitised and never used as a path.
- Server Actions are capped at 1 MB by default, so the limit is raised to 5 MB in `next.config.ts` (above the 4 MB proof cap plus form overhead).
- Proofs are read through an authenticated route: the owning user or an admin only. The admin queue shows a "View proof" link.

## Safety and errors

- The user always comes from the session, never the form.
- Typed errors surface as friendly messages: insufficient balance, below the minimum, above the maximum, invalid address for the network, withdrawals locked, already decided.
- Crypto addresses are validated with the existing `NETWORKS` validators. Pairs are checked with `isAllowedPair`.
- Admin pages call their own admin check (layouts do not re-run on client navigation). The page-guard test covers the new pages.
- Funds for a transfer move only through the confirm, approve and decline functions. No other function credits, settles or releases on a transfer's behalf.

## Testing

- **DB tests:** deposit confirm credits exactly the credited amount; decline changes no balance; withdrawal request locks funds; approve settles; decline releases; a second decision is refused; idempotent replay returns the same transfer; insufficient funds; suspended and withdrawals-locked users refused; DEMO refused; the authorization matrix for every new admin function; per-user address override honored in the deposit.
- **Proof tests:** a PNG, JPEG, WebP and PDF are accepted; a file with a wrong extension but wrong bytes, an oversize file and a missing file are refused and create no transfer; another user cannot read a proof; an admin can; a path-like file name is reduced to a safe display name.
- **Unit tests:** limits, USD value math, address and network validation, asset-table and split-bar numbers, activity filtering, and the copy-gate logic (locked until a copy, reset on selection change, unlocked by a copy event, unlocked when the clipboard is blocked).
- **e2e:** the Continue button is disabled until the address is copied; a deposit with an uploaded proof through admin confirm and the balance change; a withdrawal through approve; a withdrawal through decline and the balance restored; the restriction blocks a withdrawal request.
- Existing gates stay green: typecheck, lint, unit, DB, build, e2e.

## Assumptions to confirm

- Bank deposits are credited in USD; bank withdrawals can be in any enabled fiat asset the user holds.
- The Assets table lists every enabled FIAT and CRYPTO asset, including zero balances.
- Payments and Withdrawals share one status vocabulary (Pending, Completed, Declined).
