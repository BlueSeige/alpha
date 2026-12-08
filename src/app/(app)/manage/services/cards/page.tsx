import type { Metadata } from "next";
import { CardQueue } from "@/components/manage/card-queue";
import { listCardQueue } from "@/lib/cards";
import { CARD_NOTICE } from "@/lib/cards/labels";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Cards" };

export default async function CardsAdminPage() {
  const admin = await requireAdmin();
  const { pending, issued, closed } = await listCardQueue(prisma, admin.id);
  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Cards</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Card requests from verified users. {CARD_NOTICE} Approving creates only the last four digits and an expiry; no card number, CVV or PIN exists.
        </p>
      </div>
      <CardQueue pending={pending} issued={issued} closed={closed} />
    </section>
  );
}
