# Deposit, Withdraw and Assets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A user can deposit and withdraw real-account funds through the reference flows, an admin processes both in queues, and the Assets page shows holdings and recent activity, all backed by the real ledger.

**Architecture:** One `Transfer` table (kind DEPOSIT or WITHDRAWAL) holds every request with a PENDING, COMPLETED, DECLINED status. A deposit stays pending until an admin confirms the received amount, which credits the ledger. A withdrawal locks funds with a HOLD at request time, then an admin approves (the hold is settled as a WITHDRAWAL entry) or declines (the hold is released). Every status change and its ledger posting commit in one transaction, guarded by an atomic `PENDING` claim. The payment proof is stored in Postgres next to the transfer.

**Tech Stack:** Next.js 16 (App Router, Server Actions, Route Handlers), React 19, Prisma 7 + Postgres, zod 4, Vitest (unit and `*.db.test.ts`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-deposit-withdraw-assets-design.md`

## Global Constraints

- Next 16: `params` and `searchParams` are Promises. Layouts do not re-render on client navigation, so EVERY admin page (`/manage/**`, `/view/**`) must call its own admin check (`requireAdmin`, `loadDetail` or `loadViewSubject`); `page-guards.test.ts` enforces it.
- Props from a Server Component to a Client Component must be serializable (no functions, no `Date` is fine, no `Decimal`: send strings). Typecheck does not catch this.
- User-side server actions take the subject from the session (`requireUser`), never from the form.
- Admin domain functions take `(db, actorId, …)`, call `assertAdmin` first, and throw `LedgerError` subclasses (`ValidationError`, `NotFoundError`, `NotAdminError`); server actions wrap them in `runAdminAction`.
- Ledger amounts are decimal strings, `numeric(38,18)`. Use `dec()` from `@/lib/ledger/decimal` for arithmetic (Prisma.Decimal rounds to 20 digits), `requirePositive` + `parseAmount(value, scale)` for input.
- USD is the only display currency. No fees. No fabricated rows, balances, results or fee letters. No admin-controlled withdrawal code. No gift cards. No saved payout methods.
- Existing files use CRLF: edit with the Edit and Write tools. Large Bash heredocs are rejected on Windows: write files with the Write tool.
- `cn` is exported by `@/lib/utils`; files under `components/ui/*` import `cn` from `"cn"`.
- After any `prisma generate`, restart the dev server. e2e runs against the dev server (a production build rate-limits sign-in), preferably with the machine idle.
- Deposit limits: minimum $10, maximum $500,000. Withdrawal minimum $10. Proof: PNG, JPEG, WebP or PDF, at most 5 MB, type decided from the leading bytes.
- Commit messages end with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Test commands: `pnpm test` (unit), `pnpm test:db <file>` (database tests), `pnpm typecheck`, `pnpm lint`, `pnpm build` (stop the dev server first), `pnpm e2e`.

## Review Focus

Inputs and conditions the tests of individual tasks are unlikely to cover together; the reviewer checks each deliberately. Each has a test in the task named.

1. Two admins approving, or one approving while another declines, the same withdrawal: funds move exactly once and the loser gets "already decided" (Task 8).
2. A user with two pending withdrawals whose total exceeds the balance: the second is refused, the first stays locked (Task 7).
3. An uploaded "proof" that lies: a `.png` name with HTML bytes, an empty file, a 6 MB file, a path-like name such as `..\..\x.png` (Tasks 3 and 6).
4. Another user, or no session, requesting someone else's proof URL (Tasks 9 and 10).
5. A search box value of `%` or `_` must match literally, not everything (Task 5).
6. An amount with more decimal places than the asset allows, or below the $10 minimum only in USD terms (BTC 0.0001 is under $10): refused with a clear message (Tasks 6 and 7).

## File Structure

**Create**
- `src/lib/transfers/labels.ts`: browser-safe constants (limits, labels, providers, buy steps). Client components import only this, never `rules.ts`.
- `src/lib/transfers/rules.ts`: USD value, limit checks, reference codes (server only).
- `src/lib/transfers/proof.ts`: content sniffing and validation of an uploaded proof.
- `src/lib/transfers/bank-details.ts`: admin bank details by country and the user-facing list.
- `src/lib/transfers/queries.ts`: deposit and withdraw choices, the user's transfer history.
- `src/lib/transfers/request.ts`: `requestDeposit`, `requestWithdrawal`.
- `src/lib/transfers/decide.ts`: `confirmDeposit`, `declineDeposit`, `approveWithdrawal`, `declineWithdrawal`.
- `src/lib/transfers/queue.ts`: admin queues, pending counts, proof reading.
- `src/lib/transfers/copy-gate.ts`: the pure "has the user copied the destination" logic.
- `src/lib/assets/view.ts`: the Assets page data (rows, split, recent activity).
- `src/lib/user-action.ts`: `runUserAction`, the user-side twin of `runAdminAction`.
- `src/actions/transfers.ts`, `src/actions/admin/transfers.ts`: server actions.
- `src/app/api/transfers/[id]/proof/route.ts`: authenticated proof download.
- `src/components/transfers/*`: `stepper.tsx`, `copy-field.tsx`, `transfer-table.tsx`, `transfer-filters.tsx`, `deposit-dialog.tsx`, `withdraw-dialog.tsx`, `deposit-launcher.tsx`, `withdraw-launcher.tsx`.
- `src/components/assets/*`: `overview.tsx`, `assets-table.tsx`, `activity-panel.tsx`.
- `src/components/pages/{deposit-view,withdraw-view,assets-view}.tsx`, `src/components/pages/move-money-menu.tsx`.
- `src/components/manage/{queue-table,bank-detail-form}.tsx`.
- `src/app/(app)/manage/{payments,withdrawals,bank-details}/page.tsx`.
- `src/app/view/[userId]/{deposit,withdraw,assets}/page.tsx`.
- `e2e/transfers.spec.ts`.
- Tests next to each module (`*.test.ts` unit, `*.db.test.ts` database).

**Modify**
- `prisma/schema.prisma` + a new migration.
- `next.config.ts` (Server Action body size).
- `src/components/manage/action-form.tsx` (a `disabled` prop).
- `src/components/manage/manage-tabs.tsx`, `src/app/(app)/manage/layout.tsx` (new tabs and pending counts).
- `src/app/(app)/{deposit,withdraw,assets}/page.tsx`, `src/components/pages/dashboard-view.tsx`, `src/app/view/[userId]/dashboard/page.tsx`, `src/components/shell/view-shell.tsx`.
- `src/lib/admin/authz.db.test.ts`, `src/lib/admin/page-guards.test.ts`.
- `README.md`.

---

### Task 1: Schema, migration and database constraints

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_transfers/migration.sql` (generated, then appended)
- Test: `src/lib/transfers/schema.db.test.ts`

**Interfaces:**
- Produces: Prisma models `Transfer`, `TransferProof`, `BankDetail`; enums `TransferKind` (`DEPOSIT | WITHDRAWAL`), `TransferMethod` (`CRYPTO | BANK | BUY_CRYPTO`), `TransferStatus` (`PENDING | COMPLETED | DECLINED`). Relation fields `User.transfers`, `Asset.transfers`. Later tasks use `db.transfer`, `db.transferProof`, `db.bankDetail`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/transfers/schema.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let userId: string;
let assetId: string;
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  userId = (await createUser()).user.id;
  assetId = (await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } })).id;
});

let n = 0;
const make = (extra: Record<string, unknown> = {}) => {
  n += 1;
  return db.transfer.create({
    data: { userId, assetId, kind: "DEPOSIT", method: "BANK", reference: `TRX-${n}`, amount: "100", usdValue: "100", idempotencyKey: `key-${n}`, ...extra } as never,
  });
};

describe("Transfer constraints", () => {
  it("starts pending", async () => {
    expect((await make()).status).toBe("PENDING");
  });

  it("refuses a zero amount", async () => {
    await expect(make({ amount: "0" })).rejects.toThrow();
  });

  it("refuses a decided transfer without a decision time, and a pending one with one", async () => {
    await expect(make({ status: "COMPLETED" })).rejects.toThrow();
    await expect(make({ decidedAt: new Date(), decidedBy: "admin" })).rejects.toThrow();
    await make({ status: "COMPLETED", decidedAt: new Date(), decidedBy: "admin" });
  });

  it("requires a reason on a declined transfer", async () => {
    const decided = { status: "DECLINED", decidedAt: new Date(), decidedBy: "admin" };
    await expect(make(decided)).rejects.toThrow();
    await make({ ...decided, declineReason: "no funds received" });
  });

  it("refuses a repeated idempotency key or reference", async () => {
    await make({ reference: "TRX-SAME", idempotencyKey: "k1" });
    await expect(make({ reference: "TRX-SAME", idempotencyKey: "k2" })).rejects.toThrow();
    await expect(make({ reference: "TRX-OTHER", idempotencyKey: "k1" })).rejects.toThrow();
  });
});

describe("TransferProof", () => {
  it("is stored with its transfer and removed with it", async () => {
    const t = await make();
    await db.transferProof.create({ data: { transferId: t.id, name: "slip.png", contentType: "image/png", size: 3, data: new Uint8Array([1, 2, 3]) } });
    expect(await db.transferProof.count()).toBe(1);
    await db.transfer.delete({ where: { id: t.id } });
    expect(await db.transferProof.count()).toBe(0);
  });

  it("refuses data over 5 MB", async () => {
    const t = await make();
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    await expect(
      db.transferProof.create({ data: { transferId: t.id, name: "big.png", contentType: "image/png", size: big.length, data: big } }),
    ).rejects.toThrow();
  });
});

describe("BankDetail", () => {
  it("allows one entry per country", async () => {
    const row = { recipientName: "R", recipientAddress: "A", accountNumber: "1", routingNumber: "2", bankName: "B" };
    await db.bankDetail.create({ data: { country: "GB", ...row } });
    await expect(db.bankDetail.create({ data: { country: "GB", ...row } })).rejects.toThrow();
    await db.bankDetail.create({ data: { country: "DE", ...row } });
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:db src/lib/transfers/schema.db.test.ts`
Expected: FAIL, errors such as `Cannot read properties of undefined (reading 'create')` because `db.transfer` does not exist yet.

- [ ] **Step 3: Add the models**

In `prisma/schema.prisma`, add `transfers          Transfer[]` after the line `notifications      Notification[]` inside `model User`, add `transfers        Transfer[]` after `depositAddresses DepositAddress[]` inside `model Asset`, and append at the end of the file:

```prisma
enum TransferKind {
  DEPOSIT
  WITHDRAWAL
}

enum TransferMethod {
  CRYPTO
  BANK
  BUY_CRYPTO
}

enum TransferStatus {
  PENDING
  COMPLETED
  DECLINED
}

model Transfer {
  id             String         @id @default(cuid())
  userId         String
  kind           TransferKind
  method         TransferMethod
  provider       String?
  assetId        String
  network        String?
  address        String?
  bankCountry    String?
  bankDetails    String?
  reference      String         @unique
  amount         Decimal        @db.Decimal(38, 18)
  creditedAmount Decimal?       @db.Decimal(38, 18)
  usdValue       Decimal        @db.Decimal(38, 18)
  status         TransferStatus @default(PENDING)
  declineReason  String?
  decidedBy      String?
  decidedAt      DateTime?
  idempotencyKey String         @unique
  createdAt      DateTime       @default(now())
  user           User           @relation(fields: [userId], references: [id], onDelete: Restrict)
  asset          Asset          @relation(fields: [assetId], references: [id], onDelete: Restrict)
  proof          TransferProof?

  @@index([userId, createdAt(sort: Desc)])
  @@index([kind, status, createdAt])
}

model TransferProof {
  transferId  String   @id
  name        String
  contentType String
  size        Int
  data        Bytes
  transfer    Transfer @relation(fields: [transferId], references: [id], onDelete: Cascade)
}

model BankDetail {
  id               String   @id @default(cuid())
  country          String   @unique
  recipientName    String
  recipientAddress String
  accountNumber    String
  routingNumber    String
  bankName         String
  enabled          Boolean  @default(true)
  updatedAt        DateTime @updatedAt
}
```

- [ ] **Step 4: Create the migration, append the CHECK constraints, apply**

Run: `pnpm db:up` then `pnpm exec prisma migrate dev --name transfers --create-only`
Expected: a new folder `prisma/migrations/<timestamp>_transfers/` containing `migration.sql`.

Append the constraints (short heredoc; replace the glob with the folder that was just created):

```bash
cat >> prisma/migrations/*_transfers/migration.sql <<'SQL'

-- Rules the application also enforces; the database is the last line of defence.
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_decided_consistent" CHECK (
  ("status" = 'PENDING' AND "decidedAt" IS NULL)
  OR ("status" <> 'PENDING' AND "decidedAt" IS NOT NULL AND "decidedBy" IS NOT NULL)
);
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_decline_reason" CHECK ("status" <> 'DECLINED' OR "declineReason" IS NOT NULL);
ALTER TABLE "TransferProof" ADD CONSTRAINT "TransferProof_size_limit" CHECK (octet_length("data") <= 5242880);
SQL
```

Run: `pnpm exec prisma migrate dev` (applies it) then `pnpm db:generate`, then restart the dev server if it is running.
Expected: "Your database is now in sync with your schema."

- [ ] **Step 5: Run the test to verify it passes**

Run: `pnpm test:db src/lib/transfers/schema.db.test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 6: Commit**

```bash
git add prisma src/lib/transfers/schema.db.test.ts
git commit -m "feat: transfer, proof and bank detail tables with database constraints

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Transfer rules (limits, USD value, references, labels)

**Files:**
- Create: `src/lib/transfers/labels.ts` (browser-safe constants: no Prisma runtime, no Node modules, so client components may import it)
- Create: `src/lib/transfers/rules.ts` (server only: arithmetic, limit checks, reference codes)
- Test: `src/lib/transfers/rules.test.ts`

**Interfaces:**
- Produces from `labels.ts` (exact signatures later tasks import):
  - `LIMITS: { minDepositUsd: "10"; maxDepositUsd: "500000"; minWithdrawalUsd: "10" }`
  - `BANK_DETAILS_MIN = 10`, `BANK_DETAILS_MAX = 1000`
  - `METHOD_LABEL: Record<TransferMethod, string>`, `STATUS_LABEL: Record<TransferStatus, string>`
  - `isMethod(value: string): value is TransferMethod`
  - `PROVIDERS`, `type ProviderCode`, `isProvider(value: string): value is ProviderCode`, `buyStepsFor(provider: ProviderCode): string[]`
- Produces from `rules.ts`:
  - `usdValueOf(amount: Amount, priceUsd: Amount): Prisma.Decimal`
  - `assertDepositWithinLimits(usd: Prisma.Decimal): void`, `assertWithdrawalWithinLimits(usd: Prisma.Decimal): void`
  - `newReference(): string` (format `TRX-` + 8 characters)

- [ ] **Step 1: Write the failing test**

Create `src/lib/transfers/rules.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/ledger/errors";
import { LIMITS, buyStepsFor, isMethod, isProvider } from "@/lib/transfers/labels";
import { assertDepositWithinLimits, assertWithdrawalWithinLimits, newReference, usdValueOf } from "@/lib/transfers/rules";

describe("usdValueOf", () => {
  it("multiplies without rounding away small amounts", () => {
    expect(usdValueOf("0.00018", "45000").toFixed()).toBe("8.1");
    expect(usdValueOf("100", "1").toFixed()).toBe("100");
  });
  it("refuses a zero or negative amount", () => {
    expect(() => usdValueOf("0", "1")).toThrow(ValidationError);
    expect(() => usdValueOf("-5", "1")).toThrow(ValidationError);
  });
});

describe("limits", () => {
  it("accepts the boundaries and refuses outside them", () => {
    expect(() => assertDepositWithinLimits(usdValueOf("10", "1"))).not.toThrow();
    expect(() => assertDepositWithinLimits(usdValueOf("500000", "1"))).not.toThrow();
    expect(() => assertDepositWithinLimits(usdValueOf("9.99", "1"))).toThrow(/minimum deposit is \$10\.00/);
    expect(() => assertDepositWithinLimits(usdValueOf("500000.01", "1"))).toThrow(/maximum deposit is \$500,000\.00/);
    expect(() => assertWithdrawalWithinLimits(usdValueOf("10", "1"))).not.toThrow();
    expect(() => assertWithdrawalWithinLimits(usdValueOf("0.0001", "45000"))).toThrow(/minimum withdrawal is \$10\.00/);
    expect(LIMITS.minWithdrawalUsd).toBe("10");
  });
});

describe("newReference", () => {
  it("looks like TRX- plus 8 unambiguous characters and differs each time", () => {
    const refs = new Set(Array.from({ length: 200 }, newReference));
    expect(refs.size).toBe(200);
    for (const ref of refs) expect(ref).toMatch(/^TRX-[A-HJ-NP-Z2-9]{8}$/);
  });
});

describe("lookups", () => {
  it("knows its methods and providers, and does not treat inherited keys as valid", () => {
    expect(isMethod("CRYPTO")).toBe(true);
    expect(isMethod("GIFT_CARD")).toBe(false);
    expect(isProvider("PAYBIS")).toBe(true);
    expect(isProvider("toString")).toBe(false);
    expect(buyStepsFor("CHANGELLY")[0]).toBe("Go to Changelly.com/buy");
    expect(buyStepsFor("PAYBIS")).toHaveLength(5);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test src/lib/transfers/rules.test.ts`
Expected: FAIL, "Failed to resolve import @/lib/transfers/labels".

- [ ] **Step 3: Write the implementation**

Create `src/lib/transfers/labels.ts`:

```ts
// Browser-safe: client components import this file, so it must not import Prisma's runtime or any Node module.
import type { TransferMethod, TransferStatus } from "@/generated/prisma/enums";

/** USD limits, as decimal strings. One place to change them. */
export const LIMITS = { minDepositUsd: "10", maxDepositUsd: "500000", minWithdrawalUsd: "10" } as const;

export const BANK_DETAILS_MIN = 10;
export const BANK_DETAILS_MAX = 1000;

export const METHOD_LABEL: Record<TransferMethod, string> = { CRYPTO: "Crypto", BANK: "Bank transfer", BUY_CRYPTO: "Buy crypto" };
export const STATUS_LABEL: Record<TransferStatus, string> = { PENDING: "Pending", COMPLETED: "Completed", DECLINED: "Declined" };

export const isMethod = (value: string): value is TransferMethod => Object.hasOwn(METHOD_LABEL, value);

export const PROVIDERS = {
  CHANGELLY: { label: "Changelly", site: "Changelly.com/buy" },
  PAYBIS: { label: "Paybis", site: "Paybis.com" },
} as const;
export type ProviderCode = keyof typeof PROVIDERS;
export const isProvider = (value: string): value is ProviderCode => Object.hasOwn(PROVIDERS, value);

/** The instructions shown for "Buy crypto". The platform only shows them; it does not integrate with the provider. */
export const buyStepsFor = (provider: ProviderCode): string[] => [
  `Go to ${PROVIDERS[provider].site}`,
  "Choose the amount you would like to deposit",
  "Choose the most suitable payment provider",
  "Paste the copied cryptocurrency address",
  "Enter the required information and follow the further instructions",
];
```

Create `src/lib/transfers/rules.ts`:

```ts
import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { dec, requirePositive, type Amount } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { LIMITS } from "@/lib/transfers/labels";

/** Amount times price, with the ledger's wide decimal so nothing is rounded. The amount must be positive. */
export function usdValueOf(amount: Amount, priceUsd: Amount): Prisma.Decimal {
  return dec(requirePositive(amount)).times(dec(typeof priceUsd === "string" ? priceUsd : priceUsd.toFixed()));
}

export function assertDepositWithinLimits(usd: Prisma.Decimal): void {
  if (usd.lt(LIMITS.minDepositUsd)) throw new ValidationError("The minimum deposit is $10.00");
  if (usd.gt(LIMITS.maxDepositUsd)) throw new ValidationError("The maximum deposit is $500,000.00");
}

export function assertWithdrawalWithinLimits(usd: Prisma.Decimal): void {
  if (usd.lt(LIMITS.minWithdrawalUsd)) throw new ValidationError("The minimum withdrawal is $10.00");
}

// 32 symbols (no I or O, no 0 or 1), so a random byte maps evenly onto them.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** The short code shown in the Reference column. Uniqueness is also enforced by the database. */
export function newReference(): string {
  return "TRX-" + Array.from(randomBytes(8), (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test src/lib/transfers/rules.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/transfers/labels.ts src/lib/transfers/rules.ts src/lib/transfers/rules.test.ts
git commit -m "feat: transfer rules (limits, USD value, references, providers)

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Payment proof validation

**Files:**
- Create: `src/lib/transfers/proof.ts`
- Test: `src/lib/transfers/proof.test.ts`

**Interfaces:**
- Produces:
  - `MAX_PROOF_BYTES = 5 * 1024 * 1024`
  - `type ProofType = "image/png" | "image/jpeg" | "image/webp" | "application/pdf"`
  - `sniffProofType(bytes: Uint8Array): ProofType | null`
  - `safeName(raw: string): string`
  - `type ProofInput = { name: string; bytes: Uint8Array }`
  - `type CheckedProof = { name: string; contentType: ProofType; size: number; data: Uint8Array<ArrayBuffer> }`
  - `checkProof(input: ProofInput | null | undefined): CheckedProof` (throws `ValidationError`)

- [ ] **Step 1: Write the failing test**

Create `src/lib/transfers/proof.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/ledger/errors";
import { MAX_PROOF_BYTES, checkProof, safeName, sniffProofType } from "@/lib/transfers/proof";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0];
const WEBP = [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50];
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31];
const bytes = (a: number[]) => new Uint8Array(a);

describe("sniffProofType", () => {
  it("recognises the four allowed types from their leading bytes", () => {
    expect(sniffProofType(bytes(PNG))).toBe("image/png");
    expect(sniffProofType(bytes(JPEG))).toBe("image/jpeg");
    expect(sniffProofType(bytes(WEBP))).toBe("image/webp");
    expect(sniffProofType(bytes(PDF))).toBe("application/pdf");
  });
  it("rejects HTML, SVG, RIFF that is not WebP, and short input", () => {
    expect(sniffProofType(new TextEncoder().encode("<html><script>alert(1)</script>"))).toBeNull();
    expect(sniffProofType(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(sniffProofType(bytes([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45]))).toBeNull();
    expect(sniffProofType(bytes([0x89]))).toBeNull();
  });
});

describe("safeName", () => {
  it("drops directories and unsafe characters", () => {
    expect(safeName("..\\..\\secret\\slip.png")).toBe("slip.png");
    expect(safeName("../../etc/passwd")).toBe("passwd");
    expect(safeName('a"b<c>.png')).toBe("abc.png");
    expect(safeName("")).toBe("proof");
    expect(safeName("x".repeat(300)).length).toBe(80);
  });
});

describe("checkProof", () => {
  it("accepts a real PNG and reports the sniffed type, not the file name", () => {
    const checked = checkProof({ name: "evidence.pdf", bytes: bytes(PNG) });
    expect(checked).toMatchObject({ name: "evidence.pdf", contentType: "image/png", size: PNG.length });
    expect(checked.data).toBeInstanceOf(Uint8Array);
  });
  it("refuses missing, empty, oversize and mislabelled files with friendly messages", () => {
    expect(() => checkProof(null)).toThrow("Upload your payment proof");
    expect(() => checkProof({ name: "a.png", bytes: new Uint8Array(0) })).toThrow("Upload your payment proof");
    const big = new Uint8Array(MAX_PROOF_BYTES + 1);
    big.set(PNG);
    expect(() => checkProof({ name: "a.png", bytes: big })).toThrow("The file is too large (maximum 5 MB)");
    expect(() => checkProof({ name: "a.png", bytes: new TextEncoder().encode("<html>") })).toThrow("Upload a PNG, JPEG, WebP or PDF file");
    expect(() => checkProof(null)).toThrow(ValidationError);
  });
  it("accepts a file of exactly the maximum size", () => {
    const edge = new Uint8Array(MAX_PROOF_BYTES);
    edge.set(PNG);
    expect(checkProof({ name: "edge.png", bytes: edge }).size).toBe(MAX_PROOF_BYTES);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test src/lib/transfers/proof.test.ts`
Expected: FAIL, "Failed to resolve import @/lib/transfers/proof".

- [ ] **Step 3: Write the implementation**

Create `src/lib/transfers/proof.ts`:

```ts
import { ValidationError } from "@/lib/ledger/errors";

export const MAX_PROOF_BYTES = 5 * 1024 * 1024;

export type ProofType = "image/png" | "image/jpeg" | "image/webp" | "application/pdf";
export type ProofInput = { name: string; bytes: Uint8Array };
export type CheckedProof = { name: string; contentType: ProofType; size: number; data: Uint8Array<ArrayBuffer> };

/** The type comes from the file's own leading bytes; the name and the browser's claim are ignored. */
export function sniffProofType(bytes: Uint8Array): ProofType | null {
  const at = (signature: number[], offset = 0) => signature.every((byte, index) => bytes[offset + index] === byte);
  if (at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (at([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  if (at([0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  return null;
}

/** A display name only. It is never used as a path. */
export function safeName(raw: string): string {
  const last = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = last.replace(/[^\w.\- ()]/g, "").trim().slice(0, 80);
  return cleaned || "proof";
}

export function checkProof(input: ProofInput | null | undefined): CheckedProof {
  if (!input || input.bytes.byteLength === 0) throw new ValidationError("Upload your payment proof");
  if (input.bytes.byteLength > MAX_PROOF_BYTES) throw new ValidationError("The file is too large (maximum 5 MB)");
  const contentType = sniffProofType(input.bytes);
  if (!contentType) throw new ValidationError("Upload a PNG, JPEG, WebP or PDF file");
  return { name: safeName(input.name), contentType, size: input.bytes.byteLength, data: new Uint8Array(input.bytes) };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test src/lib/transfers/proof.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/transfers/proof.ts src/lib/transfers/proof.test.ts
git commit -m "feat: validate an uploaded payment proof by its leading bytes

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Bank details by country (admin save and list, user options)

**Files:**
- Create: `src/lib/transfers/bank-details.ts`
- Test: `src/lib/transfers/bank-details.db.test.ts`
- Modify: `src/lib/admin/authz.db.test.ts` (add the admin functions to the matrix)

**Interfaces:**
- Consumes: `assertAdmin(db, actorId)`, `writeAudit(db, {...})`, `parseOrThrow(schema, value)`, `isCountryCode`, `COUNTRIES`.
- Produces:
  - `type BankDetailInput = { country: string; recipientName: string; recipientAddress: string; accountNumber: string; routingNumber: string; bankName: string; enabled: boolean }`
  - `saveBankDetail(db: PrismaClient, input: BankDetailInput & { actorId: string }): Promise<BankDetail>`
  - `listBankDetails(db: PrismaClient, actorId: string): Promise<BankDetail[]>`
  - `type BankOption = { country: string; countryName: string; recipientName: string; recipientAddress: string; accountNumber: string; routingNumber: string; bankName: string }`
  - `listBankOptions(db: Db): Promise<BankOption[]>` (enabled entries only, sorted by country name)

- [ ] **Step 1: Write the failing test**

Create `src/lib/transfers/bank-details.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { NotAdminError, ValidationError } from "@/lib/ledger/errors";
import { listBankDetails, listBankOptions, saveBankDetail } from "@/lib/transfers/bank-details";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

let admin: string;
let normal: string;
const detail = (extra = {}) => ({
  country: "DE", recipientName: "Primestone GmbH", recipientAddress: "Hauptstrasse 1, Berlin", accountNumber: "DE00 1234",
  routingNumber: "BIC TESTDEFF", bankName: "Test Bank", enabled: true, ...extra,
});
beforeEach(async () => {
  await resetDb();
  admin = (await createUser("ADMIN")).user.id;
  normal = (await createUser()).user.id;
});

describe("saveBankDetail", () => {
  it("creates, then updates the same country, and audits both", async () => {
    await saveBankDetail(db, { actorId: admin, ...detail() });
    await saveBankDetail(db, { actorId: admin, ...detail({ bankName: "Other Bank" }) });
    const rows = await listBankDetails(db, admin);
    expect(rows).toHaveLength(1);
    expect(rows[0].bankName).toBe("Other Bank");
    const audits = await db.auditLog.findMany({ where: { action: "bank_detail.save" }, orderBy: { createdAt: "asc" } });
    expect(audits.map((a) => (a.meta as { created: boolean }).created)).toEqual([true, false]);
    expect(JSON.stringify(audits.map((a) => a.meta))).not.toContain("DE00 1234");
  });
  it("refuses an unknown country, a blank field and a too long field", async () => {
    await expect(saveBankDetail(db, { actorId: admin, ...detail({ country: "ZZ" }) })).rejects.toThrow(ValidationError);
    await expect(saveBankDetail(db, { actorId: admin, ...detail({ bankName: "  " }) })).rejects.toThrow("Bank name is required");
    await expect(saveBankDetail(db, { actorId: admin, ...detail({ accountNumber: "x".repeat(201) }) })).rejects.toThrow("too long");
  });
  it("refuses a normal user", async () => {
    await expect(saveBankDetail(db, { actorId: normal, ...detail() })).rejects.toThrow(NotAdminError);
    expect(await db.bankDetail.count()).toBe(0);
  });
});

describe("listBankOptions", () => {
  it("lists enabled entries only, with the country name, sorted by name", async () => {
    await saveBankDetail(db, { actorId: admin, ...detail({ country: "GB" }) });
    await saveBankDetail(db, { actorId: admin, ...detail({ country: "DE" }) });
    await saveBankDetail(db, { actorId: admin, ...detail({ country: "FR", enabled: false }) });
    const options = await listBankOptions(db);
    expect(options.map((o) => o.country)).toEqual(["DE", "GB"]);
    expect(options[0]).toMatchObject({ countryName: "Germany", accountNumber: "DE00 1234" });
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:db src/lib/transfers/bank-details.db.test.ts`
Expected: FAIL, "Failed to resolve import @/lib/transfers/bank-details".

- [ ] **Step 3: Write the implementation**

Create `src/lib/transfers/bank-details.ts`:

```ts
import { z } from "zod";
import type { BankDetail, PrismaClient } from "@/generated/prisma/client";
import { parseOrThrow } from "@/lib/admin/guard";
import { writeAudit } from "@/lib/audit";
import { COUNTRIES, isCountryCode } from "@/lib/countries";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";

const field = (label: string) =>
  z.string().trim().min(1, `${label} is required`).max(200, `${label} is too long (maximum 200 characters)`);

const schema = z.object({
  country: z.string().refine(isCountryCode, "Choose a country"),
  recipientName: field("Recipient name"),
  recipientAddress: field("Recipient address"),
  accountNumber: field("Account number"),
  routingNumber: field("Routing number"),
  bankName: field("Bank name"),
  enabled: z.boolean(),
});

export type BankDetailInput = z.input<typeof schema>;

/** Admin only. One entry per country: saving an existing country updates it. Account numbers are not written to the audit log. */
export async function saveBankDetail(db: PrismaClient, input: BankDetailInput & { actorId: string }): Promise<BankDetail> {
  await assertAdmin(db, input.actorId);
  const { actorId, ...raw } = input;
  const data = parseOrThrow(schema, raw);
  return db.$transaction(async (tx) => {
    const before = await tx.bankDetail.findUnique({ where: { country: data.country } });
    const row = await tx.bankDetail.upsert({ where: { country: data.country }, create: data, update: data });
    await writeAudit(tx, {
      actorId,
      action: "bank_detail.save",
      targetType: "BankDetail",
      targetId: row.id,
      meta: { country: data.country, enabled: data.enabled, created: !before },
    });
    return row;
  });
}

export async function listBankDetails(db: PrismaClient, actorId: string): Promise<BankDetail[]> {
  await assertAdmin(db, actorId);
  return db.bankDetail.findMany({ orderBy: { country: "asc" } });
}

export type BankOption = {
  country: string;
  countryName: string;
  recipientName: string;
  recipientAddress: string;
  accountNumber: string;
  routingNumber: string;
  bankName: string;
};

/** What a depositing user sees: enabled entries only. */
export async function listBankOptions(db: Db): Promise<BankOption[]> {
  const rows = await db.bankDetail.findMany({ where: { enabled: true } });
  const nameOf = new Map(COUNTRIES.map((c) => [c.code, c.name]));
  return rows
    .map((r) => ({
      country: r.country,
      countryName: nameOf.get(r.country) ?? r.country,
      recipientName: r.recipientName,
      recipientAddress: r.recipientAddress,
      accountNumber: r.accountNumber,
      routingNumber: r.routingNumber,
      bankName: r.bankName,
    }))
    .sort((a, b) => a.countryName.localeCompare(b.countryName, "en"));
}
```

- [ ] **Step 4: Add the admin functions to the authorization matrix**

In `src/lib/admin/authz.db.test.ts` add the import `import { listBankDetails, saveBankDetail } from "@/lib/transfers/bank-details";` and, inside the `calls` object after `setDepositAddress`, add:

```ts
    saveBankDetail: () => saveBankDetail(db, { actorId, country: "DE", recipientName: "R", recipientAddress: "A", accountNumber: "1", routingNumber: "2", bankName: "B", enabled: true }),
    listBankDetails: () => listBankDetails(db, actorId),
```

and after the `depositAddress` count assertion add `expect(await db.bankDetail.count()).toBe(0);`.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test:db src/lib/transfers/bank-details.db.test.ts src/lib/admin/authz.db.test.ts`
Expected: PASS (6 + 1 tests).

- [ ] **Step 6: Commit**

```bash
git add src/lib/transfers/bank-details.ts src/lib/transfers/bank-details.db.test.ts src/lib/admin/authz.db.test.ts
git commit -m "feat: admin-managed bank details by country

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Choices and history queries for the user

**Files:**
- Create: `src/lib/transfers/queries.ts`
- Test: `src/lib/transfers/queries.db.test.ts`

**Interfaces:**
- Consumes: `listDepositOptions`, `resolveDepositAddress`, `ASSET_NETWORKS`, `NETWORKS`, `listBankOptions`, `ensureTradingAccounts`.
- Produces:
  - `type CryptoChoice = { symbol: string; name: string; network: NetworkCode; networkLabel: string; address: string; priceUsd: string; scale: number }`
  - `type DepositChoices = { crypto: CryptoChoice[]; banks: BankOption[]; balances: Record<string, string> }` (balances = REAL available, by symbol)
  - `getDepositChoices(db: Db, userId: string): Promise<DepositChoices>`
  - `type WithdrawAsset = { symbol: string; name: string; kind: "CRYPTO" | "FIAT"; networks: { code: NetworkCode; label: string }[]; available: string; priceUsd: string; scale: number }`
  - `getWithdrawChoices(db: Db, userId: string): Promise<WithdrawAsset[]>`
  - `type TransferRow = { id: string; reference: string; createdAt: Date; method: TransferMethod; provider: string | null; kind: TransferKind; symbol: string; assetKind: AssetKind; amount: string; usdValue: string; status: TransferStatus; declineReason: string | null }`
  - `listTransfers(db: Db, userId: string, kind: TransferKind, filter?: { q?: string; status?: string }): Promise<TransferRow[]>` (latest 100, `amount` is the credited amount once a deposit is completed)

- [ ] **Step 1: Write the failing test**

Create `src/lib/transfers/queries.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit } from "@/lib/ledger/admin";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { saveBankDetail } from "@/lib/transfers/bank-details";
import { getDepositChoices, getWithdrawChoices, listTransfers } from "@/lib/transfers/queries";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const ETH_A = "0x" + "a".repeat(40);
const ETH_B = "0x" + "b".repeat(40);
let admin: string;
let userId: string;
let realAccount: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  realAccount = u.accountIds.REAL;
});

describe("getDepositChoices", () => {
  it("offers only enabled REAL addresses, the user's override winning, plus bank options and balances", async () => {
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: ETH_A });
    await setDepositAddress(db, { actorId: admin, symbol: "USDT", network: "TRC20", mode: "REAL", address: "T" + "A".repeat(33), enabled: false });
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "DEMO", address: ETH_B });
    await saveBankDetail(db, { actorId: admin, country: "GB", recipientName: "R", recipientAddress: "A", accountNumber: "1", routingNumber: "2", bankName: "B", enabled: true });
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "ETH", amount: "2", reason: "x" });

    let choices = await getDepositChoices(db, userId);
    expect(choices.crypto).toEqual([
      expect.objectContaining({ symbol: "ETH", network: "ERC20", networkLabel: "Erc20", address: ETH_A, priceUsd: "1500", scale: 8 }),
    ]);
    expect(choices.banks.map((b) => b.country)).toEqual(["GB"]);
    expect(choices.balances).toEqual({ ETH: "2" });

    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", userId, address: ETH_B });
    choices = await getDepositChoices(db, userId);
    expect(choices.crypto[0].address).toBe(ETH_B);
  });

  it("is empty when the admin has set nothing", async () => {
    expect(await getDepositChoices(db, userId)).toEqual({ crypto: [], banks: [], balances: {} });
  });
});

describe("getWithdrawChoices", () => {
  it("lists the deposit-capable crypto assets and the fiat assets with their available balance", async () => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "BTC", amount: "0.5", reason: "x" });
    const rows = await getWithdrawChoices(db, userId);
    const bySymbol = Object.fromEntries(rows.map((r) => [r.symbol, r]));
    expect(Object.keys(bySymbol).sort()).toEqual(["BTC", "ETH", "USD", "USDC", "USDT"]);
    expect(bySymbol.BTC).toMatchObject({ kind: "CRYPTO", available: "0.5", networks: [{ code: "BITCOIN", label: "Bitcoin" }] });
    expect(bySymbol.USDT.networks.map((n) => n.code)).toEqual(["ERC20", "TRC20", "BEP20"]);
    expect(bySymbol.USD).toMatchObject({ kind: "FIAT", available: "0", networks: [] });
    expect(bySymbol.AAPL).toBeUndefined();
  });
});

describe("listTransfers", () => {
  let assetId: string;
  let n = 0;
  const make = (extra: Record<string, unknown> = {}) => {
    n += 1;
    return db.transfer.create({
      data: {
        userId, assetId, kind: "DEPOSIT", method: "BANK", reference: `TRX-${n}`, amount: "100", usdValue: "100", idempotencyKey: `k-${n}`,
        createdAt: new Date(Date.now() + n * 1000), // distinct times, so "newest first" is deterministic
        ...extra,
      } as never,
    });
  };
  beforeEach(async () => {
    assetId = (await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } })).id;
  });

  it("returns the user's own rows of one kind, newest first, with the credited amount once decided", async () => {
    await make({ reference: "TRX-OLD" });
    await make({ reference: "TRX-DONE", status: "COMPLETED", decidedAt: new Date(), decidedBy: "a", creditedAmount: "90" });
    await make({ kind: "WITHDRAWAL", reference: "TRX-W" });
    const other = (await createUser()).user.id;
    await make({ userId: other, reference: "TRX-OTHER" });
    const rows = await listTransfers(db, userId, "DEPOSIT");
    expect(rows.map((r) => r.reference)).toEqual(["TRX-DONE", "TRX-OLD"]);
    expect(rows[0]).toMatchObject({ amount: "90", symbol: "USD", assetKind: "FIAT", status: "COMPLETED" });
    expect(rows[1].amount).toBe("100");
  });

  it("filters by status and searches reference or symbol, treating % and _ literally", async () => {
    await make({ reference: "TRX-AB_CD" });
    await make({ reference: "TRX-ABXCD", status: "COMPLETED", decidedAt: new Date(), decidedBy: "a" });
    expect((await listTransfers(db, userId, "DEPOSIT", { status: "COMPLETED" })).map((r) => r.reference)).toEqual(["TRX-ABXCD"]);
    expect((await listTransfers(db, userId, "DEPOSIT", { status: "bogus" }))).toHaveLength(2);
    expect((await listTransfers(db, userId, "DEPOSIT", { q: "ab_cd" })).map((r) => r.reference)).toEqual(["TRX-AB_CD"]);
    expect(await listTransfers(db, userId, "DEPOSIT", { q: "%" })).toHaveLength(0);
    expect(await listTransfers(db, userId, "DEPOSIT", { q: "usd" })).toHaveLength(2);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:db src/lib/transfers/queries.db.test.ts`
Expected: FAIL, "Failed to resolve import @/lib/transfers/queries".

- [ ] **Step 3: Write the implementation**

Create `src/lib/transfers/queries.ts`:

```ts
import type { AssetKind, TransferKind, TransferMethod, TransferStatus } from "@/generated/prisma/enums";
import { ensureTradingAccounts } from "@/lib/accounts";
import type { Db } from "@/lib/ledger/types";
import { listBankOptions, type BankOption } from "@/lib/transfers/bank-details";
import { listDepositOptions, resolveDepositAddress } from "@/lib/wallets/deposit-address";
import { ASSET_NETWORKS, NETWORKS, type NetworkCode } from "@/lib/wallets/networks";

/** The user's REAL available balance by asset symbol, as decimal strings. Assets never held are absent. */
async function availableBySymbol(db: Db, userId: string): Promise<Map<string, string>> {
  const ids = await ensureTradingAccounts(db, userId);
  const rows = await db.balance.findMany({ where: { accountId: ids.REAL, bucket: "AVAILABLE" }, include: { asset: true } });
  return new Map(rows.map((row) => [row.asset.symbol, row.amount.toFixed()]));
}

export type CryptoChoice = {
  symbol: string;
  name: string;
  network: NetworkCode;
  networkLabel: string;
  address: string;
  priceUsd: string;
  scale: number;
};
export type DepositChoices = { crypto: CryptoChoice[]; banks: BankOption[]; balances: Record<string, string> };

export async function getDepositChoices(db: Db, userId: string): Promise<DepositChoices> {
  const options = await listDepositOptions(db, { userId, mode: "REAL" });
  const assets = await db.asset.findMany({ where: { symbol: { in: [...new Set(options.map((o) => o.symbol))] } } });
  const bySymbol = new Map(assets.map((asset) => [asset.symbol, asset]));
  const crypto: CryptoChoice[] = [];
  for (const option of options) {
    const asset = bySymbol.get(option.symbol);
    const address = await resolveDepositAddress(db, { userId, mode: "REAL", symbol: option.symbol, network: option.network });
    if (!asset || !asset.enabled || !address) continue;
    crypto.push({
      symbol: option.symbol, name: option.name, network: option.network, networkLabel: option.networkLabel,
      address, priceUsd: asset.priceUsd.toFixed(), scale: asset.scale,
    });
  }
  return { crypto, banks: await listBankOptions(db), balances: Object.fromEntries(await availableBySymbol(db, userId)) };
}

export type WithdrawAsset = {
  symbol: string;
  name: string;
  kind: "CRYPTO" | "FIAT";
  networks: { code: NetworkCode; label: string }[];
  available: string;
  priceUsd: string;
  scale: number;
};

/** Crypto assets that have deposit networks, plus every enabled fiat asset. */
export async function getWithdrawChoices(db: Db, userId: string): Promise<WithdrawAsset[]> {
  const balances = await availableBySymbol(db, userId);
  const assets = await db.asset.findMany({
    where: { enabled: true, OR: [{ kind: "FIAT" }, { kind: "CRYPTO", symbol: { in: Object.keys(ASSET_NETWORKS) } }] },
    orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }],
  });
  return assets.map((asset) => ({
    symbol: asset.symbol,
    name: asset.name,
    kind: asset.kind === "FIAT" ? "FIAT" : "CRYPTO",
    networks: (ASSET_NETWORKS[asset.symbol] ?? []).map((code) => ({ code, label: NETWORKS[code].label })),
    available: balances.get(asset.symbol) ?? "0",
    priceUsd: asset.priceUsd.toFixed(),
    scale: asset.scale,
  }));
}

export type TransferRow = {
  id: string;
  reference: string;
  createdAt: Date;
  method: TransferMethod;
  provider: string | null;
  kind: TransferKind;
  symbol: string;
  assetKind: AssetKind;
  amount: string;
  usdValue: string;
  status: TransferStatus;
  declineReason: string | null;
};

const STATUSES: TransferStatus[] = ["PENDING", "COMPLETED", "DECLINED"];

/** The user's latest 100 transfers of one kind. `q` matches the reference or the asset symbol; LIKE wildcards are escaped. */
export async function listTransfers(
  db: Db,
  userId: string,
  kind: TransferKind,
  filter: { q?: string; status?: string } = {},
): Promise<TransferRow[]> {
  const status = STATUSES.find((s) => s === filter.status);
  const q = filter.q?.trim().slice(0, 50);
  const needle = q ? q.replace(/[\\%_]/g, "\\$&") : null;
  const rows = await db.transfer.findMany({
    where: {
      userId,
      kind,
      ...(status ? { status } : {}),
      ...(needle
        ? { OR: [{ reference: { contains: needle, mode: "insensitive" } }, { asset: { symbol: { contains: needle, mode: "insensitive" } } }] }
        : {}),
    },
    include: { asset: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
  });
  return rows.map((row) => ({
    id: row.id,
    reference: row.reference,
    createdAt: row.createdAt,
    method: row.method,
    provider: row.provider,
    kind: row.kind,
    symbol: row.asset.symbol,
    assetKind: row.asset.kind,
    amount: (row.creditedAmount ?? row.amount).toFixed(),
    usdValue: row.usdValue.toFixed(),
    status: row.status,
    declineReason: row.declineReason,
  }));
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test:db src/lib/transfers/queries.db.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/transfers/queries.ts src/lib/transfers/queries.db.test.ts
git commit -m "feat: deposit and withdraw choices and the user's transfer history

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---


---

### Task 6: Requesting a deposit

**Files:**
- Create: `src/lib/transfers/request.ts`
- Test: `src/lib/transfers/request-deposit.db.test.ts`

**Interfaces:**
- Consumes: `checkProof`, `ProofInput` (Task 3); `usdValueOf`, `assertDepositWithinLimits`, `newReference`, `isMethod`, `isProvider` (Task 2); `resolveDepositAddress`, `isAllowedPair`, `NETWORKS`; `getAsset`.
- Produces:
  - `type RequestResult = { transfer: Transfer; replayed: boolean }`
  - `type DepositInput = { userId: string; mode: AccountMode; method: string; symbol?: string; network?: string; provider?: string; country?: string; amount: string; proof: ProofInput | null; idempotencyKey: string }`
  - `requestDeposit(db: PrismaClient, input: DepositInput): Promise<RequestResult>`
  - Task 7 adds `requestWithdrawal` to this same file and reuses its private helpers `assertReal`, `requireKey`, `findReplay`, `isUniqueViolation`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/transfers/request-deposit.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/ledger/errors";
import { saveBankDetail } from "@/lib/transfers/bank-details";
import { requestDeposit, type DepositInput } from "@/lib/transfers/request";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const PNG = { name: "slip.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]) };
const ETH = "0x" + "a".repeat(40);
const ETH_OVERRIDE = "0x" + "c".repeat(40);
let admin: string;
let userId: string;
let n = 0;

const crypto = (extra: Partial<DepositInput> = {}): DepositInput => ({
  userId, mode: "REAL", method: "CRYPTO", symbol: "ETH", network: "ERC20", amount: "0.1", proof: PNG, idempotencyKey: `dep-${++n}`, ...extra,
});

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
  await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: ETH });
});

describe("requestDeposit", () => {
  it("creates a pending crypto deposit with the address snapshot, USD value and proof, and credits nothing", async () => {
    const { transfer, replayed } = await requestDeposit(db, crypto());
    expect(replayed).toBe(false);
    expect(transfer).toMatchObject({ kind: "DEPOSIT", method: "CRYPTO", status: "PENDING", network: "ERC20", address: ETH, bankCountry: null, provider: null });
    expect(transfer.reference).toMatch(/^TRX-[A-Z2-9]{8}$/);
    expect(transfer.amount.toFixed()).toBe("0.1");
    expect(transfer.usdValue.toFixed()).toBe("150");
    const proof = await db.transferProof.findUniqueOrThrow({ where: { transferId: transfer.id } });
    expect(proof).toMatchObject({ name: "slip.png", contentType: "image/png", size: 11 });
    expect(await db.ledgerEntry.count()).toBe(0);
  });

  it("snapshots the user's own address when an override exists", async () => {
    await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", userId, address: ETH_OVERRIDE });
    expect((await requestDeposit(db, crypto())).transfer.address).toBe(ETH_OVERRIDE);
  });

  it("buy crypto needs a funding provider and records it", async () => {
    await expect(requestDeposit(db, crypto({ method: "BUY_CRYPTO" }))).rejects.toThrow("Choose a funding method");
    await expect(requestDeposit(db, crypto({ method: "BUY_CRYPTO", provider: "toString" }))).rejects.toThrow("Choose a funding method");
    const { transfer } = await requestDeposit(db, crypto({ method: "BUY_CRYPTO", provider: "CHANGELLY" }));
    expect(transfer).toMatchObject({ method: "BUY_CRYPTO", provider: "CHANGELLY", address: ETH });
  });

  it("bank deposits are in USD for an enabled country only", async () => {
    const bank = { recipientName: "R", recipientAddress: "A", accountNumber: "1", routingNumber: "2", bankName: "B" };
    await saveBankDetail(db, { actorId: admin, country: "GB", ...bank, enabled: true });
    await saveBankDetail(db, { actorId: admin, country: "DE", ...bank, enabled: false });
    const { transfer } = await requestDeposit(db, { userId, mode: "REAL", method: "BANK", country: "GB", amount: "250", proof: PNG, idempotencyKey: "bank-1" });
    expect(transfer).toMatchObject({ method: "BANK", bankCountry: "GB", address: null, network: null });
    expect(transfer.usdValue.toFixed()).toBe("250");
    for (const country of ["DE", "FR", undefined]) {
      await expect(
        requestDeposit(db, { userId, mode: "REAL", method: "BANK", country, amount: "250", proof: PNG, idempotencyKey: `bank-${country}` }),
      ).rejects.toThrow("Bank transfer is not available for that country");
    }
  });

  it("refuses bad requests with a clear message and creates nothing", async () => {
    await setDepositAddress(db, { actorId: admin, symbol: "BTC", network: "BITCOIN", mode: "REAL", address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" });
    await setDepositAddress(db, { actorId: admin, symbol: "BTC", network: "BITCOIN", mode: "REAL", userId, address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", enabled: false });
    const html = { name: "slip.png", bytes: new TextEncoder().encode("<html><script>x</script>") };
    const cases: [string, Partial<DepositInput>, RegExp][] = [
      ["a demo account", { mode: "DEMO" }, /real account/],
      ["no proof", { proof: null }, /Upload your payment proof/],
      ["html named png", { proof: html }, /Upload a PNG, JPEG, WebP or PDF file/],
      ["an unknown method", { method: "GIFT_CARD" }, /Choose a deposit method/],
      ["a network the token does not have", { network: "TRC20" }, /Choose a token and network/],
      ["a disabled address", { symbol: "BTC", network: "BITCOIN" }, /not available yet/],
      ["below the minimum in USD", { amount: "0.001" }, /minimum deposit is \$10\.00/],
      ["above the maximum in USD", { amount: "400" }, /maximum deposit is \$500,000\.00/],
      ["too many decimals", { amount: "0.123456789" }, /too many decimal places/],
      ["zero", { amount: "0" }, /greater than zero/],
      ["not a number", { amount: "abc" }, /Invalid amount/],
      ["a missing key", { idempotencyKey: " " }, /Missing request key/],
    ];
    for (const [label, extra, message] of cases) {
      await expect(requestDeposit(db, crypto(extra)), label).rejects.toThrow(message);
    }
    expect(await db.transfer.count()).toBe(0);
    expect(await db.transferProof.count()).toBe(0);
  });

  it("stores only a safe display name for a path-like file name", async () => {
    const { transfer } = await requestDeposit(db, crypto({ proof: { ...PNG, name: "..\\..\\secret\\x.png" } }));
    expect((await db.transferProof.findUniqueOrThrow({ where: { transferId: transfer.id } })).name).toBe("x.png");
  });

  it("is idempotent per key, and a key cannot be reused by another user", async () => {
    const first = await requestDeposit(db, crypto({ idempotencyKey: "same" }));
    const again = await requestDeposit(db, crypto({ idempotencyKey: "same" }));
    expect(again).toMatchObject({ replayed: true });
    expect(again.transfer.id).toBe(first.transfer.id);
    expect(await db.transfer.count()).toBe(1);
    const other = (await createUser()).user.id;
    await expect(requestDeposit(db, crypto({ userId: other, idempotencyKey: "same" }))).rejects.toThrow(ValidationError);
    expect(await db.transfer.count()).toBe(1);
  });

  it("two simultaneous submissions with one key create one transfer", async () => {
    const results = await Promise.all([requestDeposit(db, crypto({ idempotencyKey: "race" })), requestDeposit(db, crypto({ idempotencyKey: "race" }))]);
    expect(results[0].transfer.id).toBe(results[1].transfer.id);
    expect(await db.transfer.count()).toBe(1);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:db src/lib/transfers/request-deposit.db.test.ts`
Expected: FAIL, "Failed to resolve import @/lib/transfers/request".

- [ ] **Step 3: Write the implementation**

Create `src/lib/transfers/request.ts`:

```ts
import { Prisma, type PrismaClient, type Transfer } from "@/generated/prisma/client";
import type { AccountMode } from "@/generated/prisma/enums";
import { getAsset } from "@/lib/catalog";
import { parseAmount, requirePositive } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";
import { checkProof, type ProofInput } from "@/lib/transfers/proof";
import { isMethod, isProvider } from "@/lib/transfers/labels";
import { assertDepositWithinLimits, newReference, usdValueOf } from "@/lib/transfers/rules";
import { resolveDepositAddress } from "@/lib/wallets/deposit-address";
import { NETWORKS, isAllowedPair, type NetworkCode } from "@/lib/wallets/networks";

export type RequestResult = { transfer: Transfer; replayed: boolean };

const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

function assertReal(mode: AccountMode): void {
  if (mode !== "REAL") throw new ValidationError("Switch to your real account to deposit or withdraw");
}

function requireKey(key: string | null | undefined): string {
  const trimmed = key?.trim();
  if (!trimmed || trimmed.length > 100) throw new ValidationError("Missing request key. Reload the page and try again");
  return trimmed;
}

/** A key replays only its own user's request. */
async function findReplay(db: Db, userId: string, key: string): Promise<Transfer | null> {
  const existing = await db.transfer.findUnique({ where: { idempotencyKey: key } });
  if (!existing) return null;
  if (existing.userId !== userId) throw new ValidationError("This request key was already used for a different request");
  return existing;
}

export type DepositInput = {
  userId: string;
  mode: AccountMode;
  method: string;
  symbol?: string;
  network?: string;
  provider?: string;
  country?: string;
  amount: string;
  proof: ProofInput | null;
  idempotencyKey: string;
};

type Target = { symbol: string; network: string | null; address: string | null; bankCountry: string | null; provider: string | null };

/** Where the user is told to send the money, resolved on the server so the form cannot choose it. */
async function resolveTarget(db: Db, input: DepositInput): Promise<Target> {
  if (input.method === "BANK") {
    const bank = await db.bankDetail.findUnique({ where: { country: input.country ?? "" } });
    if (!bank || !bank.enabled) throw new ValidationError("Bank transfer is not available for that country");
    return { symbol: "USD", network: null, address: null, bankCountry: bank.country, provider: null };
  }
  const symbol = input.symbol ?? "";
  const network = input.network ?? "";
  if (!isAllowedPair(symbol, network)) throw new ValidationError("Choose a token and network");
  const provider = input.method === "BUY_CRYPTO" ? (input.provider ?? "") : null;
  if (provider !== null && !isProvider(provider)) throw new ValidationError("Choose a funding method");
  const address = await resolveDepositAddress(db, { userId: input.userId, mode: "REAL", symbol, network });
  if (!address) throw new ValidationError(`${symbol} deposits on ${NETWORKS[network as NetworkCode].label} are not available yet`);
  return { symbol, network, address, bankCountry: null, provider };
}

/**
 * A user says they have sent money. Creates a PENDING transfer with the proof; nothing is credited until an admin confirms.
 * The user comes from the session (never the form) and the destination is looked up here, not taken from the request.
 */
export async function requestDeposit(db: PrismaClient, input: DepositInput): Promise<RequestResult> {
  assertReal(input.mode);
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key);
  if (replay) return { transfer: replay, replayed: true };
  const method = input.method;
  if (!isMethod(method)) throw new ValidationError("Choose a deposit method");
  const proof = checkProof(input.proof);
  const target = await resolveTarget(db, input);
  const asset = await getAsset(db, target.symbol);
  if (!asset.enabled) throw new ValidationError(`${asset.symbol} is not available`);
  const amount = parseAmount(requirePositive(input.amount), asset.scale);
  const usd = usdValueOf(amount, asset.priceUsd);
  assertDepositWithinLimits(usd);

  try {
    const transfer = await db.$transaction(
      (tx) =>
        tx.transfer.create({
          data: {
            userId: input.userId, kind: "DEPOSIT", method, provider: target.provider,
            assetId: asset.id, network: target.network, address: target.address, bankCountry: target.bankCountry,
            reference: newReference(), amount, usdValue: usd, idempotencyKey: key,
            proof: { create: { name: proof.name, contentType: proof.contentType, size: proof.size, data: proof.data } },
          },
        }),
      { maxWait: 10_000, timeout: 20_000 },
    );
    return { transfer, replayed: false };
  } catch (error) {
    // A simultaneous request with the same key won: hand back its transfer.
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, input.userId, key);
      if (winner) return { transfer: winner, replayed: true };
    }
    throw error;
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test:db src/lib/transfers/request-deposit.db.test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/transfers/request.ts src/lib/transfers/request-deposit.db.test.ts
git commit -m "feat: request a deposit with a payment proof

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Requesting a withdrawal (locks the funds)

**Files:**
- Modify: `src/lib/transfers/request.ts`
- Test: `src/lib/transfers/request-withdrawal.db.test.ts`

**Interfaces:**
- Consumes: Task 6's private helpers, `assertCanWithdraw(db, userId)`, `post(tx, input)`, `ensureTradingAccounts`, `getAccountId`.
- Produces:
  - `type WithdrawalInput = { userId: string; mode: AccountMode; method: string; symbol: string; network?: string; address?: string; bankDetails?: string; amount: string; idempotencyKey: string }`
  - `requestWithdrawal(db: PrismaClient, input: WithdrawalInput): Promise<RequestResult>`
  - The ledger effect: a `HOLD` posting (AVAILABLE negative, LOCKED positive) with `reference` = the transfer's reference and idempotency key `<key>:hold`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/transfers/request-withdrawal.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { RestrictedError } from "@/lib/admin/errors";
import { restrictUser } from "@/lib/admin/restrictions";
import { adminCredit } from "@/lib/ledger/admin";
import { InsufficientFundsError, ValidationError } from "@/lib/ledger/errors";
import { requestWithdrawal, type WithdrawalInput } from "@/lib/transfers/request";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const BTC_ADDRESS = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const EVM_ADDRESS = "0x" + "d".repeat(40);
const BANK = "Account 12345678, Test Bank, SWIFT TESTGB2L";
let admin: string;
let userId: string;
let realAccount: string;
let n = 0;

const crypto = (extra: Partial<WithdrawalInput> = {}): WithdrawalInput => ({
  userId, mode: "REAL", method: "CRYPTO", symbol: "BTC", network: "BITCOIN", address: BTC_ADDRESS, amount: "0.5", idempotencyKey: `w-${++n}`, ...extra,
});
const fund = (symbol: string, amount: string) => adminCredit(db, { actorId: admin, accountId: realAccount, symbol, amount, reason: "setup" });
const balance = async (symbol: string, bucket: "AVAILABLE" | "LOCKED") => {
  const row = await db.balance.findFirst({ where: { accountId: realAccount, bucket, asset: { symbol } } });
  return row?.amount.toFixed() ?? "0";
};

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  realAccount = u.accountIds.REAL;
});

describe("requestWithdrawal", () => {
  it("creates a pending transfer and locks the funds with a hold carrying the reference", async () => {
    await fund("BTC", "1");
    const { transfer } = await requestWithdrawal(db, crypto());
    expect(transfer).toMatchObject({ kind: "WITHDRAWAL", method: "CRYPTO", status: "PENDING", network: "BITCOIN", address: BTC_ADDRESS });
    expect(transfer.usdValue.toFixed()).toBe("22500");
    expect(await balance("BTC", "AVAILABLE")).toBe("0.5");
    expect(await balance("BTC", "LOCKED")).toBe("0.5");
    const holds = await db.ledgerEntry.findMany({ where: { type: "HOLD" }, orderBy: { legIndex: "asc" } });
    expect(holds.map((h) => [h.bucket, h.amount.toFixed(), h.reference])).toEqual([
      ["AVAILABLE", "-0.5", transfer.reference],
      ["LOCKED", "0.5", transfer.reference],
    ]);
  });

  it("supports a bank withdrawal from a fiat balance", async () => {
    await fund("USD", "200");
    const { transfer } = await requestWithdrawal(db, { userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: ` ${BANK} `, amount: "50", idempotencyKey: "bank" });
    expect(transfer).toMatchObject({ method: "BANK", network: null, address: null, bankDetails: BANK });
    expect(await balance("USD", "AVAILABLE")).toBe("150");
    expect(await balance("USD", "LOCKED")).toBe("50");
  });

  it("refuses a second request that together with the first would exceed the balance, and leaves the first locked", async () => {
    await fund("USD", "100");
    const bank = (extra: Partial<WithdrawalInput>): WithdrawalInput => ({ userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: BANK, amount: "60", idempotencyKey: `b-${++n}`, ...extra });
    await requestWithdrawal(db, bank({}));
    await expect(requestWithdrawal(db, bank({}))).rejects.toThrow(InsufficientFundsError);
    expect(await db.transfer.count()).toBe(1);
    expect(await balance("USD", "AVAILABLE")).toBe("40");
    expect(await balance("USD", "LOCKED")).toBe("60");
  });

  it("is refused for a user whose withdrawals are locked or who is suspended, and changes nothing", async () => {
    await fund("BTC", "1");
    await restrictUser(db, { actorId: admin, userId, kind: "WITHDRAWALS_LOCKED", reason: "review" });
    await expect(requestWithdrawal(db, crypto())).rejects.toThrow(RestrictedError);
    await restrictUser(db, { actorId: admin, userId, kind: "SUSPENDED", reason: "dispute" });
    await expect(requestWithdrawal(db, crypto())).rejects.toThrow(/suspended: dispute/);
    expect(await db.transfer.count()).toBe(0);
    expect(await balance("BTC", "AVAILABLE")).toBe("1");
    expect(await balance("BTC", "LOCKED")).toBe("0");
  });

  it("refuses bad requests with a clear message, before touching any balance", async () => {
    await fund("BTC", "1");
    await fund("USD", "1000");
    const bank = (extra: Partial<WithdrawalInput>): WithdrawalInput => ({ userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: BANK, amount: "50", idempotencyKey: `x-${++n}`, ...extra });
    const cases: [string, WithdrawalInput, RegExp][] = [
      ["a demo account", crypto({ mode: "DEMO" }), /real account/],
      ["an unknown method", crypto({ method: "CARD" }), /Choose crypto or bank transfer/],
      ["an address for another network", crypto({ address: EVM_ADDRESS }), /not a valid Bitcoin address/],
      ["a blank address", crypto({ address: "  " }), /not a valid Bitcoin address/],
      ["a network the asset does not have", crypto({ network: "ERC20" }), /Choose an asset and network/],
      ["a fiat asset by crypto", crypto({ symbol: "USD", network: "ERC20" }), /Choose an asset and network/],
      ["a stock", crypto({ symbol: "AAPL", network: "ERC20" }), /Choose an asset and network/],
      ["a crypto asset by bank", bank({ symbol: "BTC" }), /Choose a currency/],
      ["short bank details", bank({ bankDetails: "123" }), /Enter your full bank details/],
      ["long bank details", bank({ bankDetails: "x".repeat(1001) }), /too long/],
      ["below the minimum in USD", crypto({ amount: "0.0001" }), /minimum withdrawal is \$10\.00/],
      ["too many decimals", crypto({ amount: "0.123456789" }), /too many decimal places/],
      ["zero", crypto({ amount: "0" }), /greater than zero/],
      ["an unknown asset", crypto({ symbol: "NOPE" }), /Unknown asset NOPE/],
    ];
    for (const [label, input, message] of cases) await expect(requestWithdrawal(db, input), label).rejects.toThrow(message);
    expect(await db.transfer.count()).toBe(0);
    expect(await db.ledgerEntry.count({ where: { type: "HOLD" } })).toBe(0);
    expect(await balance("BTC", "AVAILABLE")).toBe("1");
  });

  it("is idempotent: one key locks the funds once", async () => {
    await fund("BTC", "1");
    const first = await requestWithdrawal(db, crypto({ idempotencyKey: "same" }));
    const again = await requestWithdrawal(db, crypto({ idempotencyKey: "same" }));
    expect(again).toMatchObject({ replayed: true });
    expect(again.transfer.id).toBe(first.transfer.id);
    expect(await db.ledgerEntry.count({ where: { type: "HOLD" } })).toBe(2);
    expect(await balance("BTC", "LOCKED")).toBe("0.5");
    const other = (await createUser()).user.id;
    await expect(requestWithdrawal(db, crypto({ userId: other, idempotencyKey: "same" }))).rejects.toThrow(ValidationError);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:db src/lib/transfers/request-withdrawal.db.test.ts`
Expected: FAIL, `requestWithdrawal` is not exported from `@/lib/transfers/request`.

- [ ] **Step 3: Write the implementation**

In `src/lib/transfers/request.ts` replace the import block's first lines so it reads:

```ts
import { Prisma, type PrismaClient, type Transfer } from "@/generated/prisma/client";
import type { AccountMode } from "@/generated/prisma/enums";
import { ensureTradingAccounts, getAccountId } from "@/lib/accounts";
import { assertCanWithdraw } from "@/lib/admin/restrictions";
import { getAsset } from "@/lib/catalog";
import { dec, parseAmount, requirePositive } from "@/lib/ledger/decimal";
import { ValidationError } from "@/lib/ledger/errors";
import { post } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";
import { checkProof, type ProofInput } from "@/lib/transfers/proof";
import { BANK_DETAILS_MAX, BANK_DETAILS_MIN, isMethod, isProvider } from "@/lib/transfers/labels";
import { assertDepositWithinLimits, assertWithdrawalWithinLimits, newReference, usdValueOf } from "@/lib/transfers/rules";
import { resolveDepositAddress } from "@/lib/wallets/deposit-address";
import { NETWORKS, isAllowedPair, type NetworkCode } from "@/lib/wallets/networks";
```

and append to the end of the file:

```ts
export type WithdrawalInput = {
  userId: string;
  mode: AccountMode;
  method: string;
  symbol: string;
  network?: string;
  address?: string;
  bankDetails?: string;
  amount: string;
  idempotencyKey: string;
};

/**
 * A user asks to withdraw. In one transaction this creates a PENDING transfer and moves the amount from AVAILABLE to LOCKED
 * (a HOLD). The ledger's no-overdraft rule makes a request that exceeds the available balance fail, so two pending requests
 * can never together lock more than the user has. An admin later approves (the hold is settled) or declines (it is released).
 */
export async function requestWithdrawal(db: PrismaClient, input: WithdrawalInput): Promise<RequestResult> {
  assertReal(input.mode);
  const key = requireKey(input.idempotencyKey);
  const replay = await findReplay(db, input.userId, key);
  if (replay) return { transfer: replay, replayed: true };
  await assertCanWithdraw(db, input.userId);
  if (input.method !== "CRYPTO" && input.method !== "BANK") throw new ValidationError("Choose crypto or bank transfer");
  const method = input.method;

  const asset = await getAsset(db, input.symbol);
  if (!asset.enabled) throw new ValidationError(`${asset.symbol} is not available`);
  let network: string | null = null;
  let address: string | null = null;
  let bankDetails: string | null = null;
  if (method === "CRYPTO") {
    const candidate = input.network ?? "";
    if (asset.kind !== "CRYPTO" || !isAllowedPair(asset.symbol, candidate)) throw new ValidationError("Choose an asset and network");
    address = (input.address ?? "").trim();
    const rules = NETWORKS[candidate as NetworkCode];
    if (!rules.validate(address)) throw new ValidationError(`That is not a valid ${rules.label} address`);
    network = candidate;
  } else {
    if (asset.kind !== "FIAT") throw new ValidationError("Choose a currency");
    bankDetails = (input.bankDetails ?? "").trim();
    if (bankDetails.length < BANK_DETAILS_MIN) throw new ValidationError("Enter your full bank details");
    if (bankDetails.length > BANK_DETAILS_MAX) throw new ValidationError(`The bank details are too long (maximum ${BANK_DETAILS_MAX} characters)`);
  }
  const amount = parseAmount(requirePositive(input.amount), asset.scale);
  const usd = usdValueOf(amount, asset.priceUsd);
  assertWithdrawalWithinLimits(usd);

  await ensureTradingAccounts(db, input.userId);
  const accountId = await getAccountId(db, input.userId, "REAL");
  try {
    const transfer = await db.$transaction(
      async (tx) => {
        const row = await tx.transfer.create({
          data: {
            userId: input.userId, kind: "WITHDRAWAL", method, assetId: asset.id, network, address, bankDetails,
            reference: newReference(), amount, usdValue: usd, idempotencyKey: key,
          },
        });
        await post(tx, {
          legs: [
            { accountId, symbol: asset.symbol, bucket: "AVAILABLE", amount: dec(amount).neg() },
            { accountId, symbol: asset.symbol, bucket: "LOCKED", amount },
          ],
          type: "HOLD",
          actorId: input.userId,
          reason: "Withdrawal requested",
          reference: row.reference,
          idempotencyKey: `${key}:hold`,
        });
        return row;
      },
      { maxWait: 10_000, timeout: 20_000 },
    );
    return { transfer, replayed: false };
  } catch (error) {
    if (isUniqueViolation(error)) {
      const winner = await findReplay(db, input.userId, key);
      if (winner) return { transfer: winner, replayed: true };
    }
    throw error;
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test:db src/lib/transfers/request-withdrawal.db.test.ts src/lib/transfers/request-deposit.db.test.ts`
Expected: PASS (6 + 8 tests). The "refuses bad requests" case `["an unknown asset", …]` relies on `getAsset` throwing `NotFoundError("Unknown asset NOPE")`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/transfers/request.ts src/lib/transfers/request-withdrawal.db.test.ts
git commit -m "feat: request a withdrawal, locking the funds with a hold

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Admin decisions (confirm, decline, approve) with atomic status claim

**Files:**
- Create: `src/lib/transfers/decide.ts`
- Test: `src/lib/transfers/decide.db.test.ts`
- Modify: `src/lib/admin/authz.db.test.ts`

**Interfaces:**
- Consumes: `requestDeposit`, `requestWithdrawal` (in tests), `post`, `getAccountId`, `requireReason`, `assertAdmin`, `writeAudit`, `usdValueOf`, `LIMITS`.
- Produces (all admin only, each returns `Promise<{ reference: string }>`):
  - `confirmDeposit(db: PrismaClient, input: { actorId: string; transferId: string; receivedAmount: string })`
  - `declineDeposit(db: PrismaClient, input: { actorId: string; transferId: string; reason: string })`
  - `approveWithdrawal(db: PrismaClient, input: { actorId: string; transferId: string })`
  - `declineWithdrawal(db: PrismaClient, input: { actorId: string; transferId: string; reason: string })`
- Ruling carried by the plan: a decision claims the transfer with `UPDATE … WHERE status = 'PENDING'` inside the same transaction as the ledger posting. A second decision (sequential or simultaneous) finds nothing to claim and fails with "This transfer has already been decided", so funds can move at most once. The ledger postings also carry deterministic idempotency keys (`transfer:<id>:credit|settle|release`) as a second guard.

- [ ] **Step 1: Write the failing test**

Create `src/lib/transfers/decide.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit } from "@/lib/ledger/admin";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { loadAccountSummary } from "@/lib/summary";
import { approveWithdrawal, confirmDeposit, declineDeposit, declineWithdrawal } from "@/lib/transfers/decide";
import { requestDeposit, requestWithdrawal } from "@/lib/transfers/request";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const PNG = { name: "slip.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]) };
const BANK = "Account 12345678, Test Bank, SWIFT TESTGB2L";
let admin: string;
let userId: string;
let realAccount: string;
let n = 0;

const balance = async (symbol: string, bucket: "AVAILABLE" | "LOCKED") =>
  (await db.balance.findFirst({ where: { accountId: realAccount, bucket, asset: { symbol } } }))?.amount.toFixed() ?? "0";
const deposit = async (amount = "0.1") =>
  (await requestDeposit(db, { userId, mode: "REAL", method: "CRYPTO", symbol: "ETH", network: "ERC20", amount, proof: PNG, idempotencyKey: `d-${++n}` })).transfer;
const withdrawal = async (amount = "60") =>
  (await requestWithdrawal(db, { userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: BANK, amount, idempotencyKey: `w-${++n}` })).transfer;
const statusOf = async (id: string) => (await db.transfer.findUniqueOrThrow({ where: { id } })).status;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  realAccount = u.accountIds.REAL;
  await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: "0x" + "a".repeat(40) });
});

describe("confirmDeposit", () => {
  it("credits the amount the admin actually received, not the claim, and tells the user", async () => {
    const t = await deposit("0.1"); // claimed $150
    const { reference } = await confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: "0.12" });
    expect(reference).toBe(t.reference);
    expect(await balance("ETH", "AVAILABLE")).toBe("0.12");
    const done = await db.transfer.findUniqueOrThrow({ where: { id: t.id } });
    expect(done).toMatchObject({ status: "COMPLETED", decidedBy: admin });
    expect(done.creditedAmount?.toFixed()).toBe("0.12");
    expect(done.usdValue.toFixed()).toBe("180");
    const entry = await db.ledgerEntry.findFirstOrThrow({ where: { type: "DEPOSIT" } });
    expect(entry).toMatchObject({ reference: t.reference, actorId: admin, bucket: "AVAILABLE" });
    const note = await db.notification.findFirstOrThrow({ where: { userId } });
    expect(note.title).toBe("Deposit confirmed");
    expect(note.body).toContain(t.reference);
    expect(await db.auditLog.count({ where: { action: "transfer.deposit_confirm", targetId: t.id } })).toBe(1);
    expect((await loadAccountSummary(db, userId)).totalDeposits).toBe(180);
  });

  it("cannot be confirmed twice, even simultaneously: the balance is credited once", async () => {
    const t = await deposit();
    const results = await Promise.allSettled([
      confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: "0.1" }),
      confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: "0.1" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(await balance("ETH", "AVAILABLE")).toBe("0.1");
    await expect(confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: "0.1" })).rejects.toThrow("This transfer has already been decided");
    expect(await db.ledgerEntry.count({ where: { type: "DEPOSIT" } })).toBe(1);
  });

  it("refuses an invalid received amount and leaves the transfer pending", async () => {
    const t = await deposit();
    for (const [received, message] of [["0", /greater than zero/], ["0.123456789", /too many decimal places/], ["400", /maximum deposit of \$500,000\.00/], ["x", /Invalid amount/]] as const) {
      await expect(confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: received })).rejects.toThrow(message);
    }
    expect(await statusOf(t.id)).toBe("PENDING");
    expect(await db.ledgerEntry.count()).toBe(0);
  });

  it("refuses a withdrawal id and an unknown id", async () => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal();
    await expect(confirmDeposit(db, { actorId: admin, transferId: w.id, receivedAmount: "1" })).rejects.toThrow("That is not a deposit");
    await expect(confirmDeposit(db, { actorId: admin, transferId: "nope", receivedAmount: "1" })).rejects.toThrow(NotFoundError);
  });
});

describe("declineDeposit", () => {
  it("needs a reason, changes no balance, tells the user why, and cannot be undone", async () => {
    const t = await deposit();
    await expect(declineDeposit(db, { actorId: admin, transferId: t.id, reason: "  " })).rejects.toThrow("A reason is required");
    await declineDeposit(db, { actorId: admin, transferId: t.id, reason: "no funds received" });
    expect(await db.transfer.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ status: "DECLINED", declineReason: "no funds received" });
    expect(await db.ledgerEntry.count()).toBe(0);
    expect((await db.notification.findFirstOrThrow({ where: { userId } })).body).toContain("no funds received");
    await expect(confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: "0.1" })).rejects.toThrow("already been decided");
  });
});

describe("approveWithdrawal", () => {
  it("settles the hold: the locked funds leave for good and the user is told", async () => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal("60");
    await approveWithdrawal(db, { actorId: admin, transferId: w.id });
    expect(await balance("USD", "AVAILABLE")).toBe("40");
    expect(await balance("USD", "LOCKED")).toBe("0");
    expect(await statusOf(w.id)).toBe("COMPLETED");
    const entry = await db.ledgerEntry.findFirstOrThrow({ where: { type: "WITHDRAWAL" } });
    expect(entry).toMatchObject({ reference: w.reference, bucket: "LOCKED", actorId: admin });
    expect(entry.amount.toFixed()).toBe("-60");
    expect((await db.notification.findFirstOrThrow({ where: { userId } })).title).toBe("Withdrawal approved");
    expect((await loadAccountSummary(db, userId)).totalWithdrawals).toBe(60);
  });
});

describe("declineWithdrawal", () => {
  it("releases the hold back to available and records the reason", async () => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal("60");
    await expect(declineWithdrawal(db, { actorId: admin, transferId: w.id, reason: "" })).rejects.toThrow("A reason is required");
    await declineWithdrawal(db, { actorId: admin, transferId: w.id, reason: "details incomplete" });
    expect(await balance("USD", "AVAILABLE")).toBe("100");
    expect(await balance("USD", "LOCKED")).toBe("0");
    expect(await db.transfer.findUniqueOrThrow({ where: { id: w.id } })).toMatchObject({ status: "DECLINED", declineReason: "details incomplete" });
    expect(await db.ledgerEntry.count({ where: { type: "RELEASE" } })).toBe(2);
    expect((await db.notification.findFirstOrThrow({ where: { userId } })).body).toContain("returned to your available balance");
  });

  it("an approval and a decline racing each other move the funds exactly once", async () => {
    await adminCredit(db, { actorId: admin, accountId: realAccount, symbol: "USD", amount: "100", reason: "x" });
    const w = await withdrawal("60");
    const results = await Promise.allSettled([
      approveWithdrawal(db, { actorId: admin, transferId: w.id }),
      declineWithdrawal(db, { actorId: admin, transferId: w.id, reason: "race" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const approved = results[0].status === "fulfilled";
    expect(await balance("USD", "LOCKED")).toBe("0");
    expect(await db.ledgerEntry.count({ where: { type: "WITHDRAWAL" } })).toBe(approved ? 1 : 0);
    expect(await db.ledgerEntry.count({ where: { type: "RELEASE" } })).toBe(approved ? 0 : 2);
    expect(await balance("USD", "AVAILABLE")).toBe(approved ? "40" : "100");
    expect(await statusOf(w.id)).toBe(approved ? "COMPLETED" : "DECLINED");
  });
});

it("a failed decision leaves nothing half done", async () => {
  const t = await deposit();
  await db.asset.update({ where: { symbol: "ETH" }, data: { enabled: false } }); // the ledger refuses a disabled asset
  await expect(confirmDeposit(db, { actorId: admin, transferId: t.id, receivedAmount: "0.1" })).rejects.toThrow(ValidationError);
  expect(await statusOf(t.id)).toBe("PENDING");
  expect(await db.notification.count()).toBe(0);
  expect(await db.auditLog.count({ where: { action: "transfer.deposit_confirm" } })).toBe(0);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:db src/lib/transfers/decide.db.test.ts`
Expected: FAIL, "Failed to resolve import @/lib/transfers/decide".

- [ ] **Step 3: Write the implementation**

Create `src/lib/transfers/decide.ts`:

```ts
import type { Asset, Prisma, PrismaClient, Transfer } from "@/generated/prisma/client";
import type { TransferKind } from "@/generated/prisma/enums";
import { getAccountId } from "@/lib/accounts";
import { writeAudit } from "@/lib/audit";
import { requireReason } from "@/lib/ledger/admin";
import { dec, parseAmount, requirePositive } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { post } from "@/lib/ledger/post";
import { LIMITS } from "@/lib/transfers/labels";
import { usdValueOf } from "@/lib/transfers/rules";

type Tx = Prisma.TransactionClient;
type Loaded = Transfer & { asset: Asset };
type Decided = { reference: string };

const TX = { maxWait: 10_000, timeout: 20_000 };

async function load(tx: Tx, id: string, kind: TransferKind): Promise<Loaded> {
  const transfer = await tx.transfer.findUnique({ where: { id }, include: { asset: true } });
  if (!transfer) throw new NotFoundError("Unknown transfer");
  if (transfer.kind !== kind) throw new ValidationError(kind === "DEPOSIT" ? "That is not a deposit" : "That is not a withdrawal");
  return transfer;
}

/**
 * Takes the decision for this transfer. The UPDATE only matches a PENDING row, so of any number of simultaneous or repeated
 * decisions exactly one gets here; the rest fail and their whole transaction (including any ledger posting) rolls back.
 */
async function claim(tx: Tx, transfer: Loaded, actorId: string, data: Prisma.TransferUpdateManyMutationInput): Promise<void> {
  const result = await tx.transfer.updateMany({
    where: { id: transfer.id, status: "PENDING" },
    data: { decidedBy: actorId, decidedAt: new Date(), ...data },
  });
  if (result.count === 0) throw new ValidationError("This transfer has already been decided");
}

const notifyUser = (tx: Tx, transfer: Loaded, actorId: string, title: string, body: string) =>
  tx.notification.create({ data: { userId: transfer.userId, title, body, popup: false, createdBy: actorId } });

export async function confirmDeposit(
  db: PrismaClient,
  input: { actorId: string; transferId: string; receivedAmount: string },
): Promise<Decided> {
  await assertAdmin(db, input.actorId);
  return db.$transaction(async (tx) => {
    const transfer = await load(tx, input.transferId, "DEPOSIT");
    const received = parseAmount(requirePositive(input.receivedAmount), transfer.asset.scale);
    const usd = usdValueOf(received, transfer.asset.priceUsd);
    if (usd.gt(LIMITS.maxDepositUsd)) throw new ValidationError("That is above the maximum deposit of $500,000.00");
    await claim(tx, transfer, input.actorId, { status: "COMPLETED", creditedAmount: received, usdValue: usd });
    const accountId = await getAccountId(tx, transfer.userId, "REAL");
    await post(tx, {
      legs: [{ accountId, symbol: transfer.asset.symbol, bucket: "AVAILABLE", amount: received }],
      type: "DEPOSIT",
      actorId: input.actorId,
      reason: "Deposit confirmed",
      reference: transfer.reference,
      idempotencyKey: `transfer:${transfer.id}:credit`,
    });
    await notifyUser(
      tx, transfer, input.actorId, "Deposit confirmed",
      `Your deposit ${transfer.reference} has been confirmed and ${received.toFixed()} ${transfer.asset.symbol} was added to your account.`,
    );
    await writeAudit(tx, {
      actorId: input.actorId, action: "transfer.deposit_confirm", targetType: "Transfer", targetId: transfer.id, userId: transfer.userId,
      meta: { reference: transfer.reference, symbol: transfer.asset.symbol, claimed: transfer.amount.toFixed(), credited: received.toFixed() },
    });
    return { reference: transfer.reference };
  }, TX);
}

export async function declineDeposit(
  db: PrismaClient,
  input: { actorId: string; transferId: string; reason: string },
): Promise<Decided> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  return db.$transaction(async (tx) => {
    const transfer = await load(tx, input.transferId, "DEPOSIT");
    await claim(tx, transfer, input.actorId, { status: "DECLINED", declineReason: reason });
    await notifyUser(tx, transfer, input.actorId, "Deposit declined", `Your deposit ${transfer.reference} was declined: ${reason}.`);
    await writeAudit(tx, {
      actorId: input.actorId, action: "transfer.deposit_decline", targetType: "Transfer", targetId: transfer.id, userId: transfer.userId,
      meta: { reference: transfer.reference, reason },
    });
    return { reference: transfer.reference };
  }, TX);
}

export async function approveWithdrawal(db: PrismaClient, input: { actorId: string; transferId: string }): Promise<Decided> {
  await assertAdmin(db, input.actorId);
  return db.$transaction(async (tx) => {
    const transfer = await load(tx, input.transferId, "WITHDRAWAL");
    await claim(tx, transfer, input.actorId, { status: "COMPLETED", usdValue: usdValueOf(transfer.amount, transfer.asset.priceUsd) });
    const accountId = await getAccountId(tx, transfer.userId, "REAL");
    await post(tx, {
      legs: [{ accountId, symbol: transfer.asset.symbol, bucket: "LOCKED", amount: dec(transfer.amount).neg() }],
      type: "WITHDRAWAL",
      actorId: input.actorId,
      reason: "Withdrawal approved",
      reference: transfer.reference,
      idempotencyKey: `transfer:${transfer.id}:settle`,
    });
    await notifyUser(
      tx, transfer, input.actorId, "Withdrawal approved",
      `Your withdrawal ${transfer.reference} of ${transfer.amount.toFixed()} ${transfer.asset.symbol} has been approved.`,
    );
    await writeAudit(tx, {
      actorId: input.actorId, action: "transfer.withdrawal_approve", targetType: "Transfer", targetId: transfer.id, userId: transfer.userId,
      meta: { reference: transfer.reference, symbol: transfer.asset.symbol, amount: transfer.amount.toFixed() },
    });
    return { reference: transfer.reference };
  }, TX);
}

export async function declineWithdrawal(
  db: PrismaClient,
  input: { actorId: string; transferId: string; reason: string },
): Promise<Decided> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  return db.$transaction(async (tx) => {
    const transfer = await load(tx, input.transferId, "WITHDRAWAL");
    await claim(tx, transfer, input.actorId, { status: "DECLINED", declineReason: reason });
    const accountId = await getAccountId(tx, transfer.userId, "REAL");
    const amount = dec(transfer.amount);
    await post(tx, {
      legs: [
        { accountId, symbol: transfer.asset.symbol, bucket: "AVAILABLE", amount },
        { accountId, symbol: transfer.asset.symbol, bucket: "LOCKED", amount: amount.neg() },
      ],
      type: "RELEASE",
      actorId: input.actorId,
      reason,
      reference: transfer.reference,
      idempotencyKey: `transfer:${transfer.id}:release`,
    });
    await notifyUser(
      tx, transfer, input.actorId, "Withdrawal declined",
      `Your withdrawal ${transfer.reference} was declined: ${reason}. The funds were returned to your available balance.`,
    );
    await writeAudit(tx, {
      actorId: input.actorId, action: "transfer.withdrawal_decline", targetType: "Transfer", targetId: transfer.id, userId: transfer.userId,
      meta: { reference: transfer.reference, reason },
    });
    return { reference: transfer.reference };
  }, TX);
}
```

Note: `import type { Prisma, … }` is enough here because `Prisma` is used only as a type namespace.

- [ ] **Step 4: Add the four functions to the authorization matrix**

In `src/lib/admin/authz.db.test.ts` add `import { approveWithdrawal, confirmDeposit, declineDeposit, declineWithdrawal } from "@/lib/transfers/decide";` and, inside `calls` after `listBankDetails`, add:

```ts
    confirmDeposit: () => confirmDeposit(db, { actorId, transferId: "t", receivedAmount: "1" }),
    declineDeposit: () => declineDeposit(db, { actorId, transferId: "t", reason: "x" }),
    approveWithdrawal: () => approveWithdrawal(db, { actorId, transferId: "t" }),
    declineWithdrawal: () => declineWithdrawal(db, { actorId, transferId: "t", reason: "x" }),
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test:db src/lib/transfers/decide.db.test.ts src/lib/admin/authz.db.test.ts`
Expected: PASS. The "racing" tests rely on Postgres' row lock: the second transaction's `UPDATE … WHERE status = 'PENDING'` waits for the first to commit and then matches no row. If a race test ever shows two fulfilled results, stop and investigate before continuing: it means the claim is not atomic.

- [ ] **Step 6: Commit**

```bash
git add src/lib/transfers/decide.ts src/lib/transfers/decide.db.test.ts src/lib/admin/authz.db.test.ts
git commit -m "feat: admin decisions on transfers, claimed atomically with their ledger posting

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Admin queues, pending counts and proof reading

**Files:**
- Create: `src/lib/transfers/queue.ts`
- Test: `src/lib/transfers/queue.db.test.ts`
- Modify: `src/lib/admin/authz.db.test.ts`

**Interfaces:**
- Produces:
  - `type QueueRow = { id: string; reference: string; createdAt: Date; userId: string; userName: string; userEmail: string; method: TransferMethod; provider: string | null; symbol: string; network: string | null; address: string | null; bankCountry: string | null; bankDetails: string | null; amount: string; creditedAmount: string | null; usdValue: string; status: TransferStatus; declineReason: string | null; decidedAt: Date | null; hasProof: boolean }`
  - `listQueue(db: PrismaClient, actorId: string, kind: TransferKind): Promise<{ pending: QueueRow[]; decided: QueueRow[] }>` (admin only; pending oldest first, up to 200; decided newest first, up to 50)
  - `pendingCounts(db: PrismaClient, actorId: string): Promise<{ deposits: number; withdrawals: number }>` (admin only)
  - `readProof(db: Db, viewerId: string, transferId: string): Promise<{ name: string; contentType: string; size: number; data: Uint8Array<ArrayBuffer> }>`: the owner or an admin only. A missing proof, a missing transfer and a forbidden viewer all throw the same `NotFoundError("Unknown transfer")`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/transfers/queue.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit } from "@/lib/ledger/admin";
import { NotAdminError, NotFoundError } from "@/lib/ledger/errors";
import { approveWithdrawal, confirmDeposit } from "@/lib/transfers/decide";
import { listQueue, pendingCounts, readProof } from "@/lib/transfers/queue";
import { requestDeposit, requestWithdrawal } from "@/lib/transfers/request";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const PNG = { name: "slip.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 8]) };
let admin: string;
let alice: string;
let bob: string;
let aliceReal: string;
let n = 0;

const deposit = async (userId: string) =>
  (await requestDeposit(db, { userId, mode: "REAL", method: "CRYPTO", symbol: "ETH", network: "ERC20", amount: "0.1", proof: PNG, idempotencyKey: `d-${++n}` })).transfer;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const a = await createUser();
  alice = a.user.id;
  aliceReal = a.accountIds.REAL;
  bob = (await createUser()).user.id;
  await setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: "0x" + "a".repeat(40) });
});

describe("listQueue and pendingCounts", () => {
  it("lists pending oldest first and decided newest first, with the user and proof flag", async () => {
    const first = await deposit(alice);
    const second = await deposit(bob);
    const third = await deposit(alice);
    await confirmDeposit(db, { actorId: admin, transferId: first.id, receivedAmount: "0.1" });
    await confirmDeposit(db, { actorId: admin, transferId: third.id, receivedAmount: "0.2" });
    const { pending, decided } = await listQueue(db, admin, "DEPOSIT");
    expect(pending.map((r) => r.id)).toEqual([second.id]);
    expect(decided.map((r) => r.id)).toEqual([third.id, first.id]);
    expect(pending[0]).toMatchObject({ userId: bob, userEmail: expect.stringContaining("@example.com"), symbol: "ETH", network: "ERC20", hasProof: true, amount: "0.1", creditedAmount: null });
    expect(decided[0]).toMatchObject({ creditedAmount: "0.2", status: "COMPLETED" });
    expect((await listQueue(db, admin, "WITHDRAWAL")).pending).toEqual([]);
  });

  it("counts pending deposits and withdrawals", async () => {
    await deposit(alice);
    await deposit(bob);
    await adminCredit(db, { actorId: admin, accountId: aliceReal, symbol: "USD", amount: "100", reason: "x" });
    const w = (await requestWithdrawal(db, { userId: alice, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: "Account 12345678, Test Bank", amount: "20", idempotencyKey: "w1" })).transfer;
    expect(await pendingCounts(db, admin)).toEqual({ deposits: 2, withdrawals: 1 });
    await approveWithdrawal(db, { actorId: admin, transferId: w.id });
    expect(await pendingCounts(db, admin)).toEqual({ deposits: 2, withdrawals: 0 });
  });

  it("is admin only", async () => {
    await expect(listQueue(db, alice, "DEPOSIT")).rejects.toThrow(NotAdminError);
    await expect(pendingCounts(db, alice)).rejects.toThrow(NotAdminError);
  });
});

describe("readProof", () => {
  it("lets the owner and an admin read it, and nobody else", async () => {
    const t = await deposit(alice);
    const own = await readProof(db, alice, t.id);
    expect(own).toMatchObject({ name: "slip.png", contentType: "image/png", size: 10 });
    expect(Array.from(own.data)).toEqual(Array.from(PNG.bytes));
    expect((await readProof(db, admin, t.id)).name).toBe("slip.png");
    await expect(readProof(db, bob, t.id)).rejects.toThrow(NotFoundError);
    await expect(readProof(db, "ghost", t.id)).rejects.toThrow(NotFoundError);
  });

  it("answers a missing transfer and a transfer without a proof the same way", async () => {
    await adminCredit(db, { actorId: admin, accountId: aliceReal, symbol: "USD", amount: "100", reason: "x" });
    const w = (await requestWithdrawal(db, { userId: alice, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: "Account 12345678, Test Bank", amount: "20", idempotencyKey: "w2" })).transfer;
    await expect(readProof(db, alice, w.id)).rejects.toThrow("Unknown transfer");
    await expect(readProof(db, alice, "does-not-exist")).rejects.toThrow("Unknown transfer");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test:db src/lib/transfers/queue.db.test.ts`
Expected: FAIL, "Failed to resolve import @/lib/transfers/queue".

- [ ] **Step 3: Write the implementation**

Create `src/lib/transfers/queue.ts`:

```ts
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { TransferKind, TransferMethod, TransferStatus } from "@/generated/prisma/enums";
import { NotFoundError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";

export type QueueRow = {
  id: string;
  reference: string;
  createdAt: Date;
  userId: string;
  userName: string;
  userEmail: string;
  method: TransferMethod;
  provider: string | null;
  symbol: string;
  network: string | null;
  address: string | null;
  bankCountry: string | null;
  bankDetails: string | null;
  amount: string;
  creditedAmount: string | null;
  usdValue: string;
  status: TransferStatus;
  declineReason: string | null;
  decidedAt: Date | null;
  hasProof: boolean;
};

const include = {
  asset: true,
  user: { select: { id: true, name: true, email: true } },
  proof: { select: { transferId: true } },
} satisfies Prisma.TransferInclude;

function toRow(row: Prisma.TransferGetPayload<{ include: typeof include }>): QueueRow {
  return {
    id: row.id, reference: row.reference, createdAt: row.createdAt,
    userId: row.user.id, userName: row.user.name, userEmail: row.user.email,
    method: row.method, provider: row.provider, symbol: row.asset.symbol, network: row.network, address: row.address,
    bankCountry: row.bankCountry, bankDetails: row.bankDetails,
    amount: row.amount.toFixed(), creditedAmount: row.creditedAmount?.toFixed() ?? null, usdValue: row.usdValue.toFixed(),
    status: row.status, declineReason: row.declineReason, decidedAt: row.decidedAt, hasProof: row.proof !== null,
  };
}

export async function listQueue(db: PrismaClient, actorId: string, kind: TransferKind): Promise<{ pending: QueueRow[]; decided: QueueRow[] }> {
  await assertAdmin(db, actorId);
  const [pending, decided] = await Promise.all([
    db.transfer.findMany({ where: { kind, status: "PENDING" }, include, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 200 }),
    db.transfer.findMany({ where: { kind, status: { not: "PENDING" } }, include, orderBy: [{ decidedAt: "desc" }, { id: "desc" }], take: 50 }),
  ]);
  return { pending: pending.map(toRow), decided: decided.map(toRow) };
}

export async function pendingCounts(db: PrismaClient, actorId: string): Promise<{ deposits: number; withdrawals: number }> {
  await assertAdmin(db, actorId);
  const groups = await db.transfer.groupBy({ by: ["kind"], where: { status: "PENDING" }, _count: { _all: true } });
  const count = (kind: TransferKind) => groups.find((g) => g.kind === kind)?._count._all ?? 0;
  return { deposits: count("DEPOSIT"), withdrawals: count("WITHDRAWAL") };
}

/** The owner or an admin. Every refusal is the same "Unknown transfer", so a stranger learns nothing about which ids exist. */
export async function readProof(db: Db, viewerId: string, transferId: string) {
  const viewer = await db.user.findUnique({ where: { id: viewerId }, select: { id: true, role: true } });
  const row = viewer
    ? await db.transferProof.findUnique({ where: { transferId }, include: { transfer: { select: { userId: true } } } })
    : null;
  if (!viewer || !row || (row.transfer.userId !== viewer.id && viewer.role !== "ADMIN")) throw new NotFoundError("Unknown transfer");
  return { name: row.name, contentType: row.contentType, size: row.size, data: row.data };
}
```

- [ ] **Step 4: Add the admin queue functions to the authorization matrix**

In `src/lib/admin/authz.db.test.ts` add `import { listQueue, pendingCounts } from "@/lib/transfers/queue";` and, inside `calls` after `declineWithdrawal`, add:

```ts
    listQueue: () => listQueue(db, actorId, "DEPOSIT"),
    pendingCounts: () => pendingCounts(db, actorId),
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `pnpm test:db src/lib/transfers/queue.db.test.ts src/lib/admin/authz.db.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/transfers/queue.ts src/lib/transfers/queue.db.test.ts src/lib/admin/authz.db.test.ts
git commit -m "feat: admin transfer queues, pending counts and owner-or-admin proof reading

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Server actions, the proof route and the upload size limit

**Files:**
- Create: `src/lib/user-action.ts`, `src/actions/transfers.ts`, `src/actions/admin/transfers.ts`, `src/app/api/transfers/[id]/proof/route.ts`
- Modify: `next.config.ts`, `src/components/manage/action-form.tsx`
- Test: `src/lib/user-action.test.ts`, `src/app/api/transfers/proof-route.test.ts`

**Interfaces:**
- Consumes: Tasks 6, 7, 8, 9 functions; `runAdminAction`, `text`, `keyOf`, `requireUser`, `getSessionUser`, `getAccountMode`.
- Produces:
  - `runUserAction(fn: (user: SessionUser) => Promise<string>): Promise<ActionResult>` in `src/lib/user-action.ts` (revalidates the app layout, hides unexpected errors)
  - User actions (`"use server"`, each `(fd: FormData) => Promise<ActionResult>`): `requestDepositAction` (fields `method, symbol, network, provider, country, amount, proof` (file), `idempotencyKey`), `requestWithdrawalAction` (fields `method, symbol, network, address, bankDetails, amount, idempotencyKey`)
  - Admin actions: `confirmDepositAction` (`transferId, receivedAmount`), `declineDepositAction` (`transferId, reason`), `approveWithdrawalAction` (`transferId`), `declineWithdrawalAction` (`transferId, reason`), `saveBankDetailAction` (`country, recipientName, recipientAddress, accountNumber, routingNumber, bankName, enabled`)
  - `GET /api/transfers/[id]/proof`: 401 without a session, 404 for a missing or forbidden proof, otherwise the bytes with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`
  - `ActionForm` gains an optional `disabled?: boolean` prop

- [ ] **Step 1: Write the failing tests**

Create `src/lib/user-action.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock("@/lib/session", () => ({ requireUser: async () => ({ id: "user-1" }) }));

import { ValidationError } from "@/lib/ledger/errors";
import { runUserAction } from "@/lib/user-action";

beforeEach(() => {
  revalidatePath.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runUserAction", () => {
  it("passes the signed-in user to the action and refreshes the app layout", async () => {
    const seen: string[] = [];
    await expect(runUserAction(async (user) => { seen.push(user.id); return "Done"; })).resolves.toEqual({ ok: true, message: "Done" });
    expect(seen).toEqual(["user-1"]);
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("still reports success when the cache refresh fails after the change committed", async () => {
    revalidatePath.mockImplementation(() => { throw new Error("cache down"); });
    await expect(runUserAction(async () => "Done")).resolves.toEqual({ ok: true, message: "Done" });
  });

  it("shows known errors and hides unexpected ones", async () => {
    await expect(runUserAction(async () => { throw new ValidationError("The minimum deposit is $10.00"); })).resolves.toEqual({ ok: false, error: "The minimum deposit is $10.00" });
    const unknown = await runUserAction(async () => { throw new Error("connect ECONNREFUSED 10.0.0.1"); });
    expect(unknown).toEqual({ ok: false, error: "Something went wrong. Please try again." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
```

Create `src/app/api/transfers/proof-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const getSessionUser = vi.fn();
const readProof = vi.fn();
vi.mock("@/lib/session", () => ({ getSessionUser: () => getSessionUser() }));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/transfers/queue", () => ({ readProof: (...args: unknown[]) => readProof(...args) }));

import { GET } from "@/app/api/transfers/[id]/proof/route";
import { NotFoundError } from "@/lib/ledger/errors";

const call = (id = "t1") => GET(new Request("http://localhost/api/transfers/t1/proof"), { params: Promise.resolve({ id }) });

beforeEach(() => {
  getSessionUser.mockReset();
  readProof.mockReset();
});

describe("GET /api/transfers/[id]/proof", () => {
  it("needs a signed-in, non-suspended user", async () => {
    getSessionUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: new Date() });
    expect((await call()).status).toBe(401);
    expect(readProof).not.toHaveBeenCalled();
  });

  it("answers 404 when the proof is missing or not the viewer's", async () => {
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    readProof.mockRejectedValue(new NotFoundError("Unknown transfer"));
    expect((await call()).status).toBe(404);
  });

  it("returns the bytes with headers that stop the browser guessing or caching", async () => {
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    readProof.mockResolvedValue({ name: "slip.png", contentType: "image/png", size: 3, data: new Uint8Array([1, 2, 3]) });
    const response = await call();
    expect(response.status).toBe(200);
    expect(readProof).toHaveBeenCalledWith(expect.anything(), "u", "t1");
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toBe('inline; filename="slip.png"');
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([1, 2, 3]);
  });

  it("does not hide unexpected errors as 404", async () => {
    getSessionUser.mockResolvedValue({ id: "u", suspendedAt: null });
    readProof.mockRejectedValue(new Error("db down"));
    await expect(call()).rejects.toThrow("db down");
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm test src/lib/user-action.test.ts src/app/api/transfers/proof-route.test.ts`
Expected: FAIL, "Failed to resolve import" for `@/lib/user-action` and the route.

- [ ] **Step 3: Write `runUserAction` and the route**

Create `src/lib/user-action.ts`:

```ts
import { revalidatePath } from "next/cache";
import { toActionError, type ActionResult } from "@/lib/admin/action";
import { requireUser, type SessionUser } from "@/lib/session";

/**
 * The user-side twin of runAdminAction. The user comes from the session, never from the form. Known errors become a message
 * for the form; anything else is logged and shown generically. The form keeps its idempotency key after a failure, so a retry is safe.
 */
export async function runUserAction(fn: (user: SessionUser) => Promise<string>): Promise<ActionResult> {
  const user = await requireUser();
  let message: string;
  try {
    message = await fn(user);
  } catch (error) {
    const friendly = toActionError(error);
    if (friendly) return { ok: false, error: friendly };
    console.error("[transfers] action failed", error);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
  try {
    revalidatePath("/", "layout");
  } catch (error) {
    console.error("[transfers] could not refresh the cache", error);
  }
  return { ok: true, message };
}
```

Create `src/app/api/transfers/[id]/proof/route.ts`:

```ts
import { prisma } from "@/lib/db";
import { NotFoundError } from "@/lib/ledger/errors";
import { getSessionUser } from "@/lib/session";
import { readProof } from "@/lib/transfers/queue";

/** A payment proof, for its owner or an admin. The type was verified from the file's bytes when it was uploaded. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user || user.suspendedAt) return new Response("Sign in required", { status: 401 });
  const { id } = await params;
  try {
    const proof = await readProof(prisma, user.id, id);
    return new Response(proof.data, {
      headers: {
        "Content-Type": proof.contentType,
        "Content-Length": String(proof.size),
        "Content-Disposition": `inline; filename="${proof.name}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof NotFoundError) return new Response("Not found", { status: 404 });
    throw error;
  }
}
```

- [ ] **Step 4: Run them to verify they pass**

Run: `pnpm test src/lib/user-action.test.ts src/app/api/transfers/proof-route.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Write the server actions**

Create `src/actions/transfers.ts`:

```ts
"use server";

import { keyOf, text } from "@/lib/admin/form";
import { prisma } from "@/lib/db";
import { ValidationError } from "@/lib/ledger/errors";
import { getAccountMode } from "@/lib/mode-server";
import { MAX_PROOF_BYTES, type ProofInput } from "@/lib/transfers/proof";
import { requestDeposit, requestWithdrawal } from "@/lib/transfers/request";
import { runUserAction } from "@/lib/user-action";

/** Checks the size before reading the file, so an oversize upload is never pulled into memory. */
async function proofFrom(fd: FormData): Promise<ProofInput | null> {
  const file = fd.get("proof");
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > MAX_PROOF_BYTES) throw new ValidationError("The file is too large (maximum 5 MB)");
  return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}

const optional = (fd: FormData, key: string) => text(fd, key).trim() || undefined;

export async function requestDepositAction(fd: FormData) {
  return runUserAction(async (user) => {
    const { replayed } = await requestDeposit(prisma, {
      userId: user.id,
      mode: await getAccountMode(),
      method: text(fd, "method"),
      symbol: optional(fd, "symbol"),
      network: optional(fd, "network"),
      provider: optional(fd, "provider"),
      country: optional(fd, "country"),
      amount: text(fd, "amount").trim(),
      proof: await proofFrom(fd),
      idempotencyKey: keyOf(fd) ?? "",
    });
    return replayed ? "This deposit was already submitted." : "Deposit submitted. We will notify you when it is confirmed.";
  });
}

export async function requestWithdrawalAction(fd: FormData) {
  return runUserAction(async (user) => {
    const { replayed } = await requestWithdrawal(prisma, {
      userId: user.id,
      mode: await getAccountMode(),
      method: text(fd, "method"),
      symbol: text(fd, "symbol").trim().toUpperCase(),
      network: optional(fd, "network"),
      address: optional(fd, "address"),
      bankDetails: optional(fd, "bankDetails"),
      amount: text(fd, "amount").trim(),
      idempotencyKey: keyOf(fd) ?? "",
    });
    return replayed ? "This withdrawal was already requested." : "Withdrawal requested. The funds are locked until it is reviewed.";
  });
}
```

Create `src/actions/admin/transfers.ts`:

```ts
"use server";

import { text } from "@/lib/admin/form";
import { runAdminAction } from "@/lib/admin/run-action";
import { prisma } from "@/lib/db";
import { saveBankDetail } from "@/lib/transfers/bank-details";
import { approveWithdrawal, confirmDeposit, declineDeposit, declineWithdrawal } from "@/lib/transfers/decide";

export async function confirmDepositAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await confirmDeposit(prisma, { actorId: admin.id, transferId: text(fd, "transferId"), receivedAmount: text(fd, "receivedAmount").trim() });
    return `Deposit ${reference} confirmed`;
  });
}

export async function declineDepositAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await declineDeposit(prisma, { actorId: admin.id, transferId: text(fd, "transferId"), reason: text(fd, "reason") });
    return `Deposit ${reference} declined`;
  });
}

export async function approveWithdrawalAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await approveWithdrawal(prisma, { actorId: admin.id, transferId: text(fd, "transferId") });
    return `Withdrawal ${reference} approved`;
  });
}

export async function declineWithdrawalAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    const { reference } = await declineWithdrawal(prisma, { actorId: admin.id, transferId: text(fd, "transferId"), reason: text(fd, "reason") });
    return `Withdrawal ${reference} declined`;
  });
}

export async function saveBankDetailAction(fd: FormData) {
  return runAdminAction(async (admin) => {
    await saveBankDetail(prisma, {
      actorId: admin.id,
      country: text(fd, "country"),
      recipientName: text(fd, "recipientName"),
      recipientAddress: text(fd, "recipientAddress"),
      accountNumber: text(fd, "accountNumber"),
      routingNumber: text(fd, "routingNumber"),
      bankName: text(fd, "bankName"),
      enabled: text(fd, "enabled") === "on",
    });
    return "Bank details saved";
  });
}
```

- [ ] **Step 6: Raise the Server Action body limit and let `ActionForm` be disabled**

In `next.config.ts` change the experimental line to:

```ts
  experimental: { authInterrupts: true, serverActions: { bodySizeLimit: "6mb" } },
```

In `src/components/manage/action-form.tsx` add `disabled?: boolean;` to `ActionFormProps`, add `disabled = false` to the destructured parameters, and change the button's `disabled={pending}` to `disabled={pending || disabled}`.

- [ ] **Step 7: Verify, then commit**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: all green (the new actions are exercised end to end by the e2e test in Task 17; their domain functions are covered by Tasks 6 to 9).

```bash
git add src/lib/user-action.ts src/lib/user-action.test.ts src/actions src/app/api next.config.ts src/components/manage/action-form.tsx
git commit -m "feat: transfer server actions, the proof route and a 6 MB upload limit

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---


---

### Task 11: Shared dialog pieces (copy gate, stepper, copy fields, printable bank details)

**Files:**
- Create: `src/lib/transfers/copy-gate.ts`, `src/lib/transfers/bank-print.ts`
- Create: `src/components/transfers/stepper.tsx`, `src/components/transfers/dialog-top.tsx`, `src/components/transfers/copy-field.tsx`
- Modify: `src/components/manage/action-form.tsx` (an `onSuccess` callback)
- Test: `src/lib/transfers/copy-gate.test.ts`, `src/lib/transfers/bank-print.test.ts`

**Interfaces:**
- Produces:
  - `type CopyGate = { copiedFor: string | null }`, `LOCKED: CopyGate`, `markCopied(key: string | null): CopyGate`, `isUnlocked(gate: CopyGate, key: string | null): boolean`, `copyText(text: string): Promise<boolean>`
  - `escapeHtml(value: string): string`, `bankDetailsHtml(bank: BankOption, brandName: string): string`, `openPrintable(html: string): boolean`
  - `<Stepper steps={{ title: string; state: "done" | "active" | "todo"; children?: ReactNode }[]} />`
  - `<DialogTop title={string} onBack?={() => void} />`
  - `<CopyField label={string} value={string} onCopied={() => void} />` (a block with a copy button), `<CopyRow label value onCopied />` (a label, value and copy icon on one row)
  - `ActionForm` prop `onSuccess?: (message: string) => void`, called after a successful action

- [ ] **Step 1: Write the failing tests**

Create `src/lib/transfers/copy-gate.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { LOCKED, copyText, isUnlocked, markCopied } from "@/lib/transfers/copy-gate";

describe("copy gate", () => {
  it("starts locked and unlocks only for the selection that was copied", () => {
    expect(isUnlocked(LOCKED, "ETH:ERC20")).toBe(false);
    const gate = markCopied("ETH:ERC20");
    expect(isUnlocked(gate, "ETH:ERC20")).toBe(true);
  });

  it("locks again when the token, network, country or provider changes", () => {
    const gate = markCopied("CRYPTO:USDT:ERC20:");
    expect(isUnlocked(gate, "CRYPTO:USDT:TRC20:")).toBe(false);
    expect(isUnlocked(gate, "BUY_CRYPTO:USDT:ERC20:PAYBIS")).toBe(false);
    expect(isUnlocked(gate, "CRYPTO:USDT:ERC20:")).toBe(true);
  });

  it("never unlocks without a selection", () => {
    expect(isUnlocked(markCopied(null), null)).toBe(false);
    expect(isUnlocked(markCopied("x"), null)).toBe(false);
  });

  it("reports a failed copy instead of throwing when the clipboard is unavailable", async () => {
    expect(await copyText("0xabc")).toBe(false);
  });
});
```

Create `src/lib/transfers/bank-print.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { bankDetailsHtml, escapeHtml } from "@/lib/transfers/bank-print";

const bank = {
  country: "DE", countryName: "Germany", recipientName: "Primestone <b>GmbH</b>", recipientAddress: "Hauptstrasse 1 & Co",
  accountNumber: "DE00 1234", routingNumber: "BIC \"TEST\"", bankName: "Test Bank",
};

describe("escapeHtml", () => {
  it("escapes the five HTML metacharacters", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

describe("bankDetailsHtml", () => {
  it("contains every detail with the country, and never lets a value inject markup", () => {
    const html = bankDetailsHtml(bank, "Primestone Capitals");
    for (const label of ["Recipient name", "Recipient address", "Account number", "Routing number", "Bank name"]) expect(html).toContain(label);
    expect(html).toContain("Germany");
    expect(html).toContain("Primestone &lt;b&gt;GmbH&lt;/b&gt;");
    expect(html).toContain("Hauptstrasse 1 &amp; Co");
    expect(html).not.toContain("<b>GmbH</b>");
    expect(html).toContain("<title>Primestone Capitals bank transfer details</title>");
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm test src/lib/transfers/copy-gate.test.ts src/lib/transfers/bank-print.test.ts`
Expected: FAIL, "Failed to resolve import".

- [ ] **Step 3: Write the logic modules**

Create `src/lib/transfers/copy-gate.ts`:

```ts
/**
 * The deposit dialog's Continue stays disabled until the user has copied where to send the money. This is a usability step,
 * not a security control: the server never relies on it. A gate remembers WHICH selection was copied, so changing the token,
 * network, country or provider locks it again without any reset code.
 */
export type CopyGate = { copiedFor: string | null };

export const LOCKED: CopyGate = { copiedFor: null };
export const markCopied = (key: string | null): CopyGate => ({ copiedFor: key });
export const isUnlocked = (gate: CopyGate, key: string | null): boolean => key !== null && gate.copiedFor === key;

/** Resolves false (never throws) when the browser has no clipboard access. The caller still counts the click and asks the user to copy by hand. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
```

Create `src/lib/transfers/bank-print.ts`:

```ts
import type { BankOption } from "@/lib/transfers/bank-details";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => ENTITIES[char]);

/** A print-ready page of the bank details. The user saves it as a PDF from the browser's print dialog. */
export function bankDetailsHtml(bank: BankOption, brandName: string): string {
  const rows: [string, string][] = [
    ["Recipient name", bank.recipientName],
    ["Recipient address", bank.recipientAddress],
    ["Account number", bank.accountNumber],
    ["Routing number", bank.routingNumber],
    ["Bank name", bank.bankName],
  ];
  const body = rows.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(brandName)} bank transfer details</title>
<style>body{font-family:system-ui,sans-serif;margin:48px;color:#111}h1{font-size:20px}th{text-align:left;padding:8px 24px 8px 0;color:#555;font-weight:500}td{padding:8px 0;font-weight:600}</style>
</head><body><h1>${escapeHtml(brandName)}: bank transfer details (${escapeHtml(bank.countryName)})</h1><table>${body}</table></body></html>`;
}

/** Opens the page in a new window and prints it. False when the browser blocked the window. */
export function openPrintable(html: string): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.write(html);
  win.document.close();
  win.focus();
  win.print();
  return true;
}
```

- [ ] **Step 4: Run them to verify they pass**

Run: `pnpm test src/lib/transfers/copy-gate.test.ts src/lib/transfers/bank-print.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Write the components**

Create `src/components/transfers/stepper.tsx`:

```tsx
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export type StepItem = { title: string; state: "done" | "active" | "todo"; children?: React.ReactNode };

/** The numbered, connected steps of the reference dialogs. */
export function Stepper({ steps }: { steps: StepItem[] }) {
  return (
    <ol>
      {steps.map((step, index) => (
        <li key={step.title} className="relative flex gap-3 pb-5 last:pb-0" aria-current={step.state === "active" ? "step" : undefined}>
          {index < steps.length - 1 && (
            <span aria-hidden className={cn("absolute bottom-0 left-3 top-6 w-0.5 -translate-x-1/2", step.state === "done" ? "bg-primary" : "bg-border")} />
          )}
          <span
            className={cn(
              "relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
              step.state === "todo" ? "border-primary/60 bg-card text-primary" : "border-primary bg-primary text-primary-foreground",
            )}
          >
            {step.state === "done" ? <Check className="size-3.5" /> : index + 1}
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <p className={cn("text-sm font-semibold", step.state === "todo" && "text-muted-foreground")}>{step.title}</p>
            {step.children}
          </div>
        </li>
      ))}
    </ol>
  );
}
```

Create `src/components/transfers/dialog-top.tsx`:

```tsx
"use client";

import { ChevronLeft } from "lucide-react";
import { DialogTitle } from "@/components/ui/dialog";

export function DialogTop({ title, onBack }: { title: string; onBack?: () => void }) {
  return (
    <div className="flex items-center gap-2">
      {onBack && (
        <button type="button" onClick={onBack} aria-label="Back" className="-ml-1 rounded-md p-1 text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-5" />
        </button>
      )}
      <DialogTitle>{title}</DialogTitle>
    </div>
  );
}
```

Create `src/components/transfers/copy-field.tsx`:

```tsx
"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/transfers/copy-gate";

/** Copies on click and always reports it, even when the browser blocks the clipboard (the user is then asked to copy by hand). */
function useCopy(value: string, onCopied: () => void) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    const ok = await copyText(value);
    setState(ok ? "copied" : "failed");
    onCopied();
  };
  return { state, copy };
}

const FAILED = "Could not copy automatically. Select the text and copy it.";

export function CopyField({ label, value, onCopied }: { label: string; value: string; onCopied: () => void }) {
  const { state, copy } = useCopy(value, onCopied);
  return (
    <div>
      <div className="flex items-center gap-2 rounded-xl bg-secondary/60 p-3">
        <p className="min-w-0 flex-1 break-all font-mono text-sm" data-testid="copy-value">{value}</p>
        <Button type="button" variant="secondary" size="icon" aria-label={`Copy ${label}`} onClick={copy}>
          {state === "copied" ? <Check className="size-4" /> : <Copy className="size-4" />}
        </Button>
      </div>
      {state === "failed" && <p role="status" className="mt-1 text-xs text-muted-foreground">{FAILED}</p>}
    </div>
  );
}

export function CopyRow({ label, value, onCopied }: { label: string; value: string; onCopied: () => void }) {
  const { state, copy } = useCopy(value, onCopied);
  return (
    <div className="flex items-center gap-3 py-1.5 text-sm">
      <span className="w-36 shrink-0 text-muted-foreground">{label}:</span>
      <span className="min-w-0 flex-1 break-all text-right font-semibold">{value}</span>
      <button type="button" onClick={copy} aria-label={`Copy ${label}`} className="shrink-0 rounded-md p-1 text-primary hover:bg-secondary">
        {state === "copied" ? <Check className="size-4" /> : <Copy className="size-4" />}
      </button>
      {state === "failed" && <span role="status" className="sr-only">{FAILED}</span>}
    </div>
  );
}
```

In `src/components/manage/action-form.tsx` add `onSuccess?: (message: string) => void;` to `ActionFormProps`, add `onSuccess` to the destructured parameters, and inside the success branch (after `router.refresh();`) add `onSuccess?.(outcome.message);`.

- [ ] **Step 6: Verify and commit**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: all green.

```bash
git add src/lib/transfers/copy-gate.ts src/lib/transfers/copy-gate.test.ts src/lib/transfers/bank-print.ts src/lib/transfers/bank-print.test.ts src/components/transfers src/components/manage/action-form.tsx
git commit -m "feat: copy gate, stepper, copy fields and printable bank details

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 12: The Deposit page and dialog

**Files:**
- Create: `src/components/transfers/transfer-table.tsx`, `src/components/transfers/transfer-filters.tsx`, `src/components/transfers/deposit-dialog.tsx`, `src/components/transfers/deposit-launcher.tsx`, `src/components/pages/deposit-view.tsx`
- Modify: `src/app/(app)/deposit/page.tsx`

**Interfaces:**
- Consumes: Tasks 5, 10, 11.
- Produces:
  - `<TransferTable rows={TransferRow[]} kind={"DEPOSIT" | "WITHDRAWAL"} filtered={boolean} />` (server component)
  - `<TransferFilters q={string} status={string} placeholder={string} />` (client; navigates with `?q=&status=`)
  - `type DepositStart = { symbol: string; kind: "CRYPTO" | "FIAT" }`
  - `<DepositDialog open onOpenChange choices={DepositChoices} start?={DepositStart | null} />` (client, controlled; its content unmounts when closed so every open starts fresh)
  - `<DepositLauncher choices={DepositChoices} disabledReason?={string} />` (client: the "Deposit now" button plus the dialog)
  - `<DepositView subject={Subject} mode={AccountMode} filters={{ q?: string; status?: string }} readOnly?={boolean} />` (server; `readOnly` hides the launcher and loads no choices)

- [ ] **Step 1: Write the table and filters**

Create `src/components/transfers/transfer-table.tsx`:

```tsx
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import { METHOD_LABEL, PROVIDERS, STATUS_LABEL, isProvider } from "@/lib/transfers/labels";
import type { TransferRow } from "@/lib/transfers/queries";
import { cn } from "@/lib/utils";

const STATUS_STYLE = { PENDING: "text-amber-400", COMPLETED: "text-emerald-400", DECLINED: "text-destructive" } as const;
const th = "px-4 py-3 font-medium";

function methodLabel(row: TransferRow): string {
  const base = METHOD_LABEL[row.method];
  return row.provider && isProvider(row.provider) ? `${base} (${PROVIDERS[row.provider].label})` : base;
}

export function TransferTable({ rows, kind, filtered }: { rows: TransferRow[]; kind: "DEPOSIT" | "WITHDRAWAL"; filtered: boolean }) {
  const noun = kind === "DEPOSIT" ? "deposits" : "withdrawals";
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm" data-testid={`${noun}-table`}>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className={th}>Date</th>
            <th className={th}>Reference</th>
            <th className={th}>Method</th>
            <th className={th}>Type</th>
            <th className={`${th} text-right`}>Amount</th>
            <th className={`${th} text-right`}>Total (USD)</th>
            <th className={th}>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-border" data-testid={`transfer-${row.reference}`}>
              <td className="px-4 py-3 text-muted-foreground">{formatDateTime(row.createdAt)}</td>
              <td className="px-4 py-3 font-mono text-xs">{row.reference}</td>
              <td className="px-4 py-3">{methodLabel(row)}</td>
              <td className="px-4 py-3">{row.assetKind === "FIAT" ? "Fiat" : "Crypto"}</td>
              <td className="px-4 py-3 text-right tabular-nums">{row.amount} {row.symbol}</td>
              <td className="px-4 py-3 text-right tabular-nums">{formatUsd(row.usdValue)}</td>
              <td className="px-4 py-3">
                <span className={cn("font-medium", STATUS_STYLE[row.status])}>{STATUS_LABEL[row.status]}</span>
                {row.status === "DECLINED" && row.declineReason && <p className="mt-0.5 max-w-xs text-xs text-muted-foreground">{row.declineReason}</p>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && (
        <p className="px-4 py-10 text-sm text-muted-foreground">
          {filtered ? `No ${noun} match your search.` : `You have not made any ${noun} yet.`}
        </p>
      )}
    </div>
  );
}
```

Create `src/components/transfers/transfer-filters.tsx`:

```tsx
"use client";

import { Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";

export function TransferFilters({ q, status, placeholder }: { q: string; status: string; placeholder: string }) {
  const router = useRouter();
  const pathname = usePathname();

  function apply(form: HTMLFormElement) {
    const data = new FormData(form);
    const params = new URLSearchParams();
    const query = String(data.get("q") ?? "").trim();
    const chosen = String(data.get("status") ?? "");
    if (query) params.set("q", query);
    if (chosen) params.set("status", chosen);
    router.replace(params.size > 0 ? `${pathname}?${params}` : pathname);
  }

  return (
    <form role="search" onSubmit={(event) => { event.preventDefault(); apply(event.currentTarget); }} className="flex gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input name="q" defaultValue={q} placeholder={placeholder} aria-label={placeholder} className="h-11 w-56 bg-background pl-9" />
      </div>
      <select
        name="status"
        aria-label="Status"
        defaultValue={status}
        onChange={(event) => apply(event.currentTarget.form as HTMLFormElement)}
        className="h-11 rounded-lg border border-input bg-background px-3 text-sm outline-none"
      >
        <option value="">All</option>
        <option value="PENDING">Pending</option>
        <option value="COMPLETED">Completed</option>
        <option value="DECLINED">Declined</option>
      </select>
    </form>
  );
}
```

- [ ] **Step 2: Write the deposit dialog**

Create `src/components/transfers/deposit-dialog.tsx`:

```tsx
"use client";

import { Download, Upload } from "lucide-react";
import { useState } from "react";
import { requestDepositAction } from "@/actions/transfers";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { CopyField, CopyRow } from "@/components/transfers/copy-field";
import { DialogTop } from "@/components/transfers/dialog-top";
import { Stepper, type StepItem } from "@/components/transfers/stepper";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { brand } from "@/config/brand";
import { formatUsd } from "@/lib/admin/format";
import { bankDetailsHtml, openPrintable } from "@/lib/transfers/bank-print";
import { LOCKED, isUnlocked, markCopied, type CopyGate } from "@/lib/transfers/copy-gate";
import { LIMITS, METHOD_LABEL, PROVIDERS, buyStepsFor, type ProviderCode } from "@/lib/transfers/labels";
import type { DepositChoices } from "@/lib/transfers/queries";
import { cn } from "@/lib/utils";

type Method = "CRYPTO" | "BANK" | "BUY_CRYPTO";
type Step = "method" | "options" | "confirm" | "done";
export type DepositStart = { symbol: string; kind: "CRYPTO" | "FIAT" };

type Props = { open: boolean; onOpenChange: (open: boolean) => void; choices: DepositChoices; start?: DepositStart | null };

export function DepositDialog({ open, onOpenChange, choices, start }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="deposit-dialog">
        <DepositFlow choices={choices} start={start ?? null} />
      </DialogContent>
    </Dialog>
  );
}

const onlyNetwork = (choices: DepositChoices, symbol: string): string => {
  const networks = choices.crypto.filter((c) => c.symbol === symbol);
  return networks.length === 1 ? networks[0].network : "";
};

function DepositFlow({ choices, start }: { choices: DepositChoices; start: DepositStart | null }) {
  const startMethod: Method | null = start ? (start.kind === "FIAT" ? "BANK" : "CRYPTO") : null;
  const startSymbol = start?.kind === "CRYPTO" && choices.crypto.some((c) => c.symbol === start.symbol) ? start.symbol : "";
  const [step, setStep] = useState<Step>(startMethod ? "options" : "method");
  const [method, setMethod] = useState<Method>(startMethod ?? "CRYPTO");
  const [provider, setProvider] = useState<ProviderCode | "">("");
  const [symbol, setSymbol] = useState(startSymbol);
  const [network, setNetwork] = useState(() => onlyNetwork(choices, startSymbol));
  const [country, setCountry] = useState("");
  const [gate, setGate] = useState<CopyGate>(LOCKED);
  const [amount, setAmount] = useState("");
  const [fileName, setFileName] = useState("");
  const [doneMessage, setDoneMessage] = useState("");

  const symbols = [...new Map(choices.crypto.map((c) => [c.symbol, c])).values()];
  const networks = choices.crypto.filter((c) => c.symbol === symbol);
  const choice = choices.crypto.find((c) => c.symbol === symbol && c.network === network);
  const bank = choices.banks.find((b) => b.country === country);
  const gateKey =
    method === "BANK" ? (bank ? `BANK:${country}` : null)
    : choice && (method === "CRYPTO" || provider) ? `${method}:${symbol}:${network}:${provider}` : null;
  const unlocked = isUnlocked(gate, gateKey);
  const markCopy = () => setGate(markCopied(gateKey));

  const pickSymbol = (value: string) => {
    setSymbol(value);
    setNetwork(onlyNetwork(choices, value));
  };

  if (step === "done") {
    return (
      <>
        <DialogTop title="Deposit submitted" />
        <DialogDescription>An administrator will review your payment.</DialogDescription>
        <p role="status" className="mt-4 rounded-xl bg-secondary/60 p-4 text-sm">{doneMessage}</p>
        <DialogClose asChild><Button className="mt-6 h-11 w-full">Done</Button></DialogClose>
      </>
    );
  }

  if (step === "method") {
    return (
      <>
        <DialogTop title="Make a deposit" />
        <DialogDescription>To make a deposit, choose your preferred method, and click on the continue button.</DialogDescription>
        <fieldset className="mt-4 space-y-2">
          <legend className="mb-2 text-xs font-medium text-muted-foreground">Payment options</legend>
          {(["CRYPTO", "BANK", "BUY_CRYPTO"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={method === m}
              onClick={() => setMethod(m)}
              className={cn("h-12 w-full rounded-xl border px-4 text-left text-sm", method === m ? "border-primary bg-secondary font-medium" : "border-transparent bg-secondary/50 text-muted-foreground")}
            >
              {METHOD_LABEL[m]}
            </button>
          ))}
        </fieldset>
        <Button className="mt-6 h-11 w-full" onClick={() => setStep("options")}>Continue</Button>
      </>
    );
  }

  if (step === "confirm") {
    const unit = method === "BANK" ? "USD" : symbol;
    const price = method === "BANK" ? "1" : (choice?.priceUsd ?? "0");
    const value = Number(amount) > 0 ? Number(amount) * Number(price) : 0;
    const ready = Number(amount) > 0 && fileName !== "";
    return (
      <>
        <DialogTop title="Confirmation" onBack={() => setStep("options")} />
        <DialogDescription>Enter the amount you sent and upload your payment proof.</DialogDescription>
        <ActionForm
          action={requestDepositAction}
          submitLabel="I have made this deposit"
          disabled={!ready}
          resetOnSuccess={false}
          onSuccess={(message) => { setDoneMessage(message); setStep("done"); }}
          className="mt-4"
          testId="deposit-form"
        >
          <input type="hidden" name="method" value={method} />
          {method !== "BANK" && <input type="hidden" name="symbol" value={symbol} />}
          {method !== "BANK" && <input type="hidden" name="network" value={network} />}
          {method === "BUY_CRYPTO" && <input type="hidden" name="provider" value={provider} />}
          {method === "BANK" && <input type="hidden" name="country" value={country} />}
          <TextField
            label="Amount"
            name="amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            endAdornment={<span className="text-sm font-semibold">{unit}</span>}
            className="pr-16"
            required
          />
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Current {unit} balance</dt><dd className="font-medium tabular-nums">{choices.balances[unit] ?? "0"} {unit}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Minimum deposit</dt><dd className="font-medium">{formatUsd(LIMITS.minDepositUsd)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Maximum deposit</dt><dd className="font-medium">{formatUsd(LIMITS.maxDepositUsd)}</dd></div>
          </dl>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Payment proof</p>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-secondary/60 p-4 text-sm font-medium text-primary focus-within:ring-3 focus-within:ring-ring/50">
              <Upload className="size-4 shrink-0" />
              <span className="min-w-0 truncate">{fileName || "Click here to upload payment proof"}</span>
              <input
                type="file"
                name="proof"
                accept="image/png,image/jpeg,image/webp,application/pdf"
                aria-label="Payment proof"
                className="sr-only"
                onChange={(event) => setFileName(event.target.files?.[0]?.name ?? "")}
              />
            </label>
            <p className="text-xs text-muted-foreground">PNG, JPEG, WebP or PDF, up to 5 MB.</p>
          </div>
          <div className="flex justify-between border-t border-border pt-4 text-sm">
            <span className="text-muted-foreground">Total deposit value</span>
            <span className="font-semibold tabular-nums" data-testid="deposit-total">{formatUsd(String(value))}</span>
          </div>
        </ActionForm>
      </>
    );
  }

  // step === "options"
  const noOptions =
    method === "BANK" ? choices.banks.length === 0 : choices.crypto.length === 0;
  const tokenSelect = (
    <SelectField label="Token" value={symbol} onChange={(event) => pickSymbol(event.target.value)}>
      <option value="">Select token</option>
      {symbols.map((s) => <option key={s.symbol} value={s.symbol}>{s.name} ({s.symbol})</option>)}
    </SelectField>
  );
  const networkSelect = (
    <SelectField label="Network" value={network} disabled={!symbol} onChange={(event) => setNetwork(event.target.value)}>
      <option value="">{symbol ? "Select network" : "Select token to deposit"}</option>
      {networks.map((n) => <option key={n.network} value={n.network}>{n.networkLabel}</option>)}
    </SelectField>
  );
  const confirmHint = <p className="text-sm text-muted-foreground">Click on the &lsquo;continue&rsquo; button at the bottom to proceed to deposit confirmation</p>;

  let steps: StepItem[];
  if (method === "BANK") {
    steps = [
      {
        title: "Select a country",
        state: country ? ("done" as const) : ("active" as const),
        children: (
          <SelectField label="Country" value={country} onChange={(event) => setCountry(event.target.value)}>
            <option value="">Select a country</option>
            {choices.banks.map((b) => <option key={b.country} value={b.country}>{b.countryName}</option>)}
          </SelectField>
        ),
      },
      {
        title: "Bank details",
        state: unlocked ? ("done" as const) : bank ? ("active" as const) : ("todo" as const),
        children: bank && (
          <div className="rounded-xl bg-secondary/60 p-3" onCopy={markCopy}>
            <div className="mb-1 flex items-center justify-between">
              <span className="border-l-2 border-primary pl-2 text-sm font-semibold">Bank transfer</span>
              <button
                type="button"
                onClick={() => { openPrintable(bankDetailsHtml(bank, brand.name)); markCopy(); }}
                className="flex items-center gap-1 text-xs font-medium text-primary"
              >
                Download as PDF <Download className="size-3.5" />
              </button>
            </div>
            <CopyRow label="Recipient name" value={bank.recipientName} onCopied={markCopy} />
            <CopyRow label="Recipient address" value={bank.recipientAddress} onCopied={markCopy} />
            <CopyRow label="Account number" value={bank.accountNumber} onCopied={markCopy} />
            <CopyRow label="Routing number" value={bank.routingNumber} onCopied={markCopy} />
            <CopyRow label="Bank name" value={bank.bankName} onCopied={markCopy} />
          </div>
        ),
      },
      { title: "Deposit confirmation", state: "todo" as const, children: confirmHint },
    ];
  } else if (method === "BUY_CRYPTO") {
    steps = [
      {
        title: "Select funding method",
        state: provider ? ("done" as const) : ("active" as const),
        children: (
          <div className="flex gap-2">
            {(Object.keys(PROVIDERS) as ProviderCode[]).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={provider === p}
                onClick={() => setProvider(p)}
                className={cn("h-11 flex-1 rounded-xl border text-sm font-medium", provider === p ? "border-primary bg-secondary" : "border-transparent bg-secondary/50 text-muted-foreground")}
              >
                {PROVIDERS[p].label}
              </button>
            ))}
          </div>
        ),
      },
      { title: "Select token to buy", state: symbol ? ("done" as const) : provider ? ("active" as const) : ("todo" as const), children: tokenSelect },
      { title: "Select network", state: network ? ("done" as const) : symbol ? ("active" as const) : ("todo" as const), children: networkSelect },
      {
        title: choice ? `Copy the ${symbol} deposit address` : "Copy the deposit address",
        state: unlocked ? ("done" as const) : choice && provider ? ("active" as const) : ("todo" as const),
        children: choice && provider && (
          <div className="space-y-3" onCopy={markCopy}>
            <CopyField label={`${symbol} deposit address`} value={choice.address} onCopied={markCopy} />
            <ol className="space-y-1.5 text-sm">
              {buyStepsFor(provider).map((text, index) => (
                <li key={text} className="flex gap-2 rounded-lg bg-secondary/50 px-3 py-2"><span className="text-muted-foreground">{index + 1}</span>{text}</li>
              ))}
            </ol>
          </div>
        ),
      },
      { title: "Deposit confirmation", state: "todo" as const, children: confirmHint },
    ];
  } else {
    steps = [
      { title: "Select token to deposit", state: symbol ? ("done" as const) : ("active" as const), children: tokenSelect },
      { title: "Select network", state: network ? ("done" as const) : symbol ? ("active" as const) : ("todo" as const), children: networkSelect },
      {
        title: "Deposit details",
        state: unlocked ? ("done" as const) : choice ? ("active" as const) : ("todo" as const),
        children: choice && (
          <div className="space-y-2" onCopy={markCopy}>
            <CopyField label={`${symbol} deposit address`} value={choice.address} onCopied={markCopy} />
            <p className="text-xs text-muted-foreground">Send only {symbol} on the {choice.networkLabel} network to this address.</p>
          </div>
        ),
      },
      { title: "Deposit confirmation", state: "todo" as const, children: confirmHint },
    ];
  }

  return (
    <>
      <DialogTop title={method === "BANK" ? "Bank transfer" : method === "BUY_CRYPTO" ? "Buy crypto" : "Crypto deposit"} onBack={() => setStep("method")} />
      <DialogDescription>
        {method === "BANK"
          ? "Select a country, make payment using the details shown, and click on the continue button."
          : "Select your token and network, make payment to the address shown, and click on the continue button."}
      </DialogDescription>
      {noOptions ? (
        <p className="mt-6 rounded-xl bg-secondary/60 p-4 text-sm text-muted-foreground">
          {method === "BANK" ? "Bank transfer is not available yet." : "Deposits for this method are not available yet."}
        </p>
      ) : (
        <div className="mt-4"><Stepper steps={steps} /></div>
      )}
      <Button className="mt-6 h-11 w-full" disabled={!unlocked} onClick={() => setStep("confirm")}>Continue</Button>
    </>
  );
}
```

- [ ] **Step 3: Write the launcher, the view and the page**

Create `src/components/transfers/deposit-launcher.tsx`:

```tsx
"use client";

import { CreditCard } from "lucide-react";
import { useState } from "react";
import { DepositDialog } from "@/components/transfers/deposit-dialog";
import { Button } from "@/components/ui/button";
import type { DepositChoices } from "@/lib/transfers/queries";

export function DepositLauncher({ choices, disabledReason }: { choices: DepositChoices; disabledReason?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={Boolean(disabledReason)} title={disabledReason} className="h-11 gap-2 px-4">
        <CreditCard className="size-4" /> Deposit now
      </Button>
      <DepositDialog open={open} onOpenChange={setOpen} choices={choices} />
    </>
  );
}
```

Create `src/components/pages/deposit-view.tsx`:

```tsx
import type { Subject } from "@/components/pages/notifications-view";
import { DepositLauncher } from "@/components/transfers/deposit-launcher";
import { TransferFilters } from "@/components/transfers/transfer-filters";
import { TransferTable } from "@/components/transfers/transfer-table";
import { prisma } from "@/lib/db";
import type { AccountMode } from "@/lib/mode";
import { getDepositChoices, listTransfers } from "@/lib/transfers/queries";

type Props = { subject: Subject; mode: AccountMode; filters: { q?: string; status?: string }; readOnly?: boolean };

/** The deposit list and, unless read-only, the dialog. Takes the subject, so the admin's "view as user" can reuse it. */
export async function DepositView({ subject, mode, filters, readOnly = false }: Props) {
  const [rows, choices] = await Promise.all([
    listTransfers(prisma, subject.userId, "DEPOSIT", filters),
    readOnly ? Promise.resolve(null) : getDepositChoices(prisma, subject.userId),
  ]);
  const disabledReason = mode !== "REAL" ? "Switch to your real account to make a deposit." : undefined;
  return (
    <section className="space-y-6" data-subject={subject.userId}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-semibold">Deposits</h1>
          {choices && <DepositLauncher choices={choices} disabledReason={disabledReason} />}
        </div>
        <TransferFilters q={filters.q ?? ""} status={filters.status ?? ""} placeholder="Search for deposits" />
      </div>
      {disabledReason && choices && <p role="status" className="text-sm text-muted-foreground">{disabledReason}</p>}
      <TransferTable rows={rows} kind="DEPOSIT" filtered={Boolean(filters.q || filters.status)} />
    </section>
  );
}
```

Replace `src/app/(app)/deposit/page.tsx` with:

```tsx
import type { Metadata } from "next";
import { DepositView } from "@/components/pages/deposit-view";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Deposit" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const { q, status } = await searchParams;
  return <DepositView subject={{ userId: user.id }} mode={await getAccountMode()} filters={{ q, status }} />;
}
```

- [ ] **Step 4: Verify and smoke-test**

Run: `pnpm typecheck && pnpm lint`
Expected: clean. Start the dev server (`pnpm dev`), sign in as the admin, open `/manage/wallets`, save an ETH Erc20 address, switch to the real account in the header, open `/deposit` and walk Crypto: Continue is disabled until the Copy button is pressed; changing the token disables it again. (The full flow is asserted in the e2e test of Task 17.)

- [ ] **Step 5: Commit**

```bash
git add src/components/transfers src/components/pages/deposit-view.tsx "src/app/(app)/deposit/page.tsx"
git commit -m "feat: deposit page with the reference dialog, copy gate and proof upload

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 13: The Withdraw page and dialog

**Files:**
- Create: `src/components/transfers/withdraw-dialog.tsx`, `src/components/transfers/withdraw-launcher.tsx`, `src/components/pages/withdraw-view.tsx`
- Modify: `src/app/(app)/withdraw/page.tsx`

**Interfaces:**
- Consumes: Tasks 5, 10, 11, 12 (`TransferTable`, `TransferFilters`), `getWithdrawChoices`, `WithdrawAsset`.
- Produces:
  - `type WithdrawStart = { symbol: string; kind: "CRYPTO" | "FIAT" }`
  - `<WithdrawDialog open onOpenChange assets={WithdrawAsset[]} start?={WithdrawStart | null} />`
  - `<WithdrawLauncher assets={WithdrawAsset[]} disabledReason?={string} />`
  - `<WithdrawView subject mode filters readOnly? />` (server; keeps the `RestrictionBanner`)

- [ ] **Step 1: Write the dialog**

Create `src/components/transfers/withdraw-dialog.tsx`:

```tsx
"use client";

import { useState } from "react";
import { requestWithdrawalAction } from "@/actions/transfers";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { TextareaField } from "@/components/manage/textarea-field";
import { DialogTop } from "@/components/transfers/dialog-top";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription } from "@/components/ui/dialog";
import { formatUsd } from "@/lib/admin/format";
import { BANK_DETAILS_MIN } from "@/lib/transfers/labels";
import type { WithdrawAsset } from "@/lib/transfers/queries";
import { cn } from "@/lib/utils";

type Method = "CRYPTO" | "BANK";
type Step = "method" | "form" | "done";
export type WithdrawStart = { symbol: string; kind: "CRYPTO" | "FIAT" };

type Props = { open: boolean; onOpenChange: (open: boolean) => void; assets: WithdrawAsset[]; start?: WithdrawStart | null };

export function WithdrawDialog({ open, onOpenChange, assets, start }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="withdraw-dialog">
        <WithdrawFlow assets={assets} start={start ?? null} />
      </DialogContent>
    </Dialog>
  );
}

const onlyNetwork = (asset: WithdrawAsset | undefined): string => (asset && asset.networks.length === 1 ? asset.networks[0].code : "");

function WithdrawFlow({ assets, start }: { assets: WithdrawAsset[]; start: WithdrawStart | null }) {
  const crypto = assets.filter((a) => a.kind === "CRYPTO");
  const fiat = assets.filter((a) => a.kind === "FIAT");
  const startMethod: Method | null = start ? (start.kind === "FIAT" ? "BANK" : "CRYPTO") : null;
  const startAsset = start ? assets.find((a) => a.symbol === start.symbol && a.kind === start.kind) : undefined;

  const [step, setStep] = useState<Step>(startMethod ? "form" : "method");
  const [method, setMethod] = useState<Method>(startMethod ?? "CRYPTO");
  const [symbol, setSymbol] = useState(startAsset?.symbol ?? (startMethod === "BANK" ? (fiat.find((a) => a.symbol === "USD") ?? fiat[0])?.symbol ?? "" : ""));
  const [network, setNetwork] = useState(() => onlyNetwork(startAsset));
  const [address, setAddress] = useState("");
  const [bankDetails, setBankDetails] = useState("");
  const [amount, setAmount] = useState("");
  const [doneMessage, setDoneMessage] = useState("");

  const asset = assets.find((a) => a.symbol === symbol);
  const value = asset && Number(amount) > 0 ? Number(amount) * Number(asset.priceUsd) : 0;

  if (step === "done") {
    return (
      <>
        <DialogTop title="Withdrawal requested" />
        <DialogDescription>An administrator will review your request.</DialogDescription>
        <p role="status" className="mt-4 rounded-xl bg-secondary/60 p-4 text-sm">{doneMessage}</p>
        <DialogClose asChild><Button className="mt-6 h-11 w-full">Done</Button></DialogClose>
      </>
    );
  }

  if (step === "method") {
    return (
      <>
        <DialogTop title="Select withdrawal method" />
        <DialogDescription>To make a withdrawal, choose your preferred method, and click on the continue button.</DialogDescription>
        <fieldset className="mt-4 space-y-2">
          <legend className="mb-2 text-xs font-medium text-muted-foreground">Available methods</legend>
          {([["CRYPTO", "Crypto"], ["BANK", "Bank Transfer"]] as const).map(([m, label]) => (
            <button
              key={m}
              type="button"
              aria-pressed={method === m}
              onClick={() => { setMethod(m); setSymbol(m === "BANK" ? ((fiat.find((a) => a.symbol === "USD") ?? fiat[0])?.symbol ?? "") : ""); setNetwork(""); }}
              className={cn("h-12 w-full rounded-xl border px-4 text-left text-sm", method === m ? "border-primary bg-secondary font-medium" : "border-transparent bg-secondary/50 text-muted-foreground")}
            >
              {label}
            </button>
          ))}
        </fieldset>
        <Button className="mt-6 h-11 w-full" onClick={() => setStep("form")}>Continue</Button>
      </>
    );
  }

  const ready =
    Number(amount) > 0 &&
    (method === "CRYPTO" ? symbol !== "" && network !== "" && address.trim() !== "" : symbol !== "" && bankDetails.trim().length >= BANK_DETAILS_MIN);
  const available = `${asset?.available ?? "0"} ${symbol}`.trim();

  return (
    <>
      <DialogTop title={method === "CRYPTO" ? "Crypto withdrawal" : "Bank withdrawal"} onBack={() => setStep("method")} />
      <DialogDescription>
        {method === "CRYPTO"
          ? "Select your token, enter your address and amount, and click the button below."
          : "Enter your bank details and amount, and click the button below."}
      </DialogDescription>
      <ActionForm
        action={requestWithdrawalAction}
        submitLabel="Request withdrawal"
        disabled={!ready}
        resetOnSuccess={false}
        onSuccess={(message) => { setDoneMessage(message); setStep("done"); }}
        className="mt-4"
        testId="withdraw-form"
      >
        <input type="hidden" name="method" value={method} />
        {method === "CRYPTO" ? (
          <>
            <SelectField
              label="Asset"
              name="symbol"
              value={symbol}
              onChange={(event) => { setSymbol(event.target.value); setNetwork(onlyNetwork(assets.find((a) => a.symbol === event.target.value))); }}
            >
              <option value="">Select asset</option>
              {crypto.map((a) => <option key={a.symbol} value={a.symbol}>{a.name} ({a.symbol})</option>)}
            </SelectField>
            <SelectField label="Network" name="network" value={network} disabled={!asset} onChange={(event) => setNetwork(event.target.value)}>
              <option value="">{asset ? "Select network" : "Select asset first"}</option>
              {asset?.networks.map((n) => <option key={n.code} value={n.code}>{n.label}</option>)}
            </SelectField>
            <TextField label="Address" name="address" autoComplete="off" spellCheck={false} placeholder="Wallet address" value={address} onChange={(event) => setAddress(event.target.value)} required />
            <TextField
              label="Amount"
              name="amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00000000"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              endAdornment={<span className="text-sm font-semibold">{symbol}</span>}
              className="pr-16"
              required
            />
          </>
        ) : (
          <>
            <TextareaField label="Bank details" name="bankDetails" placeholder="Your bank details" rows={5} maxLength={1000} value={bankDetails} onChange={(event) => setBankDetails(event.target.value)} required />
            <div className="grid grid-cols-[1fr_7rem] items-end gap-2">
              <TextField label="Amount" name="amount" inputMode="decimal" autoComplete="off" placeholder="1000" value={amount} onChange={(event) => setAmount(event.target.value)} required />
              <SelectField label="Currency" name="symbol" value={symbol} onChange={(event) => setSymbol(event.target.value)}>
                {fiat.map((a) => <option key={a.symbol} value={a.symbol}>{a.symbol}</option>)}
              </SelectField>
            </div>
          </>
        )}
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Available balance</dt><dd className="font-medium tabular-nums" data-testid="withdraw-available">{available}</dd></div>
          {method === "BANK" && (
            <div className="flex justify-between"><dt className="text-muted-foreground">Total in USD</dt><dd className="font-medium tabular-nums">{formatUsd(String(value))}</dd></div>
          )}
        </dl>
        <div className="flex justify-between border-t border-border pt-4 text-sm">
          <span className="text-muted-foreground">Total withdrawal value</span>
          <span className="font-semibold tabular-nums" data-testid="withdraw-total">{formatUsd(String(value))}</span>
        </div>
      </ActionForm>
    </>
  );
}
```

- [ ] **Step 2: Write the launcher, the view and the page**

Create `src/components/transfers/withdraw-launcher.tsx`:

```tsx
"use client";

import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { WithdrawDialog } from "@/components/transfers/withdraw-dialog";
import { Button } from "@/components/ui/button";
import type { WithdrawAsset } from "@/lib/transfers/queries";

export function WithdrawLauncher({ assets, disabledReason }: { assets: WithdrawAsset[]; disabledReason?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={Boolean(disabledReason)} title={disabledReason} className="h-11 gap-2 px-4">
        <ArrowUpRight className="size-4" /> Withdraw now
      </Button>
      <WithdrawDialog open={open} onOpenChange={setOpen} assets={assets} />
    </>
  );
}
```

Create `src/components/pages/withdraw-view.tsx`:

```tsx
import type { Subject } from "@/components/pages/notifications-view";
import { RestrictionBanner } from "@/components/shell/restriction-banner";
import { TransferFilters } from "@/components/transfers/transfer-filters";
import { TransferTable } from "@/components/transfers/transfer-table";
import { WithdrawLauncher } from "@/components/transfers/withdraw-launcher";
import { prisma } from "@/lib/db";
import type { AccountMode } from "@/lib/mode";
import { getWithdrawChoices, listTransfers } from "@/lib/transfers/queries";

type Props = { subject: Subject; mode: AccountMode; filters: { q?: string; status?: string }; readOnly?: boolean };

export async function WithdrawView({ subject, mode, filters, readOnly = false }: Props) {
  const [rows, assets] = await Promise.all([
    listTransfers(prisma, subject.userId, "WITHDRAWAL", filters),
    readOnly ? Promise.resolve(null) : getWithdrawChoices(prisma, subject.userId),
  ]);
  const disabledReason = mode !== "REAL" ? "Switch to your real account to make a withdrawal." : undefined;
  return (
    <section className="space-y-6" data-subject={subject.userId}>
      <RestrictionBanner userId={subject.userId} kind="WITHDRAWALS_LOCKED" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-semibold">Withdrawals</h1>
          {assets && <WithdrawLauncher assets={assets} disabledReason={disabledReason} />}
        </div>
        <TransferFilters q={filters.q ?? ""} status={filters.status ?? ""} placeholder="Search for withdrawals" />
      </div>
      {disabledReason && assets && <p role="status" className="text-sm text-muted-foreground">{disabledReason}</p>}
      <TransferTable rows={rows} kind="WITHDRAWAL" filtered={Boolean(filters.q || filters.status)} />
    </section>
  );
}
```

Replace `src/app/(app)/withdraw/page.tsx` with:

```tsx
import type { Metadata } from "next";
import { WithdrawView } from "@/components/pages/withdraw-view";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Withdraw" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const { q, status } = await searchParams;
  return <WithdrawView subject={{ userId: user.id }} mode={await getAccountMode()} filters={{ q, status }} />;
}
```

- [ ] **Step 3: Verify and commit**

Run: `pnpm typecheck && pnpm lint`
Expected: clean. In the dev server, open `/withdraw` in the real account: the dialog's Request withdrawal button stays disabled until the amount (and address or bank details) are filled.

```bash
git add src/components/transfers/withdraw-dialog.tsx src/components/transfers/withdraw-launcher.tsx src/components/pages/withdraw-view.tsx "src/app/(app)/withdraw/page.tsx"
git commit -m "feat: withdraw page with crypto and bank dialogs and a currency picker

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 14: The Assets page

**Files:**
- Create: `src/lib/assets/view.ts`, `src/components/assets/overview.tsx`, `src/components/assets/activity-panel.tsx`, `src/components/assets/assets-table.tsx`, `src/components/pages/assets-view.tsx`
- Modify: `src/app/(app)/assets/page.tsx`
- Test: `src/lib/assets/view.test.ts`, `src/lib/assets/view.db.test.ts`

**Interfaces:**
- Consumes: `getBalances`, `listEntries`, `ensureTradingAccounts`, `getDepositChoices`, `getWithdrawChoices`, `DepositDialog`, `WithdrawDialog`.
- Produces:
  - `splitPercentages(cryptoUsd: Prisma.Decimal, fiatUsd: Prisma.Decimal): { crypto: number; fiat: number }` (whole numbers summing to 100, or 0 and 0 when both are zero)
  - `activityLabel(type: LedgerEntryType, amount: Prisma.Decimal): string | null` (null for HOLD and RELEASE)
  - `type AssetRow = { symbol; name; kind: "FIAT" | "CRYPTO"; priceUsd; available; locked; total; valueUsd }` (all numbers as decimal strings)
  - `type ActivityRow = { id: string; createdAt: Date; label: string; symbol: string; amount: string; valueUsd: string }`
  - `type AssetsData = { totalUsd: string; cryptoPct: number; fiatPct: number; rows: AssetRow[]; activity: ActivityRow[] }`
  - `loadAssetsView(db: Db, userId: string, mode: AccountMode): Promise<AssetsData>`: every enabled FIAT and CRYPTO asset (zero balances included, STOCK excluded), held assets first by USD value; the last 10 user-visible ledger entries

- [ ] **Step 1: Write the failing tests**

Create `src/lib/assets/view.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { activityLabel, splitPercentages } from "@/lib/assets/view";

const d = (value: string) => new Prisma.Decimal(value);

describe("splitPercentages", () => {
  it("returns whole numbers that sum to 100", () => {
    expect(splitPercentages(d("170"), d("830"))).toEqual({ crypto: 17, fiat: 83 });
    expect(splitPercentages(d("1"), d("2"))).toEqual({ crypto: 33, fiat: 67 });
    const odd = splitPercentages(d("1"), d("1"));
    expect(odd.crypto + odd.fiat).toBe(100);
  });
  it("handles an empty or one-sided portfolio", () => {
    expect(splitPercentages(d("0"), d("0"))).toEqual({ crypto: 0, fiat: 0 });
    expect(splitPercentages(d("50"), d("0"))).toEqual({ crypto: 100, fiat: 0 });
    expect(splitPercentages(d("0"), d("50"))).toEqual({ crypto: 0, fiat: 100 });
  });
});

describe("activityLabel", () => {
  it("names user-visible entries and hides the internal hold and release moves", () => {
    expect(activityLabel("DEPOSIT", d("1"))).toBe("Deposit");
    expect(activityLabel("WITHDRAWAL", d("-1"))).toBe("Withdrawal");
    expect(activityLabel("ADMIN_ADJUSTMENT", d("5"))).toBe("Balance credit");
    expect(activityLabel("ADMIN_ADJUSTMENT", d("-5"))).toBe("Balance debit");
    expect(activityLabel("DEMO_RESET", d("-5"))).toBe("Demo reset");
    expect(activityLabel("HOLD", d("-5"))).toBeNull();
    expect(activityLabel("RELEASE", d("5"))).toBeNull();
  });
});
```

Create `src/lib/assets/view.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { loadAssetsView } from "@/lib/assets/view";
import { adminCredit } from "@/lib/ledger/admin";
import { requestWithdrawal } from "@/lib/transfers/request";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let admin: string;
let userId: string;
let real: string;
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const u = await createUser();
  userId = u.user.id;
  real = u.accountIds.REAL;
});

describe("loadAssetsView", () => {
  it("lists every enabled fiat and crypto asset, held ones first, and never stocks", async () => {
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "100", reason: "x" });
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "BTC", amount: "0.001", reason: "x" });
    await requestWithdrawal(db, { userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: "Account 12345678, Test Bank", amount: "30", idempotencyKey: "w" });
    const data = await loadAssetsView(db, userId, "REAL");
    expect(data.rows.map((r) => r.symbol).slice(0, 2)).toEqual(["USD", "BTC"]);
    expect(data.rows.map((r) => r.symbol).sort()).toEqual(["BTC", "ETH", "USD", "USDC", "USDT"]);
    expect(data.rows[0]).toMatchObject({ symbol: "USD", kind: "FIAT", available: "70", locked: "30", total: "100", valueUsd: "100" });
    expect(data.rows[1]).toMatchObject({ symbol: "BTC", kind: "CRYPTO", total: "0.001", valueUsd: "45", priceUsd: "45000" });
    expect(data.rows.find((r) => r.symbol === "ETH")).toMatchObject({ total: "0", valueUsd: "0" });
    expect(data.totalUsd).toBe("145");
    expect(data).toMatchObject({ cryptoPct: 31, fiatPct: 69 });
  });

  it("shows user-visible activity newest first and leaves out holds", async () => {
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "100", reason: "x" });
    await requestWithdrawal(db, { userId, mode: "REAL", method: "BANK", symbol: "USD", bankDetails: "Account 12345678, Test Bank", amount: "30", idempotencyKey: "w" });
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "BTC", amount: "0.001", reason: "x" });
    const { activity } = await loadAssetsView(db, userId, "REAL");
    expect(activity.map((a) => [a.label, a.symbol, a.amount, a.valueUsd])).toEqual([
      ["Balance credit", "BTC", "0.001", "45"],
      ["Balance credit", "USD", "100", "100"],
    ]);
  });

  it("keeps the demo and real accounts apart", async () => {
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "100", reason: "x" });
    const demo = await loadAssetsView(db, userId, "DEMO");
    expect(demo.totalUsd).toBe("0");
    expect(demo.activity).toEqual([]);
    expect(demo.rows.every((r) => r.total === "0")).toBe(true);
    expect(demo).toMatchObject({ cryptoPct: 0, fiatPct: 0 });
  });
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm test src/lib/assets/view.test.ts` then `pnpm test:db src/lib/assets/view.db.test.ts`
Expected: FAIL, "Failed to resolve import @/lib/assets/view".

- [ ] **Step 3: Write the data module**

Create `src/lib/assets/view.ts`:

```ts
import type { Prisma } from "@/generated/prisma/client";
import type { LedgerEntryType } from "@/generated/prisma/enums";
import { ensureTradingAccounts } from "@/lib/accounts";
import { getBalances } from "@/lib/ledger/balances";
import { ZERO, dec } from "@/lib/ledger/decimal";
import { listEntries } from "@/lib/ledger/history";
import type { Db } from "@/lib/ledger/types";
import type { AccountMode } from "@/lib/mode";

/** Whole percentages that always sum to 100 (or 0 and 0 for an empty portfolio). */
export function splitPercentages(cryptoUsd: Prisma.Decimal, fiatUsd: Prisma.Decimal): { crypto: number; fiat: number } {
  const total = dec(cryptoUsd).plus(fiatUsd);
  if (total.lte(0)) return { crypto: 0, fiat: 0 };
  const crypto = Math.round(dec(cryptoUsd).div(total).times(100).toNumber());
  return { crypto, fiat: 100 - crypto };
}

/** What the user sees for a ledger entry. Holds and releases are internal moves of a pending withdrawal, so they are not shown. */
export function activityLabel(type: LedgerEntryType, amount: Prisma.Decimal): string | null {
  switch (type) {
    case "DEPOSIT": return "Deposit";
    case "WITHDRAWAL": return "Withdrawal";
    case "ADMIN_ADJUSTMENT": return amount.gt(0) ? "Balance credit" : "Balance debit";
    case "DEMO_RESET": return "Demo reset";
    default: return null;
  }
}

const VISIBLE: LedgerEntryType[] = ["DEPOSIT", "WITHDRAWAL", "ADMIN_ADJUSTMENT", "DEMO_RESET"];

export type AssetRow = {
  symbol: string; name: string; kind: "FIAT" | "CRYPTO"; priceUsd: string;
  available: string; locked: string; total: string; valueUsd: string;
};
export type ActivityRow = { id: string; createdAt: Date; label: string; symbol: string; amount: string; valueUsd: string };
export type AssetsData = { totalUsd: string; cryptoPct: number; fiatPct: number; rows: AssetRow[]; activity: ActivityRow[] };

export async function loadAssetsView(db: Db, userId: string, mode: AccountMode): Promise<AssetsData> {
  const accountId = (await ensureTradingAccounts(db, userId))[mode];
  const [assets, holdings, { entries }] = await Promise.all([
    db.asset.findMany({ where: { enabled: true, kind: { in: ["FIAT", "CRYPTO"] } }, orderBy: [{ sortOrder: "asc" }, { symbol: "asc" }] }),
    getBalances(db, accountId),
    listEntries(db, accountId, { limit: 10, types: VISIBLE }),
  ]);
  const held = new Map(holdings.map((h) => [h.symbol, h]));
  const rows: AssetRow[] = assets
    .map((asset) => {
      const h = held.get(asset.symbol);
      return {
        symbol: asset.symbol, name: asset.name, kind: asset.kind === "FIAT" ? ("FIAT" as const) : ("CRYPTO" as const),
        priceUsd: asset.priceUsd.toFixed(),
        available: (h?.available ?? ZERO).toFixed(), locked: (h?.locked ?? ZERO).toFixed(),
        total: (h?.total ?? ZERO).toFixed(), valueUsd: (h?.valueUsd ?? ZERO).toFixed(),
      };
    })
    .sort((a, b) => Number(b.valueUsd) - Number(a.valueUsd)); // stable: unheld assets keep the catalog order

  const sum = (kind: "CRYPTO" | "FIAT") => holdings.filter((h) => h.kind === kind).reduce((acc, h) => acc.plus(h.valueUsd), ZERO);
  const { crypto, fiat } = splitPercentages(sum("CRYPTO"), sum("FIAT"));
  const activity = entries.flatMap((entry) => {
    const label = activityLabel(entry.type, entry.amount);
    return label
      ? [{ id: entry.id, createdAt: entry.createdAt, label, symbol: entry.asset.symbol, amount: entry.amount.toFixed(), valueUsd: dec(entry.amount).abs().times(dec(entry.usdPrice)).toFixed() }]
      : [];
  });
  return {
    totalUsd: holdings.reduce((acc, h) => acc.plus(h.valueUsd), ZERO).toFixed(),
    cryptoPct: crypto,
    fiatPct: fiat,
    rows,
    activity,
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test src/lib/assets/view.test.ts` then `pnpm test:db src/lib/assets/view.db.test.ts`
Expected: PASS (4 + 3 tests). In the activity test the two credits are created in sequence, so BTC (later) is newest; if two entries ever share a millisecond, `listEntries` breaks the tie by id, so set an explicit `createdAt` in the test fixture rather than loosening the assertion.

- [ ] **Step 5: Write the components**

Create `src/components/assets/overview.tsx`:

```tsx
"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { formatMoney } from "@/lib/money";

export function AssetsOverview({ totalUsd, cryptoPct, fiatPct }: { totalUsd: string; cryptoPct: number; fiatPct: number }) {
  const [hidden, setHidden] = useState(false);
  const empty = cryptoPct + fiatPct === 0;
  return (
    <div>
      <div className="flex items-center gap-2 text-muted-foreground">
        <span className="text-sm font-medium">Total Balance</span>
        <button type="button" onClick={() => setHidden((h) => !h)} aria-label={hidden ? "Show balance" : "Hide balance"} className="rounded-md p-1 hover:text-foreground">
          {hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      <p className="mt-1 text-3xl font-semibold tabular-nums" data-testid="assets-total">{hidden ? "$••••••" : formatMoney(Number(totalUsd))}</p>
      <div className="mt-8 flex h-7 gap-1 overflow-hidden rounded-lg bg-secondary" role="img" aria-label={`Crypto ${cryptoPct}%, fiat ${fiatPct}%`}>
        {!empty && <div className="rounded-l-lg bg-primary" style={{ width: `${cryptoPct}%` }} />}
        {!empty && <div className="rounded-r-lg bg-indigo-500" style={{ width: `${fiatPct}%` }} />}
      </div>
      <div className="mt-4 flex gap-12 text-sm">
        <div><p className="flex items-center gap-2 text-muted-foreground"><span className="size-2 rounded-full bg-primary" />Crypto</p><p className="mt-1 font-semibold" data-testid="crypto-pct">{cryptoPct}%</p></div>
        <div><p className="flex items-center gap-2 text-muted-foreground"><span className="size-2 rounded-full bg-indigo-500" />Fiat</p><p className="mt-1 font-semibold" data-testid="fiat-pct">{fiatPct}%</p></div>
      </div>
    </div>
  );
}
```

Create `src/components/assets/activity-panel.tsx`:

```tsx
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import type { ActivityRow } from "@/lib/assets/view";
import { cn } from "@/lib/utils";

/** Real ledger entries only. Trades, profit and loss and mining appear here when those features post to the ledger. */
export function ActivityPanel({ rows }: { rows: ActivityRow[] }) {
  return (
    <div className="flex h-full flex-col">
      <h2 className="text-sm font-semibold">Recent activity</h2>
      <ul className="mt-3 flex-1 space-y-2 overflow-y-auto" data-testid="activity-list">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-3 rounded-xl bg-secondary/40 px-3 py-2.5 text-sm">
            <div className="min-w-0">
              <p className="font-medium">{row.label}</p>
              <p className="text-xs text-muted-foreground">{formatDateTime(row.createdAt)}</p>
            </div>
            <div className="text-right tabular-nums">
              <p className={cn("font-medium", row.amount.startsWith("-") ? "text-destructive" : "text-emerald-400")}>
                {row.amount.startsWith("-") ? "" : "+"}{row.amount} {row.symbol}
              </p>
              <p className="text-xs text-muted-foreground">{formatUsd(row.valueUsd)}</p>
            </div>
          </li>
        ))}
        {rows.length === 0 && <li className="py-10 text-center text-sm text-muted-foreground">No recent activity yet.</li>}
      </ul>
    </div>
  );
}
```

Create `src/components/assets/assets-table.tsx`:

```tsx
"use client";

import { Search } from "lucide-react";
import { useState } from "react";
import { DepositDialog, type DepositStart } from "@/components/transfers/deposit-dialog";
import { WithdrawDialog, type WithdrawStart } from "@/components/transfers/withdraw-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AssetRow } from "@/lib/assets/view";
import { formatMoney } from "@/lib/money";
import type { DepositChoices, WithdrawAsset } from "@/lib/transfers/queries";

type Props = {
  rows: AssetRow[];
  /** Null in a read-only view: no buttons and no dialogs. */
  depositChoices: DepositChoices | null;
  withdrawAssets: WithdrawAsset[] | null;
  disabledReason?: string;
};

export function AssetsTable({ rows, depositChoices, withdrawAssets, disabledReason }: Props) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [deposit, setDeposit] = useState<DepositStart | null>(null);
  const [withdraw, setWithdraw] = useState<WithdrawStart | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);

  const needle = q.trim().toLowerCase();
  const shown = rows.filter(
    (r) => (!kind || r.kind === kind) && (!needle || r.symbol.toLowerCase().includes(needle) || r.name.toLowerCase().includes(needle)),
  );
  const actions = depositChoices !== null && withdrawAssets !== null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">All your assets</h2>
        <div className="flex gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search for assets" aria-label="Search for assets" className="h-11 w-56 bg-background pl-9" />
          </div>
          <select value={kind} onChange={(event) => setKind(event.target.value)} aria-label="Asset type" className="h-11 rounded-lg border border-input bg-background px-3 text-sm outline-none">
            <option value="">All assets</option>
            <option value="CRYPTO">Crypto</option>
            <option value="FIAT">Fiat</option>
          </select>
        </div>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm" data-testid="assets-table">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Asset</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Current price (USD)</th>
              <th className="px-4 py-3 font-medium">In your wallet</th>
              {actions && <th className="px-4 py-3 font-medium">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.symbol} className="border-t border-border" data-testid={`asset-${row.symbol}`}>
                <td className="px-4 py-3 font-medium">{row.name} <span className="text-muted-foreground">{row.symbol}</span></td>
                <td className="px-4 py-3">{row.kind === "FIAT" ? "Fiat" : "Crypto"}</td>
                <td className="px-4 py-3 tabular-nums">{formatMoney(Number(row.priceUsd))}/{row.symbol}</td>
                <td className="px-4 py-3 tabular-nums">
                  <span data-testid={`holding-${row.symbol}`}>{row.total} {row.symbol}</span>{" "}
                  <span className="text-muted-foreground">{formatMoney(Number(row.valueUsd))}</span>
                  {Number(row.locked) > 0 && <span className="ml-2 text-xs text-amber-400">({row.locked} locked)</span>}
                </td>
                {actions && (
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <Button variant="secondary" size="sm" disabled={Boolean(disabledReason)} title={disabledReason} onClick={() => { setDeposit({ symbol: row.symbol, kind: row.kind }); setDepositOpen(true); }}>Deposit</Button>
                      <Button variant="secondary" size="sm" disabled={Boolean(disabledReason)} title={disabledReason} onClick={() => { setWithdraw({ symbol: row.symbol, kind: row.kind }); setWithdrawOpen(true); }}>Withdraw</Button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="px-4 py-10 text-sm text-muted-foreground">No assets match your search.</p>}
      </div>
      {depositChoices && <DepositDialog open={depositOpen} onOpenChange={setDepositOpen} choices={depositChoices} start={deposit} />}
      {withdrawAssets && <WithdrawDialog open={withdrawOpen} onOpenChange={setWithdrawOpen} assets={withdrawAssets} start={withdraw} />}
    </div>
  );
}
```

Create `src/components/pages/assets-view.tsx`:

```tsx
import { ActivityPanel } from "@/components/assets/activity-panel";
import { AssetsOverview } from "@/components/assets/overview";
import { AssetsTable } from "@/components/assets/assets-table";
import type { Subject } from "@/components/pages/notifications-view";
import { loadAssetsView } from "@/lib/assets/view";
import { prisma } from "@/lib/db";
import type { AccountMode } from "@/lib/mode";
import { getDepositChoices, getWithdrawChoices } from "@/lib/transfers/queries";

type Props = { subject: Subject; mode: AccountMode; readOnly?: boolean };

export async function AssetsView({ subject, mode, readOnly = false }: Props) {
  const [data, depositChoices, withdrawAssets] = await Promise.all([
    loadAssetsView(prisma, subject.userId, mode),
    readOnly ? Promise.resolve(null) : getDepositChoices(prisma, subject.userId),
    readOnly ? Promise.resolve(null) : getWithdrawChoices(prisma, subject.userId),
  ]);
  const disabledReason = mode !== "REAL" ? "Switch to your real account to deposit or withdraw." : undefined;
  return (
    <section className="space-y-6" data-subject={subject.userId}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl bg-background p-6"><AssetsOverview totalUsd={data.totalUsd} cryptoPct={data.cryptoPct} fiatPct={data.fiatPct} /></div>
        <div className="min-h-64 rounded-2xl bg-background p-6"><ActivityPanel rows={data.activity} /></div>
      </div>
      <div className="rounded-2xl bg-background p-6">
        <AssetsTable rows={data.rows} depositChoices={depositChoices} withdrawAssets={withdrawAssets} disabledReason={readOnly ? undefined : disabledReason} />
      </div>
    </section>
  );
}
```

Replace `src/app/(app)/assets/page.tsx` with:

```tsx
import type { Metadata } from "next";
import { AssetsView } from "@/components/pages/assets-view";
import { getAccountMode } from "@/lib/mode-server";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Assets" };

export default async function Page() {
  const user = await requireUser();
  return <AssetsView subject={{ userId: user.id }} mode={await getAccountMode()} />;
}
```

- [ ] **Step 6: Verify and commit**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: clean and green.

```bash
git add src/lib/assets src/components/assets src/components/pages/assets-view.tsx "src/app/(app)/assets/page.tsx"
git commit -m "feat: assets page with balance, split, recent activity and asset table

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---


---

### Task 15: Move money on the dashboard, and read-only views for "view as user"

**Files:**
- Create: `src/components/pages/move-money-menu.tsx`, `src/app/view/[userId]/deposit/page.tsx`, `src/app/view/[userId]/withdraw/page.tsx`, `src/app/view/[userId]/assets/page.tsx`
- Modify: `src/components/pages/dashboard-view.tsx`, `src/app/view/[userId]/dashboard/page.tsx`, `src/components/shell/view-shell.tsx`
- Test: `src/lib/admin/page-guards.test.ts` (already scans every page under `view/`; no change needed, it must stay green)

**Interfaces:**
- Consumes: `DepositView`, `WithdrawView`, `AssetsView` (read-only mode), `loadViewSubject`.
- Produces: `<MoveMoneyMenu />` (client dropdown: Deposit, Withdraw, Trade); `DashboardView` gains `readOnly?: boolean` (the menu is hidden when true).

- [ ] **Step 1: Write the menu and use it**

Create `src/components/pages/move-money-menu.tsx`:

```tsx
"use client";

import { ArrowUpRight, ChevronDown, Plus, TrendingUp, Zap } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export function MoveMoneyMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" className="h-11 gap-2 px-4 text-primary">
          <Zap className="size-4" /> Move money <ChevronDown className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem asChild><Link href="/deposit"><Plus /> Deposit</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link href="/withdraw"><ArrowUpRight /> Withdraw</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link href="/trade"><TrendingUp /> Trade</Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
```

Replace `src/components/pages/dashboard-view.tsx` with:

```tsx
import { MoveMoneyMenu } from "@/components/pages/move-money-menu";
import type { Subject } from "@/components/pages/notifications-view";
import { ComingSoon } from "@/components/shell/coming-soon";

/** The dashboard content for a subject. Sub-project 5 fills it in; the shape (subject in, content out) stays. */
export function DashboardView({ subject, readOnly = false }: { subject: Subject; readOnly?: boolean }) {
  return (
    <div data-subject={subject.userId}>
      {!readOnly && <div className="flex justify-end"><MoveMoneyMenu /></div>}
      <ComingSoon title="Dashboard" phase={5} description="Your balance, top assets and allocation will appear here." />
    </div>
  );
}
```

In `src/app/view/[userId]/dashboard/page.tsx` change the return to `return <DashboardView subject={{ userId: subject.id }} readOnly />;`.

- [ ] **Step 2: Write the read-only view pages**

Each page calls `loadViewSubject` itself (layouts do not re-render on client navigation). Create `src/app/view/[userId]/deposit/page.tsx`:

```tsx
import { loadViewSubject } from "@/app/view/[userId]/load";
import { DepositView } from "@/components/pages/deposit-view";

export default async function ViewDeposit({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { subject } = await loadViewSubject((await params).userId);
  const { q, status } = await searchParams;
  return <DepositView subject={{ userId: subject.id }} mode="REAL" filters={{ q, status }} readOnly />;
}
```

Create `src/app/view/[userId]/withdraw/page.tsx` (same shape, with `WithdrawView` from `@/components/pages/withdraw-view`) and `src/app/view/[userId]/assets/page.tsx`:

```tsx
import { loadViewSubject } from "@/app/view/[userId]/load";
import { AssetsView } from "@/components/pages/assets-view";

export default async function ViewAssets({ params }: { params: Promise<{ userId: string }> }) {
  const { subject } = await loadViewSubject((await params).userId);
  return <AssetsView subject={{ userId: subject.id }} mode="REAL" readOnly />;
}
```

In `src/components/shell/view-shell.tsx` add three links after the Dashboard link:

```tsx
            <Link className={link} href={`/view/${userId}/deposit`}>Deposit</Link>
            <Link className={link} href={`/view/${userId}/withdraw`}>Withdraw</Link>
            <Link className={link} href={`/view/${userId}/assets`}>Assets</Link>
```

- [ ] **Step 3: Verify and commit**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: green; `page-guards.test.ts` now lists the three new view pages and passes (each contains `loadViewSubject`).

```bash
git add src/components/pages src/app/view src/components/shell/view-shell.tsx
git commit -m "feat: Move money menu on the dashboard and read-only deposit, withdraw and assets views

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 16: Admin screens: Payments, Withdrawals, Bank details

**Files:**
- Create: `src/components/manage/queue-table.tsx`, `src/components/manage/bank-detail-form.tsx`, `src/app/(app)/manage/payments/page.tsx`, `src/app/(app)/manage/withdrawals/page.tsx`, `src/app/(app)/manage/bank-details/page.tsx`
- Modify: `src/components/manage/manage-tabs.tsx`, `src/app/(app)/manage/layout.tsx`
- Test: `src/lib/admin/page-guards.test.ts` (unchanged; must pass with the three new pages)

**Interfaces:**
- Consumes: `listQueue`, `pendingCounts`, `listBankDetails`, the five admin actions, `ActionDialog`, `ActionForm`, `TextField`, `SelectField`, `TextareaField`.
- Produces:
  - `<QueueTable kind={"DEPOSIT" | "WITHDRAWAL"} pending={QueueRow[]} decided={QueueRow[]} />` (server component; every row has `data-testid="queue-row-<transferId>"`)
  - `<BankDetailForm detail?={BankDetail} />`
  - `ManageTabs` takes `counts: { deposits: number; withdrawals: number }` and shows a badge (`data-testid="count-payments"`, `data-testid="count-withdrawals"`) when above zero

- [ ] **Step 1: Write the queue table**

Create `src/components/manage/queue-table.tsx`:

```tsx
import Link from "next/link";
import { approveWithdrawalAction, confirmDepositAction, declineDepositAction, declineWithdrawalAction } from "@/actions/admin/transfers";
import { TextField } from "@/components/auth/text-field";
import { ActionDialog } from "@/components/manage/action-dialog";
import { TextareaField } from "@/components/manage/textarea-field";
import { formatDateTime, formatUsd } from "@/lib/admin/format";
import { METHOD_LABEL, PROVIDERS, STATUS_LABEL, isProvider } from "@/lib/transfers/labels";
import type { QueueRow } from "@/lib/transfers/queue";
import { cn } from "@/lib/utils";

const STATUS_STYLE = { PENDING: "text-amber-400", COMPLETED: "text-emerald-400", DECLINED: "text-destructive" } as const;

function methodLabel(row: QueueRow): string {
  const base = METHOD_LABEL[row.method];
  return row.provider && isProvider(row.provider) ? `${base} (${PROVIDERS[row.provider].label})` : base;
}

/** Where the money goes (withdrawals) or was sent (deposits). */
function Destination({ row }: { row: QueueRow }) {
  if (row.bankDetails) return <pre className="whitespace-pre-wrap break-words font-sans text-sm">{row.bankDetails}</pre>;
  if (row.address) return <p className="break-all font-mono text-xs">{row.network}: {row.address}</p>;
  if (row.bankCountry) return <p className="text-sm">Bank transfer ({row.bankCountry})</p>;
  return null;
}

function Actions({ kind, row }: { kind: "DEPOSIT" | "WITHDRAWAL"; row: QueueRow }) {
  const id = <input type="hidden" name="transferId" value={row.id} />;
  if (kind === "DEPOSIT") {
    return (
      <div className="flex w-40 flex-col gap-2">
        <ActionDialog
          trigger="Confirm"
          title="Confirm deposit"
          description={`Enter the amount you actually received for ${row.reference}. The user's balance is credited with it.`}
          action={confirmDepositAction}
          submitLabel="Confirm deposit"
          resetOnSuccess={false}
        >
          {id}
          <TextField label="Amount received" name="receivedAmount" inputMode="decimal" autoComplete="off" defaultValue={row.amount} endAdornment={<span className="text-sm font-semibold">{row.symbol}</span>} className="pr-16" required />
        </ActionDialog>
        <ActionDialog trigger="Decline" triggerVariant="destructive" title="Decline deposit" description="The user is told the reason. Nothing is credited." action={declineDepositAction} submitLabel="Decline deposit" variant="destructive">
          {id}
          <TextareaField label="Reason" name="reason" required maxLength={500} />
        </ActionDialog>
      </div>
    );
  }
  return (
    <div className="flex w-40 flex-col gap-2">
      <ActionDialog
        trigger="Approve"
        title="Approve withdrawal"
        description={`Approving ${row.reference} confirms you have paid it out. The locked funds are removed and this cannot be undone.`}
        action={approveWithdrawalAction}
        submitLabel="Approve withdrawal"
        resetOnSuccess={false}
      >
        {id}
      </ActionDialog>
      <ActionDialog trigger="Decline" triggerVariant="destructive" title="Decline withdrawal" description="The locked funds return to the user's available balance and they are told the reason." action={declineWithdrawalAction} submitLabel="Decline withdrawal" variant="destructive">
        {id}
        <TextareaField label="Reason" name="reason" required maxLength={500} />
      </ActionDialog>
    </div>
  );
}

function Row({ kind, row }: { kind: "DEPOSIT" | "WITHDRAWAL"; row: QueueRow }) {
  const pending = row.status === "PENDING";
  return (
    <li data-testid={`queue-row-${row.id}`} className="rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p className="font-medium">{row.reference} <span className="font-normal text-muted-foreground">· {methodLabel(row)}</span></p>
          <p className="text-sm">
            <Link href={`/manage/users/${row.userId}`} className="text-primary hover:underline">{row.userName}</Link>{" "}
            <span className="text-muted-foreground">{row.userEmail}</span>
          </p>
          <p className="text-sm tabular-nums">
            {row.creditedAmount ?? row.amount} {row.symbol} <span className="text-muted-foreground">({formatUsd(row.usdValue)})</span>
            {row.creditedAmount && row.creditedAmount !== row.amount && <span className="ml-2 text-xs text-muted-foreground">claimed {row.amount}</span>}
          </p>
          <Destination row={row} />
          {row.hasProof && (
            <a href={`/api/transfers/${row.id}/proof`} target="_blank" rel="noreferrer" className="text-sm text-primary hover:underline">View proof</a>
          )}
          <p className="text-xs text-muted-foreground">Requested {formatDateTime(row.createdAt)}</p>
        </div>
        {pending ? (
          <Actions kind={kind} row={row} />
        ) : (
          <div className="text-right text-sm">
            <p className={cn("font-medium", STATUS_STYLE[row.status])}>{STATUS_LABEL[row.status]}</p>
            {row.decidedAt && <p className="text-xs text-muted-foreground">{formatDateTime(row.decidedAt)}</p>}
            {row.declineReason && <p className="mt-1 max-w-xs text-xs text-muted-foreground">{row.declineReason}</p>}
          </div>
        )}
      </div>
    </li>
  );
}

export function QueueTable({ kind, pending, decided }: { kind: "DEPOSIT" | "WITHDRAWAL"; pending: QueueRow[]; decided: QueueRow[] }) {
  const noun = kind === "DEPOSIT" ? "deposits" : "withdrawals";
  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-medium">Waiting for review ({pending.length})</h2>
        <ul className="mt-3 space-y-3" data-testid="queue-pending">
          {pending.map((row) => <Row key={row.id} kind={kind} row={row} />)}
          {pending.length === 0 && <li className="rounded-xl border border-border p-6 text-sm text-muted-foreground">No {noun} are waiting.</li>}
        </ul>
      </div>
      <div>
        <h2 className="font-medium">Recently decided</h2>
        <ul className="mt-3 space-y-3" data-testid="queue-decided">
          {decided.map((row) => <Row key={row.id} kind={kind} row={row} />)}
          {decided.length === 0 && <li className="rounded-xl border border-border p-6 text-sm text-muted-foreground">Nothing has been decided yet.</li>}
        </ul>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Write the bank details form**

Create `src/components/manage/bank-detail-form.tsx`:

```tsx
import type { BankDetail } from "@/generated/prisma/client";
import { saveBankDetailAction } from "@/actions/admin/transfers";
import { SelectField } from "@/components/auth/select-field";
import { TextField } from "@/components/auth/text-field";
import { ActionForm } from "@/components/manage/action-form";
import { COUNTRIES } from "@/lib/countries";

/** Add (no detail) or edit one country's bank details. */
export function BankDetailForm({ detail }: { detail?: BankDetail }) {
  const countryName = detail ? (COUNTRIES.find((c) => c.code === detail.country)?.name ?? detail.country) : "";
  return (
    <ActionForm
      action={saveBankDetailAction}
      submitLabel={detail ? "Save" : "Add bank details"}
      resetOnSuccess={!detail}
      testId={detail ? `bank-detail-${detail.country}` : "bank-detail-new"}
    >
      {detail ? (
        <>
          <input type="hidden" name="country" value={detail.country} />
          <p className="font-medium">{countryName}</p>
        </>
      ) : (
        <SelectField label="Country" name="country" required defaultValue="">
          <option value="" disabled>Select a country</option>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </SelectField>
      )}
      <TextField label="Recipient name" name="recipientName" defaultValue={detail?.recipientName} maxLength={200} required />
      <TextField label="Recipient address" name="recipientAddress" defaultValue={detail?.recipientAddress} maxLength={200} required />
      <TextField label="Account number" name="accountNumber" defaultValue={detail?.accountNumber} maxLength={200} autoComplete="off" required />
      <TextField label="Routing number" name="routingNumber" defaultValue={detail?.routingNumber} maxLength={200} autoComplete="off" required />
      <TextField label="Bank name" name="bankName" defaultValue={detail?.bankName} maxLength={200} required />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="enabled" defaultChecked={detail ? detail.enabled : true} /> Enabled
      </label>
    </ActionForm>
  );
}
```

- [ ] **Step 3: Write the pages**

Create `src/app/(app)/manage/payments/page.tsx`:

```tsx
import type { Metadata } from "next";
import { QueueTable } from "@/components/manage/queue-table";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { listQueue } from "@/lib/transfers/queue";

export const metadata: Metadata = { title: "Payments" };

export default async function PaymentsPage() {
  const admin = await requireAdmin();
  const { pending, decided } = await listQueue(prisma, admin.id, "DEPOSIT");
  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Payments</h1>
        <p className="mt-1 text-sm text-muted-foreground">Deposits users say they have sent. Check the payment, then confirm the amount you received or decline.</p>
      </div>
      <QueueTable kind="DEPOSIT" pending={pending} decided={decided} />
    </section>
  );
}
```

Create `src/app/(app)/manage/withdrawals/page.tsx` the same way with `kind="WITHDRAWAL"`, title "Withdrawals" and the text "Withdrawal requests. The funds are already locked. Approve once you have paid it out, or decline to return the funds."

Create `src/app/(app)/manage/bank-details/page.tsx`:

```tsx
import type { Metadata } from "next";
import { BankDetailForm } from "@/components/manage/bank-detail-form";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { listBankDetails } from "@/lib/transfers/bank-details";

export const metadata: Metadata = { title: "Bank details" };

export default async function BankDetailsPage() {
  const admin = await requireAdmin();
  const details = await listBankDetails(prisma, admin.id);
  return (
    <section className="max-w-2xl space-y-8">
      <div>
        <h1 className="text-xl font-semibold">Bank details</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          The account users are told to send bank transfers to, by country. Only enabled countries appear in the deposit dialog. Until you add one, bank transfer shows as not available.
        </p>
      </div>
      <div className="rounded-xl border border-border p-4">
        <h2 className="mb-3 font-medium">Add a country</h2>
        <BankDetailForm />
      </div>
      <div className="space-y-4" data-testid="bank-details-list">
        {details.map((detail) => (
          <div key={detail.id} className="rounded-xl border border-border p-4"><BankDetailForm detail={detail} /></div>
        ))}
      </div>
    </section>
  );
}
```

- [ ] **Step 4: Add the tabs and pending counts**

Replace `src/components/manage/manage-tabs.tsx` with:

```tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type PendingCounts = { deposits: number; withdrawals: number };

export function ManageTabs({ counts }: { counts: PendingCounts }) {
  const pathname = usePathname();
  const tabs = [
    { label: "Users", href: "/manage/users", count: 0, id: "users" },
    { label: "Payments", href: "/manage/payments", count: counts.deposits, id: "payments" },
    { label: "Withdrawals", href: "/manage/withdrawals", count: counts.withdrawals, id: "withdrawals" },
    { label: "Wallets", href: "/manage/wallets", count: 0, id: "wallets" },
    { label: "Bank details", href: "/manage/bank-details", count: 0, id: "bank-details" },
    { label: "Audit", href: "/manage/audit", count: 0, id: "audit" },
  ];
  return (
    <nav aria-label="Admin sections" className="flex flex-wrap gap-x-6 gap-y-2 border-b border-border">
      {tabs.map((tab) => {
        const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px flex items-center gap-2 border-b-2 pb-3 text-sm font-medium transition-colors",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
            {tab.count > 0 && (
              <span data-testid={`count-${tab.id}`} className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">{tab.count}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
```

Replace `src/app/(app)/manage/layout.tsx` with:

```tsx
import { ManageTabs } from "@/components/manage/manage-tabs";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { pendingCounts } from "@/lib/transfers/queue";

export default async function ManageLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  // A failed count must never take the console down: show no badge instead.
  const counts = await pendingCounts(prisma, admin.id).catch((error) => {
    console.error("[manage] could not count pending transfers", error);
    return { deposits: 0, withdrawals: 0 };
  });
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <ManageTabs counts={counts} />
      {children}
    </div>
  );
}
```

- [ ] **Step 5: Verify and commit**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: green. `page-guards.test.ts` now includes the three new pages and passes (each calls `requireAdmin`). Existing e2e that assert the tab names `Users`, `Wallets`, `Audit` still match.

```bash
git add src/components/manage src/app/\(app\)/manage
git commit -m "feat: admin Payments, Withdrawals and Bank details screens with pending counts

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 17: End-to-end tests and docs

**Files:**
- Create: `e2e/transfers.spec.ts`
- Modify: `README.md`, `docs/superpowers/specs/2026-12-06-deposit-withdraw-assets-design.md` (one wording fix, see Step 5)

**Interfaces:**
- Consumes: the whole feature. Page objects used: the account switcher (`account-switcher`, `mode-REAL`, `active-mode` test ids), `deposit-dialog`, `withdraw-dialog`, `deposits-table`, `queue-row-<id>`, `holding-<SYMBOL>`, `asset-<SYMBOL>`, `assets-total`.

- [ ] **Step 1: Write the e2e tests**

Create `e2e/transfers.spec.ts`:

```ts
import { execSync } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN, login, register } from "./helpers";

// Each test drives two signed-in browsers through slow dev-server pages and server actions.
test.describe.configure({ timeout: 180_000 });

// A valid 1x1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const ETH_ADDRESS = "0x" + "a".repeat(40);

async function adminPage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await login(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/dashboard$/);
  return page;
}

function fund(email: string, asset: string, amount: string) {
  execSync(`pnpm ledger:credit --email ${email} --mode REAL --asset ${asset} --amount ${amount} --reason "e2e funding"`, { stdio: "pipe" });
}

async function useRealAccount(page: Page) {
  await page.getByTestId("account-switcher").click();
  await page.getByTestId("mode-REAL").click();
  await expect(page.getByTestId("active-mode")).toHaveText("REAL");
}

async function setEthAddress(admin: Page) {
  await admin.goto("/manage/wallets?mode=REAL");
  const slot = admin.getByTestId("slot-ETH-ERC20");
  await slot.getByLabel("ETH Erc20 address").fill(ETH_ADDRESS);
  const enabled = slot.getByRole("checkbox", { name: "Enabled" });
  if (!(await enabled.isChecked())) await enabled.check();
  await slot.getByRole("button", { name: "Save address" }).click();
  await expect(slot.locator("p[role='status']")).toHaveText("Address saved");
}

/** The waiting row of a user, found by their unique e-mail address. */
const queueRow = (admin: Page, email: string) => admin.getByTestId("queue-pending").getByTestId(/^queue-row-/).filter({ hasText: email });
/** A decision moves the row from the waiting list to the decided list, which unmounts its dialog, so assert on the move. */
async function expectDecided(admin: Page, email: string, status: string) {
  await expect(queueRow(admin, email)).toHaveCount(0);
  await expect(admin.getByTestId("queue-decided").getByTestId(/^queue-row-/).filter({ hasText: email }).first()).toContainText(status);
}

async function requestBankWithdrawal(page: Page, amount: string) {
  await page.goto("/withdraw");
  await page.getByRole("button", { name: "Withdraw now" }).click();
  const dialog = page.getByTestId("withdraw-dialog");
  await dialog.getByRole("button", { name: "Bank Transfer" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Bank details").fill("Account 12345678, Test Bank, SWIFT TESTGB2L");
  await dialog.getByLabel("Amount").fill(amount);
  await dialog.getByRole("button", { name: "Request withdrawal" }).click();
  await expect(dialog.getByText("Withdrawal requested. The funds are locked until it is reviewed.")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
}

test("a deposit needs the address copied, carries a proof, and is credited when an admin confirms what arrived", async ({ page, browser }) => {
  const { email } = await register(page);
  const admin = await adminPage(browser);
  await setEthAddress(admin);
  await useRealAccount(page);

  await page.goto("/deposit");
  await page.getByRole("button", { name: "Deposit now" }).click();
  const dialog = page.getByTestId("deposit-dialog");
  await dialog.getByRole("button", { name: "Crypto", exact: true }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Token").selectOption("ETH");
  await expect(dialog.getByTestId("copy-value")).toHaveText(ETH_ADDRESS);

  // Continue stays disabled until the address has been copied, and again after the selection changes.
  const next = dialog.getByRole("button", { name: "Continue" });
  await expect(next).toBeDisabled();
  await dialog.getByRole("button", { name: "Copy ETH deposit address" }).click();
  await expect(next).toBeEnabled();
  await dialog.getByLabel("Token").selectOption("");
  await expect(next).toBeDisabled();
  await dialog.getByLabel("Token").selectOption("ETH");
  await expect(next).toBeDisabled();
  await dialog.getByRole("button", { name: "Copy ETH deposit address" }).click();
  await next.click();

  // The submit button needs an amount and a proof.
  const submit = dialog.getByRole("button", { name: "I have made this deposit" });
  await expect(submit).toBeDisabled();
  await dialog.getByLabel("Amount").fill("0.1");
  await expect(submit).toBeDisabled();
  await dialog.locator('input[type="file"]').setInputFiles({ name: "slip.png", mimeType: "image/png", buffer: PNG });
  await expect(dialog.getByTestId("deposit-total")).not.toHaveText("$0.00");
  await submit.click();
  await expect(dialog.getByText("Deposit submitted. We will notify you when it is confirmed.")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await page.goto("/deposit");
  await expect(page.getByTestId("deposits-table").locator("tbody tr").first()).toContainText("Pending");

  // The admin sees it, opens the proof, and confirms a different amount than claimed.
  await admin.goto("/manage/payments");
  const row = queueRow(admin, email);
  await expect(row).toContainText(ETH_ADDRESS);
  const id = ((await row.getAttribute("data-testid")) ?? "").replace("queue-row-", "");
  const userHref = (await row.getByRole("link", { name: "Ada Lovelace" }).getAttribute("href")) ?? "";
  await row.getByRole("button", { name: "Confirm", exact: true }).click();
  await admin.getByLabel("Amount received").fill("0.12");
  await admin.getByRole("button", { name: "Confirm deposit" }).click();
  await expectDecided(admin, email, "Completed");

  // The balance holds exactly what the admin confirmed; the deposit shows as completed.
  await page.goto("/assets");
  await expect(page.getByTestId("holding-ETH")).toHaveText("0.12 ETH");
  await page.goto("/deposit");
  await expect(page.getByTestId("deposits-table").locator("tbody tr").first()).toContainText("Completed");

  // The proof is private: the owner and an admin can read it, nobody else.
  const own = await page.request.get(`/api/transfers/${id}/proof`);
  expect(own.status()).toBe(200);
  expect(own.headers()["content-type"]).toBe("image/png");
  expect((await admin.request.get(`/api/transfers/${id}/proof`)).status()).toBe(200);
  const stranger = await (await browser.newContext()).newPage();
  await register(stranger);
  expect((await stranger.request.get(`/api/transfers/${id}/proof`)).status()).toBe(404);
  const anonymous = await (await browser.newContext()).request.get(`/api/transfers/${id}/proof`, { maxRedirects: 0 });
  expect([307, 401]).toContain(anonymous.status());

  // The admin's read-only view of the user shows the deposit and offers no way to make one.
  await admin.goto(`/view/${userHref.split("/").pop()}/deposit`);
  await expect(admin.getByTestId("view-banner")).toBeVisible();
  await expect(admin.getByTestId("deposits-table")).toContainText("Completed");
  await expect(admin.getByRole("button", { name: "Deposit now" })).toHaveCount(0);
});

test("a withdrawal locks the funds, an approval removes them, and a decline gives them back with the reason", async ({ page, browser }) => {
  const { email } = await register(page);
  fund(email, "USD", "500");
  const admin = await adminPage(browser);
  await useRealAccount(page);

  await requestBankWithdrawal(page, "100");
  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("500 USD");
  await expect(page.getByTestId("asset-USD")).toContainText("100 locked");

  await admin.goto("/manage/withdrawals");
  await expect(queueRow(admin, email)).toContainText("Account 12345678, Test Bank");
  await queueRow(admin, email).getByRole("button", { name: "Approve", exact: true }).click();
  await admin.getByRole("button", { name: "Approve withdrawal" }).click();
  await expectDecided(admin, email, "Completed");
  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("400 USD");
  await expect(page.getByTestId("asset-USD")).not.toContainText("locked");
  await expect(page.getByTestId("activity-list")).toContainText("Withdrawal");

  await requestBankWithdrawal(page, "50");
  await admin.goto("/manage/withdrawals");
  await queueRow(admin, email).getByRole("button", { name: "Decline", exact: true }).click();
  await admin.getByLabel("Reason").fill("details incomplete");
  await admin.getByRole("button", { name: "Decline withdrawal" }).click();
  await expectDecided(admin, email, "Declined");

  await page.goto("/assets");
  await expect(page.getByTestId("holding-USD")).toHaveText("400 USD");
  await expect(page.getByTestId("asset-USD")).not.toContainText("locked");
  await page.goto("/withdraw");
  await expect(page.getByTestId("withdrawals-table")).toContainText("Declined");
  await expect(page.getByTestId("withdrawals-table")).toContainText("details incomplete");

  // The hide toggle masks the total.
  await page.goto("/assets");
  await page.getByRole("button", { name: "Hide balance" }).click();
  await expect(page.getByTestId("assets-total")).toContainText("•");
});

test("a withdrawal lock refuses the request with its reason and locks nothing", async ({ page, browser }) => {
  const { email } = await register(page);
  fund(email, "USD", "200");
  const admin = await adminPage(browser);
  await admin.goto(`/manage/users?q=${encodeURIComponent(email)}`);
  await admin.getByRole("link", { name: "Ada Lovelace" }).first().click();
  await admin.getByRole("navigation", { name: "User sections" }).getByRole("link", { name: "Actions", exact: true }).click();
  await admin.getByRole("button", { name: "Lock withdrawals" }).click();
  await admin.getByLabel("Reason").fill("source of funds review");
  await admin.getByRole("button", { name: "Lock withdrawals" }).last().click();
  await admin.getByRole("button", { name: "Confirm" }).click();
  await expect(admin.locator("p[role='status']")).toHaveText("Restriction applied");

  await useRealAccount(page);
  await page.goto("/withdraw");
  await expect(page.getByTestId("restriction-banner")).toContainText("source of funds review");
  await page.getByRole("button", { name: "Withdraw now" }).click();
  const dialog = page.getByTestId("withdraw-dialog");
  await dialog.getByRole("button", { name: "Bank Transfer" }).click();
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByLabel("Bank details").fill("Account 12345678, Test Bank, SWIFT TESTGB2L");
  await dialog.getByLabel("Amount").fill("50");
  await dialog.getByRole("button", { name: "Request withdrawal" }).click();
  await expect(dialog.locator("p[role='alert']")).toContainText("Withdrawals are locked: source of funds review");
  await page.goto("/assets");
  await expect(page.getByTestId("asset-USD")).not.toContainText("locked");
});

test("the dashboard's Move money menu leads to Deposit, Withdraw and Trade, and the demo account cannot deposit", async ({ page }) => {
  await register(page);
  await page.getByRole("button", { name: "Move money" }).click();
  await expect(page.getByRole("menuitem", { name: "Withdraw" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Trade" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Deposit" }).click();
  await expect(page).toHaveURL(/\/deposit$/);
  // A new user is on the demo account: the button is disabled with the reason.
  await expect(page.getByRole("button", { name: "Deposit now" })).toBeDisabled();
  await expect(page.getByText("Switch to your real account to make a deposit.")).toBeVisible();
});
```

- [ ] **Step 2: Run the new e2e file**

Make sure the dev server is running (`pnpm dev`) and the machine is otherwise idle, then run: `pnpm e2e e2e/transfers.spec.ts`
Expected: 4 passed. If a step times out waiting for the dialog to open, first confirm the page finished loading (`await expect(page.getByRole("button", { name: "Deposit now" })).toBeEnabled()`) rather than raising timeouts.

- [ ] **Step 3: Run the whole e2e suite**

Run: `pnpm e2e`
Expected: all pass (the earlier 34 plus these 4). `e2e/roles.spec.ts` and `e2e/admin.spec.ts` still pass because the old tabs and the Withdraw page's restriction banner are unchanged.

- [ ] **Step 4: Document the feature**

In `README.md`, add a section after the "Admin console" section:

```markdown
## Deposits, withdrawals and assets

- **Deposit:** `/deposit`. Methods: crypto (token and network, the address comes from `/manage/wallets`), bank transfer (details come from `/manage/bank-details`, by country) and buy crypto (shows Changelly or Paybis steps with the user's address). The user copies the destination, sends the money, enters the amount and uploads a payment proof (PNG, JPEG, WebP or PDF, 5 MB), and a pending transfer is created. Nothing is credited until an admin confirms the amount actually received in `/manage/payments`.
- **Withdraw:** `/withdraw`, crypto or bank transfer. A request locks the funds immediately. An admin approves (the funds leave) or declines with a reason (the funds return) in `/manage/withdrawals`. Suspended users and users with withdrawals locked cannot request.
- **Real account only.** Deposits and withdrawals use the real account; the demo account is funded by admins.
- **Limits:** deposits from $10 to $500,000, withdrawals from $10, no fees. Change them in `src/lib/transfers/labels.ts`.
- **Assets:** `/assets` shows the balance, the crypto and fiat split, recent ledger activity and every enabled fiat and crypto asset.
- Payment proofs are stored in Postgres (`TransferProof`) and served only to their owner and to admins through `/api/transfers/<id>/proof`.
```

- [ ] **Step 5: Fix one spec sentence, then commit**

In `docs/superpowers/specs/2026-12-06-deposit-withdraw-assets-design.md`, in the "Proof tests" bullet replace "a path-like file name cannot escape the store" with "a path-like file name is reduced to a safe display name". Then:

```bash
git add e2e/transfers.spec.ts README.md docs/superpowers/specs/2026-12-06-deposit-withdraw-assets-design.md
git commit -m "test: end-to-end deposit, withdrawal, lock and Move money flows; docs

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 18: Full verification

**Files:** none (verification only).

- [ ] **Step 1: Static checks and unit tests**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: clean; all unit tests pass.

- [ ] **Step 2: Database tests**

Run: `pnpm test:db`
Expected: all pass (the earlier 132 plus the new transfer, queue, bank, assets and authorization tests).

- [ ] **Step 3: Production build**

Stop the dev server, then run: `pnpm build`
Expected: the build succeeds, with `/deposit`, `/withdraw`, `/assets`, `/manage/payments`, `/manage/withdrawals`, `/manage/bank-details` and `/api/transfers/[id]/proof` in the route list. If the build reports a Server-to-Client prop error or a Node-module import in a client bundle, the culprit is a client component importing `rules.ts` or another server module: it may import only `labels.ts`, `copy-gate.ts` and type-only imports.

- [ ] **Step 4: End-to-end**

Restart the dev server and run: `pnpm e2e`
Expected: all pass.

- [ ] **Step 5: Hand off to the final review**

The executing skill's final whole-branch review follows. Give the reviewer the Review Focus list at the top of this plan verbatim.


---

