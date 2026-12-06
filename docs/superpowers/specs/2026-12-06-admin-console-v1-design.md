# Sub-project 2: Admin Console v1 — Design

Parent: [master design](2026-12-06-trading-platform-master-design.md). Builds on [Foundation](2026-12-06-foundation-design.md) and [Ledger and Wallets Core](2026-12-06-ledger-wallets-core-design.md) (merged at 0823f01).

## 1. Purpose and success criteria

Give an admin one place, inside the main app, to run the platform's people and money: find any user, see everything about their account, fund or debit them, set wallet addresses, restrict them, message them, and see exactly what every admin did. It also gives the product a fast, honest way to be shown to a client: any account can be funded in seconds, and sample users can be created in one command.

Success looks like:

1. An admin opens **Manage** and finds any user by name or email, with filters, in under a few seconds on 10,000 users.
2. From a user's page the admin can credit, debit or set any asset in the DEMO or REAL account, and reset a DEMO account. A reason is required and the user's header balance changes on their next page load.
3. The admin sets deposit addresses globally (per mode, asset, network) and per user, from the console.
4. The admin can suspend a user, lock their withdrawals, lock their trading, and set their verification status. The user is told why. Suspension actually blocks them: they cannot sign in and an existing session stops working.
5. The admin can send a user a notification (optionally as a pop-up), send them an email, and trigger a password-reset email.
6. Every admin action is written to the audit log in the same transaction as the change, and the **Audit** page shows it with filters.
7. "View as user" shows the admin exactly what the user sees, read-only, without ever signing in as them.
8. Nothing in the console can edit or delete an existing ledger or request record.

## 2. What the reference platform told us

From your admin screenshots.

- **Tabs** along the top of Manage: Users, Payments, Verifications, Withdrawals, Experts, Trades, Signals, Card Requests, Cards, Subscriptions, Copy Trading, Investments, Stakings, Minings. Each is a searchable table with a status filter and an Edit button.
- **User detail** has five sections: Profile, Security, Actions, Balances, Referrals.
  - *Profile:* photo, country, first name, last name, phone, Save.
  - *Balances:* Total Balance, Total Deposits, Total Withdrawals, Total Profits, then **Edit Balance**: account type (Live/Demo), amount with asset picker, the current balance of that asset, action (Add to balance and others), Add.
  - *Actions:* a list of about 25 operations in modals.
  - *Referrals:* referral balance and invite statistics.
- **Payments and Withdrawals** rows have Approve, Decline and Delete, and an Edit modal that can change amount, asset and payout details.
- **Verifications** rows have an eye icon that opens the document the user submitted, then Approve or Decline.

### Decisions on what to take and what to leave

| Reference feature | Decision |
|---|---|
| Users list, search, status filter | Build |
| Profile edit | Build (name, country, phone) |
| Edit Balance (add, remove, set) | Build on the ledger, reason required, audited |
| Reset user balance | Build as DEMO reset only. A REAL account is never reset in one click: set each asset to zero instead |
| Send notification, pop-up message, email | Build (no scheduling, no PDF attachment) |
| Suspend ("Block user account"), Lock trading, Lock withdrawals | Build, each with a reason the user can see |
| Verify user account | Build as setting the verification status, audited |
| Security: send password reset | Build |
| Security: show the user's password, set a user's password | **Do not build.** Passwords are stored as hashes and must never be shown or set by staff. The admin triggers a reset email instead |
| Security: change email | Build, audited, notifies the old and the new address |
| Security: withdrawal code | **Not built.** See section 10 |
| Log in to user's account | Replaced by read-only View as user |
| Payments and Withdrawals queues, Edit and Delete on them | Queues are built with their request flows in sub-project 3. **Edit of amount, asset or payout details and Delete are never built.** Mistakes are fixed by decline plus re-entry or a ledger adjustment |
| Verifications queue | Built with the user's document upload in sub-project 6 |
| Add profits, Add loss, Fix a trade, Set trading progress, Set signal strength, Generate deposit or withdrawal history | **Never built.** They create trading results or records that did not come from trading or payments. Demo speed comes from section 8 instead |
| Send billing (OFAC, Insurance, Staking letters), Generate PDF | **Never built** |
| Expert, Trade, Signal, Card, Subscription, Copy trading, Investment, Staking, Mining tabs | Built with the sub-project that owns the feature (4, 7, 8). Stats on experts are computed from real activity, not typed in |
| Referrals section | Built with Earn referrals (sub-project 8) |

## 3. Scope

**In scope**

- Manage shell: tab bar, route structure, shared table, filter and modal components, admin-only access.
- Users: list, search, filters, pagination, user detail with Profile, Security, Actions, Balances.
- Funding on the existing ledger: credit, debit, set, DEMO reset, with ledger history per user.
- Wallet addresses: global and per-user, for DEMO and REAL.
- Restrictions: suspend, lock withdrawals, lock trading, with reasons, enforced.
- Verification status set by the admin.
- Notifications (with pop-up flag) and email to a user. User-side bell and notifications page made real.
- Password-reset trigger and email change.
- Audit viewer.
- Read-only View as user.
- Sample-data command for demos (users and balances; more sample data arrives with the sub-projects that own it).

**Out of scope**

- Deposit and withdrawal requests, their queues and payout methods (3).
- Document upload and the verification queue (6).
- Trades, markets, signals, copy trading, cards, subscriptions, investments, stakings, minings, referrals (4, 7, 8).
- Changing a user's role. Roles are changed by the seed script or the database only.
- Scheduled emails, PDF generation, email templates.

## 4. Data model

New models and changes. All money stays in the ledger. Nothing here stores a balance.

```prisma
enum RestrictionKind {
  SUSPENDED
  WITHDRAWALS_LOCKED
  TRADING_LOCKED
}

model UserRestriction {
  id        String          @id @default(cuid())
  userId    String
  kind      RestrictionKind
  reason    String
  createdAt DateTime        @default(now())
  createdBy String
  liftedAt  DateTime?
  liftedBy  String?
  user      User            @relation(fields: [userId], references: [id], onDelete: Restrict)

  @@index([userId, kind])
}
// Hand-written SQL: partial unique index on (userId, kind) WHERE liftedAt IS NULL,
// so a user has at most one active restriction of each kind. History is kept.

model Notification {
  id        String    @id @default(cuid())
  userId    String
  title     String
  body      String
  popup     Boolean   @default(false)
  createdAt DateTime  @default(now())
  createdBy String
  readAt    DateTime?
  shownAt   DateTime? // set when a pop-up has been displayed
  user      User      @relation(fields: [userId], references: [id], onDelete: Restrict)

  @@index([userId, createdAt])
}
```

`User` gains `isSample Boolean @default(false)` (sample-data marker, shown to admins only) and the relations. `User.suspendedAt` already exists and is kept in step with the active SUSPENDED restriction in the same transaction, because the session code reads it.

`AuditLog` already exists. New actions: `user.update`, `user.email_change`, `user.verification_set`, `user.suspend`, `user.unsuspend`, `user.lock_withdrawals`, `user.unlock_withdrawals`, `user.lock_trading`, `user.unlock_trading`, `user.reset_password_sent`, `notification.send`, `email.send`, `view_as_user.start`, plus the existing balance, demo and address actions. Each audit row records the actor, the target user, and the reason or a summary. Email bodies are not stored in the audit log, only the subject.

## 5. Behaviour

### 5.1 Access

- `/manage/**` and every console server action re-check the actor with a fresh database read (the existing `assertAdmin` pattern). A cookie or session claim is never trusted for the role.
- An admin cannot suspend or restrict another admin or themself through the console. An admin can fund their own accounts (they need to for testing).
- Every action validates its input on the server (zod) and returns a friendly error for each known failure (unknown user, insufficient funds, invalid address).

### 5.2 Users

- **List:** columns user, email, country, verification, status (Active, Suspended, restricted flags), joined, REAL value in USD. Sample users show a "Sample" badge. Search matches name and email (case-insensitive, substring). Filters: status, verification, role, sample. Server-side pagination, 25 per page, stable order (newest first, id tiebreak). The REAL value comes from one grouped query, not one query per row.
- **Profile:** edit first name, last name, country, phone with the same validators as sign-up. Account currency and referral code are not editable here (fixed at sign-up).
- **Verification status:** set to Unverified, Pending or Verified, with a reason. Audited.

### 5.3 Funding

- The Balances section shows the user's totals for REAL (total value, total deposits, total withdrawals, computed from the ledger by the existing summary function) and a table of balances per asset for the chosen mode, with available and locked amounts.
- **Edit Balance:** mode (Real or Demo), asset, action (Add, Remove, Set to), amount, required reason. It calls `adminCredit`, `adminDebit` or `adminSet`. A removal larger than the available balance shows "Insufficient available balance" and writes nothing.
- **Reset DEMO:** one button on the DEMO tab with a confirmation. REAL cannot be reset this way.
- **History:** the ledger entries for the account, newest first, paged, showing type, asset, amount, bucket, actor, reason and date. An admin credit is labelled "Admin credit", never "Deposit".
- Each form carries a one-time idempotency key, so a double click or a retry cannot post twice. A reused key with a different request is refused (ledger rule).
- `Set to` and the DEMO reset ask for an explicit confirmation naming the user, asset and the old and new values.

### 5.4 Wallet addresses

- **Global:** a Wallets tab lists every asset and network that allows deposits, per mode, with the current address and an enabled switch. Saving uses `setDepositAddress` (format check per network, allowed asset and network pairs).
- **Per user:** the user's page shows the address they currently resolve to for each asset and network, whether it is global or an override, and lets the admin set or clear an override.
- Every change is audited with the old and new value.

### 5.5 Restrictions

- **Suspend** (requires a reason): creates the SUSPENDED restriction, sets `suspendedAt`, and deletes the user's sessions in the same transaction. A suspended user cannot sign in; the login form shows the reason and the support contact. A request from a still-valid session, if one slips through, is redirected to a Suspended page.
- **Unsuspend:** lifts the restriction and clears `suspendedAt`.
- **Lock withdrawals / Lock trading:** create the restriction with a reason. The user sees the reason on the Withdraw page and on the Trade page. The enforcement point is two functions, `assertCanWithdraw(db, userId)` and `assertCanTrade(db, userId)`, that sub-projects 3 and 4 must call before creating a withdrawal request or a trade. This sub-project builds and tests them and shows the banners.
- A restriction lifts only through the console. Lifting is audited with a reason.

### 5.6 Messaging

- **Notification:** title and message, optional "show as pop-up". Creates a `Notification` row. The bell shows the unread count; the notifications page lists them, newest first, and marks them read when opened.
- **Pop-up:** shown once on the user's next page load as a modal, then `shownAt` is set so it does not return.
- **Email:** subject and body, sent now through the existing mail sender (dev outbox locally, Resend in production). A failed send shows an error to the admin and is not recorded as sent.
- **Password reset:** the Security section's "Send password reset email" calls the existing Better Auth reset flow for that user.
- **Email change:** the admin enters the new address, which must be valid and unused. The change is audited and a notice goes to the old and the new address.

### 5.7 Audit viewer

- `/manage/audit`: a table of audit rows, newest first, 50 per page, with filters for actor, target user, action and date range. Each row expands to show its details. Audit rows can only be read here; the table is already append-only in the database.

### 5.8 View as user

- Route `/manage/view/[userId]/...` renders the user's own pages (the shell, header balance, and each user page that exists) for the target user.
- **Rule for every user-facing page, now and later:** a page is a component that takes a `subject` (who the data is about and which mode), supplied by a thin route wrapper from the session in normal use, or from the URL in View as user for admins only. Pages never read the session themselves. Sub-projects 3 to 8 follow this rule.
- **Read-only is enforced on the server.** View as user never creates a session for the target. Every server action refuses when the request is a view, and the UI hides action buttons as a convenience only.
- A persistent banner reads "Viewing as {name} (read-only)" with an Exit link. Starting a view writes `view_as_user.start` to the audit log.
- In v1 it covers the pages that have content at that time (the shell and account summary, and the dashboard). Each later sub-project adds its pages under the same rule.

## 6. Sample data and demo speed

- `pnpm seed:sample` creates a set of named sample users (marked `isSample`), each with both accounts, funded through the ledger in a spread of assets and amounts, a few with verification set, and one suspended with a reason. It is safe to run twice and never touches non-sample users. Real work is separated by a flag, so a clean database never contains sample users unless the command is run.
- Funding any user takes seconds in the console. Trades in DEMO accounts, which will close in a couple of minutes on live prices, arrive with sub-project 4. Profit and loss will come from prices, not from an admin typing it in.
- Sample users are visible only in the admin console. Nothing in the user-facing app says "demo" or "sample", other than the existing DEMO account mode label.

## 7. Module layout

```
src/lib/admin/
  users.ts          list, search, update profile, set verification, change email
  restrictions.ts   suspend, unsuspend, lock and unlock, assertCanWithdraw, assertCanTrade
  notify.ts         notifications, pop-ups, email, password-reset trigger
  audit-read.ts     filtered, paged audit queries
  guard.ts          requireAdminAction (fresh admin check + zod + error mapping)
src/app/(app)/manage/
  layout.tsx, page.tsx (redirects to users)
  users/page.tsx, users/[id]/(profile|security|actions|balances)
  wallets/page.tsx
  audit/page.tsx
  view/[userId]/...
src/components/manage/   tab bar, data table, filter bar, dialog forms
scripts/seed-sample.ts
```

Domain functions take the database client and an actor, never read the session, and throw typed errors (reusing the ledger's). Server actions are thin: check the admin, validate, call the domain function, map errors.

## 8. Error handling

- Typed ledger errors map to messages: insufficient funds, unknown asset, invalid amount, invalid address, key reused.
- A concurrent change to the same user (two admins) is safe: each action runs in a transaction and ledger postings are already serialised per balance row.
- A mail failure never rolls back the change that triggered it, except in "send email", where the failure is the whole result.

## 9. Testing

- **Domain, database tests** for each function: users search and filters (including 10k-row timing sanity), profile update validation, email change (duplicate refused, notices sent), verification set, restriction create and lift (one active per kind, `suspendedAt` kept in sync, sessions deleted), `assertCanWithdraw` and `assertCanTrade`, notifications (read, pop-up shown once), audit rows for every action in the same transaction, and no audit row when the change fails.
- **Authorisation matrix:** every domain function and server action called as a normal user, an unknown id, and a suspended admin, must refuse and write nothing.
- **Admin protection:** an admin cannot suspend or restrict an admin or themself.
- **View as user:** read-only enforced server side (a mutating action called during a view is refused), no session created, start audited.
- **End to end (Playwright):** admin funds a user's REAL account and the user's header shows it; admin suspends a user and that user is signed out and cannot sign back in, with the reason shown; admin sets a global deposit address and the user's resolved address matches; admin sends a pop-up and the user sees it once; audit page lists all of these; View as user shows the user's balance and has no action buttons.

### Review Focus (for the final reviewer)

1. A suspended user with a still-valid session: must be blocked on the next request, not only at login.
2. Two admins editing the same user's balance at once, and a double-submitted form.
3. An admin acting on an unknown or deleted user id, or on another admin.
4. Hostile input in names, reasons, notification bodies and email subjects (very long text, HTML, newlines in subject lines).
5. View as user used with a mutating action or a hand-crafted POST.

## 10. Decisions made on your behalf (correct me if wrong)

1. **Queues move to sub-project 3.** The Payments and Withdrawals queues, and Verifications in 6, need the requests users create. Building queues with nothing to put in them first would mean building the data model twice.
2. **Admins cannot be restricted through the console**, and roles change only by seed or database, so one mistaken click cannot lock everyone out.
3. **No password is ever shown or set by staff.** The admin sends a reset email.
4. **No edit or delete of payments, withdrawals or ledger entries.** Corrections are new, audited entries.
5. **No fabricated results, generated history, or fee letters**, at any point in the project.
6. **The withdrawal code is not built.** If you want a security code on withdrawals, the safe version is a code the user sets or receives by email at the time, not one the admin controls. We can add it in sub-project 3.
7. **Currency stays USD** for all admin amounts, matching the ledger spec.

## 11. Risks

- **Subject-aware pages** touch every user page. Doing it now, while there are only a few real pages, is cheap; retrofitting later would not be.
- **Table performance** on large user counts depends on indexes for search. Plan: trigram index on lower(name) and email, checked by the 10k-row test.
- **Pop-ups** could annoy if misused; one pop-up shows at a time and each shows once.
