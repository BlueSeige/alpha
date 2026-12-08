import { ManageTabs } from "@/components/manage/manage-tabs";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { isSimulation } from "@/lib/simulation";
import { openTradeCount } from "@/lib/trades/admin";
import { pendingCardCount } from "@/lib/cards";
import { pendingKycCount } from "@/lib/kyc/review";
import { pendingCounts } from "@/lib/transfers/queue";

export default async function ManageLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  // A failed count must never take the console down: show no badge instead.
  const [counts, openTrades, kyc, cards] = await Promise.all([
    pendingCounts(prisma, admin.id).catch((error) => {
      console.error("[manage] could not count pending transfers", error);
      return { deposits: 0, withdrawals: 0 };
    }),
    openTradeCount(prisma, admin.id).catch((error) => {
      console.error("[manage] could not count open trades", error);
      return 0;
    }),
    pendingKycCount(prisma, admin.id).catch((error) => {
      console.error("[manage] could not count pending verifications", error);
      return 0;
    }),
    pendingCardCount(prisma, admin.id).catch((error) => {
      console.error("[manage] could not count pending card requests", error);
      return 0;
    }),
  ]);
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <ManageTabs counts={{ ...counts, openTrades, kyc, cards }} simulation={isSimulation()} />
      {children}
    </div>
  );
}
