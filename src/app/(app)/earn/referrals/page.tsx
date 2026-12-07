import type { Metadata } from "next";
import { headers } from "next/headers";
import { ReferralsPanel } from "@/components/earn/referrals-panel";
import { prisma } from "@/lib/db";
import { commissionPct, loadReferrals } from "@/lib/referrals";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Referrals" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const raw = (await searchParams).q;
  const search = (Array.isArray(raw) ? raw[0] : raw)?.trim().slice(0, 40) ?? "";
  const [view, pct] = await Promise.all([loadReferrals(prisma, user.id, search), commissionPct(prisma)]);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  const link = `${host ? `${proto}://${host}` : ""}/register?ref=${view.code}`;
  return <ReferralsPanel view={view} link={link} ratePct={pct.toFixed()} search={search} />;
}
