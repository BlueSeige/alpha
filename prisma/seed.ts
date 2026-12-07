import "dotenv/config";
import { prisma } from "../src/lib/db";
import { ensureTradingAccounts } from "../src/lib/accounts";
import { seedCatalog } from "../src/lib/catalog-seed";
import { seedInstruments } from "../src/lib/markets/instrument-seed";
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

  const instruments = await seedInstruments(prisma);
  console.log(`Markets ready (${instruments} instruments)`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
