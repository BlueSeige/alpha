import type { Metadata } from "next";
import { CardPanel, type CardView } from "@/components/services/card-panel";
import { myCard } from "@/lib/cards";
import { prisma } from "@/lib/db";
import { myKycStatus } from "@/lib/kyc/review";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Cards" };

export default async function Page() {
  const user = await requireUser();
  const [card, kyc] = await Promise.all([myCard(prisma, user.id), myKycStatus(prisma, user.id)]);
  const view: CardView | null = card && {
    status: card.status, holderName: card.holderName, last4: card.last4, expMonth: card.expMonth, expYear: card.expYear,
    declineReason: card.declineReason, frozenByAdmin: card.frozenByAdmin, requestedAt: card.requestedAt.toISOString().slice(0, 10),
  };
  return <CardPanel card={view} verified={kyc.status === "VERIFIED"} />;
}
