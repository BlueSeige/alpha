import "dotenv/config";
import { seedSampleUsers } from "../src/lib/admin/sample";
import { seedEarnProducts } from "../src/lib/earn/seed";
import { prisma } from "../src/lib/db";

async function main() {
  const email = process.env.ADMIN_EMAIL;
  if (!email) throw new Error("ADMIN_EMAIL must be set");
  const admin = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!admin) throw new Error(`Admin ${email} not found. Run pnpm db:seed first.`);
  const { created, existing } = await seedSampleUsers(prisma, admin.id);
  console.log(`Sample users: ${created} created, ${existing} already there. They are flagged as sample data and cannot sign in.`);
  const earn = await seedEarnProducts(prisma);
  console.log(`Earn products: ${earn.created} created, ${earn.existing} already there.`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : error);
    await prisma.$disconnect();
    process.exit(1);
  });
