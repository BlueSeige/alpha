import type { Metadata } from "next";
import Link from "next/link";
import { AddressTable } from "@/components/manage/address-table";
import { oneOf } from "@/lib/admin/form";
import { listAddressSlots } from "@/lib/admin/wallets";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Wallet addresses" };

export default async function WalletsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const admin = await requireAdmin();
  const mode = oneOf((await searchParams).mode, ["REAL", "DEMO"] as const) ?? "REAL";
  const slots = await listAddressSlots(prisma, admin.id, { mode });
  const tab = (m: string) => `rounded-lg px-3 py-2 text-sm ${m === mode ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground"}`;
  return (
    <section className="max-w-2xl">
      <h1 className="text-xl font-semibold">Wallet addresses</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Global deposit addresses. A user override (set on the user&apos;s Wallets page) wins over these.
      </p>
      <div className="mt-4 flex gap-2">
        <Link className={tab("REAL")} href="/manage/wallets?mode=REAL">Live account</Link>
        <Link className={tab("DEMO")} href="/manage/wallets?mode=DEMO">Demo account</Link>
      </div>
      <div className="mt-4"><AddressTable slots={slots} /></div>
    </section>
  );
}
