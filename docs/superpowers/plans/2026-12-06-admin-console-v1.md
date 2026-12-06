# Admin Console v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin console inside the main app: find and manage users, fund or debit them (demo or real), set wallet addresses, restrict and message users, see an audit trail, and view the app as a user read-only.

**Architecture:** Plain domain functions in `src/lib/admin/*` take a database client and an actor id, re-check the actor is an admin with a fresh database read, do their work and their audit row in one transaction, and throw typed errors. Server actions in `src/actions/admin/*` are thin: check the admin, read the form, call a domain function, map errors to a message. Pages are server components under `/manage`; small client components handle forms and dialogs. Money goes only through the existing ledger functions.

**Tech Stack:** Next.js 16 (App Router, server actions), React 19, Prisma 7 + Postgres, Better Auth 1.7, zod 4, Vitest (unit and DB), Playwright (Edge), radix-ui, Tailwind 4.

**Spec:** [docs/superpowers/specs/2026-12-06-admin-console-v1-design.md](../specs/2026-12-06-admin-console-v1-design.md). Builds on the ledger spec (merged at 0823f01).

## Global Constraints

- Dark theme only, blue accent, brand "Primestone Capitals". Reuse `src/components/ui/*`, `TextField`, `SelectField`.
- Money is a decimal string end to end. Never convert an amount to a JS number except at the two display seams that already exist. Decimals never cross to client components: convert to strings on the server.
- Every admin domain function: first line `await assertAdmin(db, actorId)`; reason required where the spec says so (`requireReason`: 1 to 500 chars); audit row written in the same transaction as the change (`writeAudit(tx, …)`); typed errors from `src/lib/ledger/errors.ts` (plus `RestrictedError`).
- Never show, store or set a user's password anywhere. No edit or delete of ledger entries or requests.
- Admins cannot be restricted through the console, and an admin cannot restrict themself.
- Next.js 16: `params` and `searchParams` in pages and layouts are Promises. Read `node_modules/next/dist/docs/` before using an API you have not used in this repo.
- Windows + Git Bash: use the Edit/Write tools for edits (CRLF can make scripted replacements silently fail). DB tests run with `pnpm test:db`; unit tests with `pnpm test`.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A suspended user with a still-valid session must be blocked on the next request, not only at login. (Task 5 adds the test.)
2. Two admins acting on the same user at once, and a double-submitted form: the balance changes once. (Task 6.)
3. An admin acting on an unknown user id, on another admin, or on themself. (Tasks 3, 4, 9.)
4. Hostile text in names, reasons, notification bodies and email subjects: very long strings, HTML, newlines in a subject. (Tasks 3, 8.)
5. View as user with a mutating request: the page must contain no actions, no session is created for the target, and no user action ever takes its subject from the request. (Task 15.)

---

## File Structure

```
prisma/schema.prisma                         + UserRestriction, Notification, User.isSample
prisma/migrations/<ts>_admin_console/        + hand-written SQL (partial unique index, pg_trgm indexes)
src/lib/admin/errors.ts                      RestrictedError
src/lib/admin/guard.ts                       loadUser, parseOrThrow
src/lib/admin/action.ts                      ActionResult, toActionError (pure)
src/lib/admin/run-action.ts                  runAdminAction (server only)
src/lib/admin/users.ts                       listUsers, getUserDetail, updateProfile, setVerification, changeEmail
src/lib/admin/restrictions.ts                restrictUser, liftRestriction, getActiveRestrictions, assertCanWithdraw, assertCanTrade, suspensionMessage
src/lib/admin/funding.ts                     fundUser, resetDemo, getUserFinancials, listUserHistory
src/lib/admin/wallets.ts                     listAddressSlots, clearUserAddress
src/lib/admin/notify.ts                      notifications, popups, email, password reset
src/lib/admin/audit-read.ts                  listAudit
src/lib/admin/view-as.ts                     recordViewStart
src/lib/admin/sample.ts                      seedSampleUsers
src/actions/admin/*.ts                       thin server actions
src/actions/notifications.ts                 user-side: mark read, dismiss pop-up
src/components/ui/dialog.tsx, textarea.tsx   new primitives
src/components/manage/*                      tabs, action form and dialog, pager, badges
src/app/(app)/manage/**                      console pages
src/app/view/[userId]/**                     read-only view as user
src/app/suspended/page.tsx                   suspended notice
scripts/seed-sample.ts                       pnpm seed:sample
e2e/admin.spec.ts                            end-to-end
```

---

### Task 1: Schema, migration and database guarantees

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_admin_console/migration.sql` (generated, then SQL appended)
- Test: `src/lib/admin/schema.db.test.ts`

**Interfaces:**
- Produces: models `UserRestriction`, `Notification`; enum `RestrictionKind`; `User.isSample`; relations `User.restrictions`, `User.notifications`.

- [ ] **Step 1: Write the failing test**

```ts
// src/lib/admin/schema.db.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let userId: string;
beforeEach(async () => {
  await resetDb();
  userId = (await createUser()).user.id;
});

const restrict = (kind: "SUSPENDED" | "WITHDRAWALS_LOCKED" | "TRADING_LOCKED") =>
  db.userRestriction.create({ data: { userId, kind, reason: "r", createdBy: "admin-1" } });

describe("UserRestriction", () => {
  it("allows one active restriction of each kind per user", async () => {
    await restrict("SUSPENDED");
    await expect(restrict("SUSPENDED")).rejects.toThrow();
    await restrict("WITHDRAWALS_LOCKED");
    await restrict("TRADING_LOCKED");
  });

  it("allows a new restriction after the old one is lifted, and keeps the history", async () => {
    const first = await restrict("SUSPENDED");
    await db.userRestriction.update({ where: { id: first.id }, data: { liftedAt: new Date(), liftedBy: "admin-1" } });
    await restrict("SUSPENDED");
    expect(await db.userRestriction.count({ where: { userId, kind: "SUSPENDED" } })).toBe(2);
  });
});

describe("Notification and isSample", () => {
  it("defaults: not a pop-up, unread, not a sample user", async () => {
    const n = await db.notification.create({ data: { userId, title: "t", body: "b", createdBy: "admin-1" } });
    expect(n).toMatchObject({ popup: false, readAt: null, shownAt: null });
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).isSample).toBe(false);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/schema.db.test.ts`
Expected: FAIL (`db.userRestriction` is undefined / type error).

- [ ] **Step 3: Edit the schema**

In `prisma/schema.prisma`, add to `model User` (after `suspendedAt DateTime?`): `isSample Boolean @default(false)` and, with the other relations, `restrictions UserRestriction[]` and `notifications Notification[]`. Append:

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

model Notification {
  id        String    @id @default(cuid())
  userId    String
  title     String
  body      String
  popup     Boolean   @default(false)
  createdAt DateTime  @default(now())
  createdBy String
  readAt    DateTime?
  shownAt   DateTime?
  user      User      @relation(fields: [userId], references: [id], onDelete: Restrict)

  @@index([userId, createdAt(sort: Desc)])
}
```

- [ ] **Step 4: Generate the migration without applying it, then append hand-written SQL**

Run: `pnpm exec prisma migrate dev --name admin_console --create-only`
Then append to the new `migration.sql`:

```sql
-- A user has at most one ACTIVE restriction of each kind. Lifted rows are history.
CREATE UNIQUE INDEX "UserRestriction_active_unique" ON "UserRestriction" ("userId", "kind") WHERE "liftedAt" IS NULL;

-- Substring search on name and email (ILIKE '%x%') stays fast on large user tables.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "user_name_trgm" ON "user" USING gin ("name" gin_trgm_ops);
CREATE INDEX "user_email_trgm" ON "user" USING gin ("email" gin_trgm_ops);
```

Run: `pnpm db:deploy && pnpm db:generate`
Expected: migration applied to the dev database, client regenerated.

- [ ] **Step 5: Run the test**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/schema.db.test.ts`
Expected: PASS 3/3 (the test database applies the migration in its global setup).

- [ ] **Step 6: Commit**

```bash
git add prisma src/lib/admin/schema.db.test.ts
git commit -m "feat: user restrictions, notifications and sample flag"
```

---

### Task 2: Errors, action results and shared guards

**Files:**
- Create: `src/lib/admin/errors.ts`, `src/lib/admin/action.ts`, `src/lib/admin/guard.ts`, `src/lib/admin/run-action.ts`
- Modify: `src/lib/ledger/admin.ts` (export `requireReason`)
- Test: `src/lib/admin/action.test.ts` (unit), `src/lib/admin/guard.db.test.ts`

**Interfaces:**
- Produces:
  - `class RestrictedError(kind: RestrictionKind, reason: string)` extends `LedgerError`.
  - `type ActionResult = { ok: true; message: string } | { ok: false; error: string }`; `toActionError(error: unknown): string | null`.
  - `loadUser(db: Db, userId: string): Promise<User>` (throws `NotFoundError("Unknown user")`); `parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T` (throws `ValidationError` with the first issue message).
  - `runAdminAction(fn: (admin: SessionUser) => Promise<string>): Promise<ActionResult>`.
  - `requireReason(reason: string): string` exported from `src/lib/ledger/admin.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/admin/action.test.ts
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { RestrictedError } from "@/lib/admin/errors";
import { toActionError } from "@/lib/admin/action";
import { InsufficientFundsError, NotAdminError, ValidationError } from "@/lib/ledger/errors";

describe("toActionError", () => {
  it("passes ledger and restriction messages through", () => {
    expect(toActionError(new ValidationError("A reason is required"))).toBe("A reason is required");
    expect(toActionError(new InsufficientFundsError("USD", "AVAILABLE", "5"))).toBe("Insufficient available USD balance");
    expect(toActionError(new NotAdminError())).toBe("Administrator access required");
    expect(toActionError(new RestrictedError("SUSPENDED", "chargeback"))).toBe("Your account is suspended: chargeback");
    expect(toActionError(new RestrictedError("WITHDRAWALS_LOCKED", "review"))).toBe("Withdrawals are locked: review");
    expect(toActionError(new RestrictedError("TRADING_LOCKED", "review"))).toBe("Trading is locked: review");
  });
  it("uses the first zod issue", () => {
    const result = z.object({ a: z.string().min(2, "too short") }).safeParse({ a: "x" });
    expect(toActionError(result.error)).toBe("too short");
  });
  it("returns null for unknown errors so they are logged, not shown", () => {
    expect(toActionError(new Error("connect ECONNREFUSED 127.0.0.1:5432"))).toBeNull();
    expect(toActionError("boom")).toBeNull();
  });
});
```

```ts
// src/lib/admin/guard.db.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { loadUser, parseOrThrow } from "@/lib/admin/guard";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

beforeEach(resetDb);

describe("loadUser", () => {
  it("returns the user or throws NotFoundError", async () => {
    const { user } = await createUser();
    expect((await loadUser(db, user.id)).email).toBe(user.email);
    await expect(loadUser(db, "nope")).rejects.toThrow(NotFoundError);
  });
});

describe("parseOrThrow", () => {
  it("returns parsed data or throws ValidationError with the first message", () => {
    const schema = z.object({ n: z.string().min(3, "n is too short") });
    expect(parseOrThrow(schema, { n: "abc" })).toEqual({ n: "abc" });
    expect(() => parseOrThrow(schema, { n: "a" })).toThrow(new ValidationError("n is too short"));
  });
});
```

- [ ] **Step 2: Run both to see them fail**

Run: `pnpm exec vitest run src/lib/admin/action.test.ts` and `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/guard.db.test.ts`
Expected: FAIL (modules do not exist).

- [ ] **Step 3: Implement**

```ts
// src/lib/admin/errors.ts
import type { RestrictionKind } from "@/generated/prisma/enums";
import { LedgerError } from "@/lib/ledger/errors";

const TEXT: Record<RestrictionKind, string> = {
  SUSPENDED: "Your account is suspended",
  WITHDRAWALS_LOCKED: "Withdrawals are locked",
  TRADING_LOCKED: "Trading is locked",
};

export class RestrictedError extends LedgerError {
  constructor(
    readonly kind: RestrictionKind,
    readonly reason: string,
  ) {
    super(`${TEXT[kind]}: ${reason}`);
  }
}
```

```ts
// src/lib/admin/action.ts
import { ZodError } from "zod";
import { LedgerError } from "@/lib/ledger/errors";

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

/** A message that is safe to show an admin, or null for an unexpected error (which must be logged, never shown). */
export function toActionError(error: unknown): string | null {
  if (error instanceof LedgerError) return error.message;
  if (error instanceof ZodError) return error.issues[0]?.message ?? "Invalid input";
  return null;
}
```

```ts
// src/lib/admin/guard.ts
import type { z } from "zod";
import type { User } from "@/generated/prisma/client";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";

export async function loadUser(db: Db, userId: string): Promise<User> {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError("Unknown user");
  return user;
}

export function parseOrThrow<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid input");
  return parsed.data;
}
```

```ts
// src/lib/admin/run-action.ts
import { revalidatePath } from "next/cache";
import { toActionError, type ActionResult } from "@/lib/admin/action";
import { requireAdmin, type SessionUser } from "@/lib/session";

/**
 * Wraps a server action: the admin check happens first and outside the try, so its redirect or 403 propagates.
 * Known errors become a message for the form; anything else is logged and shown as a generic failure.
 */
export async function runAdminAction(fn: (admin: SessionUser) => Promise<string>): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    const message = await fn(admin);
    revalidatePath("/manage", "layout");
    return { ok: true, message };
  } catch (error) {
    const friendly = toActionError(error);
    if (friendly) return { ok: false, error: friendly };
    console.error("[admin] action failed", error);
    return { ok: false, error: "Something went wrong. Nothing was changed." };
  }
}
```

In `src/lib/ledger/admin.ts` change `function requireReason(` to `export function requireReason(`.

- [ ] **Step 4: Run the tests**

Run: the two commands from Step 2.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/admin src/lib/ledger/admin.ts
git commit -m "feat: admin error mapping, action wrapper and shared guards"
```

---

### Task 3: Users domain (list, detail, profile, verification, email)

**Files:**
- Create: `src/lib/admin/users.ts`
- Test: `src/lib/admin/users.db.test.ts`

**Interfaces:**
- Consumes: `assertAdmin`, `writeAudit`, `loadUser`, `parseOrThrow`, `requireReason`, `sendMail`, `serverFieldValidators`.
- Produces:
  - `type UserFilters = { search?: string; status?: "SUSPENDED" | "WITHDRAWALS_LOCKED" | "TRADING_LOCKED"; verification?: VerificationStatus; role?: Role; sample?: boolean; page?: number; pageSize?: number }`
  - `type UserRow = { id; name; email; country; role: Role; verificationStatus: VerificationStatus; isSample: boolean; createdAt: Date; suspended: boolean; withdrawalsLocked: boolean; tradingLocked: boolean; realValueUsd: string }`
  - `listUsers(db: PrismaClient, actorId: string, filters?: UserFilters): Promise<{ rows: UserRow[]; total: number; page: number; pages: number }>`
  - `type UserDetail = { id; name; firstName; lastName; email; phone; country; role; verificationStatus; isSample; createdAt: Date; suspendedAt: Date | null; restrictions: { kind: RestrictionKind; reason: string; createdAt: Date }[] }`
  - `getUserDetail(db: PrismaClient, actorId: string, userId: string): Promise<UserDetail>`
  - `updateProfile(db, { actorId, userId, firstName, lastName, country, phone }): Promise<void>`
  - `setVerification(db, { actorId, userId, status: VerificationStatus, reason }): Promise<void>`
  - `changeEmail(db, { actorId, userId, email }, send?: (mail: Mail) => Promise<void>): Promise<void>`

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/admin/users.db.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit } from "@/lib/ledger/admin";
import { NotAdminError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { changeEmail, getUserDetail, listUsers, setVerification, updateProfile } from "@/lib/admin/users";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";
import { randomUUID } from "node:crypto";

let admin: string;
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
});

async function named(firstName: string, lastName: string, email: string, extra: Record<string, unknown> = {}) {
  const id = randomUUID();
  await db.user.create({
    data: { id, name: `${firstName} ${lastName}`, email, firstName, lastName, country: "GB", phone: "+442071234567", ...extra },
  });
  return id;
}

describe("listUsers", () => {
  it("searches name and email case-insensitively and treats % and _ literally", async () => {
    await named("Ada", "Lovelace", "ada@example.com");
    await named("Grace", "Hopper", "grace@example.com");
    expect((await listUsers(db, admin, { search: "LOVE" })).rows.map((r) => r.email)).toEqual(["ada@example.com"]);
    expect((await listUsers(db, admin, { search: "grace@" })).total).toBe(1);
    expect((await listUsers(db, admin, { search: "%" })).total).toBe(0);
    expect((await listUsers(db, admin, { search: "_" })).total).toBe(0);
  });

  it("filters by verification, role, sample and restriction", async () => {
    const a = await named("A", "One", "a@example.com", { verificationStatus: "VERIFIED" });
    await named("B", "Two", "b@example.com", { isSample: true });
    await db.userRestriction.create({ data: { userId: a, kind: "WITHDRAWALS_LOCKED", reason: "r", createdBy: admin } });
    expect((await listUsers(db, admin, { verification: "VERIFIED" })).rows.map((r) => r.id)).toEqual([a]);
    expect((await listUsers(db, admin, { role: "ADMIN" })).total).toBe(1);
    expect((await listUsers(db, admin, { sample: true })).total).toBe(1);
    const locked = await listUsers(db, admin, { status: "WITHDRAWALS_LOCKED" });
    expect(locked.rows).toHaveLength(1);
    expect(locked.rows[0]).toMatchObject({ id: a, withdrawalsLocked: true, suspended: false });
  });

  it("pages newest first with a stable order and reports totals", async () => {
    for (let i = 0; i < 5; i++) await named("U", String(i), `u${i}@example.com`, { createdAt: new Date(2026, 0, i + 1) });
    const first = await listUsers(db, admin, { search: "@example.com", pageSize: 2, page: 1 });
    const third = await listUsers(db, admin, { search: "@example.com", pageSize: 2, page: 3 });
    expect(first.pages).toBe(3);
    expect(first.rows.map((r) => r.email)).toEqual(["u4@example.com", "u3@example.com"]);
    expect(third.rows.map((r) => r.email)).toEqual(["u0@example.com"]);
    expect((await listUsers(db, admin, { pageSize: 9999 })).rows.length).toBeLessThanOrEqual(100);
  });

  it("shows the REAL account value in USD from one grouped query", async () => {
    const { user, accountIds } = await createUser();
    await adminCredit(db, { actorId: admin, accountId: accountIds.REAL, symbol: "BTC", amount: "0.1", reason: "x" });
    await adminCredit(db, { actorId: admin, accountId: accountIds.REAL, symbol: "USD", amount: "10", reason: "x" });
    await adminCredit(db, { actorId: admin, accountId: accountIds.DEMO, symbol: "USD", amount: "999", reason: "x" });
    const row = (await listUsers(db, admin, { search: user.email })).rows[0];
    expect(row.realValueUsd).toBe("4510");
    expect((await listUsers(db, admin, { search: "nobody" })).rows).toEqual([]);
  });

  it("refuses non-admins", async () => {
    const { user } = await createUser();
    await expect(listUsers(db, user.id)).rejects.toThrow(NotAdminError);
  });
});

describe("getUserDetail", () => {
  it("returns the profile with active restrictions only, and NotFound for unknown ids", async () => {
    const { user } = await createUser();
    const lifted = await db.userRestriction.create({ data: { userId: user.id, kind: "TRADING_LOCKED", reason: "old", createdBy: admin, liftedAt: new Date() } });
    await db.userRestriction.create({ data: { userId: user.id, kind: "SUSPENDED", reason: "chargeback", createdBy: admin } });
    const detail = await getUserDetail(db, admin, user.id);
    expect(lifted.id).toBeTruthy();
    expect(detail.restrictions).toEqual([expect.objectContaining({ kind: "SUSPENDED", reason: "chargeback" })]);
    await expect(getUserDetail(db, admin, "nope")).rejects.toThrow(NotFoundError);
  });
});

describe("updateProfile", () => {
  it("updates name, country and phone and audits before and after", async () => {
    const { user } = await createUser();
    await updateProfile(db, { actorId: admin, userId: user.id, firstName: "Ada", lastName: "Byron", country: "FR", phone: "+33142685300" });
    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after).toMatchObject({ firstName: "Ada", lastName: "Byron", name: "Ada Byron", country: "FR", phone: "+33142685300" });
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "user.update" } });
    expect(audit).toMatchObject({ actorId: admin, userId: user.id });
    expect(audit.meta).toMatchObject({ before: { firstName: "Test" }, after: { firstName: "Ada" } });
  });

  it("rejects invalid values and hostile lengths and writes nothing", async () => {
    const { user } = await createUser();
    const base = { actorId: admin, userId: user.id, firstName: "A", lastName: "B", country: "GB", phone: "+442071234567" };
    await expect(updateProfile(db, { ...base, firstName: "" })).rejects.toThrow(ValidationError);
    await expect(updateProfile(db, { ...base, lastName: "x".repeat(61) })).rejects.toThrow(ValidationError);
    await expect(updateProfile(db, { ...base, country: "ZZ" })).rejects.toThrow(ValidationError);
    await expect(updateProfile(db, { ...base, phone: "07700900123" })).rejects.toThrow(ValidationError);
    expect(await db.auditLog.count()).toBe(0);
  });

  it("refuses non-admins and unknown users", async () => {
    const { user } = await createUser();
    const base = { userId: user.id, firstName: "A", lastName: "B", country: "GB", phone: "+442071234567" };
    await expect(updateProfile(db, { ...base, actorId: user.id })).rejects.toThrow(NotAdminError);
    await expect(updateProfile(db, { ...base, actorId: admin, userId: "nope" })).rejects.toThrow(NotFoundError);
    expect(await db.auditLog.count()).toBe(0);
  });
});

describe("setVerification", () => {
  it("sets the status with a required reason and audits it", async () => {
    const { user } = await createUser();
    await setVerification(db, { actorId: admin, userId: user.id, status: "VERIFIED", reason: "documents checked" });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).verificationStatus).toBe("VERIFIED");
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "user.verification_set" } })).meta).toMatchObject({ from: "UNVERIFIED", to: "VERIFIED", reason: "documents checked" });
    await expect(setVerification(db, { actorId: admin, userId: user.id, status: "PENDING", reason: " " })).rejects.toThrow(ValidationError);
    await expect(setVerification(db, { actorId: admin, userId: user.id, status: "BOGUS" as never, reason: "x" })).rejects.toThrow(ValidationError);
  });
});

describe("changeEmail", () => {
  it("changes the email, audits it and notifies the old and the new address", async () => {
    const { user } = await createUser();
    const sent: { to: string }[] = [];
    await changeEmail(db, { actorId: admin, userId: user.id, email: "  New.Address@Example.com " }, async (mail) => void sent.push(mail));
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe("new.address@example.com");
    expect(sent.map((m) => m.to).sort()).toEqual([user.email, "new.address@example.com"].sort());
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "user.email_change" } })).meta).toMatchObject({ from: user.email, to: "new.address@example.com" });
  });

  it("refuses a duplicate, an invalid address and an unchanged address, and a failed notice does not undo the change", async () => {
    const { user } = await createUser();
    const other = await createUser();
    await expect(changeEmail(db, { actorId: admin, userId: user.id, email: other.user.email }, async () => {})).rejects.toThrow(/already in use/);
    await expect(changeEmail(db, { actorId: admin, userId: user.id, email: "not-an-email" }, async () => {})).rejects.toThrow(ValidationError);
    await expect(changeEmail(db, { actorId: admin, userId: user.id, email: user.email }, async () => {})).rejects.toThrow(ValidationError);
    await changeEmail(db, { actorId: admin, userId: user.id, email: "ok@example.com" }, async () => {
      throw new Error("smtp down");
    });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe("ok@example.com");
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/users.db.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement `src/lib/admin/users.ts`**

```ts
import { z } from "zod";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { RestrictionKind, Role, VerificationStatus } from "@/generated/prisma/enums";
import { loadUser, parseOrThrow } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { sendMail, type Mail } from "@/lib/email";
import { requireReason } from "@/lib/ledger/admin";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { VERIFICATION_STATUSES } from "@/lib/roles";
import { serverFieldValidators as v } from "@/lib/validation/auth";

export type UserFilters = {
  search?: string;
  status?: RestrictionKind;
  verification?: VerificationStatus;
  role?: Role;
  sample?: boolean;
  page?: number;
  pageSize?: number;
};

export type UserRow = {
  id: string;
  name: string;
  email: string;
  country: string;
  role: Role;
  verificationStatus: VerificationStatus;
  isSample: boolean;
  createdAt: Date;
  suspended: boolean;
  withdrawalsLocked: boolean;
  tradingLocked: boolean;
  realValueUsd: string;
};

export async function listUsers(db: PrismaClient, actorId: string, filters: UserFilters = {}) {
  await assertAdmin(db, actorId);
  const pageSize = Math.min(Math.max(Math.floor(filters.pageSize ?? 25), 1), 100);
  const search = filters.search?.trim();
  const where: Prisma.UserWhereInput = {
    ...(search
      ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { email: { contains: search, mode: "insensitive" } }] }
      : {}),
    ...(filters.verification ? { verificationStatus: filters.verification } : {}),
    ...(filters.role ? { role: filters.role } : {}),
    ...(filters.sample !== undefined ? { isSample: filters.sample } : {}),
    ...(filters.status ? { restrictions: { some: { kind: filters.status, liftedAt: null } } } : {}),
  };
  const total = await db.user.count({ where });
  const pages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(Math.max(Math.floor(filters.page ?? 1), 1), pages);
  const users = await db.user.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    include: { restrictions: { where: { liftedAt: null }, select: { kind: true } } },
  });

  const values = new Map<string, string>();
  if (users.length > 0) {
    const rows = await db.$queryRaw<{ userId: string; total: string }[]>`
      SELECT t."userId" AS "userId", COALESCE(SUM(b."amount" * a."priceUsd"), 0)::text AS total
      FROM "TradingAccount" t
      JOIN "Balance" b ON b."accountId" = t."id"
      JOIN "Asset" a ON a."id" = b."assetId"
      WHERE t."mode" = 'REAL' AND t."userId" IN (${Prisma.join(users.map((u) => u.id))})
      GROUP BY t."userId"`;
    for (const row of rows) values.set(row.userId, new Prisma.Decimal(row.total).toFixed());
  }

  const out: UserRow[] = users.map((u) => {
    const kinds = new Set(u.restrictions.map((r) => r.kind));
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      country: u.country,
      role: u.role,
      verificationStatus: u.verificationStatus,
      isSample: u.isSample,
      createdAt: u.createdAt,
      suspended: kinds.has("SUSPENDED"),
      withdrawalsLocked: kinds.has("WITHDRAWALS_LOCKED"),
      tradingLocked: kinds.has("TRADING_LOCKED"),
      realValueUsd: values.get(u.id) ?? "0",
    };
  });
  return { rows: out, total, page, pages };
}

export type UserDetail = {
  id: string;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  country: string;
  role: Role;
  verificationStatus: VerificationStatus;
  isSample: boolean;
  createdAt: Date;
  suspendedAt: Date | null;
  restrictions: { kind: RestrictionKind; reason: string; createdAt: Date }[];
};

export async function getUserDetail(db: PrismaClient, actorId: string, userId: string): Promise<UserDetail> {
  await assertAdmin(db, actorId);
  const user = await db.user.findUnique({
    where: { id: userId },
    include: { restrictions: { where: { liftedAt: null }, orderBy: { createdAt: "asc" } } },
  });
  if (!user) throw new NotFoundError("Unknown user");
  return {
    id: user.id,
    name: user.name,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    country: user.country,
    role: user.role,
    verificationStatus: user.verificationStatus,
    isSample: user.isSample,
    createdAt: user.createdAt,
    suspendedAt: user.suspendedAt,
    restrictions: user.restrictions.map((r) => ({ kind: r.kind, reason: r.reason, createdAt: r.createdAt })),
  };
}

const profileSchema = z.object({ firstName: v.firstName, lastName: v.lastName, country: v.country, phone: v.phone });

export async function updateProfile(
  db: PrismaClient,
  input: { actorId: string; userId: string; firstName: string; lastName: string; country: string; phone: string },
): Promise<void> {
  await assertAdmin(db, input.actorId);
  const next = parseOrThrow(profileSchema, input);
  await db.$transaction(async (tx) => {
    const before = await loadUser(tx, input.userId);
    await tx.user.update({ where: { id: before.id }, data: { ...next, name: `${next.firstName} ${next.lastName}` } });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "user.update",
      targetType: "User",
      targetId: before.id,
      userId: before.id,
      meta: {
        before: { firstName: before.firstName, lastName: before.lastName, country: before.country, phone: before.phone },
        after: next,
      },
    });
  });
}

export async function setVerification(
  db: PrismaClient,
  input: { actorId: string; userId: string; status: VerificationStatus; reason: string },
): Promise<void> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  if (!(VERIFICATION_STATUSES as readonly string[]).includes(input.status)) throw new ValidationError("Unknown verification status");
  await db.$transaction(async (tx) => {
    const before = await loadUser(tx, input.userId);
    await tx.user.update({ where: { id: before.id }, data: { verificationStatus: input.status } });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "user.verification_set",
      targetType: "User",
      targetId: before.id,
      userId: before.id,
      meta: { from: before.verificationStatus, to: input.status, reason },
    });
  });
}

const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address"));

export async function changeEmail(
  db: PrismaClient,
  input: { actorId: string; userId: string; email: string },
  send: (mail: Mail) => Promise<void> = sendMail,
): Promise<void> {
  await assertAdmin(db, input.actorId);
  const email = parseOrThrow(emailSchema, input.email);
  let oldEmail = "";
  try {
    await db.$transaction(async (tx) => {
      const before = await loadUser(tx, input.userId);
      if (before.email === email) throw new ValidationError("That is already the user's email address");
      oldEmail = before.email;
      await tx.user.update({ where: { id: before.id }, data: { email } });
      await writeAudit(tx, {
        actorId: input.actorId,
        action: "user.email_change",
        targetType: "User",
        targetId: before.id,
        userId: before.id,
        meta: { from: before.email, to: email },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ValidationError("That email address is already in use");
    }
    throw error;
  }
  // The change is committed; a failed notice must not undo it.
  const notice = (to: string, text: string) =>
    send({ to, subject: "Your email address was changed", text }).catch((e) => console.error("[mail] could not send email-change notice", e));
  await Promise.all([
    notice(oldEmail, `The email address on your account was changed to ${email} by an administrator. If this was not expected, contact support.`),
    notice(email, `This address is now the email address on your account. If this was not expected, contact support.`),
  ]);
}
```

- [ ] **Step 4: Run the tests**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/users.db.test.ts`
Expected: PASS. If the `"%"` or `"_"` search returns every user, Prisma is not escaping wildcards: escape them in `search` (`search.replace(/[\\%_]/g, "\\$&")`) and note a Ruling in the ledger.

- [ ] **Step 5: Commit**

```bash
git add src/lib/admin/users.ts src/lib/admin/users.db.test.ts
git commit -m "feat: admin users list, detail, profile, verification and email change"
```

---

### Task 4: Restrictions domain

**Files:**
- Create: `src/lib/admin/restrictions.ts`
- Test: `src/lib/admin/restrictions.db.test.ts`

**Interfaces:**
- Consumes: `assertAdmin`, `writeAudit`, `loadUser`, `requireReason`, `RestrictedError`.
- Produces:
  - `restrictUser(db: PrismaClient, input: { actorId; userId; kind: RestrictionKind; reason }): Promise<void>`
  - `liftRestriction(db: PrismaClient, input: { actorId; userId; kind; reason }): Promise<void>`
  - `getActiveRestrictions(db: Db, userId: string): Promise<{ kind; reason; createdAt }[]>`
  - `assertCanWithdraw(db: Db, userId: string): Promise<void>` and `assertCanTrade(db, userId)`: throw `RestrictedError` for the matching lock or SUSPENDED.
  - `suspensionMessage(db: Db, userId: string): Promise<string | null>`: `"Your account is suspended: <reason>. Contact support."` or null.

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/admin/restrictions.db.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import { RestrictedError } from "@/lib/admin/errors";
import {
  assertCanTrade, assertCanWithdraw, getActiveRestrictions, liftRestriction, restrictUser, suspensionMessage,
} from "@/lib/admin/restrictions";
import { NotAdminError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";
import { randomUUID } from "node:crypto";

let admin: string;
let userId: string;
beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
});

describe("suspension", () => {
  it("creates the restriction, sets suspendedAt, deletes every session and audits, in one go", async () => {
    await db.session.createMany({
      data: [1, 2].map((i) => ({ id: randomUUID(), token: `t${i}`, userId, expiresAt: new Date(Date.now() + 1e6) })),
    });
    await restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "chargeback" });
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.suspendedAt).toBeInstanceOf(Date);
    expect(await db.session.count({ where: { userId } })).toBe(0);
    expect(await suspensionMessage(db, userId)).toBe("Your account is suspended: chargeback. Contact support.");
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "user.suspend" } })).meta).toMatchObject({ reason: "chargeback" });
  });

  it("lifts, clears suspendedAt, keeps the history and audits the reason", async () => {
    await restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "chargeback" });
    await liftRestriction(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "resolved" });
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).suspendedAt).toBeNull();
    expect(await suspensionMessage(db, userId)).toBeNull();
    const row = await db.userRestriction.findFirstOrThrow({ where: { userId } });
    expect(row).toMatchObject({ liftedBy: admin });
    expect(row.liftedAt).toBeInstanceOf(Date);
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "user.unsuspend" } })).meta).toMatchObject({ reason: "resolved" });
  });

  it("a second suspension of the same user is refused, even when submitted at the same time", async () => {
    const results = await Promise.allSettled([
      restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "a" }),
      restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "b" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(ValidationError);
    expect(await db.userRestriction.count({ where: { userId } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "user.suspend" } })).toBe(1);
  });
});

describe("locks and enforcement points", () => {
  it("withdrawal lock blocks withdrawing only, trading lock blocks trading only, suspension blocks both", async () => {
    await restrictUser(db, { actorId: admin, userId, kind: "WITHDRAWALS_LOCKED", reason: "review" });
    await expect(assertCanWithdraw(db, userId)).rejects.toThrow(RestrictedError);
    await expect(assertCanTrade(db, userId)).resolves.toBeUndefined();
    await liftRestriction(db, { actorId: admin, userId, kind: "WITHDRAWALS_LOCKED", reason: "ok" });
    await restrictUser(db, { actorId: admin, userId, kind: "TRADING_LOCKED", reason: "review" });
    await expect(assertCanTrade(db, userId)).rejects.toThrow(/Trading is locked: review/);
    await expect(assertCanWithdraw(db, userId)).resolves.toBeUndefined();
    await restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "fraud" });
    await expect(assertCanWithdraw(db, userId)).rejects.toThrow(/suspended: fraud/);
    await expect(assertCanTrade(db, userId)).rejects.toThrow(/suspended: fraud/);
    expect((await getActiveRestrictions(db, userId)).map((r) => r.kind).sort()).toEqual(["SUSPENDED", "TRADING_LOCKED"]);
  });
});

describe("protection and validation", () => {
  it("refuses to restrict an admin, or the acting admin, and writes nothing", async () => {
    const otherAdmin = (await createUser("ADMIN")).user.id;
    await expect(restrictUser(db, { actorId: admin, userId: otherAdmin, kind: "SUSPENDED", reason: "x" })).rejects.toThrow(/Administrators cannot be restricted/);
    await expect(restrictUser(db, { actorId: admin, userId: admin, kind: "TRADING_LOCKED", reason: "x" })).rejects.toThrow(ValidationError);
    expect(await db.userRestriction.count()).toBe(0);
    expect(await db.auditLog.count()).toBe(0);
  });

  it("requires a reason, a known user and an admin actor; lifting needs an active restriction", async () => {
    await expect(restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "  " })).rejects.toThrow(ValidationError);
    await expect(restrictUser(db, { actorId: admin, userId: "nope", kind: "SUSPENDED", reason: "x" })).rejects.toThrow(NotFoundError);
    await expect(restrictUser(db, { actorId: userId, userId, kind: "SUSPENDED", reason: "x" })).rejects.toThrow(NotAdminError);
    await expect(liftRestriction(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "x" })).rejects.toThrow(/No active/);
    expect(await db.auditLog.count()).toBe(0);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/restrictions.db.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement `src/lib/admin/restrictions.ts`**

```ts
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { RestrictionKind } from "@/generated/prisma/enums";
import { RestrictedError } from "@/lib/admin/errors";
import { loadUser } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { requireReason } from "@/lib/ledger/admin";
import { ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";

const AUDIT: Record<RestrictionKind, { on: string; off: string }> = {
  SUSPENDED: { on: "user.suspend", off: "user.unsuspend" },
  WITHDRAWALS_LOCKED: { on: "user.lock_withdrawals", off: "user.unlock_withdrawals" },
  TRADING_LOCKED: { on: "user.lock_trading", off: "user.unlock_trading" },
};

type Input = { actorId: string; userId: string; kind: RestrictionKind; reason: string };

export async function restrictUser(db: PrismaClient, input: Input): Promise<void> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  if (input.userId === input.actorId) throw new ValidationError("Administrators cannot be restricted");
  try {
    await db.$transaction(async (tx) => {
      const target = await loadUser(tx, input.userId);
      if (target.role === "ADMIN") throw new ValidationError("Administrators cannot be restricted");
      await tx.userRestriction.create({ data: { userId: target.id, kind: input.kind, reason, createdBy: input.actorId } });
      if (input.kind === "SUSPENDED") {
        await tx.user.update({ where: { id: target.id }, data: { suspendedAt: new Date() } });
        await tx.session.deleteMany({ where: { userId: target.id } });
      }
      await writeAudit(tx, {
        actorId: input.actorId,
        action: AUDIT[input.kind].on,
        targetType: "User",
        targetId: target.id,
        userId: target.id,
        meta: { reason },
      });
    });
  } catch (error) {
    // The partial unique index allows one active restriction of each kind per user.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ValidationError("The user already has this restriction");
    }
    throw error;
  }
}

export async function liftRestriction(db: PrismaClient, input: Input): Promise<void> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  await db.$transaction(async (tx) => {
    const target = await loadUser(tx, input.userId);
    const lifted = await tx.userRestriction.updateMany({
      where: { userId: target.id, kind: input.kind, liftedAt: null },
      data: { liftedAt: new Date(), liftedBy: input.actorId },
    });
    if (lifted.count === 0) throw new ValidationError("No active restriction of that kind");
    if (input.kind === "SUSPENDED") await tx.user.update({ where: { id: target.id }, data: { suspendedAt: null } });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: AUDIT[input.kind].off,
      targetType: "User",
      targetId: target.id,
      userId: target.id,
      meta: { reason },
    });
  });
}

export async function getActiveRestrictions(db: Db, userId: string) {
  const rows = await db.userRestriction.findMany({ where: { userId, liftedAt: null }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => ({ kind: r.kind, reason: r.reason, createdAt: r.createdAt }));
}

async function assertNotRestricted(db: Db, userId: string, lock: RestrictionKind): Promise<void> {
  const row = await db.userRestriction.findFirst({
    where: { userId, liftedAt: null, kind: { in: ["SUSPENDED", lock] } },
    orderBy: { kind: "desc" }, // SUSPENDED sorts after the lock kinds, so it is reported first
  });
  if (row) throw new RestrictedError(row.kind, row.reason);
}

/** Sub-project 3 calls this before it creates a withdrawal request. */
export const assertCanWithdraw = (db: Db, userId: string) => assertNotRestricted(db, userId, "WITHDRAWALS_LOCKED");
/** Sub-project 4 calls this before it places a trade. */
export const assertCanTrade = (db: Db, userId: string) => assertNotRestricted(db, userId, "TRADING_LOCKED");

export async function suspensionMessage(db: Db, userId: string): Promise<string | null> {
  const row = await db.userRestriction.findFirst({ where: { userId, kind: "SUSPENDED", liftedAt: null } });
  return row ? `Your account is suspended: ${row.reason}. Contact support.` : null;
}
```

Note: `orderBy: { kind: "desc" }` relies on the enum's declared order (SUSPENDED first in the enum, so it sorts lowest). If the test "suspension blocks both" reports a lock instead of the suspension, change to `orderBy: { kind: "asc" }`.

- [ ] **Step 4: Run the tests**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/restrictions.db.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/admin/restrictions.ts src/lib/admin/restrictions.db.test.ts
git commit -m "feat: admin restrictions (suspend, lock withdrawals, lock trading) with enforcement helpers"
```

---

### Task 5: Enforce suspension at sign-in and on every request

**Files:**
- Modify: `src/lib/auth.ts` (session create hook), `src/lib/session.ts` (`requireUser`)
- Create: `src/app/suspended/page.tsx`, `src/app/suspended/sign-out-button.tsx`
- Test: `src/lib/admin/suspension-gate.db.test.ts`; e2e later (Task 16)

**Interfaces:**
- Consumes: `suspensionMessage`, `getActiveRestrictions`.
- Produces: a suspended user cannot create a session (Better Auth refuses with the reason); `requireUser()` redirects a suspended user to `/suspended`.

- [ ] **Step 1: Write the failing test** (the gate is real code: call Better Auth sign-in against the test database)

```ts
// src/lib/admin/suspension-gate.db.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import { auth } from "@/lib/auth";
import { restrictUser } from "@/lib/admin/restrictions";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

const PASSWORD = "correct horse battery";

beforeEach(resetDb);

async function signUp(email: string) {
  return auth.api.signUpEmail({
    body: { email, password: PASSWORD, name: "Ada Lovelace", firstName: "Ada", lastName: "Lovelace", country: "GB", phone: "+442071234567", accountCurrency: "USD" },
  });
}

describe("sign-in gate", () => {
  it("lets an active user sign in and refuses a suspended one with the reason", async () => {
    const admin = (await createUser("ADMIN")).user.id;
    const created = await signUp("gate@example.com");
    const ok = await auth.api.signInEmail({ body: { email: "gate@example.com", password: PASSWORD } });
    expect(ok.user.id).toBe(created.user.id);

    await restrictUser(db, { actorId: admin, userId: created.user.id, kind: "SUSPENDED", reason: "chargeback" });
    await expect(auth.api.signInEmail({ body: { email: "gate@example.com", password: PASSWORD } })).rejects.toThrow(/suspended: chargeback/);
    expect(await db.session.count({ where: { userId: created.user.id } })).toBe(0);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/suspension-gate.db.test.ts`
Expected: FAIL (the suspended sign-in succeeds).

- [ ] **Step 3: Add the session hook in `src/lib/auth.ts`**

Import `import { suspensionMessage } from "@/lib/admin/restrictions";` and, inside `databaseHooks`, add next to `user`:

```ts
    session: {
      create: {
        // A suspended user cannot start a session. Suspending also deletes existing sessions.
        before: async (session) => {
          const message = await suspensionMessage(prisma, session.userId);
          if (message) throw new APIError("FORBIDDEN", { message });
        },
      },
    },
```

- [ ] **Step 4: Gate `requireUser` and add the Suspended page**

In `src/lib/session.ts`, in `requireUser`, after the null check: `if (user.suspendedAt) redirect("/suspended");`.

```tsx
// src/app/suspended/page.tsx
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/app/suspended/sign-out-button";
import { prisma } from "@/lib/db";
import { getActiveRestrictions } from "@/lib/admin/restrictions";
import { getSessionUser } from "@/lib/session";

export const metadata: Metadata = { title: "Account suspended" };

export default async function SuspendedPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!user.suspendedAt) redirect("/dashboard");
  const reason = (await getActiveRestrictions(prisma, user.id)).find((r) => r.kind === "SUSPENDED")?.reason;
  return (
    <main className="grid min-h-screen place-items-center p-6 text-center">
      <div className="max-w-md">
        <h1 className="text-2xl font-semibold">Your account is suspended</h1>
        {reason && <p className="mt-3 text-muted-foreground">Reason: {reason}</p>}
        <p className="mt-3 text-muted-foreground">Contact support if you think this is a mistake.</p>
        <SignOutButton />
      </div>
    </main>
  );
}
```

```tsx
// src/app/suspended/sign-out-button.tsx
"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  return (
    <Button
      className="mt-6 h-11"
      onClick={async () => {
        await authClient.signOut();
        router.push("/login");
        router.refresh();
      }}
    >
      Log out
    </Button>
  );
}
```

- [ ] **Step 5: Run the test, typecheck, and the existing unit suite**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/suspension-gate.db.test.ts`, then `pnpm typecheck && pnpm test`
Expected: PASS; no type errors; unit tests still green (`session.test.ts` is unaffected).

- [ ] **Step 6: Commit**

```bash
git add src/lib/auth.ts src/lib/session.ts src/app/suspended src/lib/admin/suspension-gate.db.test.ts
git commit -m "feat: suspended users cannot sign in and are stopped on every request"
```

---

### Task 6: Funding domain (balances, totals, history)

**Files:**
- Create: `src/lib/admin/funding.ts`
- Modify: `src/lib/summary.ts` (export `loadAccountSummary(db, userId)`; `getAccountSummary` wraps it)
- Test: `src/lib/admin/funding.db.test.ts`

**Interfaces:**
- Consumes: `adminCredit`, `adminDebit`, `adminSet`, `resetDemoAccount`, `getAccountId`, `ensureTradingAccounts`, `getBalances`, `getTotalValueUsd`, `listEntries`.
- Produces:
  - `type FundAction = "ADD" | "REMOVE" | "SET"`
  - `fundUser(db: PrismaClient, input: { actorId; userId; mode: AccountMode; symbol: string; action: FundAction; amount: string; reason: string; idempotencyKey?: string | null }): Promise<PostResult>`
  - `resetDemo(db, input: { actorId; userId; reason; idempotencyKey? }): Promise<PostResult>`
  - `type HoldingView = { symbol; name; kind; available: string; locked: string; valueUsd: string }`
  - `getUserFinancials(db, actorId, userId): Promise<{ real: { totalValueUsd: string; deposits: string; withdrawals: string }; holdings: Record<AccountMode, HoldingView[]> }>`
  - `type HistoryRow = { id; createdAt: Date; type: LedgerEntryType; symbol: string; bucket: Bucket; amount: string; reason: string | null; actorId: string | null }`
  - `listUserHistory(db, actorId, userId, mode, cursor?: string): Promise<{ rows: HistoryRow[]; nextCursor: string | null }>`

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/admin/funding.db.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import { fundUser, getUserFinancials, listUserHistory, resetDemo } from "@/lib/admin/funding";
import { InsufficientFundsError, NotAdminError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { runPosting } from "@/lib/ledger/post";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let admin: string;
let userId: string;
let ids: { REAL: string; DEMO: string };
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  ids = u.accountIds;
});

const base = () => ({ actorId: admin, userId, reason: "test" });

describe("fundUser", () => {
  it("adds, removes and sets in the chosen mode, each audited with the reason", async () => {
    await fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount: "100" });
    await fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "REMOVE", amount: "30" });
    await fundUser(db, { ...base(), mode: "DEMO", symbol: "BTC", action: "SET", amount: "2.5" });
    const fin = await getUserFinancials(db, admin, userId);
    expect(fin.holdings.REAL.map((h) => [h.symbol, h.available])).toEqual([["USD", "70"]]);
    expect(fin.holdings.DEMO.map((h) => [h.symbol, h.available])).toEqual([["BTC", "2.5"]]);
    expect(await db.auditLog.count({ where: { action: { in: ["balance.credit", "balance.debit", "balance.set"] } } })).toBe(3);
  });

  it("refuses removing more than is available, bad amounts, unknown assets, non-admins, unknown users", async () => {
    await expect(fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "REMOVE", amount: "1" })).rejects.toThrow(InsufficientFundsError);
    await expect(fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount: "1e3" })).rejects.toThrow(ValidationError);
    await expect(fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount: "0" })).rejects.toThrow(ValidationError);
    await expect(fundUser(db, { ...base(), mode: "REAL", symbol: "NOPE", action: "ADD", amount: "1" })).rejects.toThrow(NotFoundError);
    await expect(fundUser(db, { ...base(), actorId: userId, mode: "REAL", symbol: "USD", action: "ADD", amount: "1" })).rejects.toThrow(NotAdminError);
    await expect(fundUser(db, { ...base(), userId: "nope", mode: "REAL", symbol: "USD", action: "ADD", amount: "1" })).rejects.toThrow(NotFoundError);
    await expect(fundUser(db, { ...base(), mode: "BOGUS" as never, symbol: "USD", action: "ADD", amount: "1" })).rejects.toThrow(ValidationError);
    expect(await db.ledgerEntry.count()).toBe(0);
    expect(await db.auditLog.count()).toBe(0);
  });

  it("a double-submitted form (same key) credits once; the same key for another user is refused", async () => {
    const other = await createUser();
    const form = { ...base(), mode: "REAL" as const, symbol: "USD", action: "ADD" as const, amount: "50", idempotencyKey: "form-1" };
    const first = await fundUser(db, form);
    const second = await fundUser(db, form);
    expect(second.replayed).toBe(true);
    expect(second.groupId).toBe(first.groupId);
    expect((await getUserFinancials(db, admin, userId)).holdings.REAL[0].available).toBe("50");
    await expect(fundUser(db, { ...form, userId: other.user.id })).rejects.toThrow(/idempotency key/i);
  });

  it("two admins crediting at once both land; two concurrent debits of the same funds let one through", async () => {
    const admin2 = (await createUser("ADMIN")).user.id;
    await Promise.all([
      fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount: "40" }),
      fundUser(db, { ...base(), actorId: admin2, mode: "REAL", symbol: "USD", action: "ADD", amount: "60" }),
    ]);
    expect((await getUserFinancials(db, admin, userId)).holdings.REAL[0].available).toBe("100");
    const debits = await Promise.allSettled([
      fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "REMOVE", amount: "70" }),
      fundUser(db, { ...base(), actorId: admin2, mode: "REAL", symbol: "USD", action: "REMOVE", amount: "70" }),
    ]);
    expect(debits.filter((d) => d.status === "fulfilled")).toHaveLength(1);
    expect((await getUserFinancials(db, admin, userId)).holdings.REAL[0].available).toBe("30");
  });
});

describe("resetDemo", () => {
  it("zeroes the DEMO account only and refuses non-admins", async () => {
    await fundUser(db, { ...base(), mode: "DEMO", symbol: "USD", action: "ADD", amount: "500" });
    await fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount: "500" });
    await expect(resetDemo(db, { actorId: userId, userId, reason: "x" })).rejects.toThrow(NotAdminError);
    await resetDemo(db, { ...base(), reason: "fresh start" });
    const fin = await getUserFinancials(db, admin, userId);
    expect(fin.holdings.DEMO).toEqual([]);
    expect(fin.holdings.REAL[0].available).toBe("500");
  });
});

describe("getUserFinancials", () => {
  it("totals REAL value, deposits and withdrawals; admin credits are not deposits; locked funds are shown", async () => {
    await fundUser(db, { ...base(), mode: "REAL", symbol: "BTC", action: "ADD", amount: "0.1" });
    await runPosting(db, { legs: [{ accountId: ids.REAL, symbol: "USD", bucket: "AVAILABLE", amount: "200" }], type: "DEPOSIT" });
    await runPosting(db, { legs: [{ accountId: ids.REAL, symbol: "USD", bucket: "AVAILABLE", amount: "-50" }, { accountId: ids.REAL, symbol: "USD", bucket: "LOCKED", amount: "50" }], type: "HOLD" });
    const fin = await getUserFinancials(db, admin, userId);
    expect(fin.real).toMatchObject({ totalValueUsd: "4650", deposits: "200", withdrawals: "0" });
    const usd = fin.holdings.REAL.find((h) => h.symbol === "USD");
    expect(usd).toMatchObject({ available: "150", locked: "50" });
    await expect(getUserFinancials(db, userId, userId)).rejects.toThrow(NotAdminError);
  });
});

describe("listUserHistory", () => {
  it("lists newest first with the actor and reason, pages with a cursor, and is per mode", async () => {
    for (const amount of ["1", "2", "3"]) await fundUser(db, { ...base(), mode: "REAL", symbol: "USD", action: "ADD", amount, reason: `r${amount}` });
    await fundUser(db, { ...base(), mode: "DEMO", symbol: "USD", action: "ADD", amount: "9" });
    const page1 = await listUserHistory(db, admin, userId, "REAL");
    expect(page1.rows.map((r) => r.amount)).toEqual(["3", "2", "1"]);
    expect(page1.rows[0]).toMatchObject({ type: "ADMIN_ADJUSTMENT", symbol: "USD", bucket: "AVAILABLE", reason: "r3", actorId: admin });
    expect((await listUserHistory(db, admin, userId, "DEMO")).rows).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/funding.db.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Refactor `src/lib/summary.ts`**

Replace the file body so the query lives in an exported function that takes a client and throws, and `getAccountSummary` wraps it:

```ts
import { ensureTradingAccounts } from "@/lib/accounts";
import { prisma } from "@/lib/db";
import type { Db } from "@/lib/ledger/types";

export type AccountSummary = {
  totalDeposits: number;
  totalWithdrawals: number;
  totalProfits: number;
  totalTrades: number;
};

const EMPTY: AccountSummary = { totalDeposits: 0, totalWithdrawals: 0, totalProfits: 0, totalTrades: 0 };

/** REAL account only. Deposits and withdrawals in USD at the price captured when each entry was posted; admin adjustments are not deposits. */
export async function loadAccountSummary(db: Db, userId: string): Promise<AccountSummary> {
  const ids = await ensureTradingAccounts(db, userId);
  const rows = await db.$queryRaw<{ type: string; total: string }[]>`
    SELECT "type"::text AS type, COALESCE(SUM(ABS("amount") * "usdPrice"), 0)::text AS total
    FROM "LedgerEntry"
    WHERE "accountId" = ${ids.REAL} AND "type" IN ('DEPOSIT', 'WITHDRAWAL')
    GROUP BY "type"`;
  const total = (type: string) => Number(rows.find((row) => row.type === type)?.total ?? 0);
  return { ...EMPTY, totalDeposits: total("DEPOSIT"), totalWithdrawals: total("WITHDRAWAL") };
}

/** Never throws: a failed lookup shows zeros rather than breaking every page. */
export async function getAccountSummary(userId: string): Promise<AccountSummary> {
  try {
    return await loadAccountSummary(prisma, userId);
  } catch (error) {
    console.error("[summary] could not load account summary", error);
    return { ...EMPTY };
  }
}
```

The admin page needs exact decimals, so `getUserFinancials` computes its own strings (below) rather than reusing the number-valued summary.

- [ ] **Step 4: Implement `src/lib/admin/funding.ts`**

```ts
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { AccountMode, AssetKind, Bucket, LedgerEntryType } from "@/generated/prisma/enums";
import { ensureTradingAccounts, getAccountId } from "@/lib/accounts";
import { loadUser } from "@/lib/admin/guard";
import { adminCredit, adminDebit, adminSet, resetDemoAccount } from "@/lib/ledger/admin";
import { getBalances } from "@/lib/ledger/balances";
import { ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { listEntries } from "@/lib/ledger/history";
import type { PostResult } from "@/lib/ledger/post";
import { ACCOUNT_MODES } from "@/lib/mode";

export type FundAction = "ADD" | "REMOVE" | "SET";
const ACTIONS: FundAction[] = ["ADD", "REMOVE", "SET"];

function checkMode(mode: string): AccountMode {
  if (!(ACCOUNT_MODES as readonly string[]).includes(mode)) throw new ValidationError("Choose the real or the demo account");
  return mode as AccountMode;
}

export async function fundUser(
  db: PrismaClient,
  input: {
    actorId: string; userId: string; mode: AccountMode; symbol: string; action: FundAction;
    amount: string; reason: string; idempotencyKey?: string | null;
  },
): Promise<PostResult> {
  await assertAdmin(db, input.actorId);
  const mode = checkMode(input.mode);
  if (!ACTIONS.includes(input.action)) throw new ValidationError("Choose add, remove or set");
  await loadUser(db, input.userId);
  await ensureTradingAccounts(db, input.userId);
  const accountId = await getAccountId(db, input.userId, mode);
  const common = { actorId: input.actorId, accountId, symbol: input.symbol, reason: input.reason, idempotencyKey: input.idempotencyKey };
  if (input.action === "ADD") return adminCredit(db, { ...common, amount: input.amount });
  if (input.action === "REMOVE") return adminDebit(db, { ...common, amount: input.amount });
  return adminSet(db, { ...common, target: input.amount });
}

export async function resetDemo(
  db: PrismaClient,
  input: { actorId: string; userId: string; reason: string; idempotencyKey?: string | null },
): Promise<PostResult> {
  await assertAdmin(db, input.actorId);
  await loadUser(db, input.userId);
  await ensureTradingAccounts(db, input.userId);
  const accountId = await getAccountId(db, input.userId, "DEMO");
  return resetDemoAccount(db, { actorId: input.actorId, accountId, reason: input.reason, idempotencyKey: input.idempotencyKey });
}

export type HoldingView = { symbol: string; name: string; kind: AssetKind; available: string; locked: string; valueUsd: string };

export async function getUserFinancials(db: PrismaClient, actorId: string, userId: string) {
  await assertAdmin(db, actorId);
  await loadUser(db, userId);
  const ids = await ensureTradingAccounts(db, userId);
  const view = async (mode: AccountMode): Promise<HoldingView[]> =>
    (await getBalances(db, ids[mode])).map((h) => ({
      symbol: h.symbol, name: h.name, kind: h.kind,
      available: h.available.toFixed(), locked: h.locked.toFixed(), valueUsd: h.valueUsd.toFixed(),
    }));
  const [demo, real] = await Promise.all([view("DEMO"), view("REAL")]);
  const sums = await db.$queryRaw<{ type: string; total: string }[]>`
    SELECT "type"::text AS type, COALESCE(SUM(ABS("amount") * "usdPrice"), 0)::text AS total
    FROM "LedgerEntry"
    WHERE "accountId" = ${ids.REAL} AND "type" IN ('DEPOSIT', 'WITHDRAWAL')
    GROUP BY "type"`;
  const sum = (type: string) => new Prisma.Decimal(sums.find((r) => r.type === type)?.total ?? 0).toFixed();
  const totalValue = real.reduce((acc, h) => acc.plus(h.valueUsd), new Prisma.Decimal(0));
  return {
    real: { totalValueUsd: totalValue.toFixed(), deposits: sum("DEPOSIT"), withdrawals: sum("WITHDRAWAL") },
    holdings: { DEMO: demo, REAL: real } as Record<AccountMode, HoldingView[]>,
  };
}

export type HistoryRow = {
  id: string; createdAt: Date; type: LedgerEntryType; symbol: string; bucket: Bucket;
  amount: string; reason: string | null; actorId: string | null;
};

export async function listUserHistory(db: PrismaClient, actorId: string, userId: string, mode: AccountMode, cursor?: string) {
  await assertAdmin(db, actorId);
  checkMode(mode);
  await loadUser(db, userId);
  const ids = await ensureTradingAccounts(db, userId);
  const { entries, nextCursor } = await listEntries(db, ids[mode], { limit: 25, cursor });
  const rows: HistoryRow[] = entries.map((e) => ({
    id: e.id, createdAt: e.createdAt, type: e.type, symbol: e.asset.symbol, bucket: e.bucket,
    amount: e.amount.toFixed(), reason: e.reason, actorId: e.actorId,
  }));
  return { rows, nextCursor };
}
```

- [ ] **Step 5: Run the tests and the whole suite**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/funding.db.test.ts` then `pnpm test && pnpm test:db`
Expected: PASS everywhere (the seams test still passes with the refactored summary).

- [ ] **Step 6: Commit**

```bash
git add src/lib/summary.ts src/lib/admin/funding.ts src/lib/admin/funding.db.test.ts
git commit -m "feat: admin funding, demo reset, balances and history for any user"
```

---

### Task 7: Wallet address administration

**Files:**
- Create: `src/lib/admin/wallets.ts`
- Test: `src/lib/admin/wallets.db.test.ts`

**Interfaces:**
- Consumes: `setDepositAddress` (existing), `ASSET_NETWORKS`, `NETWORKS`, `assertAdmin`, `writeAudit`, `getAsset`.
- Produces:
  - `type AddressSlot = { symbol: string; network: NetworkCode; networkLabel: string; mode: AccountMode; address: string | null; enabled: boolean; source: "user" | "global" | "none" }`
  - `listAddressSlots(db: PrismaClient, actorId: string, input: { mode: AccountMode; userId?: string }): Promise<AddressSlot[]>`: one slot per allowed asset and network pair. Without `userId` only global rows count. With `userId` the user's own row wins even when disabled.
  - `clearUserAddress(db, input: { actorId; userId; symbol; network; mode }): Promise<void>`: deletes the user's override (audit `deposit_address.clear`), so the global address applies again.

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/admin/wallets.db.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import { clearUserAddress, listAddressSlots } from "@/lib/admin/wallets";
import { NotAdminError, ValidationError } from "@/lib/ledger/errors";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const EVM_A = "0x" + "a".repeat(40);
const EVM_B = "0x" + "b".repeat(40);
let admin: string;
let userId: string;
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
});

describe("listAddressSlots", () => {
  it("lists every allowed asset and network pair, empty until an address is set", async () => {
    const slots = await listAddressSlots(db, admin, { mode: "REAL" });
    expect(slots.map((s) => `${s.symbol}:${s.network}`)).toEqual([
      "BTC:BITCOIN", "ETH:ERC20", "USDC:ERC20", "USDC:BEP20", "USDT:ERC20", "USDT:TRC20", "USDT:BEP20",
    ].sort());
    expect(slots.every((s) => s.source === "none" && s.address === null)).toBe(true);
  });

  it("shows the global address, and the user's own override instead of it, per mode", async () => {
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: EVM_A });
    const global = await listAddressSlots(db, admin, { mode: "REAL" });
    expect(global.find((s) => s.symbol === "ETH")).toMatchObject({ address: EVM_A, source: "global", enabled: true });
    expect((await listAddressSlots(db, admin, { mode: "DEMO" })).find((s) => s.symbol === "ETH")?.source).toBe("none");

    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", userId, address: EVM_B });
    expect((await listAddressSlots(db, admin, { mode: "REAL", userId })).find((s) => s.symbol === "ETH")).toMatchObject({ address: EVM_B, source: "user" });
    expect((await listAddressSlots(db, admin, { mode: "REAL" })).find((s) => s.symbol === "ETH")).toMatchObject({ address: EVM_A, source: "global" });
  });

  it("a disabled user override still wins, and shows as disabled", async () => {
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: EVM_A });
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", userId, address: EVM_B, enabled: false });
    expect((await listAddressSlots(db, admin, { mode: "REAL", userId })).find((s) => s.symbol === "ETH")).toMatchObject({ source: "user", enabled: false });
  });

  it("refuses non-admins", async () => {
    await expect(listAddressSlots(db, userId, { mode: "REAL" })).rejects.toThrow(NotAdminError);
  });
});

describe("clearUserAddress", () => {
  it("removes the override so the global address applies again, and audits it", async () => {
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: EVM_A });
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", userId, address: EVM_B });
    await clearUserAddress(db, { actorId: admin, userId, symbol: "ETH", network: "ERC20", mode: "REAL" });
    expect((await listAddressSlots(db, admin, { mode: "REAL", userId })).find((s) => s.symbol === "ETH")).toMatchObject({ address: EVM_A, source: "global" });
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "deposit_address.clear" } })).meta).toMatchObject({ symbol: "ETH", from: EVM_B });
    await expect(clearUserAddress(db, { actorId: admin, userId, symbol: "ETH", network: "ERC20", mode: "REAL" })).rejects.toThrow(ValidationError);
    await expect(clearUserAddress(db, { actorId: userId, userId, symbol: "ETH", network: "ERC20", mode: "REAL" })).rejects.toThrow(NotAdminError);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/wallets.db.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement `src/lib/admin/wallets.ts`**

```ts
import type { PrismaClient } from "@/generated/prisma/client";
import type { AccountMode } from "@/generated/prisma/enums";
import { loadUser } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { ASSET_NETWORKS, NETWORKS, isAllowedPair, type NetworkCode } from "@/lib/wallets/networks";

export type AddressSlot = {
  symbol: string;
  network: NetworkCode;
  networkLabel: string;
  mode: AccountMode;
  address: string | null;
  enabled: boolean;
  source: "user" | "global" | "none";
};

export async function listAddressSlots(
  db: PrismaClient,
  actorId: string,
  input: { mode: AccountMode; userId?: string },
): Promise<AddressSlot[]> {
  await assertAdmin(db, actorId);
  const rows = await db.depositAddress.findMany({
    where: { mode: input.mode, OR: [{ userId: null }, ...(input.userId ? [{ userId: input.userId }] : [])] },
    include: { asset: true },
  });
  const slots: AddressSlot[] = [];
  for (const [symbol, networks] of Object.entries(ASSET_NETWORKS)) {
    for (const network of networks) {
      const forSlot = rows.filter((r) => r.asset.symbol === symbol && r.network === network);
      const row = forSlot.find((r) => r.userId !== null) ?? forSlot.find((r) => r.userId === null);
      slots.push({
        symbol, network, networkLabel: NETWORKS[network].label, mode: input.mode,
        address: row?.address ?? null,
        enabled: row?.enabled ?? false,
        source: row ? (row.userId ? "user" : "global") : "none",
      });
    }
  }
  return slots.sort((a, b) => `${a.symbol}:${a.network}`.localeCompare(`${b.symbol}:${b.network}`));
}

export async function clearUserAddress(
  db: PrismaClient,
  input: { actorId: string; userId: string; symbol: string; network: string; mode: AccountMode },
): Promise<void> {
  await assertAdmin(db, input.actorId);
  if (!isAllowedPair(input.symbol, input.network)) throw new ValidationError("That asset and network are not supported for deposits");
  await db.$transaction(async (tx) => {
    await loadUser(tx, input.userId);
    const asset = await getAsset(tx, input.symbol);
    const row = await tx.depositAddress.findFirst({
      where: { assetId: asset.id, network: input.network, mode: input.mode, userId: input.userId },
    });
    if (!row) throw new ValidationError("This user has no address override to clear");
    await tx.depositAddress.delete({ where: { id: row.id } });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "deposit_address.clear",
      targetType: "DepositAddress",
      targetId: row.id,
      userId: input.userId,
      meta: { symbol: input.symbol, network: input.network, mode: input.mode, from: row.address },
    });
  });
}
```

Note: the test's expected order is the sorted string order `BTC:BITCOIN, ETH:ERC20, USDC:BEP20, USDC:ERC20, USDT:BEP20, USDT:ERC20, USDT:TRC20`; the test sorts its own expectation with `.sort()` which matches `localeCompare` for these ASCII strings. If the comparison disagrees, compare as sets in the test and record a Ruling.

- [ ] **Step 4: Run the tests**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/wallets.db.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/admin/wallets.ts src/lib/admin/wallets.db.test.ts
git commit -m "feat: admin view of wallet address slots and per-user override removal"
```

---

### Task 8: Messaging domain (notifications, pop-ups, email, password reset)

**Files:**
- Create: `src/lib/admin/notify.ts`
- Test: `src/lib/admin/notify.db.test.ts`

**Interfaces:**
- Consumes: `assertAdmin`, `writeAudit`, `loadUser`, `parseOrThrow`, `sendMail`, `auth.api.requestPasswordReset`.
- Produces:
  - `sendNotification(db, { actorId; userId; title; body; popup: boolean }): Promise<void>`
  - `listNotifications(db: Db, userId, cursor?: string): Promise<{ rows: { id; title; body; createdAt: Date; read: boolean }[]; nextCursor: string | null }>` (user-facing, no admin check)
  - `unreadCount(db: Db, userId): Promise<number>`, `markAllRead(db, userId): Promise<void>`
  - `nextPopup(db, userId): Promise<{ id; title; body } | null>`, `markPopupShown(db, userId, id): Promise<void>`
  - `sendUserEmail(db, { actorId; userId; subject; body }, send?: (mail: Mail) => Promise<void>): Promise<void>`
  - `sendPasswordReset(db, { actorId; userId }, request?: (email: string) => Promise<unknown>): Promise<void>`

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/admin/notify.db.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import {
  listNotifications, markAllRead, markPopupShown, nextPopup, sendNotification, sendPasswordReset, sendUserEmail, unreadCount,
} from "@/lib/admin/notify";
import { NotAdminError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let admin: string;
let user: { id: string; email: string };
beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  user = (await createUser()).user;
});

describe("notifications", () => {
  it("creates, counts, lists newest first and marks read; hostile text is stored as plain text", async () => {
    await sendNotification(db, { actorId: admin, userId: user.id, title: "<b>Deposit</b>", body: "line1\nline2 <script>x</script>", popup: false });
    await sendNotification(db, { actorId: admin, userId: user.id, title: "Second", body: "b", popup: false });
    expect(await unreadCount(db, user.id)).toBe(2);
    const { rows } = await listNotifications(db, user.id);
    expect(rows.map((r) => r.title)).toEqual(["Second", "<b>Deposit</b>"]);
    await markAllRead(db, user.id);
    expect(await unreadCount(db, user.id)).toBe(0);
    expect((await listNotifications(db, user.id)).rows.every((r) => r.read)).toBe(true);
    expect(await db.auditLog.count({ where: { action: "notification.send" } })).toBe(2);
  });

  it("is per user: one user never sees or clears another's", async () => {
    const other = (await createUser()).user;
    await sendNotification(db, { actorId: admin, userId: user.id, title: "t", body: "b", popup: true });
    expect(await unreadCount(db, other.id)).toBe(0);
    expect(await nextPopup(db, other.id)).toBeNull();
    await markAllRead(db, other.id);
    expect(await unreadCount(db, user.id)).toBe(1);
  });

  it("a pop-up is offered once: after it is shown it does not come back", async () => {
    await sendNotification(db, { actorId: admin, userId: user.id, title: "Hello", body: "Make a deposit", popup: true });
    await sendNotification(db, { actorId: admin, userId: user.id, title: "Plain", body: "b", popup: false });
    const popup = await nextPopup(db, user.id);
    expect(popup).toMatchObject({ title: "Hello", body: "Make a deposit" });
    await markPopupShown(db, "someone-else", popup!.id);
    expect(await nextPopup(db, user.id)).not.toBeNull();
    await markPopupShown(db, user.id, popup!.id);
    expect(await nextPopup(db, user.id)).toBeNull();
  });

  it("validates lengths, requires an admin and an existing user, and writes nothing on failure", async () => {
    const ok = { actorId: admin, userId: user.id, title: "t", body: "b", popup: false };
    await expect(sendNotification(db, { ...ok, title: "" })).rejects.toThrow(ValidationError);
    await expect(sendNotification(db, { ...ok, title: "x".repeat(101) })).rejects.toThrow(ValidationError);
    await expect(sendNotification(db, { ...ok, body: "x".repeat(2001) })).rejects.toThrow(ValidationError);
    await expect(sendNotification(db, { ...ok, actorId: user.id })).rejects.toThrow(NotAdminError);
    await expect(sendNotification(db, { ...ok, userId: "nope" })).rejects.toThrow(NotFoundError);
    expect(await db.notification.count()).toBe(0);
    expect(await db.auditLog.count()).toBe(0);
  });
});

describe("sendUserEmail", () => {
  it("sends to the user's address and audits the subject only, never the body", async () => {
    const sent: { to: string; subject: string; text: string }[] = [];
    await sendUserEmail(db, { actorId: admin, userId: user.id, subject: "Your statement", body: "secret body" }, async (m) => void sent.push(m));
    expect(sent).toEqual([{ to: user.email, subject: "Your statement", text: "secret body" }]);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "email.send" } });
    expect(JSON.stringify(audit.meta)).toContain("Your statement");
    expect(JSON.stringify(audit.meta)).not.toContain("secret body");
  });

  it("rejects header injection and bad lengths; a failed send throws and records nothing", async () => {
    const noop = async () => {};
    const base = { actorId: admin, userId: user.id, subject: "s", body: "b" };
    await expect(sendUserEmail(db, { ...base, subject: "hi\r\nBcc: evil@example.com" }, noop)).rejects.toThrow(ValidationError);
    await expect(sendUserEmail(db, { ...base, subject: "x".repeat(151) }, noop)).rejects.toThrow(ValidationError);
    await expect(sendUserEmail(db, { ...base, body: "" }, noop)).rejects.toThrow(ValidationError);
    await expect(sendUserEmail(db, { ...base, body: "x".repeat(10_001) }, noop)).rejects.toThrow(ValidationError);
    await expect(sendUserEmail(db, base, async () => { throw new Error("smtp down"); })).rejects.toThrow(/Could not send the email/);
    await expect(sendUserEmail(db, { ...base, actorId: user.id }, noop)).rejects.toThrow(NotAdminError);
    expect(await db.auditLog.count()).toBe(0);
  });
});

describe("sendPasswordReset", () => {
  it("asks the auth system to email a reset link for that user and audits it", async () => {
    const asked: string[] = [];
    await sendPasswordReset(db, { actorId: admin, userId: user.id }, async (email) => void asked.push(email));
    expect(asked).toEqual([user.email]);
    expect(await db.auditLog.count({ where: { action: "user.reset_password_sent" } })).toBe(1);
    await expect(sendPasswordReset(db, { actorId: user.id, userId: user.id }, async () => {})).rejects.toThrow(NotAdminError);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/notify.db.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Check the reset API name**

Run: `grep -rn "requestPasswordReset\|forgetPassword" src/app/(auth)/reset-password/request-reset-form.tsx`
Use the same method name on the server: `auth.api.<name>({ body: { email, redirectTo } })`. If the server API name differs from the client name, list `Object.keys(auth.api)` with a one-line `pnpm exec tsx -e` script and pick the reset one.

- [ ] **Step 4: Implement `src/lib/admin/notify.ts`**

```ts
import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";
import { loadUser, parseOrThrow } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { auth } from "@/lib/auth";
import { sendMail, type Mail } from "@/lib/email";
import { ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";

const notificationSchema = z.object({
  title: z.string().trim().min(1, "A title is required").max(100, "The title is too long (maximum 100 characters)"),
  body: z.string().trim().min(1, "A message is required").max(2000, "The message is too long (maximum 2000 characters)"),
  popup: z.boolean(),
});

export async function sendNotification(
  db: PrismaClient,
  input: { actorId: string; userId: string; title: string; body: string; popup: boolean },
): Promise<void> {
  await assertAdmin(db, input.actorId);
  const data = parseOrThrow(notificationSchema, input);
  await db.$transaction(async (tx) => {
    const target = await loadUser(tx, input.userId);
    const row = await tx.notification.create({ data: { userId: target.id, createdBy: input.actorId, ...data } });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "notification.send",
      targetType: "Notification",
      targetId: row.id,
      userId: target.id,
      meta: { title: data.title, popup: data.popup },
    });
  });
}

export async function listNotifications(db: Db, userId: string, cursor?: string) {
  const limit = 25;
  const rows = await db.notification.findMany({
    where: { userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor } } : {}),
  });
  const page = rows.slice(0, limit);
  return {
    rows: page.map((n) => ({ id: n.id, title: n.title, body: n.body, createdAt: n.createdAt, read: n.readAt !== null })),
    nextCursor: rows.length > limit ? rows[limit].id : null,
  };
}

export const unreadCount = (db: Db, userId: string) => db.notification.count({ where: { userId, readAt: null } });

export async function markAllRead(db: Db, userId: string): Promise<void> {
  await db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
}

export async function nextPopup(db: Db, userId: string) {
  const row = await db.notification.findFirst({ where: { userId, popup: true, shownAt: null }, orderBy: { createdAt: "asc" } });
  return row ? { id: row.id, title: row.title, body: row.body } : null;
}

/** Scoped to the user, so a crafted id for someone else's pop-up does nothing. */
export async function markPopupShown(db: Db, userId: string, id: string): Promise<void> {
  await db.notification.updateMany({ where: { id, userId, shownAt: null }, data: { shownAt: new Date(), readAt: new Date() } });
}

const emailSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(1, "A subject is required")
    .max(150, "The subject is too long (maximum 150 characters)")
    .refine((s) => !/[\r\n]/.test(s), "The subject cannot contain line breaks"),
  body: z.string().trim().min(1, "A message is required").max(10_000, "The message is too long (maximum 10,000 characters)"),
});

export async function sendUserEmail(
  db: PrismaClient,
  input: { actorId: string; userId: string; subject: string; body: string },
  send: (mail: Mail) => Promise<void> = sendMail,
): Promise<void> {
  await assertAdmin(db, input.actorId);
  const { subject, body } = parseOrThrow(emailSchema, input);
  const target = await loadUser(db, input.userId);
  try {
    await send({ to: target.email, subject, text: body });
  } catch (error) {
    console.error("[mail] admin email failed", error);
    throw new ValidationError("Could not send the email. Nothing was recorded as sent.");
  }
  await writeAudit(db, { actorId: input.actorId, action: "email.send", targetType: "User", targetId: target.id, userId: target.id, meta: { subject } });
}

export async function sendPasswordReset(
  db: PrismaClient,
  input: { actorId: string; userId: string },
  request: (email: string) => Promise<unknown> = (email) =>
    auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password/confirm" } }),
): Promise<void> {
  await assertAdmin(db, input.actorId);
  const target = await loadUser(db, input.userId);
  await request(target.email);
  await writeAudit(db, { actorId: input.actorId, action: "user.reset_password_sent", targetType: "User", targetId: target.id, userId: target.id });
}
```

The test expects "Could not send the email" in the message, which the `ValidationError` above carries.

- [ ] **Step 5: Run the tests and typecheck**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/notify.db.test.ts && pnpm typecheck`
Expected: PASS, no type errors (fix the `auth.api` method name per Step 3 if typecheck complains).

- [ ] **Step 6: Commit**

```bash
git add src/lib/admin/notify.ts src/lib/admin/notify.db.test.ts
git commit -m "feat: notifications, pop-ups, admin email and password-reset trigger"
```

---

### Task 9: Audit reader and the authorization matrix

**Files:**
- Create: `src/lib/admin/audit-read.ts`
- Test: `src/lib/admin/audit-read.db.test.ts`, `src/lib/admin/authz.db.test.ts`

**Interfaces:**
- Produces:
  - `type AuditFilters = { actorId?: string; userId?: string; action?: string; from?: Date; to?: Date; page?: number }`
  - `listAudit(db: PrismaClient, actorId: string, filters?: AuditFilters): Promise<{ rows: AuditView[]; total: number; page: number; pages: number }>` where `AuditView = { id; createdAt: Date; action; actorName: string | null; userName: string | null; userId: string | null; meta: unknown }`. 50 per page, newest first.

- [ ] **Step 1: Write the failing tests**

```ts
// src/lib/admin/audit-read.db.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/admin/audit-read";
import { NotAdminError } from "@/lib/ledger/errors";
import { writeAudit } from "@/lib/audit";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let admin: string;
let user: string;
beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  user = (await createUser()).user.id;
});

const log = (action: string, userId: string | null = user) =>
  writeAudit(db, { actorId: admin, action, targetType: "User", targetId: userId ?? "x", userId, meta: { n: action } });

describe("listAudit", () => {
  it("lists newest first with names, and filters by action, user, actor and date", async () => {
    await log("user.update");
    await log("user.suspend");
    await log("deposit_address.set", null);
    const all = await listAudit(db, admin);
    expect(all.total).toBe(3);
    expect(all.rows[0]).toMatchObject({ action: "deposit_address.set", actorName: "Test User", userName: null });
    expect((await listAudit(db, admin, { action: "user.suspend" })).rows).toHaveLength(1);
    expect((await listAudit(db, admin, { userId: user })).total).toBe(2);
    expect((await listAudit(db, admin, { actorId: user })).total).toBe(0);
    expect((await listAudit(db, admin, { from: new Date(Date.now() + 60_000) })).total).toBe(0);
    expect((await listAudit(db, admin, { to: new Date(Date.now() + 60_000) })).total).toBe(3);
  });

  it("pages 50 at a time and refuses non-admins", async () => {
    for (let i = 0; i < 55; i++) await log("user.update");
    const p1 = await listAudit(db, admin, { page: 1 });
    const p2 = await listAudit(db, admin, { page: 2 });
    expect([p1.rows.length, p2.rows.length, p1.pages]).toEqual([50, 5, 2]);
    await expect(listAudit(db, user)).rejects.toThrow(NotAdminError);
  });
});
```

```ts
// src/lib/admin/authz.db.test.ts
// Every admin domain function, called by a normal user or an unknown actor, must refuse and write nothing.
import { beforeEach, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/admin/audit-read";
import { fundUser, getUserFinancials, listUserHistory, resetDemo } from "@/lib/admin/funding";
import { sendNotification, sendPasswordReset, sendUserEmail } from "@/lib/admin/notify";
import { liftRestriction, restrictUser } from "@/lib/admin/restrictions";
import { changeEmail, getUserDetail, listUsers, setVerification, updateProfile } from "@/lib/admin/users";
import { clearUserAddress, listAddressSlots } from "@/lib/admin/wallets";
import { NotAdminError } from "@/lib/ledger/errors";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let target: string;
let normal: string;
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  target = (await createUser()).user.id;
  normal = (await createUser()).user.id;
});

it("refuses a normal user and an unknown actor on every admin function and writes nothing", async () => {
  const calls = (actorId: string): Record<string, () => Promise<unknown>> => ({
    listUsers: () => listUsers(db, actorId),
    getUserDetail: () => getUserDetail(db, actorId, target),
    updateProfile: () => updateProfile(db, { actorId, userId: target, firstName: "A", lastName: "B", country: "GB", phone: "+442071234567" }),
    setVerification: () => setVerification(db, { actorId, userId: target, status: "VERIFIED", reason: "x" }),
    changeEmail: () => changeEmail(db, { actorId, userId: target, email: "x@example.com" }, async () => {}),
    restrictUser: () => restrictUser(db, { actorId, userId: target, kind: "SUSPENDED", reason: "x" }),
    liftRestriction: () => liftRestriction(db, { actorId, userId: target, kind: "SUSPENDED", reason: "x" }),
    fundUser: () => fundUser(db, { actorId, userId: target, mode: "REAL", symbol: "USD", action: "ADD", amount: "1", reason: "x" }),
    resetDemo: () => resetDemo(db, { actorId, userId: target, reason: "x" }),
    getUserFinancials: () => getUserFinancials(db, actorId, target),
    listUserHistory: () => listUserHistory(db, actorId, target, "REAL"),
    listAddressSlots: () => listAddressSlots(db, actorId, { mode: "REAL" }),
    clearUserAddress: () => clearUserAddress(db, { actorId, userId: target, symbol: "ETH", network: "ERC20", mode: "REAL" }),
    setDepositAddress: () => setDepositAddress(db, { actorId, symbol: "ETH", network: "ERC20", mode: "REAL", address: "0x" + "a".repeat(40) }),
    sendNotification: () => sendNotification(db, { actorId, userId: target, title: "t", body: "b", popup: true }),
    sendUserEmail: () => sendUserEmail(db, { actorId, userId: target, subject: "s", body: "b" }, async () => {}),
    sendPasswordReset: () => sendPasswordReset(db, { actorId, userId: target }, async () => {}),
    listAudit: () => listAudit(db, actorId),
  });
  for (const actorId of [normal, "ghost"]) {
    for (const [name, call] of Object.entries(calls(actorId))) {
      await expect(call(), `${name} as ${actorId}`).rejects.toThrow(NotAdminError);
    }
  }
  expect(await db.auditLog.count()).toBe(0);
  expect(await db.ledgerEntry.count()).toBe(0);
  expect(await db.notification.count()).toBe(0);
  expect(await db.userRestriction.count()).toBe(0);
  expect(await db.depositAddress.count()).toBe(0);
  expect((await db.user.findUniqueOrThrow({ where: { id: target } })).email).toContain("@example.com");
});
```

- [ ] **Step 2: Run both to see them fail**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/audit-read.db.test.ts src/lib/admin/authz.db.test.ts`
Expected: FAIL (`audit-read` missing; the matrix fails to import it).

- [ ] **Step 3: Implement `src/lib/admin/audit-read.ts`**

```ts
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { assertAdmin } from "@/lib/ledger/guard";

export type AuditFilters = { actorId?: string; userId?: string; action?: string; from?: Date; to?: Date; page?: number };
export type AuditView = {
  id: string; createdAt: Date; action: string; actorName: string | null; userName: string | null; userId: string | null; meta: unknown;
};

const PAGE_SIZE = 50;

export async function listAudit(db: PrismaClient, actorId: string, filters: AuditFilters = {}) {
  await assertAdmin(db, actorId);
  const where: Prisma.AuditLogWhereInput = {
    ...(filters.actorId ? { actorId: filters.actorId } : {}),
    ...(filters.userId ? { userId: filters.userId } : {}),
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.from || filters.to ? { createdAt: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } } : {}),
  };
  const total = await db.auditLog.count({ where });
  const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const page = Math.min(Math.max(Math.floor(filters.page ?? 1), 1), pages);
  const logs = await db.auditLog.findMany({
    where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
  });
  const ids = [...new Set(logs.flatMap((l) => [l.actorId, l.userId].filter((x): x is string => !!x)))];
  const people = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  const name = new Map(people.map((p) => [p.id, p.name]));
  const rows: AuditView[] = logs.map((l) => ({
    id: l.id, createdAt: l.createdAt, action: l.action, userId: l.userId, meta: l.meta,
    actorName: l.actorId ? (name.get(l.actorId) ?? null) : null,
    userName: l.userId ? (name.get(l.userId) ?? null) : null,
  }));
  return { rows, total, page, pages };
}
```

- [ ] **Step 4: Run the tests**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/audit-read.db.test.ts src/lib/admin/authz.db.test.ts`
Expected: PASS. If a function in the matrix does not throw `NotAdminError` for a ghost actor (for example it throws NotFound first), fix the function so `assertAdmin` is its first statement, then re-run.

- [ ] **Step 5: Run the full suites**

Run: `pnpm test && pnpm test:db && pnpm typecheck && pnpm lint`
Expected: all green.

- [ ] **Step 6: Commit**

```bash
git add src/lib/admin
git commit -m "feat: audit reader and authorization matrix over every admin function"
```

---

### Task 10: UI kit and server-action plumbing

**Files:**
- Create: `src/components/ui/dialog.tsx`, `src/components/ui/textarea.tsx`, `src/components/manage/textarea-field.tsx`, `src/components/manage/action-form.tsx`, `src/components/manage/action-dialog.tsx`, `src/components/manage/manage-tabs.tsx`, `src/components/manage/pager.tsx`, `src/components/manage/badges.tsx`, `src/lib/admin/form.ts`, `src/lib/admin/format.ts`
- Test: `src/lib/admin/form.test.ts`, `src/lib/admin/format.test.ts` (unit)

**Interfaces:**
- Produces:
  - `text(fd: FormData, key: string): string`; `oneOf<T extends string>(value: string | null | undefined, allowed: readonly T[]): T | undefined`; `keyOf(fd: FormData): string | null` (the `idempotencyKey` field, or null when empty).
  - `formatDateTime(date: Date): string` (`2026-12-06 14:05`, UTC, no locale); `formatUsd(amount: string): string` (a decimal string shown as USD via `formatMoney`).
  - `ActionForm` props `{ action: (fd: FormData) => Promise<ActionResult>; submitLabel: string; children?; confirm?: (fd: FormData) => string | null; variant?; resetOnSuccess?; className?; testId? }`. It posts a hidden `idempotencyKey` (a fresh UUID per form use, renewed after every success). A `confirm` message arms the button: the first press shows the message and the button becomes "Confirm", the second press submits. The result shows as `p[role=status]` (success) or `p[role=alert]` (error). On success it calls `router.refresh()`.
  - `ActionDialog` props `{ trigger: string; title: string; description?: string; triggerVariant?; ...ActionFormProps }`: a button that opens a dialog containing an `ActionForm`.
  - `ui/dialog.tsx` exports `Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription, DialogClose`.
  - `ManageTabs` (Users, Wallets, Audit), `Pager({ page, pages, href })`, `UserBadges({ row })`.

- [ ] **Step 1: Write the failing unit tests**

```ts
// src/lib/admin/form.test.ts
import { describe, expect, it } from "vitest";
import { keyOf, oneOf, text } from "@/lib/admin/form";

describe("form helpers", () => {
  it("text returns a string for present and missing fields", () => {
    const fd = new FormData();
    fd.set("a", "x");
    expect(text(fd, "a")).toBe("x");
    expect(text(fd, "missing")).toBe("");
  });
  it("oneOf accepts only listed values", () => {
    expect(oneOf("REAL", ["REAL", "DEMO"] as const)).toBe("REAL");
    expect(oneOf("real", ["REAL", "DEMO"] as const)).toBeUndefined();
    expect(oneOf(undefined, ["REAL"] as const)).toBeUndefined();
    expect(oneOf("__proto__", ["REAL"] as const)).toBeUndefined();
  });
  it("keyOf is null for an empty key", () => {
    const fd = new FormData();
    expect(keyOf(fd)).toBeNull();
    fd.set("idempotencyKey", "k1");
    expect(keyOf(fd)).toBe("k1");
  });
});
```

```ts
// src/lib/admin/format.test.ts
import { describe, expect, it } from "vitest";
import { formatDateTime, formatUsd } from "@/lib/admin/format";

describe("format", () => {
  it("formats a date in UTC without a locale", () => {
    expect(formatDateTime(new Date("2026-12-06T14:05:59.000Z"))).toBe("2026-12-06 14:05");
  });
  it("formats a USD decimal string", () => {
    expect(formatUsd("4526.2209")).toBe("$4,526.2209");
    expect(formatUsd("0")).toBe("$0.00");
  });
});
```

- [ ] **Step 2: Run to see them fail**

Run: `pnpm exec vitest run src/lib/admin/form.test.ts src/lib/admin/format.test.ts`
Expected: FAIL (modules missing).

- [ ] **Step 3: Implement the helpers**

```ts
// src/lib/admin/form.ts
export const text = (fd: FormData, key: string): string => {
  const value = fd.get(key);
  return typeof value === "string" ? value : "";
};

export function oneOf<T extends string>(value: string | null | undefined, allowed: readonly T[]): T | undefined {
  return allowed.find((candidate) => candidate === value);
}

export const keyOf = (fd: FormData): string | null => text(fd, "idempotencyKey").trim() || null;
```

```ts
// src/lib/admin/format.ts
import { formatMoney } from "@/lib/money";

export const formatDateTime = (date: Date): string => date.toISOString().slice(0, 16).replace("T", " ");

/** Display seam: a decimal string becomes a USD label. */
export const formatUsd = (amount: string): string => formatMoney(Number(amount), "USD");
```

- [ ] **Step 4: Write the UI primitives and components**

```tsx
// src/components/ui/dialog.tsx
"use client";

import { X } from "lucide-react";
import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

function DialogContent({ className, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60" />
      <DialogPrimitive.Content
        className={cn(
          "fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-xl outline-none",
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close aria-label="Close" className="absolute right-4 top-4 rounded-md p-1 text-muted-foreground hover:text-foreground">
          <X className="size-4" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn("pr-8 text-lg font-semibold", className)} {...props} />;
}

function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn("mt-1 text-sm text-muted-foreground", className)} {...props} />;
}

export { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger };
```

```tsx
// src/components/ui/textarea.tsx
import * as React from "react";
import { cn } from "@/lib/utils";

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "min-h-24 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none",
        "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}
```

```tsx
// src/components/manage/textarea-field.tsx
import { useId } from "react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function TextareaField({ label, id, ...props }: React.ComponentProps<typeof Textarea> & { label: string }) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={fieldId}>{label}</Label>
      <Textarea id={fieldId} {...props} />
    </div>
  );
}
```

```tsx
// src/components/manage/action-form.tsx
"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/admin/action";
import { cn } from "@/lib/utils";

export type ActionFormProps = {
  action: (formData: FormData) => Promise<ActionResult>;
  submitLabel: string;
  children?: ReactNode;
  confirm?: (formData: FormData) => string | null;
  variant?: "default" | "destructive" | "secondary";
  resetOnSuccess?: boolean;
  className?: string;
  testId?: string;
};

export function ActionForm({ action, submitLabel, children, confirm, variant = "default", resetOnSuccess = true, className, testId }: ActionFormProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  // Generated after mount so the server and the first client render agree. One key per use stops a double submit posting twice.
  const [key, setKey] = useState("");
  useEffect(() => setKey(crypto.randomUUID()), []);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const message = confirm?.(data) ?? null;
    if (message && armed !== message) {
      setArmed(message);
      setResult(null);
      return;
    }
    setArmed(null);
    startTransition(async () => {
      const outcome = await action(data);
      setResult(outcome);
      if (outcome.ok) {
        if (resetOnSuccess) form.reset();
        setKey(crypto.randomUUID());
        router.refresh();
      }
    });
  }

  return (
    <form onSubmit={onSubmit} onChange={() => armed && setArmed(null)} className={cn("space-y-4", className)} data-testid={testId}>
      <input type="hidden" name="idempotencyKey" value={key} />
      {children}
      {armed && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
          {armed} Press the button again to confirm.
        </p>
      )}
      {result &&
        (result.ok ? (
          <p role="status" className="text-sm text-emerald-400">{result.message}</p>
        ) : (
          <p role="alert" className="text-sm text-destructive">{result.error}</p>
        ))}
      <Button type="submit" size="lg" variant={variant} className="h-11 w-full" disabled={pending}>
        {pending ? "Working…" : armed ? "Confirm" : submitLabel}
      </Button>
    </form>
  );
}
```

```tsx
// src/components/manage/action-dialog.tsx
"use client";

import { ActionForm, type ActionFormProps } from "@/components/manage/action-form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type Props = ActionFormProps & {
  trigger: string;
  title: string;
  description?: string;
  triggerVariant?: "secondary" | "outline" | "destructive";
};

export function ActionDialog({ trigger, title, description, triggerVariant = "secondary", ...form }: Props) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant={triggerVariant} className="h-10 w-full justify-between px-4">
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
        <div className="mt-4">
          <ActionForm {...form} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
```

```tsx
// src/components/manage/manage-tabs.tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { label: "Users", href: "/manage/users" },
  { label: "Wallets", href: "/manage/wallets" },
  { label: "Audit", href: "/manage/audit" },
];

export function ManageTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin sections" className="flex gap-6 border-b border-border">
      {TABS.map((tab) => {
        const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 pb-3 text-sm font-medium transition-colors",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
```

```tsx
// src/components/manage/pager.tsx
import Link from "next/link";

export function Pager({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  const link = "rounded-lg bg-secondary px-3 py-2 text-sm hover:bg-secondary/70";
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
      <span>Page {page} of {pages}</span>
      <span className="flex gap-2">
        {page > 1 && <Link className={link} href={href(page - 1)}>Previous</Link>}
        {page < pages && <Link className={link} href={href(page + 1)}>Next</Link>}
      </span>
    </div>
  );
}
```

```tsx
// src/components/manage/badges.tsx
import { Badge } from "@/components/ui/badge";
import type { UserRow } from "@/lib/admin/users";

export function UserBadges({ row }: { row: Pick<UserRow, "suspended" | "withdrawalsLocked" | "tradingLocked" | "isSample" | "role"> }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {row.role === "ADMIN" && <Badge variant="secondary">Admin</Badge>}
      {row.suspended ? <Badge variant="destructive">Suspended</Badge> : <Badge variant="outline">Active</Badge>}
      {row.withdrawalsLocked && <Badge variant="destructive">Withdrawals locked</Badge>}
      {row.tradingLocked && <Badge variant="destructive">Trading locked</Badge>}
      {row.isSample && <Badge variant="secondary">Sample</Badge>}
    </span>
  );
}
```

If `Badge` has no `destructive`, `outline` or `secondary` variant, open `src/components/ui/badge.tsx` and use the variants it has.

- [ ] **Step 5: Run unit tests, typecheck, lint**

Run: `pnpm exec vitest run src/lib/admin/form.test.ts src/lib/admin/format.test.ts && pnpm typecheck && pnpm lint`
Expected: PASS and clean.

- [ ] **Step 6: Commit**

```bash
git add src/components src/lib/admin/form.ts src/lib/admin/format.ts src/lib/admin/form.test.ts src/lib/admin/format.test.ts
git commit -m "feat: admin UI kit (dialog, action form, tabs, pager, badges) and form helpers"
```

---

### Task 11: Manage shell, users list, user detail with Profile and Security

**Files:**
- Create: `src/actions/admin/users.ts`, `src/app/(app)/manage/users/page.tsx`, `src/app/(app)/manage/users/[id]/load.ts`, `src/app/(app)/manage/users/[id]/layout.tsx`, `src/app/(app)/manage/users/[id]/page.tsx` (Profile), `src/app/(app)/manage/users/[id]/security/page.tsx`, `src/components/manage/user-sections-nav.tsx`
- Modify: `src/app/(app)/manage/layout.tsx` (tabs), `src/app/(app)/manage/page.tsx` (redirect), `e2e/roles.spec.ts`
- Verify: typecheck, lint; end-to-end in Task 16

**Interfaces:**
- Consumes: `runAdminAction`, `text`, `listUsers`, `getUserDetail`, `updateProfile`, `changeEmail`, `sendPasswordReset`, `ActionForm`, `ManageTabs`, `Pager`, `UserBadges`, `TextField`, `SelectField`.
- Produces: routes `/manage` (redirects), `/manage/users`, `/manage/users/[id]` (Profile), `/manage/users/[id]/security`; server actions `updateProfileAction(fd)`, `changeEmailAction(fd)`, `sendPasswordResetAction(fd)`.

- [ ] **Step 1: Server actions**

```ts
// src/actions/admin/users.ts
"use server";

import { prisma } from "@/lib/db";
import { text } from "@/lib/admin/form";
import { sendPasswordReset } from "@/lib/admin/notify";
import { runAdminAction } from "@/lib/admin/run-action";
import { changeEmail, updateProfile } from "@/lib/admin/users";

export async function updateProfileAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await updateProfile(prisma, {
      actorId: admin.id,
      userId: text(fd, "userId"),
      firstName: text(fd, "firstName"),
      lastName: text(fd, "lastName"),
      country: text(fd, "country"),
      phone: text(fd, "phone"),
    });
    return "Profile saved";
  });
}

export async function changeEmailAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await changeEmail(prisma, { actorId: admin.id, userId: text(fd, "userId"), email: text(fd, "email") });
    return "Email address changed. Both addresses were notified.";
  });
}

export async function sendPasswordResetAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await sendPasswordReset(prisma, { actorId: admin.id, userId: text(fd, "userId") });
    return "Password reset email sent";
  });
}
```

- [ ] **Step 2: Manage layout and redirect**

```tsx
// src/app/(app)/manage/layout.tsx
import { ManageTabs } from "@/components/manage/manage-tabs";
import { requireAdmin } from "@/lib/session";

export default async function ManageLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <ManageTabs />
      {children}
    </div>
  );
}
```

```tsx
// src/app/(app)/manage/page.tsx
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/session";

export default async function ManagePage() {
  await requireAdmin();
  redirect("/manage/users");
}
```

- [ ] **Step 3: Users list page**

```tsx
// src/app/(app)/manage/users/page.tsx
import type { Metadata } from "next";
import Link from "next/link";
import { UserBadges } from "@/components/manage/badges";
import { Pager } from "@/components/manage/pager";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import { oneOf } from "@/lib/admin/form";
import { listUsers, type UserFilters } from "@/lib/admin/users";
import { prisma } from "@/lib/db";
import { VERIFICATION_STATUSES } from "@/lib/roles";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Users" };
const KINDS = ["SUSPENDED", "WITHDRAWALS_LOCKED", "TRADING_LOCKED"] as const;

export default async function UsersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const filters: UserFilters = {
    search: sp.q,
    status: oneOf(sp.status, KINDS),
    verification: oneOf(sp.verification, VERIFICATION_STATUSES),
    sample: sp.sample === "1" ? true : sp.sample === "0" ? false : undefined,
    page: Number(sp.page) || 1,
  };
  const { rows, total, page, pages } = await listUsers(prisma, admin.id, filters);
  const keep = new URLSearchParams();
  for (const key of ["q", "status", "verification", "sample"]) if (sp[key]) keep.set(key, sp[key]!);
  const href = (p: number) => `/manage/users?${new URLSearchParams({ ...Object.fromEntries(keep), page: String(p) })}`;
  const select = "h-11 rounded-lg border border-input bg-background px-3 text-sm";

  return (
    <section>
      <h1 className="text-xl font-semibold">Users</h1>
      <form method="get" className="mt-4 flex flex-wrap gap-3">
        <input name="q" defaultValue={sp.q} aria-label="Search users" placeholder="Search by name or email" className="h-11 min-w-64 flex-1 rounded-lg border border-input bg-background px-3 text-sm" />
        <select name="status" defaultValue={sp.status ?? ""} aria-label="Restriction" className={select}>
          <option value="">Any status</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="WITHDRAWALS_LOCKED">Withdrawals locked</option>
          <option value="TRADING_LOCKED">Trading locked</option>
        </select>
        <select name="verification" defaultValue={sp.verification ?? ""} aria-label="Verification" className={select}>
          <option value="">Any verification</option>
          {VERIFICATION_STATUSES.map((s) => (
            <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>
          ))}
        </select>
        <select name="sample" defaultValue={sp.sample ?? ""} aria-label="Sample data" className={select}>
          <option value="">All users</option>
          <option value="1">Sample only</option>
          <option value="0">Hide sample</option>
        </select>
        <Button type="submit" size="lg" className="h-11 px-5">Search</Button>
      </form>

      <p className="mt-4 text-sm text-muted-foreground">{total} user{total === 1 ? "" : "s"}</p>
      <div className="mt-2 overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-left text-sm" data-testid="users-table">
          <thead className="bg-secondary/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">User</th>
              <th className="px-4 py-3 font-medium">Country</th>
              <th className="px-4 py-3 font-medium">Verification</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 text-right font-medium">Real account</th>
              <th className="px-4 py-3 font-medium">Joined</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-border">
                <td className="px-4 py-3">
                  <Link href={`/manage/users/${row.id}`} className="font-medium text-primary hover:underline">{row.name}</Link>
                  <div className="text-xs text-muted-foreground">{row.email}</div>
                </td>
                <td className="px-4 py-3">{row.country}</td>
                <td className="px-4 py-3">{row.verificationStatus[0] + row.verificationStatus.slice(1).toLowerCase()}</td>
                <td className="px-4 py-3"><UserBadges row={row} /></td>
                <td className="px-4 py-3 text-right tabular-nums">{formatUsd(row.realValueUsd)}</td>
                <td className="px-4 py-3 text-muted-foreground">{formatDateTime(row.createdAt)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">No users match.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <Pager page={page} pages={pages} href={href} />
    </section>
  );
}
```

- [ ] **Step 4: User detail loader, layout, sections nav, Profile and Security pages**

```ts
// src/app/(app)/manage/users/[id]/load.ts
import { cache } from "react";
import { notFound } from "next/navigation";
import { getUserDetail } from "@/lib/admin/users";
import { prisma } from "@/lib/db";
import { NotFoundError } from "@/lib/ledger/errors";
import { requireAdmin } from "@/lib/session";

/** One admin check and one lookup per request, shared by the layout and the page. */
export const loadDetail = cache(async (id: string) => {
  const admin = await requireAdmin();
  try {
    return { admin, detail: await getUserDetail(prisma, admin.id, id) };
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
});
```

```tsx
// src/components/manage/user-sections-nav.tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { label: "Profile", path: "" },
  { label: "Security", path: "/security" },
  { label: "Actions", path: "/actions" },
  { label: "Balances", path: "/balances" },
  { label: "Wallets", path: "/wallets" },
];

export function UserSectionsNav({ id }: { id: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label="User sections" className="flex gap-1 overflow-x-auto md:w-44 md:shrink-0 md:flex-col">
      {SECTIONS.map((s) => {
        const href = `/manage/users/${id}${s.path}`;
        const active = pathname === href;
        return (
          <Link
            key={s.label}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
              active ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
            )}
          >
            {s.label}
          </Link>
        );
      })}
    </nav>
  );
}
```

```tsx
// src/app/(app)/manage/users/[id]/layout.tsx
import Link from "next/link";
import { UserBadges } from "@/components/manage/badges";
import { UserSectionsNav } from "@/components/manage/user-sections-nav";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";

export default async function UserLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { detail } = await loadDetail(id);
  const kinds = new Set(detail.restrictions.map((r) => r.kind));
  return (
    <div>
      <Link href="/manage/users" className="text-sm text-muted-foreground hover:text-foreground">← All users</Link>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold" data-testid="user-name">{detail.name}</h1>
        <UserBadges
          row={{
            role: detail.role,
            isSample: detail.isSample,
            suspended: kinds.has("SUSPENDED"),
            withdrawalsLocked: kinds.has("WITHDRAWALS_LOCKED"),
            tradingLocked: kinds.has("TRADING_LOCKED"),
          }}
        />
      </div>
      <p className="text-sm text-muted-foreground">{detail.email}</p>
      <div className="mt-6 flex flex-col gap-6 md:flex-row">
        <UserSectionsNav id={id} />
        <div className="min-w-0 max-w-2xl flex-1">{children}</div>
      </div>
    </div>
  );
}
```

```tsx
// src/app/(app)/manage/users/[id]/page.tsx   (Profile)
import { updateProfileAction } from "@/actions/admin/users";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";
import { formatDateTime } from "@/lib/admin/format";
import { COUNTRIES } from "@/lib/countries";

export default async function ProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { detail } = await loadDetail(id);
  return (
    <section>
      <h2 className="text-lg font-semibold">Profile</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Joined {formatDateTime(detail.createdAt)}. Account currency and referral code are fixed at sign-up.
      </p>
      <ActionForm action={updateProfileAction} submitLabel="Save" resetOnSuccess={false} className="mt-6">
        <input type="hidden" name="userId" value={detail.id} />
        <TextField label="First name" name="firstName" defaultValue={detail.firstName} />
        <TextField label="Last name" name="lastName" defaultValue={detail.lastName} />
        <SelectField label="Country" name="country" defaultValue={detail.country}>
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>{c.name}</option>
          ))}
        </SelectField>
        <TextField label="Phone number (with country code, for example +442071234567)" name="phone" defaultValue={detail.phone} />
      </ActionForm>
    </section>
  );
}
```

```tsx
// src/app/(app)/manage/users/[id]/security/page.tsx
import { changeEmailAction, sendPasswordResetAction } from "@/actions/admin/users";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";

export default async function SecurityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { detail } = await loadDetail(id);
  return (
    <section className="space-y-10">
      <div>
        <h2 className="text-lg font-semibold">Security</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Passwords are stored as one-way hashes. They are never shown and staff cannot set them. To help a user in, send them a reset email.
        </p>
      </div>
      <div>
        <h3 className="font-medium">Password reset</h3>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">Emails {detail.email} a link that expires in one hour.</p>
        <ActionForm action={sendPasswordResetAction} submitLabel="Send password reset email" variant="secondary" resetOnSuccess={false}>
          <input type="hidden" name="userId" value={detail.id} />
        </ActionForm>
      </div>
      <div>
        <h3 className="font-medium">Email address</h3>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">
          Both the old and the new address are told about the change. It is recorded in the audit log.
        </p>
        <ActionForm
          action={changeEmailAction}
          submitLabel="Change email"
          resetOnSuccess={false}
          confirm={(fd) => `Change the email address to ${String(fd.get("email") ?? "")}?`}
        >
          <input type="hidden" name="userId" value={detail.id} />
          <TextField label="New email address" name="email" type="email" defaultValue={detail.email} />
        </ActionForm>
      </div>
    </section>
  );
}
```

- [ ] **Step 5: Update the roles e2e for the new landing page**

In `e2e/roles.spec.ts`, in the test "the seeded admin sees Manage and can open it", replace its last two lines with
```ts
  await expect(page).toHaveURL(/\/manage\/users$/);
  await expect(page.getByRole("heading", { name: "Users", exact: true })).toBeVisible();
```

- [ ] **Step 6: Typecheck, lint, quick browser check**

Run: `pnpm typecheck && pnpm lint`. Then, with the dev server running, sign in as the admin and open `/manage/users` and one user. Expected: the table lists users, search works, the detail page shows Profile and Security. (The full end-to-end suite is in Task 16.)

- [ ] **Step 7: Commit**

```bash
git add src e2e/roles.spec.ts
git commit -m "feat: manage shell, users list, and user profile and security pages"
```

---

### Task 12: Actions and Balances sections

**Files:**
- Create: `src/actions/admin/funding.ts`, `src/actions/admin/restrictions.ts`, `src/actions/admin/messaging.ts`, `src/app/(app)/manage/users/[id]/actions/page.tsx`, `src/app/(app)/manage/users/[id]/balances/page.tsx`
- Verify: typecheck, lint; behaviour is covered by the domain tests (Tasks 3 to 8) and the end-to-end tests (Task 16)

**Interfaces:**
- Consumes: `fundUser`, `resetDemo`, `getUserFinancials`, `listUserHistory`, `restrictUser`, `liftRestriction`, `setVerification`, `sendNotification`, `sendUserEmail`, `ActionForm`, `ActionDialog`, `TextareaField`.
- Produces: server actions `fundUserAction(fd)`, `resetDemoAction(fd)`, `setRestrictionAction(fd)` (fields `userId`, `kind`, `op` = `on` | `off`, `reason`), `setVerificationAction(fd)`, `sendNotificationAction(fd)` (fields `title`, `body`, `popup` = `1` or empty), `sendEmailAction(fd)`; routes `/manage/users/[id]/actions` and `/manage/users/[id]/balances` (query `mode` = `REAL` | `DEMO`, `cursor`).

- [ ] **Step 1: Server actions**

```ts
// src/actions/admin/funding.ts
"use server";

import type { AccountMode } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { keyOf, text } from "@/lib/admin/form";
import { fundUser, resetDemo, type FundAction } from "@/lib/admin/funding";
import { runAdminAction } from "@/lib/admin/run-action";

export async function fundUserAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const result = await fundUser(prisma, {
      actorId: admin.id,
      userId: text(fd, "userId"),
      mode: text(fd, "mode") as AccountMode,
      symbol: text(fd, "symbol").trim().toUpperCase(),
      action: text(fd, "action") as FundAction,
      amount: text(fd, "amount").trim(),
      reason: text(fd, "reason"),
      idempotencyKey: keyOf(fd),
    });
    return result.replayed ? "Already applied" : "Balance updated";
  });
}

export async function resetDemoAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const result = await resetDemo(prisma, {
      actorId: admin.id,
      userId: text(fd, "userId"),
      reason: text(fd, "reason"),
      idempotencyKey: keyOf(fd),
    });
    return result.entries.length === 0 && !result.replayed ? "The demo account was already empty" : "Demo account reset";
  });
}
```

```ts
// src/actions/admin/restrictions.ts
"use server";

import { prisma } from "@/lib/db";
import { oneOf, text } from "@/lib/admin/form";
import { liftRestriction, restrictUser } from "@/lib/admin/restrictions";
import { runAdminAction } from "@/lib/admin/run-action";
import { setVerification } from "@/lib/admin/users";
import { ValidationError } from "@/lib/ledger/errors";
import { VERIFICATION_STATUSES } from "@/lib/roles";

const KINDS = ["SUSPENDED", "WITHDRAWALS_LOCKED", "TRADING_LOCKED"] as const;

export async function setRestrictionAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const kind = oneOf(text(fd, "kind"), KINDS);
    if (!kind) throw new ValidationError("Unknown restriction");
    const input = { actorId: admin.id, userId: text(fd, "userId"), kind, reason: text(fd, "reason") };
    if (text(fd, "op") === "off") {
      await liftRestriction(prisma, input);
      return "Restriction lifted";
    }
    await restrictUser(prisma, input);
    return "Restriction applied";
  });
}

export async function setVerificationAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const status = oneOf(text(fd, "status"), VERIFICATION_STATUSES);
    if (!status) throw new ValidationError("Unknown verification status");
    await setVerification(prisma, { actorId: admin.id, userId: text(fd, "userId"), status, reason: text(fd, "reason") });
    return "Verification status saved";
  });
}
```

```ts
// src/actions/admin/messaging.ts
"use server";

import { prisma } from "@/lib/db";
import { text } from "@/lib/admin/form";
import { sendNotification, sendUserEmail } from "@/lib/admin/notify";
import { runAdminAction } from "@/lib/admin/run-action";

export async function sendNotificationAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const popup = text(fd, "popup") === "1";
    await sendNotification(prisma, { actorId: admin.id, userId: text(fd, "userId"), title: text(fd, "title"), body: text(fd, "body"), popup });
    return popup ? "Pop-up sent" : "Notification sent";
  });
}

export async function sendEmailAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await sendUserEmail(prisma, { actorId: admin.id, userId: text(fd, "userId"), subject: text(fd, "subject"), body: text(fd, "body") });
    return "Email sent";
  });
}
```

- [ ] **Step 2: Actions page**

```tsx
// src/app/(app)/manage/users/[id]/actions/page.tsx
import Link from "next/link";
import { resetDemoAction } from "@/actions/admin/funding";
import { sendEmailAction, sendNotificationAction } from "@/actions/admin/messaging";
import { setRestrictionAction, setVerificationAction } from "@/actions/admin/restrictions";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionDialog } from "@/components/manage/action-dialog";
import { TextareaField } from "@/components/manage/textarea-field";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";
import type { RestrictionKind } from "@/generated/prisma/enums";

const RESTRICTIONS: { kind: RestrictionKind; on: string; off: string; hint: string }[] = [
  { kind: "SUSPENDED", on: "Suspend user", off: "Unsuspend user", hint: "A suspended user cannot sign in. Their sessions end now." },
  { kind: "WITHDRAWALS_LOCKED", on: "Lock withdrawals", off: "Unlock withdrawals", hint: "The user sees the reason on the Withdraw page." },
  { kind: "TRADING_LOCKED", on: "Lock trading", off: "Unlock trading", hint: "The user sees the reason on the Trade page." },
];

export default async function ActionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { detail } = await loadDetail(id);
  const active = new Set(detail.restrictions.map((r) => r.kind));
  const hidden = <input type="hidden" name="userId" value={detail.id} />;
  const reason = <TextareaField label="Reason" name="reason" required maxLength={500} />;

  return (
    <section>
      <h2 className="text-lg font-semibold">Actions</h2>
      <p className="mt-1 text-sm text-muted-foreground">Every action here is recorded in the audit log with your name.</p>
      <div className="mt-6 space-y-2">
        <ActionDialog trigger="Send notification" title="Send notification" description="Appears in the user's notifications and on the bell." action={sendNotificationAction} submitLabel="Send">
          {hidden}
          <TextField label="Title" name="title" required maxLength={100} />
          <TextareaField label="Message" name="body" required maxLength={2000} />
        </ActionDialog>
        <ActionDialog trigger="Send pop-up message" title="Send pop-up message" description="Shown once, as a dialog, the next time the user opens the app." action={sendNotificationAction} submitLabel="Send pop-up">
          {hidden}
          <input type="hidden" name="popup" value="1" />
          <TextField label="Title" name="title" required maxLength={100} />
          <TextareaField label="Message" name="body" required maxLength={2000} />
        </ActionDialog>
        <ActionDialog trigger="Send email" title="Send email" description={`Sends now to ${detail.email}.`} action={sendEmailAction} submitLabel="Send email">
          {hidden}
          <TextField label="Email subject" name="subject" required maxLength={150} />
          <TextareaField label="Email content" name="body" required maxLength={10000} />
        </ActionDialog>
        <ActionDialog trigger="Set verification status" title="Verification status" description={`Currently ${detail.verificationStatus.toLowerCase()}.`} action={setVerificationAction} submitLabel="Save" resetOnSuccess={false}>
          {hidden}
          <SelectField label="Status" name="status" defaultValue={detail.verificationStatus}>
            <option value="UNVERIFIED">Unverified</option>
            <option value="PENDING">Pending</option>
            <option value="VERIFIED">Verified</option>
          </SelectField>
          {reason}
        </ActionDialog>
        <ActionDialog
          trigger="Reset demo balance"
          title="Reset demo balance"
          description="Sets every asset in the demo account to zero. The real account is not touched."
          action={resetDemoAction}
          submitLabel="Reset demo account"
          variant="destructive"
          confirm={() => `This clears the whole demo account of ${detail.name}.`}
        >
          {hidden}
          {reason}
        </ActionDialog>
        {detail.role === "ADMIN" ? (
          <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">
            Administrator accounts cannot be suspended or locked from the console.
          </p>
        ) : (
          RESTRICTIONS.map((r) => {
            const on = active.has(r.kind);
            return (
              <ActionDialog
                key={r.kind}
                trigger={on ? r.off : r.on}
                title={on ? r.off : r.on}
                description={r.hint}
                action={setRestrictionAction}
                submitLabel={on ? r.off : r.on}
                variant={on ? "secondary" : "destructive"}
                triggerVariant={on ? "secondary" : "destructive"}
                confirm={() => (on ? null : `${r.on} for ${detail.name}?`)}
              >
                {hidden}
                <input type="hidden" name="kind" value={r.kind} />
                <input type="hidden" name="op" value={on ? "off" : "on"} />
                {reason}
              </ActionDialog>
            );
          })
        )}
        <Link href={`/view/${detail.id}/dashboard`} className="flex h-10 items-center justify-between rounded-lg bg-secondary px-4 text-sm font-medium hover:bg-secondary/80">
          View as user (read-only)
        </Link>
      </div>
    </section>
  );
}
```

- [ ] **Step 3: Balances page**

```tsx
// src/app/(app)/manage/users/[id]/balances/page.tsx
import Link from "next/link";
import { fundUserAction } from "@/actions/admin/funding";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { TextareaField } from "@/components/manage/textarea-field";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import { oneOf } from "@/lib/admin/form";
import { getUserFinancials, listUserHistory } from "@/lib/admin/funding";
import { prisma } from "@/lib/db";

const LABEL: Record<string, string> = {
  ADMIN_ADJUSTMENT: "Admin credit or debit",
  DEMO_RESET: "Demo reset",
  DEPOSIT: "Deposit",
  WITHDRAWAL: "Withdrawal",
  HOLD: "Hold",
  RELEASE: "Release",
};

export default async function BalancesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const mode = oneOf(sp.mode, ["REAL", "DEMO"] as const) ?? "REAL";
  const { admin, detail } = await loadDetail(id);
  const [fin, history, assets] = await Promise.all([
    getUserFinancials(prisma, admin.id, id),
    listUserHistory(prisma, admin.id, id, mode, sp.cursor),
    prisma.asset.findMany({ where: { enabled: true }, orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }], select: { symbol: true, name: true } }),
  ]);
  const card = "rounded-xl border border-border bg-background p-4";
  const holdings = fin.holdings[mode];
  const tab = (m: string) => `rounded-lg px-3 py-2 text-sm ${m === mode ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground"}`;
  const th = "px-4 py-3 font-medium";

  return (
    <section className="space-y-8">
      <div>
        <h2 className="text-lg font-semibold">Balances</h2>
        <p className="mt-1 text-sm text-muted-foreground">Real account totals. Admin credits count toward the balance, not toward deposits.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className={card}><p className="text-xs text-muted-foreground">Total balance</p><p className="mt-1 text-xl font-semibold" data-testid="total-balance">{formatUsd(fin.real.totalValueUsd)}</p></div>
          <div className={card}><p className="text-xs text-muted-foreground">Total deposits</p><p className="mt-1 text-xl font-semibold">{formatUsd(fin.real.deposits)}</p></div>
          <div className={card}><p className="text-xs text-muted-foreground">Total withdrawals</p><p className="mt-1 text-xl font-semibold">{formatUsd(fin.real.withdrawals)}</p></div>
        </div>
      </div>

      <div>
        <h3 className="font-medium">Edit balance</h3>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">Add or remove funds, or set an exact amount. A reason is required.</p>
        <ActionForm
          action={fundUserAction}
          submitLabel="Apply"
          confirm={(fd) => (fd.get("action") === "SET" ? `Set ${String(fd.get("symbol"))} to exactly ${String(fd.get("amount"))} for ${detail.name}?` : null)}
          testId="edit-balance"
        >
          <input type="hidden" name="userId" value={detail.id} />
          <SelectField label="Account type" name="mode" defaultValue={mode}>
            <option value="REAL">Live account</option>
            <option value="DEMO">Demo account</option>
          </SelectField>
          <SelectField label="Asset" name="symbol" defaultValue="USD">
            {assets.map((a) => (
              <option key={a.symbol} value={a.symbol}>{a.symbol} — {a.name}</option>
            ))}
          </SelectField>
          <SelectField label="Action" name="action" defaultValue="ADD">
            <option value="ADD">Add to balance</option>
            <option value="REMOVE">Remove from balance</option>
            <option value="SET">Set balance to</option>
          </SelectField>
          <TextField label="Amount" name="amount" inputMode="decimal" autoComplete="off" placeholder="0.01" required />
          <TextareaField label="Reason" name="reason" required maxLength={500} />
        </ActionForm>
      </div>

      <div>
        <div className="flex items-center gap-2">
          <h3 className="mr-2 font-medium">Holdings</h3>
          <Link className={tab("REAL")} href={`/manage/users/${id}/balances?mode=REAL`}>Live</Link>
          <Link className={tab("DEMO")} href={`/manage/users/${id}/balances?mode=DEMO`}>Demo</Link>
        </div>
        <div className="mt-3 overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-sm" data-testid="holdings">
            <thead className="bg-secondary/50 text-xs text-muted-foreground">
              <tr>
                <th className={th}>Asset</th>
                <th className={`${th} text-right`}>Available</th>
                <th className={`${th} text-right`}>Locked</th>
                <th className={`${th} text-right`}>Value</th>
              </tr>
            </thead>
            <tbody>
              {holdings.map((h) => (
                <tr key={h.symbol} className="border-t border-border">
                  <td className="px-4 py-3 font-medium">{h.symbol}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{h.available}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{h.locked}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatUsd(h.valueUsd)}</td>
                </tr>
              ))}
              {holdings.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">No assets in this account.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className="font-medium">History ({mode === "REAL" ? "live" : "demo"} account)</h3>
        <div className="mt-3 overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-left text-sm" data-testid="history">
            <thead className="bg-secondary/50 text-xs text-muted-foreground">
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Type</th>
                <th className={th}>Asset</th>
                <th className={`${th} text-right`}>Amount</th>
                <th className={th}>Reason</th>
              </tr>
            </thead>
            <tbody>
              {history.rows.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-4 py-3 text-muted-foreground">{formatDateTime(r.createdAt)}</td>
                  <td className="px-4 py-3">{LABEL[r.type] ?? r.type}{r.bucket === "LOCKED" ? " (locked)" : ""}</td>
                  <td className="px-4 py-3">{r.symbol}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.amount}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.reason ?? ""}</td>
                </tr>
              ))}
              {history.rows.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">No activity yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {history.nextCursor && (
          <Link className="mt-3 inline-block text-sm text-primary hover:underline" href={`/manage/users/${id}/balances?mode=${mode}&cursor=${history.nextCursor}`}>
            Older entries
          </Link>
        )}
      </div>
    </section>
  );
}
```

- [ ] **Step 4: Typecheck and lint**

Run: `pnpm typecheck && pnpm lint`
Expected: clean. Typical fixes: `Badge` variants, `SelectField`'s `defaultValue` typing.

- [ ] **Step 5: Commit**

```bash
git add src
git commit -m "feat: user actions (messaging, verification, restrictions, demo reset) and balances section"
```

---

### Task 13: Wallets page, per-user wallets, Audit page

**Files:**
- Create: `src/actions/admin/wallets.ts`, `src/components/manage/address-table.tsx`, `src/app/(app)/manage/wallets/page.tsx`, `src/app/(app)/manage/users/[id]/wallets/page.tsx`, `src/app/(app)/manage/audit/page.tsx`

**Interfaces:**
- Consumes: `listAddressSlots`, `clearUserAddress`, `setDepositAddress`, `listAudit`, `ActionForm`.
- Produces: `saveAddressAction(fd)` (fields `symbol`, `network`, `mode`, `userId` (empty means global), `address`, `enabled` = `on`), `clearAddressAction(fd)`; routes `/manage/wallets?mode=`, `/manage/users/[id]/wallets?mode=`, `/manage/audit` (query `actor`, `user`, `action`, `from`, `to`, `page`).

- [ ] **Step 1: Server actions**

```ts
// src/actions/admin/wallets.ts
"use server";

import { prisma } from "@/lib/db";
import { oneOf, text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { clearUserAddress } from "@/lib/admin/wallets";
import { ValidationError } from "@/lib/ledger/errors";
import { setDepositAddress } from "@/lib/wallets/deposit-address";

const MODES = ["REAL", "DEMO"] as const;

export async function saveAddressAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const mode = oneOf(text(fd, "mode"), MODES);
    if (!mode) throw new ValidationError("Choose the real or the demo account");
    await setDepositAddress(prisma, {
      actorId: admin.id,
      symbol: text(fd, "symbol"),
      network: text(fd, "network"),
      mode,
      userId: text(fd, "userId") || null,
      address: text(fd, "address").trim(),
      enabled: text(fd, "enabled") === "on",
    });
    return "Address saved";
  });
}

export async function clearAddressAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const mode = oneOf(text(fd, "mode"), MODES);
    if (!mode) throw new ValidationError("Choose the real or the demo account");
    await clearUserAddress(prisma, { actorId: admin.id, userId: text(fd, "userId"), symbol: text(fd, "symbol"), network: text(fd, "network"), mode });
    return "Override removed. The global address applies again.";
  });
}
```

- [ ] **Step 2: Address table component**

```tsx
// src/components/manage/address-table.tsx
import { clearAddressAction, saveAddressAction } from "@/actions/admin/wallets";
import { ActionForm } from "@/components/manage/action-form";
import { Input } from "@/components/ui/input";
import type { AddressSlot } from "@/lib/admin/wallets";

/** One editable row per asset and network. With userId set, rows are that user's overrides on top of the global address. */
export function AddressTable({ slots, userId }: { slots: AddressSlot[]; userId?: string }) {
  return (
    <div className="space-y-3" data-testid="address-table">
      {slots.map((s) => (
        <div key={`${s.symbol}:${s.network}:${s.mode}`} className="rounded-xl border border-border p-4" data-testid={`slot-${s.symbol}-${s.network}`}>
          <div className="mb-3 flex items-center justify-between">
            <p className="font-medium">
              {s.symbol} <span className="text-muted-foreground">on {s.networkLabel}</span>
            </p>
            <p className="text-xs text-muted-foreground">
              {s.source === "none" ? "Not set" : s.source === "user" ? "User override" : userId ? "Using the global address" : "Global address"}
            </p>
          </div>
          <ActionForm action={saveAddressAction} submitLabel="Save address" resetOnSuccess={false}>
            <input type="hidden" name="symbol" value={s.symbol} />
            <input type="hidden" name="network" value={s.network} />
            <input type="hidden" name="mode" value={s.mode} />
            <input type="hidden" name="userId" value={userId ?? ""} />
            <Input name="address" aria-label={`${s.symbol} ${s.networkLabel} address`} defaultValue={s.address ?? ""} placeholder="Wallet address" className="h-11 bg-background font-mono text-xs" />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="enabled" defaultChecked={s.source === "none" ? true : s.enabled} /> Enabled
            </label>
          </ActionForm>
          {userId && s.source === "user" && (
            <ActionForm action={clearAddressAction} submitLabel="Remove override" variant="secondary" resetOnSuccess={false} className="mt-3">
              <input type="hidden" name="symbol" value={s.symbol} />
              <input type="hidden" name="network" value={s.network} />
              <input type="hidden" name="mode" value={s.mode} />
              <input type="hidden" name="userId" value={userId} />
            </ActionForm>
          )}
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 3: Wallets pages**

```tsx
// src/app/(app)/manage/wallets/page.tsx
import type { Metadata } from "next";
import Link from "next/link";
import { AddressTable } from "@/components/manage/address-table";
import { oneOf } from "@/lib/admin/form";
import { listAddressSlots } from "@/lib/admin/wallets";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Wallet addresses" };

export default async function WalletsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await requireAdmin();
  const mode = oneOf((await searchParams).mode, ["REAL", "DEMO"] as const) ?? "REAL";
  const slots = await listAddressSlots(prisma, admin.id, { mode });
  const tab = (m: string) => `rounded-lg px-3 py-2 text-sm ${m === mode ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground"}`;
  return (
    <section className="max-w-2xl">
      <h1 className="text-xl font-semibold">Wallet addresses</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Global deposit addresses. A user override (set on the user&apos;s Wallets page) wins over these.
      </p>
      <div className="mt-4 flex gap-2">
        <Link className={tab("REAL")} href="/manage/wallets?mode=REAL">Live account</Link>
        <Link className={tab("DEMO")} href="/manage/wallets?mode=DEMO">Demo account</Link>
      </div>
      <div className="mt-4"><AddressTable slots={slots} /></div>
    </section>
  );
}
```

```tsx
// src/app/(app)/manage/users/[id]/wallets/page.tsx
import Link from "next/link";
import { AddressTable } from "@/components/manage/address-table";
import { loadDetail } from "@/app/(app)/manage/users/[id]/load";
import { oneOf } from "@/lib/admin/form";
import { listAddressSlots } from "@/lib/admin/wallets";
import { prisma } from "@/lib/db";

export default async function UserWalletsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const mode = oneOf((await searchParams).mode, ["REAL", "DEMO"] as const) ?? "REAL";
  const { admin } = await loadDetail(id);
  const slots = await listAddressSlots(prisma, admin.id, { mode, userId: id });
  const tab = (m: string) => `rounded-lg px-3 py-2 text-sm ${m === mode ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground"}`;
  return (
    <section>
      <h2 className="text-lg font-semibold">Wallet addresses</h2>
      <p className="mt-1 text-sm text-muted-foreground">The address this user is shown for each asset. Set an override to give them their own.</p>
      <div className="mt-4 flex gap-2">
        <Link className={tab("REAL")} href={`/manage/users/${id}/wallets?mode=REAL`}>Live account</Link>
        <Link className={tab("DEMO")} href={`/manage/users/${id}/wallets?mode=DEMO`}>Demo account</Link>
      </div>
      <div className="mt-4"><AddressTable slots={slots} userId={id} /></div>
    </section>
  );
}
```

- [ ] **Step 4: Audit page**

```tsx
// src/app/(app)/manage/audit/page.tsx
import type { Metadata } from "next";
import { Pager } from "@/components/manage/pager";
import { Button } from "@/components/ui/button";
import { listAudit } from "@/lib/admin/audit-read";
import { formatDateTime } from "@/lib/admin/format";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Audit log" };

const parseDate = (value: string | undefined, endOfDay = false) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
};

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const { rows, total, page, pages } = await listAudit(prisma, admin.id, {
    actorId: sp.actor || undefined,
    userId: sp.user || undefined,
    action: sp.action || undefined,
    from: parseDate(sp.from),
    to: parseDate(sp.to, true),
    page: Number(sp.page) || 1,
  });
  const keep = new URLSearchParams();
  for (const k of ["actor", "user", "action", "from", "to"]) if (sp[k]) keep.set(k, sp[k]!);
  const href = (p: number) => `/manage/audit?${new URLSearchParams({ ...Object.fromEntries(keep), page: String(p) })}`;
  const input = "h-11 rounded-lg border border-input bg-background px-3 text-sm";
  return (
    <section>
      <h1 className="text-xl font-semibold">Audit log</h1>
      <p className="mt-1 text-sm text-muted-foreground">Every admin action, newest first. Entries cannot be changed or deleted.</p>
      <form method="get" className="mt-4 flex flex-wrap gap-3">
        <input name="action" defaultValue={sp.action} aria-label="Action" placeholder="Action, e.g. balance.credit" className={input} />
        <input name="user" defaultValue={sp.user} aria-label="User id" placeholder="User id" className={input} />
        <input name="actor" defaultValue={sp.actor} aria-label="Admin id" placeholder="Admin id" className={input} />
        <input name="from" type="date" defaultValue={sp.from} aria-label="From" className={input} />
        <input name="to" type="date" defaultValue={sp.to} aria-label="To" className={input} />
        <Button type="submit" size="lg" className="h-11 px-5">Filter</Button>
      </form>
      <p className="mt-4 text-sm text-muted-foreground">{total} entr{total === 1 ? "y" : "ies"}</p>
      <div className="mt-2 overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-left text-sm" data-testid="audit-table">
          <thead className="bg-secondary/50 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">When</th>
              <th className="px-4 py-3 font-medium">Admin</th>
              <th className="px-4 py-3 font-medium">Action</th>
              <th className="px-4 py-3 font-medium">User</th>
              <th className="px-4 py-3 font-medium">Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-border align-top">
                <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDateTime(r.createdAt)}</td>
                <td className="px-4 py-3">{r.actorName ?? "—"}</td>
                <td className="px-4 py-3 font-mono text-xs">{r.action}</td>
                <td className="px-4 py-3">{r.userName ?? "—"}</td>
                <td className="px-4 py-3">
                  <details>
                    <summary className="cursor-pointer text-primary">Show</summary>
                    <pre className="mt-2 max-w-md overflow-x-auto whitespace-pre-wrap rounded-lg bg-background p-2 text-xs">{JSON.stringify(r.meta, null, 2)}</pre>
                  </details>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">Nothing recorded yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <Pager page={page} pages={pages} href={href} />
    </section>
  );
}
```

- [ ] **Step 5: Typecheck, lint, commit**

Run: `pnpm typecheck && pnpm lint`
Expected: clean.

```bash
git add src
git commit -m "feat: wallet address pages (global and per user) and audit viewer"
```

---

### Task 14: User-facing notifications, pop-ups and restriction banners

**Files:**
- Create: `src/actions/notifications.ts`, `src/components/pages/notifications-view.tsx`, `src/components/pages/dashboard-view.tsx`, `src/components/shell/popup-host.tsx`, `src/components/shell/mark-read.tsx`, `src/components/shell/restriction-banner.tsx`
- Modify: `src/app/(app)/notifications/page.tsx`, `src/app/(app)/dashboard/page.tsx`, `src/app/(app)/layout.tsx`, `src/components/shell/app-shell.tsx`, `src/components/shell/header.tsx`, `src/app/(app)/withdraw/page.tsx`, `src/app/(app)/trade/page.tsx`

**Interfaces:**
- Consumes: `listNotifications`, `unreadCount`, `markAllRead`, `nextPopup`, `markPopupShown`, `getActiveRestrictions`.
- Produces:
  - `NotificationsView({ subject })` (server component, list only, never marks anything read) and `DashboardView({ subject })`, where `Subject = { userId: string }`. User pages render their content through components that take a `subject`, so View as user can reuse them.
  - `markNotificationsReadAction()` and `dismissPopupAction(id)`: user-side server actions that always act on the signed-in user and never take a user id from the request.
  - `AppShell` and `Header` accept `unread: number`; `AppShell` accepts `popup: Popup | null`.
  - `RestrictionBanner({ userId, kind })`: server component rendering the lock reason, or nothing.

- [ ] **Step 1: User-side server actions**

```ts
// src/actions/notifications.ts
"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { markAllRead, markPopupShown } from "@/lib/admin/notify";
import { requireUser } from "@/lib/session";

/** Always acts on the signed-in user. There is no way to name another user. */
export async function markNotificationsReadAction(): Promise<void> {
  const user = await requireUser();
  await markAllRead(prisma, user.id);
  revalidatePath("/", "layout");
}

export async function dismissPopupAction(id: string): Promise<void> {
  const user = await requireUser();
  await markPopupShown(prisma, user.id, String(id));
  revalidatePath("/", "layout");
}
```

- [ ] **Step 2: Subject-aware page components and the user pages that use them**

```tsx
// src/components/pages/notifications-view.tsx
import { formatDateTime } from "@/lib/admin/format";
import { listNotifications } from "@/lib/admin/notify";
import { prisma } from "@/lib/db";

export type Subject = { userId: string };

/** Lists the subject's notifications. It never marks anything read: reading is the user's own action. */
export async function NotificationsView({ subject }: { subject: Subject }) {
  const { rows } = await listNotifications(prisma, subject.userId);
  return (
    <section className="mx-auto max-w-2xl">
      <h1 className="text-xl font-semibold">Notifications</h1>
      <ul className="mt-6 space-y-3" data-testid="notifications-list">
        {rows.map((n) => (
          <li key={n.id} className="rounded-xl border border-border bg-background p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium">{n.title}</p>
              <p className="text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</p>
            </div>
            <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{n.body}</p>
          </li>
        ))}
        {rows.length === 0 && <li className="py-16 text-center text-muted-foreground">You have no notifications.</li>}
      </ul>
    </section>
  );
}
```

```tsx
// src/components/pages/dashboard-view.tsx
import type { Subject } from "@/components/pages/notifications-view";
import { ComingSoon } from "@/components/shell/coming-soon";

/** The dashboard content for a subject. Sub-project 5 fills it in; the shape (subject in, content out) stays. */
export function DashboardView({ subject }: { subject: Subject }) {
  return (
    <div data-subject={subject.userId}>
      <ComingSoon title="Dashboard" phase={5} description="Your balance, top assets and allocation will appear here." />
    </div>
  );
}
```

```tsx
// src/components/shell/mark-read.tsx
"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { markNotificationsReadAction } from "@/actions/notifications";

export function MarkRead({ hasUnread }: { hasUnread: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!hasUnread) return;
    markNotificationsReadAction().then(() => router.refresh());
  }, [hasUnread, router]);
  return null;
}
```

```tsx
// src/app/(app)/notifications/page.tsx
import type { Metadata } from "next";
import { NotificationsView } from "@/components/pages/notifications-view";
import { MarkRead } from "@/components/shell/mark-read";
import { unreadCount } from "@/lib/admin/notify";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Notifications" };

export default async function Page() {
  const user = await requireUser();
  const unread = await unreadCount(prisma, user.id);
  return (
    <>
      <MarkRead hasUnread={unread > 0} />
      <NotificationsView subject={{ userId: user.id }} />
    </>
  );
}
```

```tsx
// src/app/(app)/dashboard/page.tsx
import type { Metadata } from "next";
import { DashboardView } from "@/components/pages/dashboard-view";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Page() {
  const user = await requireUser();
  return <DashboardView subject={{ userId: user.id }} />;
}
```

- [ ] **Step 3: Pop-up host**

```tsx
// src/components/shell/popup-host.tsx
"use client";

import { useState } from "react";
import { dismissPopupAction } from "@/actions/notifications";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export type Popup = { id: string; title: string; body: string };

export function PopupHost({ popup }: { popup: Popup | null }) {
  const [closed, setClosed] = useState<string | null>(null);
  if (!popup) return null;
  const open = closed !== popup.id;
  function close() {
    setClosed(popup!.id);
    void dismissPopupAction(popup!.id);
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent data-testid="popup">
        <DialogTitle>{popup.title}</DialogTitle>
        <DialogDescription className="mt-3 whitespace-pre-wrap text-foreground/80">{popup.body}</DialogDescription>
        <Button className="mt-6 h-11 w-full" onClick={close}>OK</Button>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 4: Wire the shell**

`src/components/shell/header.tsx`: add `unread: number` to `HeaderProps`, destructure it, and render `<NotificationsBell count={unread} />`.

`src/components/shell/app-shell.tsx`: add `unread: number; popup: Popup | null;` to the props (`import { PopupHost, type Popup } from "@/components/shell/popup-host";`), pass `unread={unread}` to `Header`, and render `<PopupHost popup={popup} />` next to `<ChatSlot />`.

```tsx
// src/app/(app)/layout.tsx
import { AppShell } from "@/components/shell/app-shell";
import { nextPopup, unreadCount } from "@/lib/admin/notify";
import { getAccountBalances } from "@/lib/balances";
import { prisma } from "@/lib/db";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";
import { getAccountSummary } from "@/lib/summary";
import { toShellUser } from "@/lib/user-display";

/** The shell never fails because of notifications: a lookup error shows no badge and no pop-up. */
async function safely<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    console.error("[shell] notifications lookup failed", error);
    return fallback;
  }
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [mode, balances, summary, unread, popup] = await Promise.all([
    getAccountMode(),
    getAccountBalances(user.id),
    getAccountSummary(user.id),
    safely(unreadCount(prisma, user.id), 0),
    safely(nextPopup(prisma, user.id), null),
  ]);
  return (
    <AppShell user={toShellUser(user)} mode={mode} balances={balances} summary={summary} unread={unread} popup={popup}>
      {children}
    </AppShell>
  );
}
```

- [ ] **Step 5: Restriction banner on Withdraw and Trade**

```tsx
// src/components/shell/restriction-banner.tsx
import { getActiveRestrictions } from "@/lib/admin/restrictions";
import { prisma } from "@/lib/db";

const TEXT = {
  WITHDRAWALS_LOCKED: "Withdrawals are locked on your account",
  TRADING_LOCKED: "Trading is locked on your account",
} as const;

/** Shows why an action is unavailable. Renders nothing when the user is not restricted. */
export async function RestrictionBanner({ userId, kind }: { userId: string; kind: keyof typeof TEXT }) {
  const active = (await getActiveRestrictions(prisma, userId)).find((r) => r.kind === kind);
  if (!active) return null;
  return (
    <p role="status" data-testid="restriction-banner" className="mx-auto mb-6 max-w-xl rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
      {TEXT[kind]}. Reason: {active.reason}
    </p>
  );
}
```

In `src/app/(app)/withdraw/page.tsx` and `src/app/(app)/trade/page.tsx`: make the page `async`, add `const user = await requireUser();`, and render `<RestrictionBanner userId={user.id} kind="WITHDRAWALS_LOCKED" />` (trade: `"TRADING_LOCKED"`) above the existing `<ComingSoon … />`, wrapped in a fragment.

- [ ] **Step 6: Typecheck, lint, existing tests**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: clean and green (no unit test constructs `Header` or `AppShell`).

- [ ] **Step 7: Commit**

```bash
git add src
git commit -m "feat: real notifications, one-time pop-ups and restriction banners for users"
```

---

### Task 15: View as user (read-only)

**Files:**
- Create: `src/lib/admin/view-as.ts`, `src/app/view/[userId]/layout.tsx`, `src/app/view/[userId]/page.tsx`, `src/app/view/[userId]/dashboard/page.tsx`, `src/app/view/[userId]/notifications/page.tsx`, `src/components/shell/view-shell.tsx`
- Test: `src/lib/admin/view-as.db.test.ts`

**Interfaces:**
- Consumes: `assertAdmin`, `writeAudit`, `loadUser`, `DashboardView`, `NotificationsView`, `getAccountBalances`, `unreadCount`.
- Produces: `recordViewStart(db: PrismaClient, actorId: string, userId: string, now?: Date): Promise<void>`: writes `view_as_user.start` unless the same admin already started a view of the same user in the last 30 minutes. Routes `/view/[userId]/dashboard` and `/view/[userId]/notifications`, admin only.
- Invariants (read-only): the route renders only server-rendered content, with no forms and no action buttons; it never creates or changes a session; every user-facing server action identifies the user from the session only.

- [ ] **Step 1: Write the failing test**

```ts
// src/lib/admin/view-as.db.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import { recordViewStart } from "@/lib/admin/view-as";
import { NotAdminError, NotFoundError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let admin: string;
let user: string;
beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  user = (await createUser()).user.id;
});

describe("recordViewStart", () => {
  it("audits the first view, not repeats within 30 minutes, but another user and a later sitting", async () => {
    const other = (await createUser()).user.id;
    await recordViewStart(db, admin, user);
    await recordViewStart(db, admin, user);
    expect(await db.auditLog.count({ where: { action: "view_as_user.start" } })).toBe(1);
    await recordViewStart(db, admin, other);
    expect(await db.auditLog.count({ where: { action: "view_as_user.start" } })).toBe(2);
    await recordViewStart(db, admin, user, new Date(Date.now() + 31 * 60_000));
    expect(await db.auditLog.count({ where: { action: "view_as_user.start", userId: user } })).toBe(2);
  });

  it("refuses non-admins and unknown users and writes nothing", async () => {
    await expect(recordViewStart(db, user, user)).rejects.toThrow(NotAdminError);
    await expect(recordViewStart(db, admin, "nope")).rejects.toThrow(NotFoundError);
    expect(await db.auditLog.count()).toBe(0);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/view-as.db.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement**

```ts
// src/lib/admin/view-as.ts
import type { PrismaClient } from "@/generated/prisma/client";
import { loadUser } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { assertAdmin } from "@/lib/ledger/guard";

const WINDOW_MS = 30 * 60 * 1000;

/** Records that an admin started looking at a user's app. Repeated page loads in one sitting count once. */
export async function recordViewStart(db: PrismaClient, actorId: string, userId: string, now: Date = new Date()): Promise<void> {
  await assertAdmin(db, actorId);
  await loadUser(db, userId);
  const recent = await db.auditLog.findFirst({
    where: { actorId, userId, action: "view_as_user.start", createdAt: { gte: new Date(now.getTime() - WINDOW_MS) } },
    select: { id: true },
  });
  if (recent) return;
  await writeAudit(db, { actorId, action: "view_as_user.start", targetType: "User", targetId: userId, userId });
}
```

- [ ] **Step 4: Run the test**

Run: the command from Step 2.
Expected: PASS.

- [ ] **Step 5: View shell and routes**

```tsx
// src/components/shell/view-shell.tsx
import { Eye } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import type { AccountBalances } from "@/lib/balances";
import { DISPLAY_CURRENCY, formatMoney } from "@/lib/money";

type Props = { userId: string; name: string; balances: AccountBalances; unread: number; children: React.ReactNode };

/** A static copy of the app shell for an admin looking at a user's account. Nothing in it is interactive beyond links. */
export function ViewShell({ userId, name, balances, unread, children }: Props) {
  const link = "rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground";
  return (
    <div className="flex h-screen flex-col gap-3 p-3">
      <div role="status" data-testid="view-banner" className="flex items-center justify-between rounded-xl bg-primary/15 px-4 py-2.5 text-sm">
        <span className="flex items-center gap-2">
          <Eye className="size-4" />
          Viewing as {name} (read-only)
        </span>
        <Link href={`/manage/users/${userId}`} className="font-medium text-primary underline underline-offset-4">Exit</Link>
      </div>
      <div className="flex min-h-0 flex-1 gap-3">
        <aside className="hidden w-[260px] shrink-0 flex-col gap-4 rounded-2xl bg-sidebar p-3 lg:flex">
          <div className="px-2 pt-2"><Logo markClassName="size-9" /></div>
          <nav aria-label="Viewed account" className="flex flex-col gap-1">
            <Link className={link} href={`/view/${userId}/dashboard`}>Dashboard</Link>
            <Link className={link} href={`/view/${userId}/notifications`}>Notifications{unread > 0 ? ` (${unread})` : ""}</Link>
          </nav>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <header className="flex h-[72px] shrink-0 items-center justify-end gap-3 rounded-2xl bg-card px-6">
            <span className="rounded-xl bg-secondary px-4 py-2.5 text-sm font-semibold" data-testid="view-real">
              Real {formatMoney(balances.REAL, DISPLAY_CURRENCY)}
            </span>
            <span className="rounded-xl bg-secondary px-4 py-2.5 text-sm font-semibold" data-testid="view-demo">
              Demo {formatMoney(balances.DEMO, DISPLAY_CURRENCY)}
            </span>
          </header>
          <main className="min-h-0 flex-1 overflow-y-auto rounded-2xl bg-card p-4 sm:p-6">{children}</main>
        </div>
      </div>
    </div>
  );
}
```

```tsx
// src/app/view/[userId]/layout.tsx
import { notFound } from "next/navigation";
import { ViewShell } from "@/components/shell/view-shell";
import { unreadCount } from "@/lib/admin/notify";
import { recordViewStart } from "@/lib/admin/view-as";
import { getAccountBalances } from "@/lib/balances";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export default async function ViewLayout({ children, params }: { children: React.ReactNode; params: Promise<{ userId: string }> }) {
  const admin = await requireAdmin();
  const { userId } = await params;
  const subject = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
  if (!subject) notFound();
  await recordViewStart(prisma, admin.id, subject.id);
  const [balances, unread] = await Promise.all([getAccountBalances(subject.id), unreadCount(prisma, subject.id)]);
  return (
    <ViewShell userId={subject.id} name={subject.name} balances={balances} unread={unread}>
      {children}
    </ViewShell>
  );
}
```

```tsx
// src/app/view/[userId]/page.tsx
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/session";

export default async function ViewIndex({ params }: { params: Promise<{ userId: string }> }) {
  await requireAdmin();
  redirect(`/view/${(await params).userId}/dashboard`);
}
```

```tsx
// src/app/view/[userId]/dashboard/page.tsx
import { DashboardView } from "@/components/pages/dashboard-view";

export default async function ViewDashboard({ params }: { params: Promise<{ userId: string }> }) {
  return <DashboardView subject={{ userId: (await params).userId }} />;
}
```

```tsx
// src/app/view/[userId]/notifications/page.tsx
import { NotificationsView } from "@/components/pages/notifications-view";

export default async function ViewNotifications({ params }: { params: Promise<{ userId: string }> }) {
  return <NotificationsView subject={{ userId: (await params).userId }} />;
}
```

The layout runs `requireAdmin()` for every request under `/view`, so a normal user gets the 403 page and an anonymous visitor goes to login (the proxy already redirects cookie-less visitors).

- [ ] **Step 6: Typecheck, lint, tests**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm test:db`
Expected: green.

- [ ] **Step 7: Commit**

```bash
git add src
git commit -m "feat: read-only view as user, with the view start audited"
```

---

### Task 16: Sample data, end-to-end tests, docs and final verification

**Files:**
- Create: `src/lib/admin/sample.ts`, `src/lib/admin/sample.db.test.ts`, `scripts/seed-sample.ts`, `e2e/admin.spec.ts`
- Modify: `package.json` (script `seed:sample`), `README.md`

**Interfaces:**
- Consumes: `ensureTradingAccounts`, `adminCredit`, `restrictUser`.
- Produces: `seedSampleUsers(db: PrismaClient, adminId: string): Promise<{ created: number; existing: number }>`: ten named sample users (`isSample`, emails `sample.<name>@sample.invalid`, no password so they cannot sign in), each with both accounts and holdings funded through the ledger with idempotency keys, some verified, one suspended with a reason. Safe to run twice; never touches non-sample users.

- [ ] **Step 1: Write the failing test**

```ts
// src/lib/admin/sample.db.test.ts
import { beforeEach, describe, expect, it } from "vitest";
import { getUserFinancials } from "@/lib/admin/funding";
import { seedSampleUsers } from "@/lib/admin/sample";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let admin: string;
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
});

describe("seedSampleUsers", () => {
  it("creates ten flagged sample users with accounts, funds and one suspension", async () => {
    expect(await seedSampleUsers(db, admin)).toEqual({ created: 10, existing: 0 });
    const users = await db.user.findMany({ where: { isSample: true } });
    expect(users).toHaveLength(10);
    expect(users.every((u) => u.email.endsWith("@sample.invalid"))).toBe(true);
    expect(await db.tradingAccount.count({ where: { userId: { in: users.map((u) => u.id) } } })).toBe(20);
    expect(await db.user.count({ where: { suspendedAt: { not: null } } })).toBe(1);
    expect(await db.ledgerEntry.count()).toBeGreaterThan(10);
  });

  it("is safe to run twice: nothing is created or credited again, and real users are untouched", async () => {
    const real = (await createUser()).user.id;
    await seedSampleUsers(db, admin);
    const entries = await db.ledgerEntry.count();
    const audits = await db.auditLog.count();
    expect(await seedSampleUsers(db, admin)).toEqual({ created: 0, existing: 10 });
    expect(await db.ledgerEntry.count()).toBe(entries);
    expect(await db.auditLog.count()).toBe(audits);
    expect((await getUserFinancials(db, admin, real)).holdings.REAL).toEqual([]);
    expect(await db.user.count({ where: { isSample: false } })).toBe(2);
  });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/sample.db.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement `src/lib/admin/sample.ts` and the script**

```ts
// src/lib/admin/sample.ts
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import type { VerificationStatus } from "@/generated/prisma/enums";
import { ensureTradingAccounts } from "@/lib/accounts";
import { restrictUser } from "@/lib/admin/restrictions";
import { adminCredit } from "@/lib/ledger/admin";

type Sample = {
  slug: string;
  first: string;
  last: string;
  country: string;
  phone: string;
  daysAgo: number;
  verification: VerificationStatus;
  suspended?: string;
  real: Record<string, string>;
  demo: Record<string, string>;
};

// Only assets that exist in both the full catalog and the test catalog.
export const SAMPLES: Sample[] = [
  { slug: "amelia.hart", first: "Amelia", last: "Hart", country: "GB", phone: "+442071230001", daysAgo: 62, verification: "VERIFIED", real: { USD: "12500", BTC: "0.35", ETH: "4.2" }, demo: { USD: "10000" } },
  { slug: "lucas.moreau", first: "Lucas", last: "Moreau", country: "FR", phone: "+33142680002", daysAgo: 48, verification: "VERIFIED", real: { USD: "3200.5", USDT: "1500" }, demo: { USD: "10000", BTC: "0.5" } },
  { slug: "sofia.rossi", first: "Sofia", last: "Rossi", country: "IT", phone: "+390612340003", daysAgo: 41, verification: "PENDING", real: { USD: "800" }, demo: { USD: "5000" } },
  { slug: "noah.fischer", first: "Noah", last: "Fischer", country: "DE", phone: "+493012340004", daysAgo: 35, verification: "UNVERIFIED", real: {}, demo: { USD: "10000", ETH: "3" } },
  { slug: "mia.tanaka", first: "Mia", last: "Tanaka", country: "JP", phone: "+81312340005", daysAgo: 29, verification: "VERIFIED", real: { USD: "45000", BTC: "0.8", AAPL: "25" }, demo: {} },
  { slug: "oliver.smith", first: "Oliver", last: "Smith", country: "US", phone: "+12025550006", daysAgo: 21, verification: "UNVERIFIED", real: { USD: "150" }, demo: { USD: "2500" } },
  { slug: "isabella.garcia", first: "Isabella", last: "Garcia", country: "ES", phone: "+34911230007", daysAgo: 14, verification: "VERIFIED", real: { USDC: "6000", ETH: "1.25" }, demo: {} },
  { slug: "ethan.walker", first: "Ethan", last: "Walker", country: "AU", phone: "+61291230008", daysAgo: 9, verification: "PENDING", real: {}, demo: { USD: "10000" } },
  { slug: "chloe.dubois", first: "Chloe", last: "Dubois", country: "CH", phone: "+41441230009", daysAgo: 5, verification: "UNVERIFIED", real: { USD: "20" }, demo: { USD: "1000" }, suspended: "Pending identity review" },
  { slug: "liam.oconnor", first: "Liam", last: "O'Connor", country: "IE", phone: "+35312340010", daysAgo: 2, verification: "VERIFIED", real: { USD: "9800", BTC: "0.05" }, demo: { USD: "10000" } },
];

export async function seedSampleUsers(db: PrismaClient, adminId: string): Promise<{ created: number; existing: number }> {
  let created = 0;
  let existing = 0;
  for (const s of SAMPLES) {
    const email = `sample.${s.slug}@sample.invalid`;
    if (await db.user.findUnique({ where: { email } })) {
      existing++;
      continue;
    }
    const id = randomUUID();
    await db.user.create({
      data: {
        id,
        email,
        name: `${s.first} ${s.last}`,
        firstName: s.first,
        lastName: s.last,
        country: s.country,
        phone: s.phone,
        isSample: true,
        verificationStatus: s.verification,
        createdAt: new Date(Date.now() - s.daysAgo * 86_400_000),
      },
    });
    const ids = await ensureTradingAccounts(db, id);
    for (const [mode, holdings] of [["REAL", s.real], ["DEMO", s.demo]] as const) {
      for (const [symbol, amount] of Object.entries(holdings)) {
        await adminCredit(db, {
          actorId: adminId,
          accountId: ids[mode],
          symbol,
          amount,
          reason: "Sample data",
          idempotencyKey: `sample:${email}:${mode}:${symbol}`,
        });
      }
    }
    if (s.suspended) await restrictUser(db, { actorId: adminId, userId: id, kind: "SUSPENDED", reason: s.suspended });
    created++;
  }
  return { created, existing };
}
```

```ts
// scripts/seed-sample.ts
import "dotenv/config";
import { seedSampleUsers } from "../src/lib/admin/sample";
import { prisma } from "../src/lib/db";

async function main() {
  const email = process.env.ADMIN_EMAIL;
  if (!email) throw new Error("ADMIN_EMAIL must be set");
  const admin = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!admin) throw new Error(`Admin ${email} not found. Run pnpm db:seed first.`);
  const { created, existing } = await seedSampleUsers(prisma, admin.id);
  console.log(`Sample users: ${created} created, ${existing} already there. They are flagged as sample data and cannot sign in.`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : error);
    await prisma.$disconnect();
    process.exit(1);
  });
```

Add to `package.json` scripts: `"seed:sample": "tsx scripts/seed-sample.ts",`.

- [ ] **Step 4: Run the sample test**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/admin/sample.db.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the end-to-end spec**

```ts
// e2e/admin.spec.ts
import { execSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN, PASSWORD, login, register } from "./helpers";

async function adminPage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/dashboard$/);
  return page;
}

/** Opens a user in the console by searching for their unique email, then optionally a section. */
async function openUser(admin: Page, email: string, section = "") {
  await admin.goto(`/manage/users?q=${encodeURIComponent(email)}`);
  await admin.getByRole("link", { name: "Ada Lovelace" }).first().click();
  if (section) await admin.getByRole("link", { name: section, exact: true }).click();
}

test("admin funds a user's real account and the user sees it in the header", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await openUser(admin, email, "Balances");
  await admin.getByLabel("Account type").selectOption("REAL");
  await admin.getByLabel("Asset").selectOption("USD");
  await admin.getByLabel("Action").selectOption("ADD");
  await admin.getByLabel("Amount").fill("250");
  await admin.getByLabel("Reason").fill("welcome credit");
  await admin.getByRole("button", { name: "Apply" }).click();
  await expect(admin.locator("p[role='status']")).toHaveText("Balance updated");
  await expect(admin.getByTestId("total-balance")).toHaveText("$250.00");
  await expect(admin.getByTestId("history")).toContainText("Admin credit or debit");

  await page.reload();
  await page.getByTestId("account-switcher").click();
  await expect(page.getByTestId("mode-REAL")).toContainText("$250.00");

  // removing more than the balance is refused with a clear message and changes nothing
  await admin.getByLabel("Action").selectOption("REMOVE");
  await admin.getByLabel("Amount").fill("999");
  await admin.getByLabel("Reason").fill("too much");
  await admin.getByRole("button", { name: "Apply" }).click();
  await expect(admin.locator("p[role='alert']").first()).toHaveText("Insufficient available USD balance");
  await expect(admin.getByTestId("total-balance")).toHaveText("$250.00");
});

test("suspending a user signs them out, blocks sign-in with the reason, and unsuspending restores access", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await openUser(admin, email, "Actions");
  await admin.getByRole("button", { name: "Suspend user" }).click();
  await admin.getByLabel("Reason").fill("chargeback dispute");
  await admin.getByRole("button", { name: "Suspend user" }).last().click();
  await admin.getByRole("button", { name: "Confirm" }).click();
  await expect(admin.locator("p[role='status']")).toHaveText("Restriction applied");

  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await login(page, email, PASSWORD);
  await expect(page.locator("p[role='alert']")).toContainText("suspended: chargeback dispute");

  await admin.reload();
  await admin.getByRole("button", { name: "Unsuspend user" }).click();
  await admin.getByLabel("Reason").fill("resolved");
  await admin.getByRole("button", { name: "Unsuspend user" }).last().click();
  await expect(admin.locator("p[role='status']")).toHaveText("Restriction lifted");
  await login(page, email, PASSWORD);
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("a withdrawal lock shows its reason to the user on the Withdraw page", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await openUser(admin, email, "Actions");
  await admin.getByRole("button", { name: "Lock withdrawals" }).click();
  await admin.getByLabel("Reason").fill("source of funds review");
  await admin.getByRole("button", { name: "Lock withdrawals" }).last().click();
  await admin.getByRole("button", { name: "Confirm" }).click();
  await expect(admin.locator("p[role='status']")).toHaveText("Restriction applied");
  await page.goto("/withdraw");
  await expect(page.getByTestId("restriction-banner")).toContainText("source of funds review");
});

test("a pop-up appears once, a notification stays in the list", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await openUser(admin, email, "Actions");
  await admin.getByRole("button", { name: "Send pop-up message" }).click();
  await admin.getByLabel("Title").fill("Welcome");
  await admin.getByLabel("Message").fill("Your account is ready");
  await admin.getByRole("button", { name: "Send pop-up" }).last().click();
  await expect(admin.locator("p[role='status']")).toHaveText("Pop-up sent");

  await page.reload();
  await expect(page.getByTestId("popup")).toContainText("Your account is ready");
  await page.getByRole("button", { name: "OK" }).click();
  await page.reload();
  await expect(page.getByTestId("popup")).toHaveCount(0);

  await page.goto("/notifications");
  await expect(page.getByTestId("notifications-list")).toContainText("Welcome");
});

test("a global deposit address shows for the user; an override wins; removing it restores the global one", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  const global = "0x" + "c".repeat(40);
  const own = "0x" + "d".repeat(40);

  await admin.goto("/manage/wallets?mode=REAL");
  const slot = admin.getByTestId("slot-ETH-ERC20");
  await slot.getByLabel("ETH Erc20 address").fill(global);
  await slot.getByRole("button", { name: "Save address" }).click();
  await expect(slot.locator("p[role='status']")).toHaveText("Address saved");

  await openUser(admin, email, "Wallets");
  const userSlot = admin.getByTestId("slot-ETH-ERC20");
  await expect(userSlot.getByLabel("ETH Erc20 address")).toHaveValue(global);
  await userSlot.getByLabel("ETH Erc20 address").fill(own);
  await userSlot.getByRole("button", { name: "Save address" }).click();
  await expect(userSlot.locator("p[role='status']").first()).toHaveText("Address saved");
  await admin.reload();
  await expect(admin.getByTestId("slot-ETH-ERC20").getByLabel("ETH Erc20 address")).toHaveValue(own);
  await admin.getByTestId("slot-ETH-ERC20").getByRole("button", { name: "Remove override" }).click();
  await admin.reload();
  await expect(admin.getByTestId("slot-ETH-ERC20").getByLabel("ETH Erc20 address")).toHaveValue(global);
});

test("the audit log lists admin actions, and a normal user cannot reach the console or the view", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await openUser(admin, email, "Balances");
  await admin.getByLabel("Amount").fill("5");
  await admin.getByLabel("Reason").fill("audit check");
  await admin.getByRole("button", { name: "Apply" }).click();
  await expect(admin.locator("p[role='status']")).toHaveText("Balance updated");
  await admin.goto("/manage/audit?action=balance.credit");
  await expect(admin.getByTestId("audit-table")).toContainText("balance.credit");

  expect((await page.goto("/manage/audit"))?.status()).toBe(403);
  expect((await page.goto("/manage/users"))?.status()).toBe(403);
  expect((await page.goto("/view/any-id/dashboard"))?.status()).toBe(403);
});

test("view as user shows the user's balance, read-only, and is audited", async ({ page, browser }) => {
  const { email } = await register(page);
  execSync(`pnpm ledger:credit --email ${email} --mode REAL --asset USD --amount 75 --reason "e2e view"`, { stdio: "pipe" });
  const admin = await adminPage(browser);
  await openUser(admin, email, "Actions");
  await admin.getByRole("link", { name: "View as user (read-only)" }).click();
  await expect(admin).toHaveURL(/\/view\/.+\/dashboard$/);
  await expect(admin.getByTestId("view-banner")).toContainText("Viewing as Ada Lovelace (read-only)");
  await expect(admin.getByTestId("view-real")).toContainText("$75.00");
  await expect(admin.locator("form")).toHaveCount(0);
  await expect(admin.getByTestId("account-switcher")).toHaveCount(0);

  await admin.goto("/manage/audit?action=view_as_user.start");
  await expect(admin.getByTestId("audit-table")).toContainText("view_as_user.start");
});
```

Notes: every spec user registers as "Ada Lovelace" (see `e2e/helpers.ts`), so `openUser` searches by the unique email, which narrows the list to one row before it clicks. When a dialog is open, Radix hides the page behind it from the accessibility tree, so `getByRole("button", { name })` finds only the dialog's own buttons; `.last()` is there for the cases where the trigger and the submit share a name. If a locator is still ambiguous, add a `data-testid` to the page and record a Ruling.

- [ ] **Step 6: Run the end-to-end suite and fix what it finds**

Run: `pnpm e2e e2e/admin.spec.ts`
Expected: 7 passed. A real failure here is usually locator ambiguity or timing; fix the page or the locator, never by weakening an assertion. Then run the whole suite: `pnpm e2e`. Expected: all pass (27 existing plus 7 new).

- [ ] **Step 7: README**

Add an "Admin console" section to `README.md`: what Manage contains (users, wallets, audit, view as user), `pnpm seed:sample` (what it creates, and that sample users cannot sign in), that `pnpm ledger:credit` still works, and the rules (no passwords shown or set, no edit or delete of ledger records, admins cannot be restricted through the console).

- [ ] **Step 8: Final verification of the whole tree**

Stop any running dev server first, then run each and read the output: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:db`, `pnpm build`; then restart the dev server and run `pnpm e2e`.
Expected: all green.

- [ ] **Step 9: Commit**

```bash
git add src scripts e2e package.json README.md
git commit -m "feat: sample data command, admin end-to-end tests and docs"
```

---

## Self-review

**Spec coverage.** Users list, detail, profile, verification and email (T3, T11, T12); funding, history and demo reset (T6, T12); wallet addresses global and per user (T7, T13); suspend, lock withdrawals, lock trading with reasons, enforcement helpers, session removal and sign-in block (T4, T5); notifications, pop-ups, email and password reset (T8, T12, T14); audit viewer (T9, T13); view as user (T15); sample data (T16); no password display, no ledger edit or delete, admins protected (T3, T4, T11). Out-of-scope items are not planned. The deferred decisions (queues in sub-project 3, the verification queue in 6) are recorded in the spec.

**Placeholder scan.** No TBD or "similar to". Two places say "if X is not available, do Y and ledger a Ruling": the `Badge` variants and the e2e locator ambiguity; each names the alternative.

**Type consistency.** `UserFilters`, `UserRow` and `UserDetail` (T3) are used by the T11 pages and `UserBadges`. `fundUser` input and `FundAction` (T6) match `fundUserAction` (T12). `AddressSlot` (T7) matches `AddressTable` (T13). `Popup` (T14) matches `nextPopup`'s return. `recordViewStart(db, actorId, userId, now?)` (T15) matches its test. `ActionResult` (T2) is consumed by `ActionForm` (T10).

**Review Focus coverage.** 1: T5 (sign-in gate, `requireUser` redirect) plus e2e; 2: T6 concurrency tests; 3: T3, T4, T9; 4: T3 and T8 hostile-input tests; 5: T15 plus the e2e `form` count and `account-switcher` assertions.
