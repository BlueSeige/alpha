import "dotenv/config";
import { ensureTradingAccounts, getAccountId } from "../src/lib/accounts";
import { prisma } from "../src/lib/db";
import { adminCredit } from "../src/lib/ledger/admin";
import { getTotalValueUsd } from "../src/lib/ledger/balances";
import { parseCreditArgs } from "../src/lib/ledger/cli-args";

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
