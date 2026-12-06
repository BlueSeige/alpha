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
