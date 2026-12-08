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
  await seedMigrationData();
}

/** Re-inserts the rows the migrations seed (plans and the referral rate) that TRUNCATE just removed. */
async function seedMigrationData() {
  await prisma.$executeRawUnsafe(`
    INSERT INTO "SubscriptionPlan" ("plan", "name", "priceUsd", "durationDays", "features", "enabled") VALUES
      ('STARTER', 'Starter', 0, 0, ARRAY['Trading, markets and conversions', 'Deposits and withdrawals', 'Signals, staking and cold storage']::TEXT[], true),
      ('PRIME', 'Prime', 49, 30, ARRAY['Everything in Starter', 'Follow copy-trading experts', 'Priority features as they launch']::TEXT[], true)`);
  await prisma.$executeRawUnsafe(`INSERT INTO "PlatformSetting" ("key", "value") VALUES ('referral.commissionPct', '10')`);
}
