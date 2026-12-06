# Ledger and Wallets Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every user a DEMO and a REAL account backed by an append-only, database-guarded ledger with derived balances, an admin-controlled asset catalog and deposit-address config, and an audit log; wire the header balance to it.

**Architecture:** Prisma models plus raw-SQL constraints (non-negative balance, append-only triggers, partial unique indexes). One write path, `post()`, runs inside a DB transaction, inserts `LedgerEntry` rows and increments a `Balance` cache whose `CHECK (amount >= 0)` enforces no overdraft under concurrency. Admin functions, holds, reads and deposit-address config sit on top. The two Foundation seams (`getAccountBalances`, `getAccountSummary`) keep their signatures and delegate to the new library.

**Tech Stack:** Next.js 16.5 App Router, TypeScript strict, Prisma 7.10.1 (`prisma-client` generator, `@prisma/adapter-pg`), Postgres 17 (Docker, host port 5440), Better Auth 1.7.29, Vitest 4.1.12, Playwright 1.65.2 (Edge), pnpm 12.

**Spec:** `docs/superpowers/specs/2026-12-06-ledger-wallets-core-design.md` (the spec wins on any conflict; record a `Ruling:` for every deviation).

## Global Constraints

- Money columns are Postgres `numeric(38,18)`. In TypeScript money is `Prisma.Decimal` or a plain decimal `string`. **Never use a JS `number` for money** except converting to `number` at the UI edge (the two seams).
- Amount strings must match `^-?\d+(\.\d+)?$` (no exponents, no spaces), be non-zero, have at most the asset's `scale` decimal places (crypto 8, fiat 4, stock 6) and be smaller than 1e18 in absolute value.
- `LedgerEntry` and `AuditLog` are append-only (DB triggers). `Balance.amount >= 0` is a DB CHECK. Nothing except `post()` writes `LedgerEntry` or `Balance`.
- Admin functions verify the actor with a fresh DB lookup (`role === "ADMIN"`); they never trust a role passed in by the caller.
- No deposit address is seeded. Crypto deposit networks: ETH on ERC20; BTC on BITCOIN; USDT on ERC20, TRC20, BEP20; USDC on ERC20, BEP20.
- Values shown in the UI are USD only in v1.
- Admin credits are `ADMIN_ADJUSTMENT`, never `DEPOSIT`. `getAccountSummary` covers the REAL account only.
- Existing suites stay green: 94 unit tests (`pnpm test`) and 25 e2e tests (`pnpm e2e`). New DB tests run with `pnpm test:db` and are excluded from `pnpm test`.
- Commit messages end with the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` (second `-m`).
- `AGENTS.md` warns this Next.js version has breaking changes. This plan touches Next code only in Task 11 (a one-prop change in client/server components, no new Next APIs).
- Work on the `ledger-core` branch.

## Review Focus

Input classes the spec implies, each pinned by a test in the owning task:

1. Two concurrent submissions with the same idempotency key credit exactly once and both resolve to the same group (Task 4).
2. Hostile amount strings (`"1e3"`, `"-0"`, `""`, `"0.000000001"` on an 8-scale asset, `"1000000000000000000"`) are rejected, and a rejected posting leaves no entries, balances or audit rows (Tasks 3, 4, 5).
3. An admin function called with a normal user's id, or an id that does not exist, is refused and writes nothing (Task 5).
4. A per-user *disabled* deposit-address override hides the address even when a global one is enabled; DEMO and REAL addresses never leak into each other (Task 8).
5. A legacy user with no `TradingAccount` rows, or a database failure while loading balances, does not crash the shell: balances come back as zero (Task 11).

## File Structure

```
vitest.config.mts                     (modify) exclude *.db.test.ts from the unit run
vitest.db.config.mts                  (create) DB integration run
src/test/test-db-url.ts               (create) derives/validates the *_test database URL
src/test/db-global-setup.ts           (create) creates the test DB and migrates it
src/test/db.ts                        (create) prisma handle + resetDb()
src/test/fixtures.ts                  (create) seedTestAssets(), createUser()
prisma/schema.prisma                  (modify) new models and enums
prisma/migrations/<ts>_ledger_core/   (create) generated SQL + hand-added constraints
src/lib/ledger/errors.ts              typed domain errors
src/lib/ledger/types.ts               Db type
src/lib/ledger/decimal.ts             amount parsing
src/lib/ledger/guard.ts               assertAdmin
src/lib/ledger/post.ts                post(), runInTx(), runPosting()
src/lib/ledger/admin.ts               adminCredit/Debit/Set, resetDemoAccount
src/lib/ledger/holds.ts               holdFunds, releaseHold, settleHold
src/lib/ledger/balances.ts            getBalances, getTotalValueUsd
src/lib/ledger/history.ts             listEntries
src/lib/ledger/reconcile.ts           reconcile
src/lib/ledger/cli-args.ts            parseCreditArgs
src/lib/accounts.ts                   ensureTradingAccounts, getAccountId, provisionAccountsSafely
src/lib/audit.ts                      writeAudit
src/lib/catalog.ts                    getAsset, setAssetPrice
src/lib/catalog-seed.ts               seedCatalog
src/lib/wallets/networks.ts           NETWORKS, ASSET_NETWORKS, validateAddress
src/lib/wallets/deposit-address.ts    setDepositAddress, resolveDepositAddress, listDepositOptions
src/lib/balances.ts, summary.ts       (modify) seam bodies
prisma/data/assets.ts                 reference catalog (168 assets)
prisma/seed.ts                        (modify) accounts for admin + catalog
scripts/ledger-credit.ts              CLI
```

---

### Task 1: Test database harness

**Files:**
- Modify: `vitest.config.mts`, `package.json`
- Create: `vitest.db.config.mts`, `src/test/test-db-url.ts`, `src/test/db-global-setup.ts`, `src/test/db.ts`
- Test: `src/test/test-db-url.test.ts`, `src/test/harness.db.test.ts`

**Interfaces:**
- Produces: `testDatabaseUrl(): string`; `db` (the shared `PrismaClient`) and `resetDb(): Promise<void>` from `@/test/db`; script `pnpm test:db`.

- [ ] **Step 1: Write the failing unit test**

`src/test/test-db-url.test.ts`:

```ts
import { afterEach, describe, expect, it } from "vitest";
import { testDatabaseUrl } from "@/test/test-db-url";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("testDatabaseUrl", () => {
  it("swaps the database name for primestone_test", () => {
    delete process.env.TEST_DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://u:p@localhost:5440/primestone";
    expect(testDatabaseUrl()).toBe("postgresql://u:p@localhost:5440/primestone_test");
  });

  it("is stable when DATABASE_URL already points at the test database", () => {
    delete process.env.TEST_DATABASE_URL;
    process.env.DATABASE_URL = "postgresql://u:p@localhost:5440/primestone_test";
    expect(testDatabaseUrl()).toBe("postgresql://u:p@localhost:5440/primestone_test");
  });

  it("honours TEST_DATABASE_URL when it ends in _test", () => {
    process.env.TEST_DATABASE_URL = "postgresql://u:p@db:5432/other_test";
    expect(testDatabaseUrl()).toBe("postgresql://u:p@db:5432/other_test");
  });

  it("refuses a TEST_DATABASE_URL that is not a _test database", () => {
    process.env.TEST_DATABASE_URL = "postgresql://u:p@db:5432/primestone";
    expect(() => testDatabaseUrl()).toThrow(/_test/);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm exec vitest run src/test/test-db-url.test.ts`
Expected: FAIL, cannot resolve `@/test/test-db-url`.

- [ ] **Step 3: Implement the URL helper**

`src/test/test-db-url.ts`:

```ts
/** The database every DB integration test runs against. It can never be the dev or production database. */
export function testDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  const base = explicit ?? process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is not set");
  const url = new URL(base);
  if (!explicit) url.pathname = "/primestone_test";
  const name = url.pathname.slice(1);
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(`Refusing to use database "${name}" for tests: the name must end in _test`);
  }
  return url.toString();
}
```

- [ ] **Step 4: Run the unit test to verify it passes**

Run: `pnpm exec vitest run src/test/test-db-url.test.ts`
Expected: PASS 4/4.

- [ ] **Step 5: Write the failing harness test**

`src/test/harness.db.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { db, resetDb } from "@/test/db";

describe("DB test harness", () => {
  it("runs against the test database, never the dev one", async () => {
    const rows = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    expect(rows[0].name).toBe("primestone_test");
  });

  it("resetDb empties every table", async () => {
    await db.user.create({
      data: { id: "u1", name: "T", email: "t@example.com", firstName: "T", lastName: "U", country: "GB", phone: "+442071234567" },
    });
    await resetDb();
    expect(await db.user.count()).toBe(0);
  });
});
```

- [ ] **Step 6: Run it to verify it fails**

Run: `pnpm exec vitest run --config vitest.db.config.mts`
Expected: FAIL, the config file does not exist.

- [ ] **Step 7: Implement the harness**

`vitest.db.config.mts`:

```ts
import "dotenv/config";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { testDatabaseUrl } from "./src/test/test-db-url";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.db.test.ts"],
    globalSetup: ["./src/test/db-global-setup.ts"],
    fileParallelism: false, // every file shares one database
    env: { DATABASE_URL: testDatabaseUrl() },
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
```

`src/test/db-global-setup.ts`:

```ts
import "dotenv/config";
import { execSync } from "node:child_process";
import { Client } from "pg";
import { testDatabaseUrl } from "./test-db-url";

/** Creates the test database if it is missing and brings it to the latest migration. */
export default async function setup() {
  const url = testDatabaseUrl();
  const name = new URL(url).pathname.slice(1);
  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";

  const client = new Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const found = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (found.rowCount === 0) await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }

  execSync("pnpm exec prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url },
  });
}
```

`src/test/db.ts`:

```ts
import { prisma } from "@/lib/db";

export const db = prisma;

function assertTestDatabase() {
  const name = new URL(process.env.DATABASE_URL ?? "postgresql://x/none").pathname.slice(1);
  if (!name.endsWith("_test")) throw new Error(`resetDb refused: "${name}" is not a test database`);
}

/** Empties every table. Row triggers do not fire on TRUNCATE, so append-only tables can be reset in tests. */
export async function resetDb() {
  assertTestDatabase();
  const rows = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (rows.length === 0) return;
  const list = rows.map((r) => `"${r.tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}
```

`vitest.config.mts` (replace the `test` block):

```ts
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "src/**/*.db.test.ts"],
  },
});
```

`package.json` scripts: add `"test:db": "vitest run --config vitest.db.config.mts",` after `"test:watch"`.

- [ ] **Step 8: Run both suites**

Run: `pnpm test:db` then `pnpm test`
Expected: `test:db` PASS 2/2 (it creates `primestone_test` on first run); `pnpm test` still reports the existing 94 tests plus 4 new (98 total), and does not run `harness.db.test.ts`.

- [ ] **Step 9: Commit**

```bash
git add vitest.config.mts vitest.db.config.mts package.json src/test
git commit -m "test: database integration harness (primestone_test, test:db)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Schema, migration and database guarantees

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_ledger_core/migration.sql` (generated, then extended)
- Test: `src/lib/ledger/constraints.db.test.ts`

**Interfaces:**
- Produces: Prisma models `Asset`, `TradingAccount`, `LedgerEntry`, `Balance`, `DepositAddress`, `AuditLog`; enums `AssetKind`, `AccountMode`, `Bucket`, `LedgerEntryType`; relation `User.tradingAccounts`. Prisma client accessors `db.asset`, `db.tradingAccount`, `db.ledgerEntry`, `db.balance`, `db.depositAddress`, `db.auditLog`.

- [ ] **Step 1: Add the models**

In `prisma/schema.prisma`, add `tradingAccounts TradingAccount[]` to `model User` (after `accounts Account[]`), and append:

```prisma
enum AssetKind {
  FIAT
  CRYPTO
  STOCK
}

enum AccountMode {
  DEMO
  REAL
}

enum Bucket {
  AVAILABLE
  LOCKED
}

enum LedgerEntryType {
  DEPOSIT
  WITHDRAWAL
  ADMIN_ADJUSTMENT
  DEMO_RESET
  HOLD
  RELEASE
}

model Asset {
  id             String           @id @default(cuid())
  symbol         String           @unique
  name           String
  kind           AssetKind
  scale          Int
  priceUsd       Decimal          @db.Decimal(38, 18)
  priceSource    String           @default("SEED")
  priceUpdatedAt DateTime         @default(now())
  enabled        Boolean          @default(true)
  sortOrder      Int              @default(0)
  entries        LedgerEntry[]
  balances       Balance[]
  depositAddresses DepositAddress[]
}

model TradingAccount {
  id        String        @id @default(cuid())
  userId    String
  mode      AccountMode
  createdAt DateTime      @default(now())
  user      User          @relation(fields: [userId], references: [id], onDelete: Restrict)
  entries   LedgerEntry[]
  balances  Balance[]

  @@unique([userId, mode])
}

model LedgerEntry {
  id             String          @id @default(cuid())
  accountId      String
  assetId        String
  bucket         Bucket
  amount         Decimal         @db.Decimal(38, 18)
  usdPrice       Decimal         @db.Decimal(38, 18)
  type           LedgerEntryType
  groupId        String
  idempotencyKey String?
  legIndex       Int             @default(0)
  actorId        String?
  reason         String?
  reference      String?
  createdAt      DateTime        @default(now())
  account        TradingAccount  @relation(fields: [accountId], references: [id], onDelete: Restrict)
  asset          Asset           @relation(fields: [assetId], references: [id], onDelete: Restrict)

  @@unique([idempotencyKey, legIndex])
  @@index([accountId, createdAt(sort: Desc)])
  @@index([groupId])
}

model Balance {
  accountId String
  assetId   String
  bucket    Bucket
  amount    Decimal        @db.Decimal(38, 18)
  account   TradingAccount @relation(fields: [accountId], references: [id], onDelete: Restrict)
  asset     Asset          @relation(fields: [assetId], references: [id], onDelete: Restrict)

  @@id([accountId, assetId, bucket])
}

model DepositAddress {
  id        String      @id @default(cuid())
  assetId   String
  network   String
  mode      AccountMode
  userId    String?
  address   String
  enabled   Boolean     @default(true)
  updatedAt DateTime    @updatedAt
  asset     Asset       @relation(fields: [assetId], references: [id], onDelete: Restrict)
  user      User?       @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model AuditLog {
  id         String   @id @default(cuid())
  actorId    String?
  action     String
  targetType String
  targetId   String
  userId     String?
  meta       Json?
  createdAt  DateTime @default(now())

  @@index([userId, createdAt(sort: Desc)])
  @@index([actorId, createdAt(sort: Desc)])
}
```

Also add `depositAddresses DepositAddress[]` to `model User`.

- [ ] **Step 2: Generate the migration without applying it**

Run: `pnpm exec prisma migrate dev --name ledger_core --create-only`
Expected: creates `prisma/migrations/<timestamp>_ledger_core/migration.sql`. Do not apply it yet.

- [ ] **Step 3: Write the failing constraint tests**

`src/lib/ledger/constraints.db.test.ts`:

```ts
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, resetDb } from "@/test/db";

async function base() {
  const userId = randomUUID();
  await db.user.create({
    data: { id: userId, name: "T", email: `${userId}@example.com`, firstName: "T", lastName: "U", country: "GB", phone: "+442071234567" },
  });
  const account = await db.tradingAccount.create({ data: { userId, mode: "REAL" } });
  const asset = await db.asset.create({ data: { symbol: "USD", name: "US Dollar", kind: "FIAT", scale: 4, priceUsd: "1" } });
  return { userId, account, asset };
}

const entryData = (accountId: string, assetId: string, amount = "5") => ({
  accountId, assetId, bucket: "AVAILABLE" as const, amount, usdPrice: "1", type: "ADMIN_ADJUSTMENT" as const, groupId: randomUUID(),
});

beforeEach(resetDb);

describe("database guarantees", () => {
  it("rejects a negative balance", async () => {
    const { account, asset } = await base();
    await expect(
      db.balance.create({ data: { accountId: account.id, assetId: asset.id, bucket: "AVAILABLE", amount: "-1" } }),
    ).rejects.toThrow();
  });

  it("rejects a zero ledger amount", async () => {
    const { account, asset } = await base();
    await expect(db.ledgerEntry.create({ data: entryData(account.id, asset.id, "0") })).rejects.toThrow();
  });

  it("makes ledger entries append-only", async () => {
    const { account, asset } = await base();
    const entry = await db.ledgerEntry.create({ data: entryData(account.id, asset.id) });
    await expect(db.ledgerEntry.update({ where: { id: entry.id }, data: { reason: "edited" } })).rejects.toThrow(/append-only/);
    await expect(db.ledgerEntry.delete({ where: { id: entry.id } })).rejects.toThrow(/append-only/);
    expect(await db.ledgerEntry.count()).toBe(1);
  });

  it("makes the audit log append-only", async () => {
    const row = await db.auditLog.create({ data: { action: "x", targetType: "t", targetId: "1" } });
    await expect(db.auditLog.update({ where: { id: row.id }, data: { action: "y" } })).rejects.toThrow(/append-only/);
    await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
  });

  it("allows one global deposit address per asset, network and mode", async () => {
    const { asset } = await base();
    const row = { assetId: asset.id, network: "ERC20", mode: "REAL" as const, address: "0xabc" };
    await db.depositAddress.create({ data: row });
    await expect(db.depositAddress.create({ data: row })).rejects.toThrow();
    await db.depositAddress.create({ data: { ...row, mode: "DEMO" } });
  });

  it("allows one override per user, alongside the global address", async () => {
    const { asset, userId } = await base();
    const row = { assetId: asset.id, network: "ERC20", mode: "REAL" as const, address: "0xabc" };
    await db.depositAddress.create({ data: row });
    await db.depositAddress.create({ data: { ...row, userId } });
    await expect(db.depositAddress.create({ data: { ...row, userId } })).rejects.toThrow();
  });
});
```

- [ ] **Step 4: Run it to verify it fails**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/ledger/constraints.db.test.ts`
Expected: FAIL. The global setup applies the generated migration, but `db.asset` is not yet generated, so the tests throw "Cannot read properties of undefined".

- [ ] **Step 5: Add the hand-written SQL, then generate the client**

Append to the generated `migration.sql`:

```sql
-- Guarantees that must hold even if application code has a bug.
ALTER TABLE "Balance" ADD CONSTRAINT "Balance_amount_nonnegative" CHECK ("amount" >= 0);
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_amount_nonzero" CHECK ("amount" <> 0);

CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% on "%" is not allowed: the table is append-only', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "LedgerEntry_append_only" BEFORE UPDATE OR DELETE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER "AuditLog_append_only" BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

CREATE UNIQUE INDEX "DepositAddress_global_key"
  ON "DepositAddress" ("assetId", "network", "mode") WHERE "userId" IS NULL;
CREATE UNIQUE INDEX "DepositAddress_user_key"
  ON "DepositAddress" ("assetId", "network", "mode", "userId") WHERE "userId" IS NOT NULL;

-- Every existing user gets a DEMO and a REAL account.
INSERT INTO "TradingAccount" ("id", "userId", "mode", "createdAt")
SELECT 'ta_' || md5(u."id" || m.mode), u."id", m.mode::"AccountMode", CURRENT_TIMESTAMP
FROM "user" u CROSS JOIN (VALUES ('DEMO'), ('REAL')) AS m(mode)
ON CONFLICT ("userId", "mode") DO NOTHING;
```

Run: `pnpm exec prisma generate`

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/ledger/constraints.db.test.ts`
Expected: PASS 6/6. If the append-only assertions fail only on the message text, inspect the thrown error, match on the text the adapter really exposes, and record a `Ruling:`.

- [ ] **Step 7: Apply to the dev DB and verify the backfill**

Run: `pnpm db:deploy`
Then: `docker exec primestone-db psql -U primestone -d primestone -c "SELECT count(*) AS users, (SELECT count(*) FROM \"TradingAccount\") AS accounts FROM \"user\";"`
Expected: `accounts` equals twice `users` (every existing dev user, including the admin and leftover e2e users, has both accounts).

- [ ] **Step 8: Commit**

```bash
git add prisma src/lib/ledger/constraints.db.test.ts
git commit -m "feat: ledger schema with DB-level guarantees and account backfill" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Domain foundations (errors, amounts, accounts, audit, fixtures)

**Files:**
- Create: `src/lib/ledger/errors.ts`, `src/lib/ledger/types.ts`, `src/lib/ledger/decimal.ts`, `src/lib/ledger/guard.ts`, `src/lib/accounts.ts`, `src/lib/audit.ts`, `src/lib/catalog.ts`, `src/test/fixtures.ts`
- Test: `src/lib/ledger/decimal.test.ts`, `src/lib/accounts.db.test.ts`

**Interfaces:**
- Produces:
  - `LedgerError`, `ValidationError`, `NotFoundError`, `NotAdminError`, `InsufficientFundsError(symbol, bucket, requested)`.
  - `type Db = PrismaClient | Prisma.TransactionClient`.
  - `type Amount = string | Prisma.Decimal`; `toDecimal(v)`, `parseAmount(v, scale)` (non-zero, within scale), `requirePositive(v)`, `ZERO`.
  - `assertAdmin(db: Db, actorId: string): Promise<void>`.
  - `ensureTradingAccounts(db: Db, userId): Promise<Record<AccountMode, string>>`, `getAccountId(db, userId, mode)`, `provisionAccountsSafely(db, userId)`.
  - `writeAudit(db: Db, { actorId, action, targetType, targetId, userId?, meta? })`.
  - `getAsset(db: Db, symbol): Promise<Asset>` (throws `NotFoundError`).
  - Fixtures: `seedTestAssets()` (USD fiat 4 at 1; BTC crypto 8 at 45000; ETH crypto 8 at 1500; USDT, USDC crypto 8 at 1; AAPL stock 6 at 300), `createUser(role?)` returning `{ user, accountIds: { DEMO, REAL } }`.

- [ ] **Step 1: Write the failing unit test for amounts**

`src/lib/ledger/decimal.test.ts`:

```ts
import { Prisma } from "@/generated/prisma/client";
import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/ledger/errors";
import { parseAmount, requirePositive, toDecimal } from "@/lib/ledger/decimal";

describe("amounts", () => {
  it("parses plain decimal strings exactly", () => {
    expect(parseAmount("0.1", 8).plus("0.2").toFixed()).toBe("0.3");
    expect(parseAmount("-12.5", 4).toFixed()).toBe("-12.5");
    expect(toDecimal(new Prisma.Decimal("3")).toFixed()).toBe("3");
  });

  it.each(["1e3", "", " ", "abc", "1,000", "1.", ".5", "--1", "NaN", "Infinity", "0x10"])("rejects %j", (bad) => {
    expect(() => toDecimal(bad)).toThrow(ValidationError);
  });

  it("rejects zero, negative zero and too many decimals for the scale", () => {
    expect(() => parseAmount("0", 8)).toThrow(/zero/);
    expect(() => parseAmount("-0", 8)).toThrow(/zero/);
    expect(() => parseAmount("0.000000001", 8)).toThrow(/decimal places/);
    expect(parseAmount("0.00000001", 8).toFixed()).toBe("0.00000001");
  });

  it("rejects absurdly large values", () => {
    expect(() => parseAmount("1000000000000000000", 4)).toThrow(/too large/);
    expect(parseAmount("999999999999999999", 4).toFixed()).toBe("999999999999999999");
  });

  it("requirePositive refuses zero and negatives", () => {
    expect(requirePositive("5").toFixed()).toBe("5");
    expect(() => requirePositive("-5")).toThrow(/greater than zero/);
    expect(() => requirePositive("0")).toThrow(/greater than zero/);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm exec vitest run src/lib/ledger/decimal.test.ts`
Expected: FAIL, cannot resolve `@/lib/ledger/errors`.

- [ ] **Step 3: Implement errors, types and amounts**

`src/lib/ledger/errors.ts`:

```ts
export class LedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}
export class ValidationError extends LedgerError {}
export class NotFoundError extends LedgerError {}
export class NotAdminError extends LedgerError {
  constructor() {
    super("Administrator access required");
  }
}
export class InsufficientFundsError extends LedgerError {
  constructor(
    readonly symbol: string,
    readonly bucket: string,
    readonly requested: string,
  ) {
    super(`Insufficient ${bucket.toLowerCase()} ${symbol} balance`);
  }
}
```

`src/lib/ledger/types.ts`:

```ts
import type { Prisma, PrismaClient } from "@/generated/prisma/client";

/** A client or an open transaction. Functions that start their own transaction take a PrismaClient instead. */
export type Db = PrismaClient | Prisma.TransactionClient;
```

`src/lib/ledger/decimal.ts`:

```ts
import { Prisma } from "@/generated/prisma/client";
import { ValidationError } from "@/lib/ledger/errors";

export type Amount = string | Prisma.Decimal;

export const ZERO = new Prisma.Decimal(0);
const PLAIN = /^-?\d+(\.\d+)?$/;
const LIMIT = new Prisma.Decimal("1e18");

/** Strings must be plain decimals: no exponents, separators or spaces. JS numbers are not accepted at all. */
export function toDecimal(value: Amount): Prisma.Decimal {
  let decimal: Prisma.Decimal;
  if (typeof value === "string") {
    if (!PLAIN.test(value)) throw new ValidationError(`Invalid amount "${value}"`);
    decimal = new Prisma.Decimal(value);
  } else {
    decimal = value;
    if (!decimal.isFinite()) throw new ValidationError("Invalid amount");
  }
  if (decimal.abs().gte(LIMIT)) throw new ValidationError("Amount is too large");
  return decimal;
}

/** A signed, non-zero amount with no more decimal places than the asset allows. */
export function parseAmount(value: Amount, scale: number): Prisma.Decimal {
  const decimal = toDecimal(value);
  if (decimal.isZero()) throw new ValidationError("Amount must not be zero");
  if (decimal.decimalPlaces() > scale) {
    throw new ValidationError(`Amount has too many decimal places (maximum ${scale})`);
  }
  return decimal;
}

export function requirePositive(value: Amount): Prisma.Decimal {
  const decimal = toDecimal(value);
  if (!decimal.gt(0)) throw new ValidationError("Amount must be greater than zero");
  return decimal;
}
```

- [ ] **Step 4: Run the unit test to verify it passes**

Run: `pnpm exec vitest run src/lib/ledger/decimal.test.ts`
Expected: PASS. (`" "` and `"."`-style inputs are covered by the regex.)

- [ ] **Step 5: Write the failing DB test**

`src/lib/accounts.db.test.ts`:

```ts
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ensureTradingAccounts, getAccountId, provisionAccountsSafely } from "@/lib/accounts";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { assertAdmin } from "@/lib/ledger/guard";
import { NotAdminError, NotFoundError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

beforeEach(resetDb);

describe("trading accounts", () => {
  it("creates one DEMO and one REAL account, idempotently and under concurrency", async () => {
    const { user } = await createUser();
    await db.tradingAccount.deleteMany({ where: { userId: user.id } });

    const results = await Promise.all(Array.from({ length: 5 }, () => ensureTradingAccounts(db, user.id)));

    expect(await db.tradingAccount.count({ where: { userId: user.id } })).toBe(2);
    expect(new Set(results.map((r) => r.REAL)).size).toBe(1);
    expect(results[0].DEMO).not.toBe(results[0].REAL);
  });

  it("getAccountId finds an account and throws NotFoundError otherwise", async () => {
    const { user, accountIds } = await createUser();
    expect(await getAccountId(db, user.id, "REAL")).toBe(accountIds.REAL);
    await expect(getAccountId(db, randomUUID(), "REAL")).rejects.toThrow(NotFoundError);
  });

  it("provisionAccountsSafely never throws", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(provisionAccountsSafely(db, "no-such-user")).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("guards, audit and catalog", () => {
  it("assertAdmin accepts only existing admins", async () => {
    const { user: admin } = await createUser("ADMIN");
    const { user: normal } = await createUser("USER");
    await expect(assertAdmin(db, admin.id)).resolves.toBeUndefined();
    await expect(assertAdmin(db, normal.id)).rejects.toThrow(NotAdminError);
    await expect(assertAdmin(db, randomUUID())).rejects.toThrow(NotAdminError);
  });

  it("writeAudit stores the row", async () => {
    await writeAudit(db, { actorId: "a", action: "balance.credit", targetType: "TradingAccount", targetId: "t", userId: "u", meta: { amount: "5" } });
    const rows = await db.auditLog.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorId: "a", action: "balance.credit", userId: "u", meta: { amount: "5" } });
  });

  it("getAsset finds by symbol or throws NotFoundError", async () => {
    await seedTestAssets();
    expect((await getAsset(db, "BTC")).scale).toBe(8);
    await expect(getAsset(db, "NOPE")).rejects.toThrow(NotFoundError);
  });
});
```

- [ ] **Step 6: Run it to verify it fails**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/accounts.db.test.ts`
Expected: FAIL, cannot resolve `@/lib/accounts`.

- [ ] **Step 7: Implement accounts, audit, guard, catalog and fixtures**

`src/lib/accounts.ts`:

```ts
import { ACCOUNT_MODES, type AccountMode } from "@/lib/mode";
import { NotFoundError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";

/** Makes sure the user has a DEMO and a REAL account. Safe to call repeatedly and concurrently. */
export async function ensureTradingAccounts(db: Db, userId: string): Promise<Record<AccountMode, string>> {
  await db.tradingAccount.createMany({
    data: ACCOUNT_MODES.map((mode) => ({ userId, mode })),
    skipDuplicates: true,
  });
  const rows = await db.tradingAccount.findMany({ where: { userId } });
  const byMode = new Map(rows.map((row) => [row.mode, row.id]));
  return { DEMO: byMode.get("DEMO") as string, REAL: byMode.get("REAL") as string };
}

export async function getAccountId(db: Db, userId: string, mode: AccountMode): Promise<string> {
  const row = await db.tradingAccount.findUnique({ where: { userId_mode: { userId, mode } } });
  if (!row) throw new NotFoundError(`No ${mode} account for user ${userId}`);
  return row.id;
}

/** For auth hooks: a failure here must never break sign-up; the shell creates missing accounts lazily. */
export async function provisionAccountsSafely(db: Db, userId: string): Promise<void> {
  try {
    await ensureTradingAccounts(db, userId);
  } catch (error) {
    console.error("[accounts] could not create trading accounts", error);
  }
}
```

`src/lib/audit.ts`:

```ts
import type { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/lib/ledger/types";

export type AuditInput = {
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  userId?: string | null;
  meta?: Prisma.InputJsonValue;
};

/** Call inside the same transaction as the change being audited. Decimals must be converted to strings first. */
export async function writeAudit(db: Db, input: AuditInput): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: input.actorId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      userId: input.userId ?? null,
      meta: input.meta,
    },
  });
}
```

`src/lib/ledger/guard.ts`:

```ts
import { NotAdminError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";

/** Looks the actor up fresh: a role passed in by the caller is never trusted. */
export async function assertAdmin(db: Db, actorId: string): Promise<void> {
  const user = await db.user.findUnique({ where: { id: actorId }, select: { role: true } });
  if (!user || user.role !== "ADMIN") throw new NotAdminError();
}
```

`src/lib/catalog.ts`:

```ts
import type { Asset } from "@/generated/prisma/client";
import { NotFoundError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";

export async function getAsset(db: Db, symbol: string): Promise<Asset> {
  const asset = await db.asset.findUnique({ where: { symbol } });
  if (!asset) throw new NotFoundError(`Unknown asset ${symbol}`);
  return asset;
}
```

`src/test/fixtures.ts`:

```ts
import { randomUUID } from "node:crypto";
import { ensureTradingAccounts } from "@/lib/accounts";
import { db } from "@/test/db";

export async function seedTestAssets() {
  await db.asset.createMany({
    data: [
      { symbol: "USD", name: "United States Dollar", kind: "FIAT", scale: 4, priceUsd: "1" },
      { symbol: "BTC", name: "Bitcoin", kind: "CRYPTO", scale: 8, priceUsd: "45000" },
      { symbol: "ETH", name: "Ethereum", kind: "CRYPTO", scale: 8, priceUsd: "1500" },
      { symbol: "USDT", name: "Tether", kind: "CRYPTO", scale: 8, priceUsd: "1" },
      { symbol: "USDC", name: "USD Coin", kind: "CRYPTO", scale: 8, priceUsd: "1" },
      { symbol: "AAPL", name: "Apple", kind: "STOCK", scale: 6, priceUsd: "300" },
    ],
  });
}

export async function createUser(role: "USER" | "ADMIN" = "USER") {
  const id = randomUUID();
  const user = await db.user.create({
    data: {
      id, name: "Test User", email: `${id}@example.com`, firstName: "Test", lastName: "User",
      country: "GB", phone: "+442071234567", role,
    },
  });
  const accountIds = await ensureTradingAccounts(db, id);
  return { user, accountIds };
}
```

- [ ] **Step 8: Run both test files**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/accounts.db.test.ts` and `pnpm exec vitest run src/lib/ledger/decimal.test.ts`
Expected: PASS 6/6 and PASS.

- [ ] **Step 9: Typecheck and commit**

Run: `pnpm typecheck`  Expected: no errors.

```bash
git add src
git commit -m "feat: ledger domain foundations (errors, amounts, accounts, audit, guard)" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Posting engine

**Files:**
- Create: `src/lib/ledger/post.ts`
- Test: `src/lib/ledger/post.db.test.ts`

**Interfaces:**
- Consumes: `Db`, `Amount`, `parseAmount`, errors (Task 3); `createUser`, `seedTestAssets` fixtures.
- Produces:
  - `type Leg = { accountId: string; symbol: string; bucket: Bucket; amount: Amount }`
  - `type PostInput = { legs: Leg[]; type: LedgerEntryType; actorId?: string | null; reason?: string | null; reference?: string | null; idempotencyKey?: string | null }`
  - `type PostResult = { groupId: string | null; entries: LedgerEntry[]; replayed: boolean }`
  - `post(tx: Prisma.TransactionClient, input): Promise<PostResult>`
  - `runInTx(db: PrismaClient, key: string | null | undefined, fn: (tx) => Promise<PostResult>): Promise<PostResult>` (transaction + idempotent replay on unique violation)
  - `runPosting(db: PrismaClient, input, afterPost?: (tx, result) => Promise<void>): Promise<PostResult>`
  - `loadGroupByKey(db: Db, key): Promise<PostResult | null>`

- [ ] **Step 1: Write the failing tests**

`src/lib/ledger/post.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { InsufficientFundsError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { runPosting } from "@/lib/ledger/post";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let accountId: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  accountId = (await createUser()).accountIds.REAL;
});

const credit = (amount: string, extra: Record<string, unknown> = {}, symbol = "USD") =>
  runPosting(db, {
    legs: [{ accountId, symbol, bucket: "AVAILABLE", amount }],
    type: "ADMIN_ADJUSTMENT",
    ...extra,
  });

async function available(symbol = "USD") {
  const asset = await db.asset.findUniqueOrThrow({ where: { symbol } });
  const row = await db.balance.findUnique({
    where: { accountId_assetId_bucket: { accountId, assetId: asset.id, bucket: "AVAILABLE" } },
  });
  return row?.amount.toFixed() ?? "none";
}

describe("post", () => {
  it("writes the entry, the balance and the price snapshot together", async () => {
    const result = await credit("100", { actorId: "admin-1", reason: "seed money", reference: "ref:1" });
    expect(result.replayed).toBe(false);
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({ bucket: "AVAILABLE", type: "ADMIN_ADJUSTMENT", actorId: "admin-1", reason: "seed money", reference: "ref:1" });
    expect(result.entries[0].usdPrice.toFixed()).toBe("1");
    expect(await available()).toBe("100");
  });

  it("snapshots the asset price at posting time", async () => {
    const result = await credit("0.5", {}, "BTC");
    expect(result.entries[0].usdPrice.toFixed()).toBe("45000");
  });

  it("refuses to overdraw and leaves nothing behind", async () => {
    await expect(credit("-10")).rejects.toThrow(InsufficientFundsError);
    expect(await db.ledgerEntry.count()).toBe(0);
    expect(await available()).toBe("none");
  });

  it("rolls back every leg when one leg fails", async () => {
    await expect(
      runPosting(db, {
        legs: [
          { accountId, symbol: "BTC", bucket: "AVAILABLE", amount: "1" },
          { accountId, symbol: "USD", bucket: "AVAILABLE", amount: "-10" },
        ],
        type: "ADMIN_ADJUSTMENT",
      }),
    ).rejects.toThrow(InsufficientFundsError);
    expect(await db.ledgerEntry.count()).toBe(0);
    expect(await available("BTC")).toBe("none");
  });

  it.each(["1e3", "0", "-0", "", "0.000000001", "1000000000000000000"])("rejects the amount %j and writes nothing", async (bad) => {
    await expect(credit(bad, {}, "BTC")).rejects.toThrow(ValidationError);
    expect(await db.ledgerEntry.count()).toBe(0);
  });

  it("rejects empty postings, unknown or disabled assets and unknown accounts", async () => {
    await expect(runPosting(db, { legs: [], type: "ADMIN_ADJUSTMENT" })).rejects.toThrow(ValidationError);
    await expect(credit("1", {}, "NOPE")).rejects.toThrow(NotFoundError);
    await db.asset.update({ where: { symbol: "AAPL" }, data: { enabled: false } });
    await expect(credit("1", {}, "AAPL")).rejects.toThrow(/disabled/);
    await expect(
      runPosting(db, { legs: [{ accountId: "missing", symbol: "USD", bucket: "AVAILABLE", amount: "1" }], type: "ADMIN_ADJUSTMENT" }),
    ).rejects.toThrow(NotFoundError);
  });

  it("replays an idempotency key without posting twice", async () => {
    const first = await credit("100", { idempotencyKey: "k1" });
    const second = await credit("100", { idempotencyKey: "k1" });
    expect(second.replayed).toBe(true);
    expect(second.groupId).toBe(first.groupId);
    expect(await db.ledgerEntry.count()).toBe(1);
    expect(await available()).toBe("100");
  });

  it("credits exactly once when the same key is submitted concurrently", async () => {
    const results = await Promise.all([credit("100", { idempotencyKey: "race" }), credit("100", { idempotencyKey: "race" })]);
    expect(new Set(results.map((r) => r.groupId)).size).toBe(1);
    expect(results.filter((r) => r.replayed)).toHaveLength(1);
    expect(await db.ledgerEntry.count()).toBe(1);
    expect(await available()).toBe("100");
  });

  it("never lets parallel debits take the balance below zero", async () => {
    await credit("10");
    const attempts = await Promise.allSettled(Array.from({ length: 20 }, () => credit("-1")));
    const ok = attempts.filter((a) => a.status === "fulfilled");
    const failed = attempts.filter((a) => a.status === "rejected");
    expect(ok).toHaveLength(10);
    expect(failed).toHaveLength(10);
    for (const f of failed) expect((f as PromiseRejectedResult).reason).toBeInstanceOf(InsufficientFundsError);
    expect(await available()).toBe("0");
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/ledger/post.db.test.ts`
Expected: FAIL, cannot resolve `@/lib/ledger/post`.

- [ ] **Step 3: Implement `post.ts`**

```ts
import { randomUUID } from "node:crypto";
import { Prisma, type LedgerEntry, type PrismaClient } from "@/generated/prisma/client";
import type { Bucket, LedgerEntryType } from "@/generated/prisma/enums";
import { parseAmount, type Amount } from "@/lib/ledger/decimal";
import { InsufficientFundsError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import type { Db } from "@/lib/ledger/types";

export type Leg = { accountId: string; symbol: string; bucket: Bucket; amount: Amount };
export type PostInput = {
  legs: Leg[];
  type: LedgerEntryType;
  actorId?: string | null;
  reason?: string | null;
  reference?: string | null;
  idempotencyKey?: string | null;
};
export type PostResult = { groupId: string | null; entries: LedgerEntry[]; replayed: boolean };

// Under heavy parallel use a transaction may wait for a pooled connection.
const TX_OPTIONS = { maxWait: 10_000, timeout: 20_000 };

const isUniqueViolation = (error: unknown) =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";

function isNegativeBalance(error: unknown): boolean {
  const text = `${(error as Error)?.message ?? ""} ${JSON.stringify((error as { meta?: unknown })?.meta ?? {})}`;
  return text.includes("Balance_amount_nonnegative") || text.includes("23514");
}

export async function loadGroupByKey(db: Db, key: string): Promise<PostResult | null> {
  const entries = await db.ledgerEntry.findMany({ where: { idempotencyKey: key }, orderBy: { legIndex: "asc" } });
  return entries.length > 0 ? { groupId: entries[0].groupId, entries, replayed: true } : null;
}

/**
 * The only function that writes LedgerEntry and Balance. Must run inside a transaction (use runPosting/runInTx).
 * Postgres enforces the no-overdraft rule through the Balance CHECK constraint.
 */
export async function post(tx: Prisma.TransactionClient, input: PostInput): Promise<PostResult> {
  if (input.legs.length === 0) throw new ValidationError("A posting needs at least one leg");
  const key = input.idempotencyKey ?? null;
  if (key) {
    const existing = await loadGroupByKey(tx, key);
    if (existing) return existing;
  }

  const symbols = [...new Set(input.legs.map((leg) => leg.symbol))];
  const assets = await tx.asset.findMany({ where: { symbol: { in: symbols } } });
  const bySymbol = new Map(assets.map((asset) => [asset.symbol, asset]));
  const prepared = input.legs.map((leg, legIndex) => {
    const asset = bySymbol.get(leg.symbol);
    if (!asset) throw new NotFoundError(`Unknown asset ${leg.symbol}`);
    if (!asset.enabled) throw new ValidationError(`${leg.symbol} is disabled`);
    return { leg, asset, legIndex, amount: parseAmount(leg.amount, asset.scale) };
  });

  const accountIds = [...new Set(input.legs.map((leg) => leg.accountId))];
  const accounts = await tx.tradingAccount.count({ where: { id: { in: accountIds } } });
  if (accounts !== accountIds.length) throw new NotFoundError("Unknown trading account");

  const groupId = randomUUID();
  const entries: LedgerEntry[] = [];
  for (const p of prepared) {
    entries.push(
      await tx.ledgerEntry.create({
        data: {
          accountId: p.leg.accountId,
          assetId: p.asset.id,
          bucket: p.leg.bucket,
          amount: p.amount,
          usdPrice: p.asset.priceUsd,
          type: input.type,
          groupId,
          idempotencyKey: key,
          legIndex: p.legIndex,
          actorId: input.actorId ?? null,
          reason: input.reason ?? null,
          reference: input.reference ?? null,
        },
      }),
    );
  }

  // A fixed lock order stops two concurrent postings from deadlocking each other.
  const ordered = [...prepared].sort(
    (a, b) =>
      a.leg.accountId.localeCompare(b.leg.accountId) ||
      a.asset.id.localeCompare(b.asset.id) ||
      a.leg.bucket.localeCompare(b.leg.bucket),
  );
  for (const p of ordered) {
    try {
      await tx.$executeRaw`
        INSERT INTO "Balance" ("accountId", "assetId", "bucket", "amount")
        VALUES (${p.leg.accountId}, ${p.asset.id}, ${p.leg.bucket}::"Bucket", ${p.amount.toFixed()}::numeric)
        ON CONFLICT ("accountId", "assetId", "bucket")
        DO UPDATE SET "amount" = "Balance"."amount" + EXCLUDED."amount"`;
    } catch (error) {
      if (isNegativeBalance(error)) {
        throw new InsufficientFundsError(p.asset.symbol, p.leg.bucket, p.amount.abs().toFixed());
      }
      throw error;
    }
  }

  return { groupId, entries, replayed: false };
}

/** Runs fn in a transaction. If a concurrent request with the same idempotency key won, returns its result. */
export async function runInTx(
  db: PrismaClient,
  idempotencyKey: string | null | undefined,
  fn: (tx: Prisma.TransactionClient) => Promise<PostResult>,
): Promise<PostResult> {
  try {
    return await db.$transaction(fn, TX_OPTIONS);
  } catch (error) {
    if (idempotencyKey && isUniqueViolation(error)) {
      const existing = await loadGroupByKey(db, idempotencyKey);
      if (existing) return existing;
    }
    throw error;
  }
}

/** post() in its own transaction, with an optional step (for example an audit row) in the same transaction. */
export function runPosting(
  db: PrismaClient,
  input: PostInput,
  afterPost?: (tx: Prisma.TransactionClient, result: PostResult) => Promise<void>,
): Promise<PostResult> {
  return runInTx(db, input.idempotencyKey, async (tx) => {
    const result = await post(tx, input);
    if (!result.replayed && afterPost) await afterPost(tx, result);
    return result;
  });
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/ledger/post.db.test.ts`
Expected: PASS 14/14 (the `it.each` expands to six cases). If `InsufficientFundsError` is not thrown because the adapter surfaces the CHECK violation differently, print the caught error, extend `isNegativeBalance` to match its real shape, and record a `Ruling:`. If the concurrent-key test throws instead of replaying, the unique violation arrives with a different error code; match what the adapter really throws in `isUniqueViolation`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/ledger/post.ts src/lib/ledger/post.db.test.ts
git commit -m "feat: atomic, idempotent, overdraft-safe ledger posting" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Admin operations

**Files:**
- Create: `src/lib/ledger/admin.ts`
- Test: `src/lib/ledger/admin.db.test.ts`

**Interfaces:**
- Consumes: `runPosting`, `runInTx`, `post`, `PostResult` (Task 4); `assertAdmin`, `writeAudit`, `getAsset`, `requirePositive`, `toDecimal`.
- Produces (all take `db: PrismaClient`):
  - `adminCredit(db, { actorId, accountId, symbol, amount, reason, idempotencyKey? }): Promise<PostResult>`
  - `adminDebit(db, same)`
  - `adminSet(db, { actorId, accountId, symbol, target, reason, idempotencyKey? }): Promise<PostResult>` (`groupId: null`, no entries when already at target)
  - `resetDemoAccount(db, { actorId, accountId, reason }): Promise<PostResult>`
  - Audit actions: `balance.credit`, `balance.debit`, `balance.set`, `demo.reset`.

- [ ] **Step 1: Write the failing tests**

`src/lib/ledger/admin.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit, adminDebit, adminSet, resetDemoAccount } from "@/lib/ledger/admin";
import { InsufficientFundsError, NotAdminError, ValidationError } from "@/lib/ledger/errors";
import { holdFunds } from "@/lib/ledger/holds";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let admin: string;
let normal: string;
let userId: string;
let real: string;
let demo: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  const target = await createUser("USER");
  normal = target.user.id;
  userId = target.user.id;
  real = target.accountIds.REAL;
  demo = target.accountIds.DEMO;
});

async function bal(accountId: string, symbol: string, bucket: "AVAILABLE" | "LOCKED" = "AVAILABLE") {
  const asset = await db.asset.findUniqueOrThrow({ where: { symbol } });
  const row = await db.balance.findUnique({ where: { accountId_assetId_bucket: { accountId, assetId: asset.id, bucket } } });
  return row?.amount.toFixed() ?? "0";
}

describe("adminCredit / adminDebit", () => {
  it("credits, audits the change and records the actor", async () => {
    const result = await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "250.5", reason: "welcome bonus" });
    expect(result.entries[0]).toMatchObject({ type: "ADMIN_ADJUSTMENT", actorId: admin, reason: "welcome bonus" });
    expect(await bal(real, "USD")).toBe("250.5");
    const audit = await db.auditLog.findMany();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "balance.credit", actorId: admin, userId, targetType: "TradingAccount", targetId: real });
    expect(audit[0].meta).toMatchObject({ symbol: "USD", amount: "250.5", mode: "REAL", reason: "welcome bonus" });
  });

  it("debits within the balance and refuses to overdraw, writing neither entry nor audit", async () => {
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "10", reason: "x" });
    await adminDebit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "4", reason: "fee correction" });
    expect(await bal(real, "USD")).toBe("6");
    const before = await db.auditLog.count();
    await expect(adminDebit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "7", reason: "too much" })).rejects.toThrow(InsufficientFundsError);
    expect(await db.auditLog.count()).toBe(before);
    expect(await db.ledgerEntry.count()).toBe(2);
  });

  it("refuses non-admins and unknown actors and writes nothing", async () => {
    await expect(adminCredit(db, { actorId: normal, accountId: real, symbol: "USD", amount: "1", reason: "x" })).rejects.toThrow(NotAdminError);
    await expect(adminCredit(db, { actorId: "ghost", accountId: real, symbol: "USD", amount: "1", reason: "x" })).rejects.toThrow(NotAdminError);
    expect(await db.ledgerEntry.count()).toBe(0);
    expect(await db.auditLog.count()).toBe(0);
  });

  it("requires a reason and a positive, well-formed amount", async () => {
    const base = { actorId: admin, accountId: real, symbol: "USD" };
    await expect(adminCredit(db, { ...base, amount: "1", reason: "  " })).rejects.toThrow(ValidationError);
    await expect(adminCredit(db, { ...base, amount: "-5", reason: "x" })).rejects.toThrow(ValidationError);
    await expect(adminCredit(db, { ...base, amount: "1e3", reason: "x" })).rejects.toThrow(ValidationError);
    expect(await db.auditLog.count()).toBe(0);
  });

  it("is idempotent for a repeated key", async () => {
    const input = { actorId: admin, accountId: real, symbol: "USD", amount: "5", reason: "x", idempotencyKey: "same" };
    await adminCredit(db, input);
    const again = await adminCredit(db, input);
    expect(again.replayed).toBe(true);
    expect(await bal(real, "USD")).toBe("5");
    expect(await db.auditLog.count()).toBe(1);
  });
});

describe("adminSet", () => {
  it("moves the balance up or down to the target and does nothing when already there", async () => {
    const base = { actorId: admin, accountId: real, symbol: "BTC", reason: "correction" };
    await adminSet(db, { ...base, target: "2" });
    expect(await bal(real, "BTC")).toBe("2");
    await adminSet(db, { ...base, target: "0.5" });
    expect(await bal(real, "BTC")).toBe("0.5");
    const noop = await adminSet(db, { ...base, target: "0.5" });
    expect(noop.groupId).toBeNull();
    expect(await db.ledgerEntry.count()).toBe(2);
    expect((await db.auditLog.findMany({ where: { action: "balance.set" } })).length).toBe(2);
  });

  it("allows a target of zero and refuses a negative target", async () => {
    const base = { actorId: admin, accountId: real, symbol: "USD", reason: "x" };
    await adminSet(db, { ...base, target: "5" });
    await adminSet(db, { ...base, target: "0" });
    expect(await bal(real, "USD")).toBe("0");
    await expect(adminSet(db, { ...base, target: "-1" })).rejects.toThrow(ValidationError);
  });

  it("refuses non-admins", async () => {
    await expect(adminSet(db, { actorId: normal, accountId: real, symbol: "USD", target: "5", reason: "x" })).rejects.toThrow(NotAdminError);
  });
});

describe("resetDemoAccount", () => {
  it("zeroes every available balance of a DEMO account in one group", async () => {
    await adminCredit(db, { actorId: admin, accountId: demo, symbol: "USD", amount: "100", reason: "x" });
    await adminCredit(db, { actorId: admin, accountId: demo, symbol: "BTC", amount: "0.25", reason: "x" });
    const result = await resetDemoAccount(db, { actorId: admin, accountId: demo, reason: "monthly reset" });
    expect(result.entries).toHaveLength(2);
    expect(new Set(result.entries.map((e) => e.groupId)).size).toBe(1);
    expect(result.entries.every((e) => e.type === "DEMO_RESET")).toBe(true);
    expect(await bal(demo, "USD")).toBe("0");
    expect(await bal(demo, "BTC")).toBe("0");
    expect(await db.auditLog.count({ where: { action: "demo.reset" } })).toBe(1);
  });

  it("is a no-op on an empty demo account", async () => {
    const result = await resetDemoAccount(db, { actorId: admin, accountId: demo, reason: "x" });
    expect(result.entries).toHaveLength(0);
    expect(result.groupId).toBeNull();
  });

  it("refuses a REAL account", async () => {
    await adminCredit(db, { actorId: admin, accountId: real, symbol: "USD", amount: "5", reason: "x" });
    await expect(resetDemoAccount(db, { actorId: admin, accountId: real, reason: "x" })).rejects.toThrow(/DEMO/);
    expect(await bal(real, "USD")).toBe("5");
  });

  it("refuses when funds are locked", async () => {
    await adminCredit(db, { actorId: admin, accountId: demo, symbol: "USD", amount: "50", reason: "x" });
    await holdFunds(db, { accountId: demo, symbol: "USD", amount: "20" });
    await expect(resetDemoAccount(db, { actorId: admin, accountId: demo, reason: "x" })).rejects.toThrow(/locked/i);
    expect(await bal(demo, "USD")).toBe("30");
  });

  it("refuses non-admins", async () => {
    await expect(resetDemoAccount(db, { actorId: normal, accountId: demo, reason: "x" })).rejects.toThrow(NotAdminError);
  });
});
```

Note: the last `resetDemoAccount` locked-funds test uses `holdFunds` from Task 6. Create the file `src/lib/ledger/holds.ts` stub only in Task 6; until then this one test fails to compile. **Order the work as follows: complete Steps 2-4 for everything except the "refuses when funds are locked" test (mark it `it.skip` for now), then un-skip it in Task 6 Step 5.**

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/ledger/admin.db.test.ts`
Expected: FAIL, cannot resolve `@/lib/ledger/admin` (and `@/lib/ledger/holds`; temporarily replace the `holdFunds` import with a local `const holdFunds = undefined as never;` while the test is skipped).

- [ ] **Step 3: Implement `admin.ts`**

```ts
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { toDecimal, requirePositive, type Amount } from "@/lib/ledger/decimal";
import { NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import { post, runInTx, runPosting, type PostResult } from "@/lib/ledger/post";
import type { Db } from "@/lib/ledger/types";

type AdjustInput = {
  actorId: string;
  accountId: string;
  symbol: string;
  amount: Amount;
  reason: string;
  idempotencyKey?: string | null;
};

function requireReason(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) throw new ValidationError("A reason is required");
  if (trimmed.length > 500) throw new ValidationError("The reason is too long (maximum 500 characters)");
  return trimmed;
}

async function loadAccount(db: Db, accountId: string) {
  const account = await db.tradingAccount.findUnique({ where: { id: accountId } });
  if (!account) throw new NotFoundError("Unknown trading account");
  return account;
}

async function adjust(db: PrismaClient, input: AdjustInput, direction: 1 | -1): Promise<PostResult> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  const magnitude = requirePositive(input.amount);
  const signed = direction === 1 ? magnitude : magnitude.neg();
  const account = await loadAccount(db, input.accountId);
  return runPosting(
    db,
    {
      legs: [{ accountId: account.id, symbol: input.symbol, bucket: "AVAILABLE", amount: signed }],
      type: "ADMIN_ADJUSTMENT",
      actorId: input.actorId,
      reason,
      idempotencyKey: input.idempotencyKey,
    },
    (tx) =>
      writeAudit(tx, {
        actorId: input.actorId,
        action: direction === 1 ? "balance.credit" : "balance.debit",
        targetType: "TradingAccount",
        targetId: account.id,
        userId: account.userId,
        meta: { symbol: input.symbol, amount: magnitude.toFixed(), mode: account.mode, reason },
      }),
  );
}

export const adminCredit = (db: PrismaClient, input: AdjustInput) => adjust(db, input, 1);
export const adminDebit = (db: PrismaClient, input: AdjustInput) => adjust(db, input, -1);

export async function adminSet(
  db: PrismaClient,
  input: Omit<AdjustInput, "amount"> & { target: Amount },
): Promise<PostResult> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);
  const target = toDecimal(input.target);
  if (target.isNegative()) throw new ValidationError("The target balance cannot be negative");

  return runInTx(db, input.idempotencyKey, async (tx) => {
    const account = await loadAccount(tx, input.accountId);
    const asset = await getAsset(tx, input.symbol);
    await tx.$executeRaw`
      INSERT INTO "Balance" ("accountId", "assetId", "bucket", "amount")
      VALUES (${account.id}, ${asset.id}, 'AVAILABLE'::"Bucket", 0)
      ON CONFLICT DO NOTHING`;
    const rows = await tx.$queryRaw<{ amount: string }[]>`
      SELECT "amount"::text AS amount FROM "Balance"
      WHERE "accountId" = ${account.id} AND "assetId" = ${asset.id} AND "bucket" = 'AVAILABLE'::"Bucket"
      FOR UPDATE`;
    const current = new Prisma.Decimal(rows[0]?.amount ?? "0");
    const delta = target.minus(current);
    if (delta.isZero()) return { groupId: null, entries: [], replayed: false };

    const result = await post(tx, {
      legs: [{ accountId: account.id, symbol: asset.symbol, bucket: "AVAILABLE", amount: delta }],
      type: "ADMIN_ADJUSTMENT",
      actorId: input.actorId,
      reason,
      idempotencyKey: input.idempotencyKey,
    });
    if (!result.replayed) {
      await writeAudit(tx, {
        actorId: input.actorId,
        action: "balance.set",
        targetType: "TradingAccount",
        targetId: account.id,
        userId: account.userId,
        meta: { symbol: asset.symbol, from: current.toFixed(), to: target.toFixed(), mode: account.mode, reason },
      });
    }
    return result;
  });
}

/** Zeroes every available balance of a DEMO account. REAL accounts and accounts with locked funds are refused. */
export async function resetDemoAccount(
  db: PrismaClient,
  input: { actorId: string; accountId: string; reason: string; idempotencyKey?: string | null },
): Promise<PostResult> {
  await assertAdmin(db, input.actorId);
  const reason = requireReason(input.reason);

  return runInTx(db, input.idempotencyKey, async (tx) => {
    const account = await loadAccount(tx, input.accountId);
    if (account.mode !== "DEMO") throw new ValidationError("Only a DEMO account can be reset");

    const rows = await tx.$queryRaw<{ symbol: string; bucket: string; amount: string }[]>`
      SELECT a."symbol" AS symbol, b."bucket"::text AS bucket, b."amount"::text AS amount
      FROM "Balance" b JOIN "Asset" a ON a."id" = b."assetId"
      WHERE b."accountId" = ${account.id} AND b."amount" > 0
      FOR UPDATE OF b`;
    if (rows.some((row) => row.bucket === "LOCKED")) {
      throw new ValidationError("The account has locked funds and cannot be reset");
    }
    if (rows.length === 0) return { groupId: null, entries: [], replayed: false };

    const result = await post(tx, {
      legs: rows.map((row) => ({
        accountId: account.id,
        symbol: row.symbol,
        bucket: "AVAILABLE" as const,
        amount: new Prisma.Decimal(row.amount).neg(),
      })),
      type: "DEMO_RESET",
      actorId: input.actorId,
      reason,
      idempotencyKey: input.idempotencyKey,
    });
    if (!result.replayed) {
      await writeAudit(tx, {
        actorId: input.actorId,
        action: "demo.reset",
        targetType: "TradingAccount",
        targetId: account.id,
        userId: account.userId,
        meta: { cleared: rows.map((row) => ({ symbol: row.symbol, amount: row.amount })), reason },
      });
    }
    return result;
  });
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/ledger/admin.db.test.ts`
Expected: PASS (one test skipped, to be enabled in Task 6).

- [ ] **Step 5: Commit**

```bash
git add src/lib/ledger/admin.ts src/lib/ledger/admin.db.test.ts
git commit -m "feat: admin credit, debit, set and demo reset with audit" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Holds

**Files:**
- Create: `src/lib/ledger/holds.ts`
- Modify: `src/lib/ledger/admin.db.test.ts` (un-skip the locked-funds test, restore the real import)
- Test: `src/lib/ledger/holds.db.test.ts`

**Interfaces:**
- Consumes: `runInTx`, `post`, `requirePositive`.
- Produces (take `db: PrismaClient`, input `{ accountId, symbol, amount, actorId?, reason?, reference?, idempotencyKey? }`): `holdFunds`, `releaseHold`, `settleHold`, all returning `Promise<PostResult>`.
  - `holdFunds`: AVAILABLE `-x`, LOCKED `+x`, type `HOLD`.
  - `releaseHold`: AVAILABLE `+x`, LOCKED `-x`, type `RELEASE`.
  - `settleHold`: LOCKED `-x`, type `WITHDRAWAL`.

- [ ] **Step 1: Write the failing tests**

`src/lib/ledger/holds.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit } from "@/lib/ledger/admin";
import { holdFunds, releaseHold, settleHold } from "@/lib/ledger/holds";
import { InsufficientFundsError, ValidationError } from "@/lib/ledger/errors";
import { reconcile } from "@/lib/ledger/reconcile";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let accountId: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  const admin = (await createUser("ADMIN")).user.id;
  accountId = (await createUser()).accountIds.REAL;
  await adminCredit(db, { actorId: admin, accountId, symbol: "USD", amount: "100", reason: "seed" });
});

async function bal(bucket: "AVAILABLE" | "LOCKED") {
  const asset = await db.asset.findUniqueOrThrow({ where: { symbol: "USD" } });
  const row = await db.balance.findUnique({ where: { accountId_assetId_bucket: { accountId, assetId: asset.id, bucket } } });
  return row?.amount.toFixed() ?? "0";
}

describe("holds", () => {
  it("locks funds without changing the total", async () => {
    const result = await holdFunds(db, { accountId, symbol: "USD", amount: "30", reference: "withdrawal:1" });
    expect(result.entries.map((e) => [e.bucket, e.amount.toFixed(), e.type])).toEqual([
      ["AVAILABLE", "-30", "HOLD"],
      ["LOCKED", "30", "HOLD"],
    ]);
    expect(new Set(result.entries.map((e) => e.groupId)).size).toBe(1);
    expect(await bal("AVAILABLE")).toBe("70");
    expect(await bal("LOCKED")).toBe("30");
  });

  it("cannot lock more than is available, and writes nothing", async () => {
    await expect(holdFunds(db, { accountId, symbol: "USD", amount: "100.01" })).rejects.toThrow(InsufficientFundsError);
    expect(await bal("AVAILABLE")).toBe("100");
    expect(await bal("LOCKED")).toBe("0");
  });

  it("release returns the funds", async () => {
    await holdFunds(db, { accountId, symbol: "USD", amount: "30" });
    await releaseHold(db, { accountId, symbol: "USD", amount: "30" });
    expect(await bal("AVAILABLE")).toBe("100");
    expect(await bal("LOCKED")).toBe("0");
  });

  it("settle removes locked funds for good", async () => {
    await holdFunds(db, { accountId, symbol: "USD", amount: "30" });
    const result = await settleHold(db, { accountId, symbol: "USD", amount: "30" });
    expect(result.entries[0]).toMatchObject({ bucket: "LOCKED", type: "WITHDRAWAL" });
    expect(await bal("AVAILABLE")).toBe("70");
    expect(await bal("LOCKED")).toBe("0");
  });

  it("cannot release or settle more than is locked", async () => {
    await holdFunds(db, { accountId, symbol: "USD", amount: "10" });
    await expect(releaseHold(db, { accountId, symbol: "USD", amount: "11" })).rejects.toThrow(InsufficientFundsError);
    await expect(settleHold(db, { accountId, symbol: "USD", amount: "11" })).rejects.toThrow(InsufficientFundsError);
    expect(await bal("LOCKED")).toBe("10");
  });

  it("rejects non-positive amounts", async () => {
    await expect(holdFunds(db, { accountId, symbol: "USD", amount: "-5" })).rejects.toThrow(ValidationError);
    await expect(holdFunds(db, { accountId, symbol: "USD", amount: "0" })).rejects.toThrow(ValidationError);
  });

  it("keeps the cache identical to the ledger", async () => {
    await holdFunds(db, { accountId, symbol: "USD", amount: "40" });
    await releaseHold(db, { accountId, symbol: "USD", amount: "15" });
    await settleHold(db, { accountId, symbol: "USD", amount: "25" });
    expect(await reconcile(db, accountId)).toEqual([]);
  });
});
```

This file imports `reconcile` from Task 7. Add a temporary `src/lib/ledger/reconcile.ts` stub `export async function reconcile(): Promise<unknown[]> { return []; }` for the RED run, and replace it in Task 7.

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/ledger/holds.db.test.ts`
Expected: FAIL, cannot resolve `@/lib/ledger/holds`.

- [ ] **Step 3: Implement `holds.ts`**

```ts
import type { PrismaClient } from "@/generated/prisma/client";
import type { Bucket, LedgerEntryType } from "@/generated/prisma/enums";
import { requirePositive, type Amount } from "@/lib/ledger/decimal";
import { post, runInTx, type PostResult } from "@/lib/ledger/post";

export type HoldInput = {
  accountId: string;
  symbol: string;
  amount: Amount;
  actorId?: string | null;
  reason?: string | null;
  reference?: string | null;
  idempotencyKey?: string | null;
};

function move(db: PrismaClient, input: HoldInput, type: LedgerEntryType, legs: [Bucket, 1 | -1][]): Promise<PostResult> {
  const amount = requirePositive(input.amount);
  return runInTx(db, input.idempotencyKey, (tx) =>
    post(tx, {
      legs: legs.map(([bucket, sign]) => ({
        accountId: input.accountId,
        symbol: input.symbol,
        bucket,
        amount: sign === 1 ? amount : amount.neg(),
      })),
      type,
      actorId: input.actorId,
      reason: input.reason,
      reference: input.reference,
      idempotencyKey: input.idempotencyKey,
    }),
  );
}

/** AVAILABLE -> LOCKED. The first step of a withdrawal request. */
export const holdFunds = (db: PrismaClient, input: HoldInput) =>
  move(db, input, "HOLD", [["AVAILABLE", -1], ["LOCKED", 1]]);

/** LOCKED -> AVAILABLE. A rejected withdrawal gives the funds back. */
export const releaseHold = (db: PrismaClient, input: HoldInput) =>
  move(db, input, "RELEASE", [["AVAILABLE", 1], ["LOCKED", -1]]);

/** Removes locked funds for good. An approved withdrawal. */
export const settleHold = (db: PrismaClient, input: HoldInput) =>
  move(db, input, "WITHDRAWAL", [["LOCKED", -1]]);
```

- [ ] **Step 4: Run the holds tests**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/ledger/holds.db.test.ts`
Expected: PASS 7/7 (the reconcile stub returns `[]`, so the last test is only meaningful after Task 7).

- [ ] **Step 5: Enable the locked-funds test in the admin suite**

In `admin.db.test.ts` restore `import { holdFunds } from "@/lib/ledger/holds";`, remove the temporary `holdFunds` stub, and change `it.skip` back to `it`.
Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/ledger/admin.db.test.ts`
Expected: PASS, none skipped.

- [ ] **Step 6: Commit**

```bash
git add src/lib/ledger
git commit -m "feat: hold, release and settle funds" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Reads (balances, history, reconcile)

**Files:**
- Create: `src/lib/ledger/balances.ts`, `src/lib/ledger/history.ts`; replace the stub `src/lib/ledger/reconcile.ts`
- Test: `src/lib/ledger/reads.db.test.ts`

**Interfaces:**
- Produces:
  - `type Holding = { symbol; name; kind: AssetKind; scale; available: Decimal; locked: Decimal; total: Decimal; priceUsd: Decimal; valueUsd: Decimal }`
  - `getBalances(db: Db, accountId): Promise<Holding[]>` (non-zero only, largest `valueUsd` first)
  - `getTotalValueUsd(db: Db, accountId): Promise<Prisma.Decimal>` (available plus locked)
  - `listEntries(db: Db, accountId, { limit?: number; cursor?: string; types?: LedgerEntryType[] }): Promise<{ entries: (LedgerEntry & { asset: Asset })[]; nextCursor: string | null }>`
  - `reconcile(db: Db, accountId): Promise<{ assetId: string; bucket: string; ledger: string; cached: string }[]>` (empty when consistent)

- [ ] **Step 1: Write the failing tests**

`src/lib/ledger/reads.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { adminCredit, adminDebit } from "@/lib/ledger/admin";
import { getBalances, getTotalValueUsd } from "@/lib/ledger/balances";
import { holdFunds } from "@/lib/ledger/holds";
import { listEntries } from "@/lib/ledger/history";
import { reconcile } from "@/lib/ledger/reconcile";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let admin: string;
let accountId: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  accountId = (await createUser()).accountIds.REAL;
});

const credit = (symbol: string, amount: string) =>
  adminCredit(db, { actorId: admin, accountId, symbol, amount, reason: "seed" });

describe("balances", () => {
  it("values holdings at current prices, largest first, hiding zero holdings", async () => {
    await credit("USD", "1000");
    await credit("BTC", "0.1");
    await credit("ETH", "1");
    await adminDebit(db, { actorId: admin, accountId, symbol: "ETH", amount: "1", reason: "gone" });
    await holdFunds(db, { accountId, symbol: "USD", amount: "200" });

    const holdings = await getBalances(db, accountId);
    expect(holdings.map((h) => h.symbol)).toEqual(["BTC", "USD"]);
    expect(holdings[0].valueUsd.toFixed()).toBe("4500");
    expect(holdings[1]).toMatchObject({ symbol: "USD" });
    expect(holdings[1].available.toFixed()).toBe("800");
    expect(holdings[1].locked.toFixed()).toBe("200");
    expect(holdings[1].total.toFixed()).toBe("1000");
    expect((await getTotalValueUsd(db, accountId)).toFixed()).toBe("5500");
  });

  it("an account with no money is worth zero", async () => {
    expect(await getBalances(db, accountId)).toEqual([]);
    expect((await getTotalValueUsd(db, accountId)).toFixed()).toBe("0");
  });

  it("reflects a price change immediately", async () => {
    await credit("BTC", "1");
    await db.asset.update({ where: { symbol: "BTC" }, data: { priceUsd: "50000" } });
    expect((await getTotalValueUsd(db, accountId)).toFixed()).toBe("50000");
  });
});

describe("history", () => {
  it("pages through entries newest first without overlap and filters by type", async () => {
    for (let i = 1; i <= 5; i++) await credit("USD", String(i));
    await holdFunds(db, { accountId, symbol: "USD", amount: "1" });

    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await listEntries(db, accountId, { limit: 4, cursor });
      seen.push(...page.entries.map((e) => e.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);

    const holds = await listEntries(db, accountId, { types: ["HOLD"] });
    expect(holds.entries).toHaveLength(2);
    expect(holds.nextCursor).toBeNull();
    expect(holds.entries[0].asset.symbol).toBe("USD");
  });
});

describe("reconcile", () => {
  it("is empty after a mixed sequence of operations", async () => {
    await credit("USD", "500");
    await credit("BTC", "0.5");
    await adminDebit(db, { actorId: admin, accountId, symbol: "USD", amount: "120", reason: "x" });
    await holdFunds(db, { accountId, symbol: "USD", amount: "80" });
    expect(await reconcile(db, accountId)).toEqual([]);
  });

  it("detects a tampered balance cache", async () => {
    await credit("USD", "50");
    await db.$executeRaw`UPDATE "Balance" SET "amount" = "amount" + 1 WHERE "accountId" = ${accountId}`;
    const diffs = await reconcile(db, accountId);
    expect(diffs).toHaveLength(1);
    expect(diffs[0]).toMatchObject({ bucket: "AVAILABLE", ledger: "50", cached: "51" });
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/ledger/reads.db.test.ts`
Expected: FAIL, cannot resolve `@/lib/ledger/balances`.

- [ ] **Step 3: Implement the reads**

`src/lib/ledger/balances.ts`:

```ts
import { Prisma } from "@/generated/prisma/client";
import type { AssetKind } from "@/generated/prisma/enums";
import { ZERO } from "@/lib/ledger/decimal";
import type { Db } from "@/lib/ledger/types";

export type Holding = {
  symbol: string;
  name: string;
  kind: AssetKind;
  scale: number;
  available: Prisma.Decimal;
  locked: Prisma.Decimal;
  total: Prisma.Decimal;
  priceUsd: Prisma.Decimal;
  valueUsd: Prisma.Decimal;
};

/** Non-zero holdings of an account, valued at current prices, largest first. */
export async function getBalances(db: Db, accountId: string): Promise<Holding[]> {
  const rows = await db.balance.findMany({ where: { accountId }, include: { asset: true } });
  const byAsset = new Map<string, Holding>();
  for (const row of rows) {
    const existing = byAsset.get(row.assetId) ?? {
      symbol: row.asset.symbol,
      name: row.asset.name,
      kind: row.asset.kind,
      scale: row.asset.scale,
      available: ZERO,
      locked: ZERO,
      total: ZERO,
      priceUsd: row.asset.priceUsd,
      valueUsd: ZERO,
    };
    if (row.bucket === "AVAILABLE") existing.available = row.amount;
    else existing.locked = row.amount;
    existing.total = existing.available.plus(existing.locked);
    existing.valueUsd = existing.total.times(existing.priceUsd);
    byAsset.set(row.assetId, existing);
  }
  return [...byAsset.values()]
    .filter((holding) => !holding.total.isZero())
    .sort((a, b) => b.valueUsd.comparedTo(a.valueUsd));
}

export async function getTotalValueUsd(db: Db, accountId: string): Promise<Prisma.Decimal> {
  const holdings = await getBalances(db, accountId);
  return holdings.reduce((sum, holding) => sum.plus(holding.valueUsd), ZERO);
}
```

`src/lib/ledger/history.ts`:

```ts
import type { Asset, LedgerEntry } from "@/generated/prisma/client";
import type { LedgerEntryType } from "@/generated/prisma/enums";
import type { Db } from "@/lib/ledger/types";

export type EntryWithAsset = LedgerEntry & { asset: Asset };

export async function listEntries(
  db: Db,
  accountId: string,
  options: { limit?: number; cursor?: string; types?: LedgerEntryType[] } = {},
): Promise<{ entries: EntryWithAsset[]; nextCursor: string | null }> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const rows = await db.ledgerEntry.findMany({
    where: { accountId, ...(options.types ? { type: { in: options.types } } : {}) },
    include: { asset: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 0 } : {}),
  });
  const hasMore = rows.length > limit;
  const entries = hasMore ? rows.slice(0, limit) : rows;
  return { entries, nextCursor: hasMore ? rows[limit].id : null };
}
```

(`nextCursor` is the id of the first row of the next page, and the next call includes it because `skip: 0`.)

`src/lib/ledger/reconcile.ts` (replaces the stub):

```ts
import type { Db } from "@/lib/ledger/types";

export type Difference = { assetId: string; bucket: string; ledger: string; cached: string };

/** Recomputes balances from the ledger and reports every difference from the Balance cache. Empty means consistent. */
export async function reconcile(db: Db, accountId: string): Promise<Difference[]> {
  return db.$queryRaw<Difference[]>`
    WITH l AS (
      SELECT "assetId", "bucket", SUM("amount") AS amount
      FROM "LedgerEntry" WHERE "accountId" = ${accountId} GROUP BY "assetId", "bucket"
    ), b AS (
      SELECT "assetId", "bucket", "amount" FROM "Balance" WHERE "accountId" = ${accountId}
    )
    SELECT COALESCE(l."assetId", b."assetId") AS "assetId",
           COALESCE(l."bucket", b."bucket")::text AS bucket,
           COALESCE(l.amount, 0)::text AS ledger,
           COALESCE(b.amount, 0)::text AS cached
    FROM l FULL OUTER JOIN b ON l."assetId" = b."assetId" AND l."bucket" = b."bucket"
    WHERE COALESCE(l.amount, 0) <> COALESCE(b.amount, 0)`;
}
```

- [ ] **Step 4: Run the tests**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/ledger/reads.db.test.ts src/lib/ledger/holds.db.test.ts`
Expected: PASS (the holds reconcile test is now real). If a `numeric` text value prints with trailing zeros (for example `50.000000000000000000`), compare with `new Prisma.Decimal(x).toFixed()` in the test and in `reconcile`'s result mapping, and record a `Ruling:`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/ledger
git commit -m "feat: derived balances, paged history and reconcile" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Networks and deposit addresses

**Files:**
- Create: `src/lib/wallets/networks.ts`, `src/lib/wallets/deposit-address.ts`
- Test: `src/lib/wallets/networks.test.ts`, `src/lib/wallets/deposit-address.db.test.ts`

**Interfaces:**
- Consumes: `assertAdmin`, `writeAudit`, `getAsset`, `ValidationError`.
- Produces:
  - `type NetworkCode = "ERC20" | "BEP20" | "TRC20" | "BITCOIN"`; `NETWORKS: Record<NetworkCode, { label: string; validate: (address: string) => boolean }>`; `ASSET_NETWORKS: Record<string, NetworkCode[]>`; `isAllowedPair(symbol, network): boolean`.
  - `setDepositAddress(db: PrismaClient, { actorId, symbol, network, mode, userId?: string | null, address, enabled?: boolean }): Promise<DepositAddress>`
  - `resolveDepositAddress(db: Db, { userId, mode, symbol, network }): Promise<string | null>`
  - `listDepositOptions(db: Db, { userId, mode }): Promise<{ symbol: string; name: string; network: NetworkCode; networkLabel: string }[]>`

- [ ] **Step 1: Write the failing unit test**

`src/lib/wallets/networks.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { ASSET_NETWORKS, NETWORKS, isAllowedPair } from "@/lib/wallets/networks";

const ETH_ADDRESS = `0x${"ab".repeat(20)}`;
const BTC_BECH32 = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const BTC_LEGACY = "1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2";
const TRON = "TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE";

describe("network address validators", () => {
  it("accepts well-formed addresses", () => {
    expect(NETWORKS.ERC20.validate(ETH_ADDRESS)).toBe(true);
    expect(NETWORKS.BEP20.validate(ETH_ADDRESS)).toBe(true);
    expect(NETWORKS.BITCOIN.validate(BTC_BECH32)).toBe(true);
    expect(NETWORKS.BITCOIN.validate(BTC_LEGACY)).toBe(true);
    expect(NETWORKS.TRC20.validate(TRON)).toBe(true);
  });

  it("rejects malformed addresses and addresses for the wrong network", () => {
    expect(NETWORKS.ERC20.validate("0x123")).toBe(false);
    expect(NETWORKS.ERC20.validate(` ${ETH_ADDRESS}`)).toBe(false);
    expect(NETWORKS.ERC20.validate(BTC_BECH32)).toBe(false);
    expect(NETWORKS.BITCOIN.validate(ETH_ADDRESS)).toBe(false);
    expect(NETWORKS.TRC20.validate(ETH_ADDRESS)).toBe(false);
    expect(NETWORKS.ERC20.validate("")).toBe(false);
  });

  it("only allows the documented asset and network pairs", () => {
    expect(ASSET_NETWORKS.USDT).toEqual(["ERC20", "TRC20", "BEP20"]);
    expect(isAllowedPair("ETH", "ERC20")).toBe(true);
    expect(isAllowedPair("BTC", "BITCOIN")).toBe(true);
    expect(isAllowedPair("USDC", "TRC20")).toBe(false);
    expect(isAllowedPair("BTC", "ERC20")).toBe(false);
    expect(isAllowedPair("XRP", "ERC20")).toBe(false);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm exec vitest run src/lib/wallets/networks.test.ts`
Expected: FAIL, cannot resolve `@/lib/wallets/networks`.

- [ ] **Step 3: Implement `networks.ts`**

```ts
export type NetworkCode = "ERC20" | "BEP20" | "TRC20" | "BITCOIN";

const EVM = /^0x[a-fA-F0-9]{40}$/;
const TRON = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const BITCOIN = /^(bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/;

export const NETWORKS: Record<NetworkCode, { label: string; validate: (address: string) => boolean }> = {
  ERC20: { label: "Erc20", validate: (a) => EVM.test(a) },
  BEP20: { label: "Bep20", validate: (a) => EVM.test(a) },
  TRC20: { label: "Trc20", validate: (a) => TRON.test(a) },
  BITCOIN: { label: "Bitcoin", validate: (a) => BITCOIN.test(a) },
};

/** Crypto deposits exist for these assets only (as in the reference platform). Extend here to add more. */
export const ASSET_NETWORKS: Record<string, NetworkCode[]> = {
  ETH: ["ERC20"],
  BTC: ["BITCOIN"],
  USDT: ["ERC20", "TRC20", "BEP20"],
  USDC: ["ERC20", "BEP20"],
};

export function isAllowedPair(symbol: string, network: string): boolean {
  return (ASSET_NETWORKS[symbol] as string[] | undefined)?.includes(network) ?? false;
}
```

- [ ] **Step 4: Run the unit test**

Run: `pnpm exec vitest run src/lib/wallets/networks.test.ts`
Expected: PASS 3/3.

- [ ] **Step 5: Write the failing DB tests**

`src/lib/wallets/deposit-address.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { NotAdminError, ValidationError } from "@/lib/ledger/errors";
import { listDepositOptions, resolveDepositAddress, setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

const A = `0x${"aa".repeat(20)}`;
const B = `0x${"bb".repeat(20)}`;
const C = `0x${"cc".repeat(20)}`;
const BTC = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";

let admin: string;
let userId: string;
let otherId: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
  userId = (await createUser()).user.id;
  otherId = (await createUser()).user.id;
});

const set = (extra: Record<string, unknown>) =>
  setDepositAddress(db, { actorId: admin, symbol: "ETH", network: "ERC20", mode: "REAL", address: A, ...extra } as never);

describe("setDepositAddress", () => {
  it("creates, updates in place and audits", async () => {
    await set({});
    await set({ address: B });
    expect(await db.depositAddress.count()).toBe(1);
    expect((await db.depositAddress.findFirstOrThrow()).address).toBe(B);
    expect(await db.auditLog.count({ where: { action: "deposit_address.set" } })).toBe(2);
  });

  it("validates the format, the asset and network pair, and the actor", async () => {
    await expect(set({ address: "0x123" })).rejects.toThrow(ValidationError);
    await expect(set({ symbol: "BTC", network: "ERC20" })).rejects.toThrow(/not supported/);
    await expect(set({ symbol: "XRP" })).rejects.toThrow(ValidationError);
    await expect(set({ actorId: userId })).rejects.toThrow(NotAdminError);
    expect(await db.depositAddress.count()).toBe(0);
    expect(await db.auditLog.count()).toBe(0);
  });
});

describe("resolveDepositAddress", () => {
  const args = (extra: Record<string, unknown> = {}) => ({ userId, mode: "REAL" as const, symbol: "ETH", network: "ERC20", ...extra });

  it("returns nothing when no address is configured", async () => {
    expect(await resolveDepositAddress(db, args())).toBeNull();
  });

  it("prefers the per-user address over the global one", async () => {
    await set({});
    await set({ userId, address: B });
    expect(await resolveDepositAddress(db, args())).toBe(B);
    expect(await resolveDepositAddress(db, args({ userId: otherId }))).toBe(A);
  });

  it("keeps DEMO and REAL addresses separate", async () => {
    await set({ mode: "REAL", address: A });
    expect(await resolveDepositAddress(db, args({ mode: "DEMO" }))).toBeNull();
    await set({ mode: "DEMO", address: C });
    expect(await resolveDepositAddress(db, args({ mode: "DEMO" }))).toBe(C);
    expect(await resolveDepositAddress(db, args({ mode: "REAL" }))).toBe(A);
  });

  it("a disabled per-user override hides the address even though the global one is enabled", async () => {
    await set({});
    await set({ userId, address: B, enabled: false });
    expect(await resolveDepositAddress(db, args())).toBeNull();
    expect(await resolveDepositAddress(db, args({ userId: otherId }))).toBe(A);
  });

  it("a disabled global address is not offered", async () => {
    await set({ enabled: false });
    expect(await resolveDepositAddress(db, args())).toBeNull();
  });
});

describe("listDepositOptions", () => {
  it("lists only enabled asset and network pairs for the user and mode", async () => {
    await set({});
    await set({ symbol: "BTC", network: "BITCOIN", address: BTC });
    await set({ symbol: "ETH", network: "ERC20", mode: "DEMO", address: C });
    await set({ symbol: "ETH", network: "ERC20", userId: otherId, address: B, enabled: false });

    const mine = await listDepositOptions(db, { userId, mode: "REAL" });
    expect(mine.map((o) => `${o.symbol}:${o.network}`).sort()).toEqual(["BTC:BITCOIN", "ETH:ERC20"]);
    expect(mine.find((o) => o.symbol === "ETH")).toMatchObject({ name: "Ethereum", networkLabel: "Erc20" });

    const others = await listDepositOptions(db, { userId: otherId, mode: "REAL" });
    expect(others.map((o) => o.symbol)).toEqual(["BTC"]);

    expect((await listDepositOptions(db, { userId, mode: "DEMO" })).map((o) => o.symbol)).toEqual(["ETH"]);
  });
});
```

- [ ] **Step 6: Run it to verify it fails**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/wallets/deposit-address.db.test.ts`
Expected: FAIL, cannot resolve `@/lib/wallets/deposit-address`.

- [ ] **Step 7: Implement `deposit-address.ts`**

```ts
import type { DepositAddress, PrismaClient } from "@/generated/prisma/client";
import type { AccountMode } from "@/generated/prisma/enums";
import { writeAudit } from "@/lib/audit";
import { getAsset } from "@/lib/catalog";
import { ValidationError } from "@/lib/ledger/errors";
import { assertAdmin } from "@/lib/ledger/guard";
import type { Db } from "@/lib/ledger/types";
import { NETWORKS, isAllowedPair, type NetworkCode } from "@/lib/wallets/networks";

export type SetDepositAddressInput = {
  actorId: string;
  symbol: string;
  network: string;
  mode: AccountMode;
  userId?: string | null;
  address: string;
  enabled?: boolean;
};

/** Admin only. Sets the global address (userId null) or a per-user override for an asset, network and mode. */
export async function setDepositAddress(db: PrismaClient, input: SetDepositAddressInput): Promise<DepositAddress> {
  await assertAdmin(db, input.actorId);
  if (!isAllowedPair(input.symbol, input.network)) {
    throw new ValidationError(`${input.symbol} on ${input.network} is not supported for deposits`);
  }
  const network = input.network as NetworkCode;
  if (!NETWORKS[network].validate(input.address)) {
    throw new ValidationError(`That is not a valid ${NETWORKS[network].label} address`);
  }
  const userId = input.userId ?? null;
  const enabled = input.enabled ?? true;

  return db.$transaction(async (tx) => {
    const asset = await getAsset(tx, input.symbol);
    const existing = await tx.depositAddress.findFirst({
      where: { assetId: asset.id, network, mode: input.mode, userId },
    });
    const row = existing
      ? await tx.depositAddress.update({ where: { id: existing.id }, data: { address: input.address, enabled } })
      : await tx.depositAddress.create({
          data: { assetId: asset.id, network, mode: input.mode, userId, address: input.address, enabled },
        });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "deposit_address.set",
      targetType: "DepositAddress",
      targetId: row.id,
      userId,
      meta: {
        symbol: input.symbol, network, mode: input.mode, enabled,
        from: existing?.address ?? null, to: input.address,
      },
    });
    return row;
  });
}

/** For each asset and network, the user's own row wins over the global row, even when the user's row is disabled. */
async function effectiveRows(db: Db, userId: string, mode: AccountMode, symbol?: string, network?: string) {
  const rows = await db.depositAddress.findMany({
    where: {
      mode,
      OR: [{ userId: null }, { userId }],
      ...(network ? { network } : {}),
      ...(symbol ? { asset: { symbol } } : {}),
    },
    include: { asset: true },
  });
  const chosen = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const key = `${row.assetId}:${row.network}`;
    const current = chosen.get(key);
    if (!current || (current.userId === null && row.userId !== null)) chosen.set(key, row);
  }
  return [...chosen.values()];
}

export async function resolveDepositAddress(
  db: Db,
  input: { userId: string; mode: AccountMode; symbol: string; network: string },
): Promise<string | null> {
  const [row] = await effectiveRows(db, input.userId, input.mode, input.symbol, input.network);
  return row && row.enabled ? row.address : null;
}

export async function listDepositOptions(
  db: Db,
  input: { userId: string; mode: AccountMode },
): Promise<{ symbol: string; name: string; network: NetworkCode; networkLabel: string }[]> {
  const rows = await effectiveRows(db, input.userId, input.mode);
  return rows
    .filter((row) => row.enabled)
    .map((row) => ({
      symbol: row.asset.symbol,
      name: row.asset.name,
      network: row.network as NetworkCode,
      networkLabel: NETWORKS[row.network as NetworkCode]?.label ?? row.network,
    }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol) || a.network.localeCompare(b.network));
}
```

- [ ] **Step 8: Run the tests**

Run: `pnpm exec vitest run src/lib/wallets` and `pnpm exec vitest run --config vitest.db.config.mts src/lib/wallets/deposit-address.db.test.ts`
Expected: PASS 3/3 and PASS 9/9.

- [ ] **Step 9: Commit**

```bash
git add src/lib/wallets
git commit -m "feat: deposit-address config with network validation and per-user overrides" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Asset catalog data, seed and admin price

**Files:**
- Create: `prisma/data/assets.ts`, `src/lib/catalog-seed.ts`
- Modify: `src/lib/catalog.ts` (add `setAssetPrice`)
- Test: `src/lib/catalog.test.ts` (unit, data shape), `src/lib/catalog.db.test.ts`

**Interfaces:**
- Consumes: `assertAdmin`, `writeAudit`, `requirePositive`.
- Produces:
  - `CATALOG: { symbol: string; name: string; kind: AssetKind; scale: number; priceUsd: string }[]` from `prisma/data/assets.ts`.
  - `seedCatalog(db: PrismaClient): Promise<number>`: upserts every entry; new rows get `priceSource = "SEED"`; existing rows keep their price and only refresh `name`, `kind`, `scale`, `sortOrder`. Returns the catalog size.
  - `setAssetPrice(db: PrismaClient, { actorId, symbol, priceUsd }): Promise<Asset>`: admin only, positive, sets `priceSource = "MANUAL"`, audits `asset.price_set`.

- [ ] **Step 1: Write the failing unit test for the data**

`src/lib/catalog.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { CATALOG } from "../../prisma/data/assets";

describe("reference catalog", () => {
  it("has the 168 reference assets, split into fiat, crypto and stocks", () => {
    expect(CATALOG).toHaveLength(168);
    const count = (kind: string) => CATALOG.filter((a) => a.kind === kind).length;
    expect(count("FIAT")).toBe(11);
    expect(count("CRYPTO")).toBe(66);
    expect(count("STOCK")).toBe(91);
  });

  it("has unique symbols and a positive price on every asset", () => {
    expect(new Set(CATALOG.map((a) => a.symbol)).size).toBe(CATALOG.length);
    for (const asset of CATALOG) {
      expect(Number(asset.priceUsd), asset.symbol).toBeGreaterThan(0);
      expect(asset.symbol).toMatch(/^[A-Z0-9]+$/);
    }
  });

  it("uses the scale for each kind and includes the assets the deposit flow needs", () => {
    const by = Object.fromEntries(CATALOG.map((a) => [a.symbol, a]));
    expect(by.USD).toMatchObject({ kind: "FIAT", scale: 4, priceUsd: "1" });
    expect(by.BTC).toMatchObject({ kind: "CRYPTO", scale: 8 });
    expect(by.AAPL).toMatchObject({ kind: "STOCK", scale: 6, priceUsd: "345.71" });
    for (const symbol of ["ETH", "BTC", "USDT", "USDC", "XRP", "GBP", "EUR"]) expect(by[symbol], symbol).toBeDefined();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm exec vitest run src/lib/catalog.test.ts`
Expected: FAIL, cannot resolve `prisma/data/assets`.

- [ ] **Step 3: Write the catalog data**

`prisma/data/assets.ts`:

```ts
import type { AssetKind } from "../../src/generated/prisma/enums";

export type CatalogEntry = { symbol: string; name: string; kind: AssetKind; scale: number; priceUsd: string };

const F = "FIAT" as const;
const C = "CRYPTO" as const;
const S = "STOCK" as const;
const SCALE: Record<AssetKind, number> = { FIAT: 4, CRYPTO: 8, STOCK: 6 };

// Symbols, names and prices copied from the reference platform's asset list.
// BORING, PEPE and SHIB showed as $0.00 in the reference; the prices below are small placeholders so values stay positive.
const ROWS: [string, string, AssetKind, string][] = [
  ["AAPL", "Apple", S, "345.71"],
  ["AAVE", "AAVE", C, "82.203"],
  ["ABT", "Abbot Labs", S, "103.81"],
  ["ADA", "Cardano", C, "0.125"],
  ["ADBE", "Adobe", S, "218.585"],
  ["ADI", "Analog Devices", S, "350.115"],
  ["AEMD", "Aethlon Medical", S, "5.345"],
  ["AIG", "American International Group", S, "80.24"],
  ["ALGO", "Algorand", C, "0.12"],
  ["AMC", "AMC Holdings", S, "3.285"],
  ["AMD", "AMD", S, "449.48"],
  ["AMT", "American Tower", S, "187.78"],
  ["AMZN", "Amazon", S, "254.41"],
  ["ANC", "Anchor Protocol", C, "0.004"],
  ["APE", "ApeCoin", C, "0.036"],
  ["APT", "Alpha Pro Tech", S, "6.09"],
  ["ASML", "ASML", S, "1323"],
  ["ATER", "Aterian Inc", S, "1.43"],
  ["AUD", "Australian Dollar", F, "0.658"],
  ["AURORA", "Aurora", C, "0.029"],
  ["AVAX", "Avalanche", C, "5.533"],
  ["AXP", "American Express", S, "308.98"],
  ["AXS", "Axie Infinity", C, "0.508"],
  ["BA", "Boeing", S, "169.46"],
  ["BABA", "Alibaba", S, "85.38"],
  ["BAC", "Bank of America", S, "46.75"],
  ["BCH", "Bitcoin Cash", C, "173.055"],
  ["BIDU", "Baidu Inc", S, "62.46"],
  ["BMY", "Bristol Myers", S, "64.87"],
  ["BORING", "Boring DAO", C, "0.000001"],
  ["BSV", "Bitcoin SV", C, "14.212"],
  ["BTC", "Bitcoin", C, "45262.209"],
  ["BTG", "Bitcoin Gold", C, "0.586"],
  ["C", "Citigroup", S, "116.56"],
  ["CAD", "Canadian Dollar", F, "0.703"],
  ["CAT", "Caterpillar", S, "586.53"],
  ["CCO", "Clear Channel Outdoor", S, "2.43"],
  ["CEI", "Camber Energy", S, "0.096"],
  ["CHF", "Swiss Franc", F, "1.173"],
  ["CHWY", "Chewy Inc", S, "20.20"],
  ["CL", "Colgate-Palmolive", S, "99.08"],
  ["CMCSA", "Comcast", S, "24.44"],
  ["CNY", "Chinese Yuan", F, "0.15"],
  ["COST", "Costco", S, "1105"],
  ["CRDF", "Cardiff Oncology Inc", S, "0.86"],
  ["CRM", "Salesforce Inc", S, "180.00"],
  ["CRO", "Cronos", C, "0.033"],
  ["CSCO", "Cisco", S, "109.26"],
  ["CVX", "Chevron", S, "212.30"],
  ["DAI", "Dai", C, "1.001"],
  ["DASH", "Dash", C, "28.731"],
  ["DIS", "Disney", S, "130.03"],
  ["DOGE", "Dogecoin", C, "0.047"],
  ["DOT", "Polkadot", C, "0.521"],
  ["EBAY", "Ebay", S, "108.04"],
  ["ETC", "Ethereum Classic", C, "4.456"],
  ["ETH", "Ethereum", C, "1419"],
  ["EUR", "Euro", F, "1.082"],
  ["EVMOS", "Evmos", C, "0.002"],
  ["FB", "Meta Platforms Inc", S, "43.76"],
  ["FET", "Artificial Superintelligence Alliance", C, "0.098"],
  ["FSLY", "Fastly Inc", S, "19.84"],
  ["GBP", "British Pound", F, "1.297"],
  ["GE", "General Electric", S, "336.64"],
  ["GEVO", "Gevo Inc", S, "1.68"],
  ["GM", "General Motors", S, "84.38"],
  ["GMT", "Stepn", C, "0.004"],
  ["GOOGL", "Google", S, "285.22"],
  ["GRT", "The Graph", C, "0.015"],
  ["GS", "Goldman Sachs", S, "819.92"],
  ["GT", "Gate Token", C, "6.192"],
  ["HBAR", "Hedera", C, "0.049"],
  ["HD", "Home Depot", S, "356.83"],
  ["HEX", "Hex", C, "0.001"],
  ["HON", "Honeywell", S, "232.73"],
  ["IBM", "IBM", S, "270.625"],
  ["ICP", "Internet Computer", C, "1.609"],
  ["INMD", "Inmode", S, "12.655"],
  ["INR", "Indian Rupee", F, "0.011"],
  ["INTC", "Intel", S, "58.23"],
  ["JNJ", "Johnson & Johnson", S, "268.36"],
  ["JPM", "JP Morgan", S, "317.70"],
  ["JPY", "Japanese Yen", F, "0.006"],
  ["KO", "Coca Cola", S, "95.71"],
  ["LEN", "Lennar Corporation", S, "79.645"],
  ["LINK", "ChainLink", C, "7.485"],
  ["LN", "Link", C, "0.021"],
  ["LTC", "Litecoin", C, "33.27"],
  ["LVS", "Las Vegas Sands", S, "36.365"],
  ["MA", "MasterCard", S, "667.85"],
  ["MANA", "Decentraland", C, "0.049"],
  ["MATIC", "Polygon", C, "0.196"],
  ["MDLZ", "Mondelez", S, "66.54"],
  ["MMM", "3M Company", S, "191.93"],
  ["MNST", "Monster", S, "45.15"],
  ["MO", "Attria Group", S, "79.28"],
  ["MRIN", "Marin Software", S, "0.98"],
  ["MRK", "Merck", S, "144.55"],
  ["MS", "Morgan Stanley", S, "169.81"],
  ["MSFT", "Microsoft", S, "450.20"],
  ["MSI", "Motorola", S, "566.875"],
  ["NEXO", "Nexo", C, "0.501"],
  ["NFLX", "Netflix", S, "57.99"],
  ["NKE", "Nike", S, "34.73"],
  ["NVDA", "Nvidia", S, "136.52"],
  ["NVS", "Novartis", S, "156.385"],
  ["OGN", "Origin Protocol", C, "0.015"],
  ["OKB", "OKB", C, "73.204"],
  ["OP", "Optimism", C, "0.064"],
  ["ORCL", "Oracle", S, "97.57"],
  ["ORN", "Orion Protocol", C, "1.072"],
  ["PEP", "Pepsico", S, "138.19"],
  ["PEPE", "Pepe", C, "0.000001"],
  ["PFE", "Pfizer", S, "28.86"],
  ["PG", "Procter & Gamble", S, "175.87"],
  ["PNG", "Pangolin", C, "0.018"],
  ["PYPL", "Paypal", S, "57.50"],
  ["QNT", "Quant", C, "115.535"],
  ["RACE", "Ferrari", S, "405.11"],
  ["RARI", "Rarible", C, "0.10"],
  ["RKLB", "Rocket Lab", S, "55.95"],
  ["RL", "Ralph Lauren", S, "399.925"],
  ["RNDR", "Render", C, "3.69"],
  ["RUB", "Russian Ruble", F, "0.012"],
  ["RWLK", "ReWalk Robotics", S, "1.055"],
  ["SBUX", "Starbucks", S, "109.40"],
  ["SFP", "Safepal", C, "0.131"],
  ["SHIB", "Shiba Inu", C, "0.00001"],
  ["SNAP", "Snap Inc", S, "5.385"],
  ["SOL", "Solana", C, "60.101"],
  ["SOLO", "Sologenic", C, "0.857"],
  ["SQ", "Square", S, "86.95"],
  ["SSRM", "SSR Mining", S, "25.09"],
  ["SUSHI", "Sushi", C, "0.119"],
  ["T", "At&t", S, "22.89"],
  ["TEVA", "Teva", S, "40.37"],
  ["TLOS", "Telos", C, "0.012"],
  ["TM", "Toyota Motor", S, "217.28"],
  ["TMUS", "T-Mobile", S, "168.32"],
  ["TON", "Toncoin", C, "0.182"],
  ["TRIP", "TripAdvisor", S, "7.62"],
  ["TRX", "Tron", C, "0.26"],
  ["TSLA", "Tesla", S, "411.00"],
  ["TSM", "TSMC", S, "358.41"],
  ["TWTR", "Twitter", S, "53.83"],
  ["UNH", "United Health Group", S, "362.20"],
  ["UNI", "Uniswap", C, "3.929"],
  ["USD", "United States Dollar", F, "1"],
  ["USDC", "USD Coin", C, "1.00"],
  ["USDT", "Tether", C, "0.998"],
  ["V", "Visa", S, "431.01"],
  ["VELO", "Velo", C, "0.002"],
  ["VET", "Vechain", C, "0.004"],
  ["VZ", "Verizon", S, "48.45"],
  ["WFC", "Wells Fargo", S, "80.57"],
  ["WING", "Wing Finance", C, "0.137"],
  ["WMT", "Walmart", S, "126.75"],
  ["XCN", "Onyxcoin", C, "0.003"],
  ["XDC", "XDC Network", C, "0.025"],
  ["XLM", "Stellar", C, "0.115"],
  ["XMR", "Monero", C, "379.00"],
  ["XOM", "Exxon Mobil", S, "162.31"],
  ["XPR", "Proton", C, "0.002"],
  ["XRP", "Ripple", C, "0.755"],
  ["XRPH", "XRP Healthcare", C, "0.042"],
  ["XTZ", "Tezos", C, "0.186"],
  ["ZAR", "South African Rand", F, "0.057"],
  ["ZEC", "Zcash", C, "820.968"],
];

export const CATALOG: CatalogEntry[] = ROWS.map(([symbol, name, kind, priceUsd]) => ({
  symbol,
  name,
  kind,
  scale: SCALE[kind],
  priceUsd,
}));
```

- [ ] **Step 4: Run the unit test**

Run: `pnpm exec vitest run src/lib/catalog.test.ts`
Expected: PASS 3/3. If the fiat, crypto or stock count differs from 11/65/92, recount the rows against the reference list, fix the data (or the expected numbers if the data is right) and record a `Ruling:`.

- [ ] **Step 5: Write the failing DB tests**

`src/lib/catalog.db.test.ts`:

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { seedCatalog } from "@/lib/catalog-seed";
import { setAssetPrice } from "@/lib/catalog";
import { NotAdminError, NotFoundError, ValidationError } from "@/lib/ledger/errors";
import { db, resetDb } from "@/test/db";
import { createUser } from "@/test/fixtures";

beforeEach(resetDb);

describe("seedCatalog", () => {
  it("loads every reference asset and is idempotent", async () => {
    expect(await seedCatalog(db)).toBe(168);
    await seedCatalog(db);
    expect(await db.asset.count()).toBe(168);
    expect((await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } })).priceSource).toBe("SEED");
  });

  it("never overwrites a price an admin has set", async () => {
    const admin = (await createUser("ADMIN")).user.id;
    await seedCatalog(db);
    await setAssetPrice(db, { actorId: admin, symbol: "BTC", priceUsd: "99999.5" });
    await seedCatalog(db);
    const btc = await db.asset.findUniqueOrThrow({ where: { symbol: "BTC" } });
    expect(btc.priceUsd.toFixed()).toBe("99999.5");
    expect(btc.priceSource).toBe("MANUAL");
  });
});

describe("setAssetPrice", () => {
  it("is admin only, positive only, known assets only, and audited", async () => {
    const admin = (await createUser("ADMIN")).user.id;
    const normal = (await createUser()).user.id;
    await seedCatalog(db);

    await expect(setAssetPrice(db, { actorId: normal, symbol: "BTC", priceUsd: "1" })).rejects.toThrow(NotAdminError);
    await expect(setAssetPrice(db, { actorId: admin, symbol: "BTC", priceUsd: "0" })).rejects.toThrow(ValidationError);
    await expect(setAssetPrice(db, { actorId: admin, symbol: "NOPE", priceUsd: "1" })).rejects.toThrow(NotFoundError);
    expect(await db.auditLog.count()).toBe(0);

    await setAssetPrice(db, { actorId: admin, symbol: "BTC", priceUsd: "50000" });
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "asset.price_set" } });
    expect(audit.meta).toMatchObject({ symbol: "BTC", from: "45262.209", to: "50000" });
  });
});
```

- [ ] **Step 6: Run it to verify it fails**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/catalog.db.test.ts`
Expected: FAIL, cannot resolve `@/lib/catalog-seed`.

- [ ] **Step 7: Implement `catalog-seed.ts` and `setAssetPrice`**

`src/lib/catalog-seed.ts`:

```ts
import type { PrismaClient } from "@/generated/prisma/client";
import { CATALOG } from "../../prisma/data/assets";

/** Upserts the reference catalog. Existing prices are left alone so an admin's manual prices survive a re-seed. */
export async function seedCatalog(db: PrismaClient): Promise<number> {
  await db.$transaction(
    CATALOG.map((asset, index) =>
      db.asset.upsert({
        where: { symbol: asset.symbol },
        create: { ...asset, priceSource: "SEED", sortOrder: index },
        update: { name: asset.name, kind: asset.kind, scale: asset.scale, sortOrder: index },
      }),
    ),
  );
  return CATALOG.length;
}
```

Append to `src/lib/catalog.ts`:

```ts
import type { PrismaClient } from "@/generated/prisma/client";
import { writeAudit } from "@/lib/audit";
import { requirePositive, type Amount } from "@/lib/ledger/decimal";
import { assertAdmin } from "@/lib/ledger/guard";

/** Admin only. Sets a manual USD price; the live feed (sub-project 4) will use priceSource FEED. */
export async function setAssetPrice(
  db: PrismaClient,
  input: { actorId: string; symbol: string; priceUsd: Amount },
): Promise<Asset> {
  await assertAdmin(db, input.actorId);
  const price = requirePositive(input.priceUsd);
  return db.$transaction(async (tx) => {
    const before = await getAsset(tx, input.symbol);
    const updated = await tx.asset.update({
      where: { id: before.id },
      data: { priceUsd: price, priceSource: "MANUAL", priceUpdatedAt: new Date() },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: "asset.price_set",
      targetType: "Asset",
      targetId: before.id,
      meta: { symbol: input.symbol, from: before.priceUsd.toFixed(), to: price.toFixed() },
    });
    return updated;
  });
}
```

(Merge the new imports with the existing import block at the top of the file.)

- [ ] **Step 8: Run the tests**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/catalog.db.test.ts`
Expected: PASS 3/3.

- [ ] **Step 9: Commit**

```bash
git add prisma/data src/lib/catalog.ts src/lib/catalog-seed.ts src/lib/catalog.test.ts src/lib/catalog.db.test.ts
git commit -m "feat: reference asset catalog, idempotent seed and admin price control" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Accounts at sign-up, and the seed script

**Files:**
- Modify: `src/lib/auth.ts`, `prisma/seed.ts`

**Interfaces:**
- Consumes: `provisionAccountsSafely`, `ensureTradingAccounts` (Task 3); `seedCatalog` (Task 9).

- [ ] **Step 1: Hook account creation into Better Auth**

In `src/lib/auth.ts` add the import `import { provisionAccountsSafely } from "@/lib/accounts";` and, inside `databaseHooks.user`, add before `update`:

```ts
      create: {
        // Every user gets a DEMO and a REAL account. A failure is logged, not fatal: the shell creates missing accounts lazily.
        after: async (user) => {
          await provisionAccountsSafely(prisma, user.id);
        },
      },
```

(`provisionAccountsSafely` is already covered by `accounts.db.test.ts`; the full sign-up path is verified end to end in Task 13.)

- [ ] **Step 2: Update the seed script**

Replace `prisma/seed.ts`:

```ts
import "dotenv/config";
import { prisma } from "../src/lib/db";
import { ensureTradingAccounts } from "../src/lib/accounts";
import { seedCatalog } from "../src/lib/catalog-seed";
import { ensureAdmin } from "../src/lib/seed-admin";

async function main() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD must be set");
  }
  const result = await ensureAdmin(prisma, { email, password });
  console.log(
    result.created
      ? `Created admin ${result.email}`
      : `Admin ${result.email} already exists (role ensured)`,
  );

  const admin = await prisma.user.findUniqueOrThrow({ where: { email: result.email } });
  await ensureTradingAccounts(prisma, admin.id);

  const assets = await seedCatalog(prisma);
  console.log(`Asset catalog ready (${assets} assets)`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
```

- [ ] **Step 2b: Verify the seed against the dev database**

Run: `pnpm db:seed`
Expected output ends with `Asset catalog ready (168 assets)`. Then: `docker exec primestone-db psql -U primestone -d primestone -c "SELECT count(*) FROM \"Asset\";"` prints 168. Run `pnpm db:seed` again and confirm the count is still 168 (idempotent).

- [ ] **Step 3: Typecheck, lint and run the unit suite**

Run: `pnpm typecheck && pnpm lint && pnpm test`
Expected: no type or lint errors; all unit tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/lib/auth.ts prisma/seed.ts
git commit -m "feat: create trading accounts at sign-up; seed accounts and catalog" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Seams read the ledger; header shows USD

**Files:**
- Modify: `src/lib/balances.ts`, `src/lib/summary.ts`, `src/components/shell/header.tsx`, `src/components/shell/account-switcher.tsx`, `src/components/shell/profile-popover.tsx`, `src/lib/money.ts`
- Delete: `src/lib/seams.test.ts`
- Test: `src/lib/seams.db.test.ts`

**Interfaces:**
- Consumes: `ensureTradingAccounts`, `getTotalValueUsd`, `prisma`.
- Produces: `getAccountBalances(userId): Promise<Record<"DEMO" | "REAL", number>>` and `getAccountSummary(userId): Promise<AccountSummary>` with unchanged signatures; `DISPLAY_CURRENCY = "USD"` exported from `@/lib/money`.

- [ ] **Step 1: Write the failing seam tests**

Create `src/lib/seams.db.test.ts` and delete `src/lib/seams.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAccountBalances } from "@/lib/balances";
import { getAccountSummary } from "@/lib/summary";
import { adminCredit } from "@/lib/ledger/admin";
import { holdFunds, settleHold } from "@/lib/ledger/holds";
import { runPosting } from "@/lib/ledger/post";
import { db, resetDb } from "@/test/db";
import { createUser, seedTestAssets } from "@/test/fixtures";

let admin: string;

beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  admin = (await createUser("ADMIN")).user.id;
});

describe("getAccountBalances", () => {
  it("is zero for a brand new user", async () => {
    const { user } = await createUser();
    expect(await getAccountBalances(user.id)).toEqual({ DEMO: 0, REAL: 0 });
  });

  it("totals each account's holdings in USD, keeping DEMO and REAL apart", async () => {
    const { user, accountIds } = await createUser();
    await adminCredit(db, { actorId: admin, accountId: accountIds.REAL, symbol: "USD", amount: "1000.5", reason: "x" });
    await adminCredit(db, { actorId: admin, accountId: accountIds.REAL, symbol: "BTC", amount: "0.1", reason: "x" });
    await adminCredit(db, { actorId: admin, accountId: accountIds.DEMO, symbol: "USD", amount: "25", reason: "x" });
    expect(await getAccountBalances(user.id)).toEqual({ REAL: 5500.5, DEMO: 25 });
  });

  it("counts locked funds as part of the balance", async () => {
    const { user, accountIds } = await createUser();
    await adminCredit(db, { actorId: admin, accountId: accountIds.REAL, symbol: "USD", amount: "100", reason: "x" });
    await holdFunds(db, { accountId: accountIds.REAL, symbol: "USD", amount: "40" });
    expect((await getAccountBalances(user.id)).REAL).toBe(100);
  });

  it("creates missing accounts for a legacy user instead of failing", async () => {
    const { user } = await createUser();
    await db.tradingAccount.deleteMany({ where: { userId: user.id } });
    expect(await getAccountBalances(user.id)).toEqual({ DEMO: 0, REAL: 0 });
    expect(await db.tradingAccount.count({ where: { userId: user.id } })).toBe(2);
  });

  it("returns zeros and logs when the lookup fails, so the shell still renders", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await getAccountBalances("no-such-user")).toEqual({ DEMO: 0, REAL: 0 });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("getAccountSummary", () => {
  it("is all zeros for a new user", async () => {
    const { user } = await createUser();
    expect(await getAccountSummary(user.id)).toEqual({ totalDeposits: 0, totalWithdrawals: 0, totalProfits: 0, totalTrades: 0 });
  });

  it("totals REAL deposits and withdrawals in USD at posting-time prices and ignores admin credits and demo money", async () => {
    const { user, accountIds } = await createUser();
    await runPosting(db, { legs: [{ accountId: accountIds.REAL, symbol: "BTC", bucket: "AVAILABLE", amount: "0.1" }], type: "DEPOSIT" });
    await runPosting(db, { legs: [{ accountId: accountIds.DEMO, symbol: "USD", bucket: "AVAILABLE", amount: "999" }], type: "DEPOSIT" });
    await adminCredit(db, { actorId: admin, accountId: accountIds.REAL, symbol: "USD", amount: "700", reason: "bonus" });
    await db.asset.update({ where: { symbol: "BTC" }, data: { priceUsd: "60000" } }); // later price changes must not rewrite history
    await holdFunds(db, { accountId: accountIds.REAL, symbol: "USD", amount: "200" });
    await settleHold(db, { accountId: accountIds.REAL, symbol: "USD", amount: "200" });

    expect(await getAccountSummary(user.id)).toEqual({ totalDeposits: 4500, totalWithdrawals: 200, totalProfits: 0, totalTrades: 0 });
  });

  it("returns zeros when the lookup fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await getAccountSummary("no-such-user")).toEqual({ totalDeposits: 0, totalWithdrawals: 0, totalProfits: 0, totalTrades: 0 });
    spy.mockRestore();
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/seams.db.test.ts`
Expected: FAIL: the stub seams return zeros, so the balance and summary assertions fail (5500.5 vs 0, 4500 vs 0).

- [ ] **Step 3: Replace the seam bodies**

`src/lib/balances.ts`:

```ts
import { ensureTradingAccounts } from "@/lib/accounts";
import { prisma } from "@/lib/db";
import { getTotalValueUsd } from "@/lib/ledger/balances";
import type { AccountMode } from "@/lib/mode";

export type AccountBalances = Record<AccountMode, number>;

/** USD value of each account (available plus locked). Never throws: a failed lookup shows zero rather than breaking every page. */
export async function getAccountBalances(userId: string): Promise<AccountBalances> {
  try {
    const ids = await ensureTradingAccounts(prisma, userId);
    const [demo, real] = await Promise.all([getTotalValueUsd(prisma, ids.DEMO), getTotalValueUsd(prisma, ids.REAL)]);
    return { DEMO: demo.toNumber(), REAL: real.toNumber() };
  } catch (error) {
    console.error("[balances] could not load account balances", error);
    return { DEMO: 0, REAL: 0 };
  }
}
```

`src/lib/summary.ts`:

```ts
import { ensureTradingAccounts } from "@/lib/accounts";
import { prisma } from "@/lib/db";

export type AccountSummary = {
  totalDeposits: number;
  totalWithdrawals: number;
  totalProfits: number;
  totalTrades: number;
};

const EMPTY: AccountSummary = { totalDeposits: 0, totalWithdrawals: 0, totalProfits: 0, totalTrades: 0 };

/**
 * REAL account only. Deposits and withdrawals are summed in USD at the price captured when each entry was posted;
 * admin adjustments are not deposits. Profits and trades arrive with sub-project 4.
 */
export async function getAccountSummary(userId: string): Promise<AccountSummary> {
  try {
    const ids = await ensureTradingAccounts(prisma, userId);
    const rows = await prisma.$queryRaw<{ type: string; total: string }[]>`
      SELECT "type"::text AS type, COALESCE(SUM(ABS("amount") * "usdPrice"), 0)::text AS total
      FROM "LedgerEntry"
      WHERE "accountId" = ${ids.REAL} AND "type" IN ('DEPOSIT', 'WITHDRAWAL')
      GROUP BY "type"`;
    const total = (type: string) => Number(rows.find((row) => row.type === type)?.total ?? 0);
    return { ...EMPTY, totalDeposits: total("DEPOSIT"), totalWithdrawals: total("WITHDRAWAL") };
  } catch (error) {
    console.error("[summary] could not load account summary", error);
    return { ...EMPTY };
  }
}
```

- [ ] **Step 4: Run the seam tests**

Run: `pnpm exec vitest run --config vitest.db.config.mts src/lib/seams.db.test.ts`
Expected: PASS 8/8.

- [ ] **Step 5: Show USD in the header and popover**

`src/lib/money.ts`: add at the top `export const DISPLAY_CURRENCY = "USD";`.

`src/components/shell/account-switcher.tsx`: remove the `currency` prop (type and parameter) and call `formatMoney(balances[mode], DISPLAY_CURRENCY)` and `formatMoney(balances[optionMode], DISPLAY_CURRENCY)`, importing `DISPLAY_CURRENCY` from `@/lib/money`.

`src/components/shell/header.tsx`: render `<AccountSwitcher mode={mode} balances={balances} />`.

`src/components/shell/profile-popover.tsx`: change `formatMoney(value, user.accountCurrency)` to `formatMoney(value, DISPLAY_CURRENCY)` with the import. Leave `accountCurrency` on `ShellUser` (other sub-projects use it).

Why: the ledger values are USD. Formatting them with the user's own currency symbol (for example £) would mislabel the amount. The TDD proof for this is the e2e test in Task 13, which registers a GBP user and fails until this change is in.

- [ ] **Step 6: Typecheck, lint, unit and DB suites**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm test:db`
Expected: all green. The old `seams.test.ts` is gone; unit count is now 94 minus the 2 old seam tests plus the new unit tests added so far.

- [ ] **Step 7: Commit**

```bash
git add -A src
git commit -m "feat: header balance and account summary read the ledger, shown in USD" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 12: CLI to fund a user

**Files:**
- Create: `src/lib/ledger/cli-args.ts`, `scripts/ledger-credit.ts`
- Modify: `package.json`
- Test: `src/lib/ledger/cli-args.test.ts`

**Interfaces:**
- Produces: `parseCreditArgs(argv: string[]): { email: string; mode: "DEMO" | "REAL"; asset: string; amount: string; reason: string }` (throws `Error` with a usage message); script `pnpm ledger:credit`.

- [ ] **Step 1: Write the failing test**

`src/lib/ledger/cli-args.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { parseCreditArgs } from "@/lib/ledger/cli-args";

const ok = ["--email", "A@Example.com", "--mode", "real", "--asset", "usd", "--amount", "1000", "--reason", "demo funding"];

describe("parseCreditArgs", () => {
  it("normalises email, mode and asset", () => {
    expect(parseCreditArgs(ok)).toEqual({ email: "a@example.com", mode: "REAL", asset: "USD", amount: "1000", reason: "demo funding" });
  });

  it("requires every option", () => {
    for (const flag of ["--email", "--mode", "--asset", "--amount", "--reason"]) {
      const i = ok.indexOf(flag);
      const argv = [...ok.slice(0, i), ...ok.slice(i + 2)];
      expect(() => parseCreditArgs(argv), flag).toThrow(/Usage/);
    }
  });

  it("rejects an unknown mode", () => {
    expect(() => parseCreditArgs(ok.map((v) => (v === "real" ? "LIVE" : v)))).toThrow(/mode/i);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm exec vitest run src/lib/ledger/cli-args.test.ts`
Expected: FAIL, cannot resolve `@/lib/ledger/cli-args`.

- [ ] **Step 3: Implement the parser, the script and the package script**

`src/lib/ledger/cli-args.ts`:

```ts
import { parseArgs } from "node:util";

const USAGE =
  'Usage: pnpm ledger:credit --email <user email> --mode <DEMO|REAL> --asset <SYMBOL> --amount <number> --reason "<why>"';

export type CreditArgs = { email: string; mode: "DEMO" | "REAL"; asset: string; amount: string; reason: string };

export function parseCreditArgs(argv: string[]): CreditArgs {
  const { values } = parseArgs({
    args: argv,
    options: {
      email: { type: "string" },
      mode: { type: "string" },
      asset: { type: "string" },
      amount: { type: "string" },
      reason: { type: "string" },
    },
  });
  const { email, mode, asset, amount, reason } = values;
  if (!email || !mode || !asset || !amount || !reason) throw new Error(USAGE);
  const upperMode = mode.toUpperCase();
  if (upperMode !== "DEMO" && upperMode !== "REAL") throw new Error(`The mode must be DEMO or REAL. ${USAGE}`);
  return { email: email.trim().toLowerCase(), mode: upperMode, asset: asset.trim().toUpperCase(), amount, reason };
}
```

`scripts/ledger-credit.ts`:

```ts
import "dotenv/config";
import { getAccountId } from "../src/lib/accounts";
import { prisma } from "../src/lib/db";
import { adminCredit } from "../src/lib/ledger/admin";
import { getTotalValueUsd } from "../src/lib/ledger/balances";
import { parseCreditArgs } from "../src/lib/ledger/cli-args";
import { ensureTradingAccounts } from "../src/lib/accounts";

async function main() {
  const args = parseCreditArgs(process.argv.slice(2));
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!adminEmail) throw new Error("ADMIN_EMAIL must be set");

  const admin = await prisma.user.findUnique({ where: { email: adminEmail.toLowerCase() } });
  if (!admin) throw new Error(`Admin ${adminEmail} not found. Run pnpm db:seed first.`);
  const user = await prisma.user.findUnique({ where: { email: args.email } });
  if (!user) throw new Error(`No user with email ${args.email}`);

  await ensureTradingAccounts(prisma, user.id);
  const accountId = await getAccountId(prisma, user.id, args.mode);
  await adminCredit(prisma, {
    actorId: admin.id,
    accountId,
    symbol: args.asset,
    amount: args.amount,
    reason: args.reason,
  });
  const total = await getTotalValueUsd(prisma, accountId);
  console.log(`Credited ${args.amount} ${args.asset} to ${args.email} (${args.mode}). Account value: $${total.toFixed(2)}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : error);
    await prisma.$disconnect();
    process.exit(1);
  });
```

`package.json` scripts: add `"ledger:credit": "tsx scripts/ledger-credit.ts",` after `"icons"`.

- [ ] **Step 4: Run the unit test, then try the script**

Run: `pnpm exec vitest run src/lib/ledger/cli-args.test.ts`
Expected: PASS 3/3.

Run: `pnpm ledger:credit --email admin@primestonecapitals.com --mode DEMO --asset USD --amount 1000 --reason "cli smoke test"`
Expected: `Credited 1000 USD to admin@primestonecapitals.com (DEMO). Account value: $1000.00` (first run on a fresh balance; later runs add to it). Run it with a missing flag and confirm it prints the usage line and exits non-zero. The $1000 left in the admin's DEMO account is harmless: the e2e tests that check for `$0.00` register fresh users.

- [ ] **Step 5: Commit**

```bash
git add package.json scripts/ledger-credit.ts src/lib/ledger/cli-args.ts src/lib/ledger/cli-args.test.ts
git commit -m "feat: ledger:credit CLI to fund a user as the admin" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

---

### Task 13: End-to-end test, README and final verification

**Files:**
- Modify: `e2e/helpers.ts`, `README.md`
- Create: `e2e/ledger.spec.ts`

- [ ] **Step 1: Let the register helper choose a currency**

In `e2e/helpers.ts` change the options type to `{ email?: string; password?: string; waitForDashboard?: boolean; currency?: string }` and, right after the Country line, add:

```ts
  if (options.currency) await page.getByLabel("Account currency").selectOption(options.currency);
```

- [ ] **Step 2: Write the failing e2e test**

`e2e/ledger.spec.ts`:

```ts
import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { register } from "./helpers";

function fund(email: string, mode: "REAL" | "DEMO", asset: string, amount: string) {
  execSync(`pnpm ledger:credit --email ${email} --mode ${mode} --asset ${asset} --amount ${amount} --reason "e2e funding"`, {
    stdio: "pipe",
  });
}

test("a funded REAL account shows its USD value in the header and DEMO stays at zero", async ({ page }) => {
  // A GBP user: the ledger is valued in USD, so the header must show $ and never £.
  const { email } = await register(page, { currency: "GBP" });

  const switcher = page.getByTestId("account-switcher");
  await expect(page.getByTestId("active-mode")).toHaveText("DEMO");
  await expect(switcher).toContainText("$0.00");

  fund(email, "REAL", "USD", "1000");
  fund(email, "REAL", "BTC", "0.1"); // 0.1 BTC at the seeded 45,262.209 = $4,526.2209

  await page.reload();
  await switcher.click();
  await expect(page.getByTestId("mode-REAL")).toContainText("$5,526.2209");
  await expect(page.getByTestId("mode-DEMO")).toContainText("$0.00");
  await expect(page.getByTestId("mode-REAL")).not.toContainText("£");

  await page.getByTestId("mode-REAL").click();
  await expect(page.getByTestId("active-mode")).toHaveText("REAL");
  await expect(switcher).toContainText("$5,526.2209");

  await page.screenshot({ path: "test-results/ledger-header-real.png" });
});

test("a new user has both accounts and the sign-up still works end to end", async ({ page }) => {
  const { email } = await register(page);
  // The CLI creates missing accounts too, so prove the hook did it: the accounts exist before any funding.
  const out = execSync(
    `docker exec primestone-db psql -U primestone -d primestone -tA -c "SELECT count(*) FROM \\"TradingAccount\\" t JOIN \\"user\\" u ON u.id = t.\\"userId\\" WHERE u.email = '${email}'"`,
  )
    .toString()
    .trim();
  expect(out).toBe("2");
});
```

- [ ] **Step 3: Run it to confirm the right failure**

Run (dev server must be running: `pnpm dev` in another terminal, or let Playwright start it): `pnpm e2e e2e/ledger.spec.ts`
Expected before Task 11's header change is in: the first test fails on `not.toContainText("£")` or `$5,526.2209` (shows `£`). With Task 11 applied it should pass. If you are running this task after Task 11, temporarily `git stash` the header changes to see the RED, then restore.

- [ ] **Step 4: Run the new e2e file**

Run: `pnpm e2e e2e/ledger.spec.ts`
Expected: PASS 2/2.

- [ ] **Step 5: Document the new workflow**

Append to `README.md`:

```md
## Ledger and wallets (sub-project 1)

- `pnpm db:deploy && pnpm db:seed` applies migrations, creates the admin and loads the 168-asset catalog.
- `pnpm test:db` runs the database integration tests against a separate `primestone_test` database (created automatically on the same Postgres server).
- Fund a user before the admin console exists:
  `pnpm ledger:credit --email user@example.com --mode REAL --asset USD --amount 1000 --reason "demo funding"`
  Every credit is an audited `ADMIN_ADJUSTMENT` made by the `ADMIN_EMAIL` user.
- Deposit addresses are not seeded. The admin sets them (admin console arrives in sub-project 2; the functions are in `src/lib/wallets/deposit-address.ts`).
```

- [ ] **Step 6: Final verification on the whole tree**

Run each without pipes and read the output:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm test:db
pnpm build
pnpm e2e
```

Expected: typecheck and lint clean; unit tests all pass (the 94 Foundation tests minus the 2 removed seam tests plus the new unit tests); DB tests all pass; build succeeds; e2e shows the 25 Foundation tests plus the 2 new ones passing. Any failure is a blocker: fix the cause, not the test.

- [ ] **Step 7: Commit**

```bash
git add e2e README.md
git commit -m "test: end-to-end ledger funding, README for the ledger workflow" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```
